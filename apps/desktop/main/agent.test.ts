import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { shell, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { vi, it, expect, afterEach } from 'vitest'
import { Worlds } from '../../../packages/application/src/worlds'
import { Store } from '../../../packages/storage/src/database'
import { createAgent } from './agent'

const profile=vi.hoisted(()=>({path:'',available:true}))
vi.mock('electron',()=>({
  app:{getPath:()=>profile.path,once:vi.fn()},
  shell:{openExternal:vi.fn()},
  safeStorage:{
    isAsyncEncryptionAvailable:async()=>profile.available,
    encryptStringAsync:async(text:string)=>Buffer.from(text).reverse(),
    decryptStringAsync:async(bytes:Buffer)=>({result:Buffer.from(bytes).reverse().toString()})
  }
}))

const options={kind:'api',key:'fixture-secret',base:'https://example.com/v1',model:'fixture',remember:true} as const
function open() {
  const world=new Worlds(new Store(':memory:'))
  stores.push(world.store)
  const win=Object.assign(new EventEmitter(),{webContents:new EventEmitter()})
  return {api:createAgent(win as unknown as BrowserWindow,world),world,win}
}
const stores:Store[]=[]
afterEach(()=>{
  for(const s of stores.splice(0)) s.close()
  if (profile.path) rmSync(profile.path,{recursive:true,force:true})
  profile.path=''
  profile.available=true
  vi.unstubAllGlobals()
})

it('keeps secrets out of renderer metadata, uses explicit restore and clears the binding on disconnect',async()=>{
  profile.path=mkdtempSync(join(tmpdir(),'test-agent-'))
  const {api}=open()
  profile.available=false
  await expect(api.connect(options)).rejects.toThrow('E_VAULT')
  expect(await api.status()).toEqual({kind:'offline'})
  profile.available=true
  const info=await api.connect(options)
  expect(info).toMatchObject({kind:'api',remembered:true})
  expect(info).not.toHaveProperty('key')
  expect(readFileSync(join(profile.path,'connections.bin')).includes(options.key)).toBe(false)
  const another=open().api
  expect(await another.status()).toEqual({kind:'offline'})
  await expect(another.connect(options)).rejects.toThrow('E_SAVED')
  await expect(another.connect({kind:'chatgpt',newAccount:true})).rejects.toThrow('E_SAVED')
  expect(await another.connect({kind:'restore'})).toMatchObject({kind:'api',remembered:true})
  await another.disconnect()
  await expect(another.connect({kind:'restore'})).rejects.toThrow('E_NO_SAVED')
})

it('rejects stale replies and stops an active request when the workbench reloads',async()=>{
  const {api,world,win}=open()
  const v=world.create({template:'empty-world',name:'港'})
  const info=await api.connect({...options,remember:false})
  if (info.kind!=='api') throw Error('missing API connection')
  const cursor={world:v.world,branch:v.branch,rev:v.rev}
  const request={...cursor,thread:randomUUID(),text:'雾港',includeEntities:false,model:info.model,connection:info.id,intent:'auto' as const}
  const fetch=vi.fn().mockImplementationOnce(async()=>{
    world.accept(world.preview({...cursor,action:{kind:'add',name:'港湾'}}).id)
    const text=JSON.stringify({kind:'clarify',question:'哪座港？',candidates:[]})
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]})
  }).mockImplementationOnce((_,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))))
  vi.stubGlobal('fetch',fetch)
  await expect(api.compose(request)).rejects.toThrow('E_STALE')
  const latest=world.read({world:v.world,branch:v.branch})
  const pending=api.compose({...request,rev:latest.rev})
  await expect(api.disconnect()).rejects.toThrow('E_BUSY')
  win.webContents.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false})
  await expect(pending).rejects.toThrow('E_CANCELLED')
  expect(world.read({world:v.world,branch:v.branch})).toEqual(latest)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('continues successful exchanges only for the same connection, thread and world revision',async()=>{
  const {api,world,win}=open()
  const v=world.create({template:'time-market',name:'集市'})
  const cursor={world:v.world,branch:v.branch,rev:v.rev}
  const connect=async()=>{
    const info=await api.connect({...options,remember:false})
    if (info.kind!=='api') throw Error('missing API connection')
    return info.id
  }
  const request={...cursor,connection:await connect(),model:options.model,thread:randomUUID(),
    text:'设计一个国家',includeEntities:false,intent:'auto' as const}
  const calls:{history?:unknown[],entities:unknown[]}[]=[]
  vi.stubGlobal('fetch',async(_:string,init:RequestInit)=>{
    const payload=JSON.parse(JSON.parse(String(init.body)).input[0].content[0].text)
    calls.push(payload)
    const text=payload.source==='失败'?'{}':JSON.stringify({kind:'answer',text:'潮汐国',recordIds:[]})
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]})
  })
  await api.compose({...request,includeEntities:true})
  expect(calls[0]!.entities.length).toBeGreaterThan(0)
  await expect(api.compose({...request,text:'失败'})).rejects.toThrow('E_RESPONSE')
  await api.compose({...request,text:'它的首都？'})
  expect(calls.at(-1)!.history).toEqual([{user:request.text,assistant:'潮汐国',kind:'answer'}])
  expect(calls.at(-1)!.entities).toEqual([])
  win.webContents.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false})
  await api.compose(request)
  expect(calls.at(-1)!.history).toBeUndefined()
  await api.disconnect()
  request.connection=await connect()
  await api.compose(request)
  expect(calls.at(-1)!.history).toBeUndefined()
  request.thread=randomUUID()
  await api.compose(request)
  expect(calls.at(-1)!.history).toBeUndefined()
  world.accept(world.preview({...cursor,action:{kind:'manuscript',text:'编年史'}}).id)
  request.rev=world.read({world:v.world,branch:v.branch}).rev
  await api.compose(request)
  expect(calls.at(-1)!.history).toBeUndefined()
  const other=world.create({template:'time-market',name:'集市二'})
  await api.compose({...request,world:other.world,rev:other.rev})
  expect(calls.at(-1)!.history).toBeUndefined()
})

it('keeps the issued client across a rejected code, validates the new identity and restores after a catalog outage',async()=>{
  profile.path=mkdtempSync(join(tmpdir(),'test-oauth-'))
  const {api}=open()
  const {privateKey,publicKey}=await generateKeyPair('RS256')
  const jwk=await exportJWK(publicKey)
  const loopback=globalThis.fetch
  const attempts:URLSearchParams[]=[]
  vi.mocked(shell.openExternal).mockImplementation(async url=>{
    const p=new URL(url).searchParams
    attempts.push(p)
    const callback=new URL(p.get('redirect_uri')!)
    if (callback.hostname!=='127.0.0.1') throw Error('Unexpected callback')
    callback.searchParams.set('state',p.get('state')!)
    if (attempts.length===1) callback.searchParams.set('client_id','issued')
    callback.searchParams.set('code','code+'+attempts.length)
    await loopback(callback)
  })
  const grants:URLSearchParams[]=[]
  let catalogCalls=0
  vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
    if (String(url)==='https://auth.openai.com/.well-known/jwks.json') return Response.json({keys:[jwk]})
    if (String(url)==='https://auth.openai.com/api/accounts/oauth/token') {
      grants.push(new URLSearchParams(String(init.body)))
      if(grants.length===1) return Response.json({error:'invalid_grant',error_description:'private text'},{status:400})
      const id_token=await new SignJWT({nonce:attempts.at(-1)!.get('nonce')}).setProtectedHeader({alg:'RS256'})
        .setIssuer('https://auth.openai.com').setAudience('issued').setExpirationTime('5m').setSubject('test-subject').sign(privateKey)
      return Response.json({id_token,expires_in:3600,access_token:'access',refresh_token:'refresh',
        scope:'openid chatgpt.tokens.use.direct'})
    }
    if (String(url)==='https://api.openai.com/v1/models') {
      if (++catalogCalls===1) return new Response('downtime',{status:503})
      return Response.json({models:[{visibility:'list',slug:'test-model'}]})
    }
    throw Error('Unexpected request')
  })
  await expect(api.connect({kind:'chatgpt'})).rejects.toEqual(Error('E_GPT_GRANT'))
  expect(await api.status()).toEqual({kind:'offline'})
  await expect(api.connect({kind:'chatgpt'})).rejects.toEqual(Error('E_GPT_MODELS'))
  expect(attempts.map(p=>p.get('client_id'))).toEqual(['dynamic_agent_client','issued'])
  expect(attempts[1]!.has('agent_name_hint')).toBe(false)
  for (const key of ['state','nonce','code_challenge']) expect(attempts[1]!.get(key)).not.toBe(attempts[0]!.get(key))
  expect(grants.map(p=>p.get('code'))).toEqual(['code+1','code+2'])
  grants.forEach((p,i)=>{
    expect(p.get('client_id')).toBe('issued')
    expect(p.get('redirect_uri')).toBe(attempts[i]!.get('redirect_uri'))
    expect(p.get('resource')).toBe('https://api.openai.com/v1')
  })
  const restored=await open().api.connect({kind:'restore'})
  expect(restored).toEqual({kind:'chatgpt',account:'test-subject',models:[{id:'test-model',name:'test-model'}],id:expect.any(String)})
  expect(attempts.length).toBe(2)
  expect(grants.length).toBe(2)
})

it('stops on workspace denial and starts a new registration only on explicit switch',async()=>{
  profile.path=mkdtempSync(join(tmpdir(),'test-workspace-'))
  const {api}=open()
  const loopback=globalThis.fetch
  const attempts:URLSearchParams[]=[]
  vi.mocked(shell.openExternal).mockImplementation(async url=>{
    const p=new URL(url).searchParams
    attempts.push(p)
    const callback=new URL(p.get('redirect_uri')!)
    if (callback.hostname!=='127.0.0.1') throw Error('Unexpected callback')
    callback.searchParams.set('state',p.get('state')!)
    if (attempts.length===2) {
      callback.searchParams.set('error','access_denied')
      callback.searchParams.set('error_code','3p_login_workspace_scope_denied')
    } else {
      callback.searchParams.set('code','fixture')
      if (p.has('agent_name_hint')) callback.searchParams.set('client_id','issued-'+attempts.length)
    }
    await loopback(callback)
  })
  const exchange=vi.fn(async()=>Response.json({error:'invalid_grant'},{status:400}))
  vi.stubGlobal('fetch',exchange)
  await expect(api.connect({kind:'chatgpt'})).rejects.toThrow('E_GPT_GRANT')
  await expect(api.connect({kind:'chatgpt'})).rejects.toThrow('E_GPT_WORKSPACE')
  expect(exchange).toHaveBeenCalledTimes(1)
  await expect(api.connect({kind:'chatgpt',newAccount:true})).rejects.toThrow('E_GPT_GRANT')
  await expect(open().api.connect({kind:'chatgpt'})).rejects.toThrow('E_GPT_GRANT')
  expect(attempts.map(p=>p.get('client_id'))).toEqual(['dynamic_agent_client','issued-1','dynamic_agent_client','issued-3'])
  expect(attempts[2]!.get('agent_name_hint')).toBe('Singularity')
  expect(new Set(attempts.map(p=>p.get('ext_agent_host_id'))).size).toBe(1)
  expect(await api.status()).toEqual({kind:'offline'})
})
