import { createHash } from 'node:crypto'
import { expect, it, afterEach, vi } from 'vitest'
import { buildPrompt, parseReply } from './compose'
import { endpoint, finalText, readBody, responses } from './responses'
import { authorize, catalog, renew, type Session } from './chatgpt'
import type { WorldView } from '../../contracts/src'

const view={
  world:'secret',branch:'canon',rev:'rev',heads:{canon:'rev'},template:'time-market',tick:0,
  name:'secret name',nodes:[
    {id:'lin',name:'林',type:'person',values:{timeCredit:34567}},
    {id:'guild',name:'行会',type:'guild',values:{}}
  ],links:[],beliefs:[],events:[],history:[]
} as WorldView
const source='林属于行会'
const link={op:'assert',subject:'lin',predicate:'memberOf',holder:null,target:'guild'}
const reply=(command:object,quote='林')=>JSON.stringify({kind:'draft',assumptions:[],
  edits:[{command,basis:'stated',evidence:[{messageId:'source',quote}]}]})
const result={status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:reply(link)}]}]}
const session:Session={account:'test',client:'test',access:'a',refresh:'r',subject:'sub',expires:0}

afterEach(()=>vi.unstubAllGlobals())

it('sends only the source, allowed schema and explicitly requested names',()=>{
  expect(JSON.parse(buildPrompt(view,source,false).input).entities).toEqual([])
  const prompt=buildPrompt(view,source,true)
  expect(JSON.parse(prompt.input).entities[0]).toEqual({id:'lin',name:'林',type:'person'})
  expect(prompt.input).not.toMatch(/secret|34567/)
  expect(()=>buildPrompt(view,'A'.repeat(8193),true)).toThrow('E_INPUT')
})

it('rejects hidden IDs, invented evidence, extra instructions and unexpected replies',()=>{
  expect(parseReply(reply(link),view,source,true)).toMatchObject({kind:'author',text:source})
  expect(()=>parseReply(reply(link),view,source,false)).toThrow('E_SCOPE')
  expect(()=>parseReply(reply(link,'赵'),view,source,true)).toThrow('E_EVIDENCE')
  expect(()=>parseReply(reply({...link,execute:true}),view,source,true)).toThrow('E_DRAFT')
  expect(()=>parseReply('{"kind":"act"}',view,source,true)).toThrow('E_RESPONSE')
  expect(()=>parseReply('{"kind":"clarify","question":"谁","candidates":["lin"]}',view,source,false)).toThrow('E_RESPONSE')
})

it('asks the author to identify a namesake even if the model guessed an ID',()=>{
  const two={...view,nodes:[...view.nodes,{...view.nodes[0]!,id:'lin2'}]}
  expect(parseReply(reply(link),two,source,true)).toMatchObject({kind:'clarify',candidates:['lin','lin2']})
  expect(parseReply(reply(link),two,source+'（lin2）',true).kind).toBe('clarify')
  expect(parseReply(reply(link),two,source+'（lin）',true).kind).toBe('author')
})

it('requires complete Responses output and rejects incomplete streams, tools and refusals',()=>{
  const frame=(type:string,response?:unknown)=>'data: '+JSON.stringify({type,response})+'\r\n\r\n'
  const start=frame('response.output_text.delta')
  expect(finalText(start+frame('response.completed',result),true)).toBe(reply(link))
  expect(()=>finalText(start,true)).toThrow('E_RESPONSE')
  expect(()=>finalText(frame('response.incomplete'),true)).toThrow('E_RESPONSE')
  for (const type of ['function_call','refusal']) {
    expect(()=>finalText(JSON.stringify({...result,output:[{type}]}),false)).toThrow('E_RESPONSE')
  }
})

it('prevents insecure remote endpoints and discards oversized responses and provider errors',async()=>{
  for(const base of ['http://server.net','file:///tmp','https://u:p@example.com','https://example.com/?key=secret']) {
    expect(()=>endpoint(base)).toThrow('E_ENDPOINT')
  }
  expect(endpoint('http://127.0.0.1:8080/v1/')).toBe('http://127.0.0.1:8080/v1')
  await expect(readBody(new Response('123'),2)).rejects.toThrow('E_RESPONSE')
  await expect(readBody(new Response('secret',{status:429}))).rejects.toThrow('E_QUOTA')
  const fetch=vi.fn().mockResolvedValue(new Response('secret',{status:401}))
  vi.stubGlobal('fetch',fetch)
  await expect(responses('https://example.com/v1','key','model',buildPrompt(view,source,false),false,new AbortController().signal)).rejects.toThrow('E_AUTH')
  expect(fetch).toHaveBeenCalledExactlyOnceWith('https://example.com/v1/responses',expect.objectContaining({redirect:'error'}))
})

it('checks OAuth loopback state and PKCE without contacting an identity provider',async()=>{
  let challenge=''
  const auth=await authorize('urn:uuid:test',undefined,async url=>{
    const p=new URL(url).searchParams
    challenge=p.get('code_challenge')!
    const callback=p.get('redirect_uri')+'?client_id=issued&code=fake&state='
    const invalid=await fetch(callback+'invalid')
    if (invalid.status!==400) throw Error('accepted invalid state')
    await fetch(callback+p.get('state'))
  },AbortSignal.timeout(3000))
  expect(auth.client).toBe('issued')
  expect(createHash('sha256').update(auth.verifier).digest('base64url')).toBe(challenge)
})

it('filters the ChatGPT catalog and refuses refresh without inference rights',async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(Response.json({models:[{slug:'a',visibility:'list'},{slug:'b',visibility:'hide'}]}))
    .mockResolvedValueOnce(Response.json({access_token:'b',expires_in:3600,scope:'openid'}))
  vi.stubGlobal('fetch',fetch)
  const signal=new AbortController().signal
  expect(await catalog(session,signal)).toEqual([{id:'a',name:'a'}])
  await expect(renew(session,signal)).rejects.toThrow('E_PLAN')
})
