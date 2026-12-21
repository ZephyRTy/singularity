import { createHash } from 'node:crypto'
import { expect, it, afterEach, vi } from 'vitest'
import { buildPrompt, parseReply, remember, type Exchange } from './compose'
import { storedAction } from '../../application/src/input'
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

it('keeps consecutive author clarifications as evidence and excludes model prose and private bindings',()=>{
  const answer=remember([],'构思行会',{kind:'answer',text:'海神会',recordIds:[]})
  const clarify=remember(answer,'林属于行会',{kind:'clarify',question:'哪个行会？',candidates:['guild']})
  const next=remember(clarify,'钟表行会',{kind:'clarify',question:'哪位成员？',candidates:['lin']})
  const prompt=buildPrompt(view,'林',false,'auto',next)
  expect(prompt.source).toBe('林属于行会\n钟表行会\n林')
  expect(JSON.parse(prompt.input).history).toEqual(next)
  expect(prompt.input).not.toContain('candidates')
  expect(()=>parseReply(reply(link,'海神会'),view,prompt.source,true)).toThrow('E_EVIDENCE')
  expect(()=>parseReply(reply(link,'哪个行会？'),view,prompt.source,true)).toThrow('E_EVIDENCE')
  expect(parseReply(reply(link,'钟表行会'),view,prompt.source,true)).toMatchObject({kind:'author',text:prompt.source})
  const form=remember(next,'支付 7 日',{kind:'form',key:'payTime',label:'支付时间',args:{from:'private-id'}})
  const after=buildPrompt(view,'继续',false,'auto',form)
  expect(after.source).toBe('继续')
  expect(after.input).not.toContain('private-id')
  expect(JSON.parse(after.input).entities).toEqual([])
  const extract=buildPrompt(view,'单独整理',false,'extract',next)
  expect(extract.source).toBe('单独整理')
  expect(JSON.parse(extract.input)).not.toHaveProperty('history')
})

it('bounds history by whole turns and leaves room for the current source',()=>{
  let history:Exchange[]=[]
  for (let i=0;i<10;i++) history=remember(history,String(i),{kind:'answer',text:'一座岛',recordIds:[]})
  expect(history.map(t=>t.user)).toEqual(['4','5','6','7','8','9'])
  const long='文'.repeat(8192)
  const full=remember(history,long,{kind:'clarify',question:long,candidates:[]})
  expect(full).toHaveLength(1)
  const prompt=buildPrompt(view,long,false,'auto',full)
  expect(JSON.parse(prompt.input)).not.toHaveProperty('history')
  expect(prompt.source).toBe(long)
  expect(Buffer.byteLength(prompt.input)).toBeLessThanOrEqual(65536)
})

it('supports original prose outside the time-market schema without treating it as evidence',()=>{
  const request='设计一个国家'
  const answer={kind:'answer',text:'潮汐国\n首都建在会移动的盐滩上。',recordIds:[]}
  const auto=buildPrompt(view,request,false)
  expect(auto.instructions).toContain('自由创作')
  expect(JSON.parse(auto.input).entities).toEqual([])
  expect(parseReply(JSON.stringify(answer),view,request,false)).toEqual(answer)
  const prose=buildPrompt(view,request,false,'create')
  expect(prose.instructions).not.toContain('clarify')
  expect(parseReply(JSON.stringify(answer),view,request,false,'create')).toEqual(answer)
  expect(()=>parseReply(JSON.stringify(answer),view,request,false,'extract')).toThrow('E_RESPONSE')
  expect(()=>parseReply(reply(link),view,source,true,'create')).toThrow('E_RESPONSE')
  expect(()=>buildPrompt(view,request,false,'unexpected' as never)).toThrow('E_INPUT')
})

it('routes actions to editable forms with source-backed values and resolves participants locally',()=>{
  const payment='让林向行会支付 12 日'
  const data=JSON.parse(buildPrompt(view,payment,false).input)
  expect(data.entities).toEqual([])
  expect(data.forms).toContainEqual(expect.objectContaining({key:'payTime',label:'支付时间'}))
  expect(data.forms).toEqual(JSON.parse(buildPrompt({...view,nodes:[],links:[]},payment,false).input).forms)
  expect(JSON.parse(buildPrompt(view,payment,true,'extract').input).forms).toBeUndefined()
  const raw=JSON.stringify({kind:'form',key:'payTime',args:{from:'林',to:'行会',amount:12}})
  expect(parseReply(raw,view,payment,false)).toEqual({
    kind:'form',key:'payTime',label:'支付时间',args:{from:'lin',to:'guild',amount:12}
  })
  const namesakes={...view,nodes:[...view.nodes,{...view.nodes[0]!,id:'lin2'}]}
  expect(parseReply(raw,namesakes,payment,false)).toEqual({
    kind:'form',key:'payTime',label:'支付时间',args:{to:'guild',amount:12}
  })
  expect(parseReply(raw,{...view,nodes:[]},payment,false).kind).toBe('clarify')
  expect(()=>parseReply(raw,view,payment,false,'extract')).toThrow('E_RESPONSE')
  expect(()=>parseReply(raw,view,payment,false,'create')).toThrow('E_RESPONSE')
})

it('rejects fabricated form inputs, direct actions, hidden rule operators and approval fields',()=>{
  const payment='让林向行会支付 12 日'
  const request={kind:'form',key:'payTime',args:{}}
  for(const extra of [{args:{amount:2}},{args:{amount:13}},{args:{from:'别人'}},{args:{context:'林'}},
    {args:{option:1}},{branch:'canon'},{approvedBy:'author'},{key:'accept'},{key:'constructor'},{key:'death'},
    {key:'remove',args:{entity:'林'}},{kind:'act'}]) {
    expect(()=>parseReply(JSON.stringify({...request,...extra}),view,payment,true)).toThrow('E_RESPONSE')
  }
  const memory={...view,template:'last-memory'}
  expect(JSON.parse(buildPrompt(memory,'让林离世',false).input).forms.map((f:{key:string})=>f.key))
    .not.toContain('fade')
  expect(()=>parseReply(JSON.stringify({...request,key:'fade'}),memory,'让河神消散',false)).toThrow('E_RESPONSE')
})

it('rejects oversized, empty or privileged creative output',()=>{
  for (const change of [{text:' '},{text:42},{text:'文'.repeat(8193)},{recordIds:['lin']},
    {recordIds:null},{commands:[]},{approvedBy:'owner'},{kind:'manuscript'}]) {
    const raw=JSON.stringify({kind:'answer',text:'示例',recordIds:[],...change})
    expect(()=>parseReply(raw,view,'设计一个国家',true)).toThrow('E_RESPONSE')
  }
})

it('uses a complete parseable extraction example and validates its local references',()=>{
  const prompt=buildPrompt(view, '海国定都雾港',false,'extract')
  const example=prompt.instructions.split('\n').find(line=>line.startsWith('{"kind":"draft"'))!
  expect(parseReply(example,view,prompt.source,false,'extract')).toMatchObject({kind:'author',draft:JSON.parse(example)})
})

it('canonicalizes model-only wrappers without relaxing local commands or evidence',()=>{
  const flat={op:'assert',subject:'lin',predicate:'memberOf',target:'guild',basis:'inferred',evidence:'林'}
  const draft={kind:'draft',definitions:[],edits:[flat]}
  const parse=(item:object)=>parseReply(JSON.stringify({...draft,edits:[item]}),view,source,true)
  expect(parse(flat)).toEqual({kind:'author',text:source,draft:{kind:'draft',assumptions:[],edits:[
    {command:link,basis:'inferred',evidence:[{messageId:'source',quote:'林'}]}
  ]}})
  expect(parse({...flat,evidence:{quote:'林'}})).toEqual(parse(flat))
  expect(()=>storedAction({kind:'author',text:source,draft})).toThrow('E_DRAFT')
  expect(()=>parse({...flat,evidence:'虚构'})).toThrow('E_EVIDENCE')
  expect(()=>parse({...flat,evidence:{messageId:'other',quote:'林'}})).toThrow('E_EVIDENCE')
  expect(()=>parse({...flat,execute:true})).toThrow('E_DRAFT')
  expect(()=>parseReply(JSON.stringify(draft),view,source,false)).toThrow('E_SCOPE')
})

it('reports only safe draft sections and indices and never guesses scalar belief holders',()=>{
  const ok=JSON.parse(reply(link)).edits[0]
  const bad={...ok,command:{op:'assert',subject:'lin',predicate:'timeCredit',value:30}}
  const draft={kind:'draft',edits:[ok,bad]}
  for(const [data,code] of [
    [draft,'E_DRAFT_COMMAND:2'],
    [{...draft,edits:[{...ok,evidence:[]}]},'E_DRAFT_EVIDENCE:1'],
    [{...draft,edits:[{...ok,basis:'maybe'}]},'E_DRAFT_BASIS:1'],
    [{...draft,edits:[{...ok,privateName:'privateValue'}]},'E_DRAFT_EDIT:1'],
    [{...draft,edits:[ok],definitions:[{kind:'entity',key:'bad key',label:'城市'}]},'E_DRAFT_DEFINITION:1'],
    [{...draft,edits:[ok],assumptions:'privateValue'},'E_DRAFT_ASSUMPTIONS'],
    [{...draft,edits:[]},'E_DRAFT_EDITS'],
    [{...draft,edits:Array(65).fill(ok)},'E_DRAFT_LIMIT']
  ] as const){
    expect(()=>parseReply(JSON.stringify(data),view,source,true)).toThrow(expect.objectContaining({message:'E_DRAFT',code}))
  }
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

it.each([
  [400,{error:'invalid_grant'},'E_GPT_EXPIRED'],
  [400,{error:{code:'invalid_request'}},'E_GPT_REQUEST'],
  [401,{error:'invalid_client'},'E_GPT_CLIENT'],
  [403,{error:'access_denied'},'E_PLAN'],
  [403,{error:'access_denied',error_code:'3p_login_workspace_scope_denied'},'E_GPT_WORKSPACE'],
  [400,{error:{code:'3p_login_workspace_scope_denied'}},'E_GPT_WORKSPACE'],
  [503,{},'E_GPT_UNAVAILABLE']
] as const)('handles ChatGPT refresh failures without surfacing raw data (%i / %s)',async(status,error,expected)=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({...error,description:'sensitive'},{status})))
  await expect(renew(session,new AbortController().signal)).rejects.toEqual(Error(expected))
})

it('distinguishes token and model network failures without leaking the underlying error',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('sensitive')))
  const signal=new AbortController().signal
  await expect(renew(session,signal)).rejects.toEqual(Error('E_GPT_TOKEN_NETWORK'))
  await expect(catalog(session,signal)).rejects.toEqual(Error('E_GPT_MODELS_NETWORK'))
})
