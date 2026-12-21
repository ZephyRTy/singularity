import type { ModelOption } from '../../contracts/src'
import { optionsForModel } from './responses'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { check } from '../../application/src/input'
import { decode, official, readBody } from './responses'

const issuer = 'https://auth.openai.com'
const keys = createRemoteJWKSet(new URL(issuer+'/.well-known/jwks.json'),{timeoutDuration:8000})
const grant = 'chatgpt.tokens.use.direct'
const workspaceDenied = '3p_login_workspace_scope_denied'
const random = ()=> randomBytes(32).toString('base64url')

export interface Registration { client:string, subject?:string }
export interface Session extends Registration {
  subject:string
  access:string
  refresh:string
  account:string
  expires:number
}

export async function authorize(host:string, previous:Registration|undefined, open:(url:string)=>Promise<void>, signal:AbortSignal) {
  signal.throwIfAborted()
  const state=random(), nonce=random(), verifier=random()
  const server = createServer()
  let redirect = ''
  try {
    const result = await new Promise<{client:string,code:string}>((resolve,reject)=>{
      const abort = ()=>reject(Error('E_CANCELLED'))
      signal.addEventListener('abort',abort,{once:true})
      server.once('close',()=>signal.removeEventListener('abort',abort))
      server.once('error',()=>reject(Error('E_CALLBACK')))
      server.on('request',(req,res)=>{
        res.setHeader('Content-Type','text/plain; charset=utf-8')
        res.setHeader('Cache-Control','no-store')
        res.setHeader('Content-Security-Policy',"default-src 'none'")
        let url:URL
        try { url=new URL(req.url ?? '/',redirect) } catch { res.writeHead(400).end(); return }
        const q=url.searchParams
        if (req.method!=='GET' || req.headers.host!==new URL(redirect).host ||
            url.origin+url.pathname!==redirect || q.get('state')!==state) {
          res.writeHead(400).end('无效回调')
          return
        }
        const code=q.get('code'), client=q.get('client_id') ?? previous?.client
        if (q.has('error') || q.has('error_code') || !code || !client || client==='dynamic_agent_client' || client.length>512 || /\s/.test(client) ||
            (previous && client!==previous.client)) {
          res.end('授权未完成，请返回 Singularity。')
          const denied=q.get('error')===workspaceDenied || q.get('error_code')===workspaceDenied
          reject(Error(denied?'E_GPT_WORKSPACE':'E_AUTH'))
          return
        }
        res.end('已接收授权回调，请返回 Singularity 查看验证结果。')
        resolve({client,code})
      })
      server.listen(0,'127.0.0.1',()=>{
        const address = server.address()
        if (!address || typeof address==='string' || signal.aborted) return abort()
        redirect='http://127.0.0.1:'+address.port+'/auth/callback'
        const params = new URLSearchParams({
          client_id:previous?.client ?? 'dynamic_agent_client',ext_agent_host_id:host,
          response_type:'code',redirect_uri:redirect,resource:official,
          scope:'openid profile email offline_access resource.invoke '+grant,
          state,nonce,code_challenge_method:'S256',
          code_challenge:createHash('sha256').update(verifier).digest('base64url')
        })
        if (!previous) params.set('agent_name_hint','Singularity')
        open(issuer+'/api/accounts/authorize?'+params).catch(()=>reject(Error('E_GPT_BROWSER')))
      })
    })
    return {...result,verifier,nonce,redirect}
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

// Keep server text, authorization codes and tokens out of IPC. Report only
// known OAuth failures and the phase in which the operation failed.
async function exchange(params:Record<string,string>,signal:AbortSignal) {
  const refresh=params.grant_type==='refresh_token'
  const response=await fetch(issuer+'/api/accounts/oauth/token',{
    method:'POST',signal,redirect:'error',
    headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({...params,resource:official}).toString()
  }).catch(()=>{throw Error('E_GPT_TOKEN_NETWORK')})
  if (!response.ok) {
    const error=await readOAuthError(response)
    if (error===workspaceDenied) throw Error('E_GPT_WORKSPACE')
    if (response.status===429) throw Error('E_QUOTA')
    if (error==='invalid_grant') throw Error(refresh?'E_GPT_EXPIRED':'E_GPT_GRANT')
    if (error==='invalid_client' || error==='unauthorized_client') throw Error('E_GPT_CLIENT')
    if (error==='invalid_scope' || error==='access_denied' || error==='insufficient_scope') throw Error('E_PLAN')
    if (error==='invalid_request') throw Error('E_GPT_REQUEST')
    if (response.status===403) throw Error('E_GPT_FORBIDDEN')
    if (response.status>=500) throw Error('E_GPT_UNAVAILABLE')
    throw Error(refresh?'E_GPT_REFRESH':'E_GPT_EXCHANGE')
  }
  const token=await readBody(response).then(decode).catch(()=>{throw Error('E_GPT_TOKEN_RESPONSE')})
  check(typeof token?.access_token==='string' && token.access_token && Number.isFinite(token.expires_in) &&
    token.expires_in>0,'E_GPT_TOKEN_RESPONSE')
  return token
}

async function readOAuthError(response:Response) {
  try {
    // Reuse the bounded reader for non-2xx JSON error bodies.
    const data=decode(await readBody(new Response(response.body),32768))
    if (data?.error_code===workspaceDenied || data?.error?.error_code===workspaceDenied) return workspaceDenied
    return typeof data?.error==='string' ? data.error : data?.error?.code
  } catch { return undefined }
}

function permitted(scope:unknown) {
  return typeof scope==='string' && scope.split(/\s+/).includes(grant)
}

export async function signIn(host:string, previous:Registration|undefined, open:(url:string)=>Promise<void>,
  signal:AbortSignal,rememberClient:(client:string)=>Promise<void>) {
  const {client,code,verifier,nonce,redirect}=await authorize(host,previous,open,signal)
  // A registration has already been issued even if this single-use grant fails.
  if (!previous) await rememberClient(client)
  signal.throwIfAborted()
  const token=await exchange({grant_type:'authorization_code',client_id:client,code,
    code_verifier:verifier,redirect_uri:redirect},signal)
  check(typeof token.id_token==='string','E_GPT_TOKEN_RESPONSE')
  const {payload}=await jwtVerify(token.id_token,keys,{
    issuer,audience:client,algorithms:['RS256'],requiredClaims:['sub','exp','nonce']
  }).catch(error=>{
    if (error instanceof TypeError || error?.code==='ERR_JWKS_TIMEOUT') throw Error('E_GPT_KEYS')
    throw Error('E_GPT_IDENTITY')
  })
  check(payload.nonce===nonce && payload.sub,'E_GPT_IDENTITY')
  check(!previous?.subject || payload.sub===previous.subject,'E_GPT_ACCOUNT')
  check(permitted(token.scope),'E_PLAN')
  check(typeof token.refresh_token==='string' && token.refresh_token,'E_GPT_TOKEN_RESPONSE')
  return {client,subject:payload.sub,account:typeof payload.email==='string'?payload.email:payload.sub,
    access:token.access_token,refresh:token.refresh_token,expires:Date.now()+token.expires_in*1000}
}

export async function renew(session:Session,signal:AbortSignal) {
  if (session.expires>Date.now()+60000) return session
  const token=await exchange({grant_type:'refresh_token',client_id:session.client,refresh_token:session.refresh},signal)
  check(token.scope===undefined || permitted(token.scope),'E_PLAN')
  return {...session,access:token.access_token,refresh:token.refresh_token ?? session.refresh,
    expires:Date.now()+token.expires_in*1000}
}

export async function catalog(session:Session,signal:AbortSignal) {
  const response=await fetch(official+'/models',{
    signal,redirect:'error',headers:{Authorization:'Bearer '+session.access}
  }).catch(()=>{throw Error('E_GPT_MODELS_NETWORK')})
  const data=await readBody(response).then(decode).catch(()=>{
    if (response.status===429) throw Error('E_QUOTA')
    if (response.status===401) throw Error('E_GPT_EXPIRED')
    if (response.status===403) throw Error('E_PLAN')
    throw Error('E_GPT_MODELS')
  })
  check(Array.isArray(data?.models),'E_GPT_MODELS')
  const models:ModelOption[]=[]
  for (const m of data.models) {
    if (m?.visibility==='list' && typeof m.slug==='string' && m.slug)
      models.push(optionsForModel(m,m.slug,typeof m.display_name==='string'?m.display_name:m.slug))
  }
  check(models.length,'E_PLAN')
  return models
}

export async function revoke(session:Session,signal:AbortSignal) {
  const info = decode(await readBody(await fetch(issuer+'/.well-known/openid-configuration',{signal,redirect:'error'})))
  const url = new URL(info.revocation_endpoint)
  check(url.origin===issuer && !url.username && !url.password,'E_AUTH')
  const response=await fetch(url,{method:'POST',signal,redirect:'error',body:new URLSearchParams({
    token:session.refresh,token_type_hint:'refresh_token',client_id:session.client
  })})
  check(response.status===200,'E_AUTH')
}
