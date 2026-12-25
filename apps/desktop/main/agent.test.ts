import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { shell, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { vi, it, expect, afterEach } from 'vitest'
import { Worlds } from '../../../packages/application/src/worlds'
import { CreationStore } from '../../../packages/storage/src/creation'
import { Journal } from '../../../packages/storage/src/journal'
import { Store } from '../../../packages/storage/src/database'
import * as agy from '../../../packages/agent/src/agy'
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
function open(dir?:string) {
  const world=new Worlds(new Store(dir?join(dir,'world.db'):':memory:'))
  stores.push(world.store)
  const win=Object.assign(new EventEmitter(),{webContents:new EventEmitter()})
  const journal=new Journal(':memory:','test')
  const creationStore=new CreationStore(dir?join(dir,'creation.db'):':memory:')
  stores.push(journal,creationStore)
  return {api:createAgent(win as unknown as BrowserWindow,world,journal,creationStore),world,win,creationStore}
}
const stores:(Store|Journal|CreationStore)[]=[]
afterEach(()=>{
  for(const s of stores.splice(0)) s.close()
  if (profile.path) rmSync(profile.path,{recursive:true,force:true})
  profile.path=''
  profile.available=true
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('keeps secrets out of renderer metadata, supports manual restore and clears the binding on disconnect',async()=>{
  profile.path=mkdtempSync(join(tmpdir(),'test-agent-'))
  const {api}=open()
  profile.available=false
  await expect(api.connect(options)).rejects.toThrow('E_VAULT')
  expect(await api.connectionLogs()).toMatchObject([{operation:'连接',provider:'api',result:'E_VAULT'}])
  expect(JSON.stringify(await api.connectionLogs())).not.toContain(options.key)
  await api.clearConnectionLogs()
  expect(await api.connectionLogs()).toEqual([])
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
  expect(await api.history({world:v.world,branch:v.branch,errorsOnly:true})).toMatchObject([
    {error:'E_CANCELLED',stage:'request'},{error:'E_STALE',stage:'validate'}
  ])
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
  expect(calls[0]!.entities).toEqual([])
  await expect(api.compose({...request,text:'失败'})).rejects.toThrow('E_RESPONSE')
  await api.compose({...request,text:'它的首都？'})
  expect(calls.at(-1)!.history).toEqual([{user:request.text,assistant:'潮汐国',kind:'answer'}])
  expect(calls.at(-1)!.entities).toEqual([])
  const scope={world:v.world,branch:v.branch}
  const rows=await api.history({...scope,errorsOnly:false})
  expect(rows).toMatchObject([{stage:'done',answer:'潮汐国',context:1},{stage:'parse',error:'E_RESPONSE'},{context:0}])
  expect(rows[1]).not.toHaveProperty('raw')
  expect(await api.detail({...scope,requestId:rows[1]!.requestId})).toMatchObject({raw:'{}'})
  await api.compose({...request,effort:'high'})
  expect(calls.at(-1)!.history).toBeUndefined()
  await api.clearHistory(scope)
  expect(await api.history({...scope,errorsOnly:false})).toEqual([])
  await api.compose({...request,effort:'high'})
  expect(calls.at(-1)!.history).toBeUndefined()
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
  const next=open().api
  expect(await next.startup()).toEqual({kind:'offline'})
  const restored=await next.connect({kind:'restore'})
  expect(restored).toEqual({kind:'chatgpt',account:'test-subject',autoRestore:false,models:[{id:'test-model',name:'test-model'}],id:expect.any(String)})
  await next.autoRestore(true)
  const restarted=open().api
  expect(await restarted.startup()).toMatchObject({kind:'chatgpt',autoRestore:true,account:'test-subject'})
  expect(catalogCalls).toBe(3)
  await restarted.autoRestore(false)
  expect(await open().api.startup()).toEqual({kind:'offline'})
  expect(catalogCalls).toBe(3)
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

it('restores an encrypted API binding at launch without requests, and forgets temporary keys',async()=>{
  profile.path=mkdtempSync(join(tmpdir(),'test-launch-'))
  const network=vi.fn()
  vi.stubGlobal('fetch',network)
  const first=open().api
  expect(await first.startup()).toEqual({kind:'offline'})
  await first.connect({...options,remember:false})
  const second=open().api
  expect(await second.startup()).toEqual({kind:'offline'})
  const info=await second.connect(options)
  const third=open().api
  const restored=await third.startup()
  expect(restored).toEqual({...info,id:expect.any(String)})
  if(info.kind==='offline'||restored.kind==='offline')throw Error('missing connection')
  expect(restored.id).not.toEqual(info.id)
  expect(restored).not.toHaveProperty('key')
  expect(network).not.toHaveBeenCalled()
  await third.disconnect()
  expect(await open().api.startup()).toEqual({kind:'offline'})
})

it.each(['headless','acp'] as const)('re-probes a remembered agy %s account once per process without delegating',async transport=>{
  profile.path=mkdtempSync(join(tmpdir(),'test-cli-'))
  const cli={path:'/fixture/agy',version:'1.5.32',identity:'private-fingerprint'}
  const probe=vi.spyOn(agy,'probe').mockResolvedValue(cli)
  const delegate=vi.spyOn(agy,'delegate').mockRejectedValue(Error('unexpected call'))
  const connect={kind:'agy',personalPlanConfirmed:true,transport,remember:true} as const
  const initial=open().api
  await expect(initial.connect({...connect,personalPlanConfirmed:false})).rejects.toThrow('E_PLAN')
  expect(probe).not.toHaveBeenCalled()
  const info=await initial.connect(connect)
  expect(info).toMatchObject({kind:'agy',transport,remembered:true})
  expect(info).not.toHaveProperty('identity')
  const stored=readFileSync(join(profile.path,'connections.bin'))
  expect(stored.includes(cli.identity)).toBe(false)
  probe.mockResolvedValue({...cli,path:'/updated/agy',version:'1.5.33'})
  const next=open().api
  const [a,b]=await Promise.all([next.startup(),next.startup()])
  expect(a).toMatchObject({kind:'agy',transport,path:'/updated/agy',version:'1.5.33'})
  expect(a).toEqual(b)
  expect(await next.startup()).toEqual(a)
  expect(probe).toHaveBeenCalledTimes(2)
  expect(probe).toHaveBeenLastCalledWith(expect.any(AbortSignal),transport)
  expect(delegate).not.toHaveBeenCalled()
  await next.disconnect()
  expect(await open().api.startup()).toEqual({kind:'offline'})
  expect(probe).toHaveBeenCalledTimes(2)
})

it('keeps an unavailable agy binding for retry, rejects account changes and never overwrites a saved key',async()=>{
  profile.path=mkdtempSync(join(tmpdir(),'test-cli-'))
  const cli={path:'/fixture/agy',version:'1.5.32',identity:'first'}
  const probe=vi.spyOn(agy,'probe').mockResolvedValue(cli)
  const choice={kind:'agy',personalPlanConfirmed:true,remember:true} as const
  await open().api.connect(choice)
  probe.mockRejectedValueOnce(Error('E_AGY_LOGIN'))
  const retry=open().api
  await expect(retry.startup()).rejects.toThrow('E_AGY_LOGIN')
  expect(await retry.status()).toEqual({kind:'offline'})
  probe.mockResolvedValueOnce({...cli,identity:'second'})
  await expect(retry.connect({kind:'restore'})).rejects.toThrow('E_AGY_CHANGED')
  expect(await retry.connect({kind:'restore'})).toMatchObject({kind:'agy',remembered:true})
  await retry.disconnect()
  await retry.connect(options)
  const temporary=open().api
  await expect(temporary.connect(choice)).rejects.toThrow('E_SAVED')
  await temporary.connect({...choice,remember:false})
  await temporary.disconnect()
  expect(await open().api.startup()).toMatchObject({kind:'api',remembered:true})
})

const prose='刻轮公国。赛琳加入钟表行会。'
const creation={
  kind:'creation',text:prose,groups:[
    {group:'核心',definitions:[{kind:'entity',key:'country',label:'国家'}],
      edits:[{command:{op:'create',ref:'@c',type:'country',name:'刻轮公国'},basis:'stated',
        evidence:[{messageId:'manuscript',quote:'刻轮公国'}]}]},
    {group:'人物与组织',definitions:[{kind:'string',key:'unused',label:'无关',subject:'country'}],
      edits:[{op:'create',type:'person',name:'赛琳',ref:'@s'},
        {op:'create',type:'guild',name:'钟表行会',ref:'@g'},
        {op:'assert',subject:'@s',predicate:'memberOf',target:'@g',holder:null}
      ].map(command=>({command,basis:'stated',evidence:[{messageId:'manuscript',quote:'赛琳加入钟表行会。'}]}))}
  ]
}
function mockResponses(replies:object[]){
  const inputs:Record<string,any>[]=[]
  vi.stubGlobal('fetch',async(_:string,init:RequestInit)=>{
    inputs.push(JSON.parse(JSON.parse(String(init.body)).input[0].content[0].text))
    const text=JSON.stringify(replies.shift())
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]})
  })
  return inputs
}
async function authoring(){
  const {api,world,creationStore}=open()
  const v=world.create({template:'time-market',name:'时间集市'})
  const connection=await api.connect({...options,remember:false})
  if(connection.kind!=='api')throw Error('missing connection')
  const point={world:v.world,branch:v.branch,rev:v.rev,at:v.tick}
  const request={...point,connection:connection.id,model:connection.model,thread:randomUUID(),
    text:'创建一个国家',includeEntities:false,intent:'auto' as const}
  return {api,world,point,request,v,creationStore}
}

it('keeps paid prose without resending if the material library cannot write',async()=>{
  const {api,point,request,creationStore}=await authoring()
  const calls=mockResponses([creation])
  vi.spyOn(creationStore,'save').mockImplementationOnce(()=>{throw Error('SQLITE_FULL')})
  const result=await api.compose({...request,reviewTarget:'trial'})
  expect(result).toMatchObject({kind:'answer',text:prose,warning:expect.stringContaining('未能保存')})
  expect(result.review).toBeUndefined()
  expect(await api.materials(point)).toEqual([])
  expect(calls).toHaveLength(1)
})

it('reuses one immutable manuscript offline, prunes unused definitions and guards edits before trial preview',async()=>{
  const {api,world,point,request,v}=await authoring()
  const calls=mockResponses([creation])
  const reply=await api.compose(request)
  if(reply.kind!=='answer'||!reply.sourceRef)throw Error('missing source')
  const query={...point,sourceRef:reply.sourceRef}
  await api.disconnect()
  const result=await api.inspectSource(query)
  expect(result.selected).toEqual([0])
  expect(result.groups).toHaveLength(2)
  const only=await api.selectSource({...query,selected:[0]})
  expect(only.text).toBe('【模型创作】\n刻轮公国')
  expect(only.draft.definitions?.map(d=>d.key)).toEqual(['country'])
  await expect(api.selectSource({...query,selected:[1,3]})).rejects.toThrow('E_DEPENDENCY')
  const {draftId,...action}=await api.selectSource({...query,selected:[1,2,3]})
  expect(action.draft.definitions).toBeUndefined()
  const {collisions}=await import('../../../packages/application/src/creation/resolve')
  const key=collisions(v,action.draft).get('@g')!.key
  const change={world:v.world,rev:v.rev,branch:'trial' as const,action}
  await expect(api.previewDraft({draftId:draftId!,change,choices:{}})).rejects.toThrow('E_IDENTITY')
  await expect(api.previewDraft({draftId:draftId!,change,choices:{[key]:'lin'}})).rejects.toThrow('E_IDENTITY')
  const separate=await api.previewDraft({draftId:draftId!,change,choices:{[key]:'new'}})
  expect(separate.proposal.next.nodes.filter(n=>n.type==='guild')).toHaveLength(2)
  world.reject(separate.proposal.id)
  const {proposal}=await api.previewDraft({draftId:draftId!,change,choices:{[key]:'guild'}})
  expect(world.read({world:v.world,branch:'canon'})).toEqual(v)
  const next=world.accept(proposal.id)
  expect(next.nodes.filter(n=>n.type==='guild')).toEqual(v.nodes.filter(n=>n.type==='guild'))
  expect(next.nodes.find(n=>n.id==='guild')?.values.timeCredit).toBe(10)
  expect(next.links.map(l=>l.to)).toEqual(['guild','guild'])
  expect(next.beliefs).toEqual(v.beliefs)
  expect(next.heads.canon).toBe(v.rev)
  expect(calls).toHaveLength(1)
  await expect(api.inspectSource({...query,branch:'trial',rev:next.rev})).rejects.toThrow('E_SOURCE')
  await expect(api.previewDraft({draftId:draftId!,change,choices:{[key]:'guild'}})).rejects.toThrow('E_STALE')
})

it('retains invalid creation prose, binds edited versions and extracts once without duplicating history',async()=>{
  const {api,request,point}=await authoring()
  const edited='潮汐国，赛琳。'
  const calls=mockResponses([{...creation,text:'原稿'}, {kind:'draft',edits:[
    {op:'create',type:'person',name:'赛琳',ref:'@person',basis:'stated',evidence:'赛琳'}]}])
  const reply=await api.compose(request)
  if(reply.kind!=='answer'||!reply.sourceRef)throw Error('missing source')
  expect(reply.warning).toBeTruthy()
  const query={...point,sourceRef:reply.sourceRef}
  const ref=await api.editSource({...query,text:edited})
  expect(ref.version).toBe(2)
  await expect(api.inspectSource({...query,sourceRef:{...ref,version:1}})).rejects.toThrow('E_SOURCE')
  const extract={...request,text:'拆解实体',intent:'extract' as const,sourceRef:ref}
  await api.compose(extract)
  expect(calls[1]).toMatchObject({instruction:'拆解实体',source:edited,entities:[]})
  expect(calls[1]).not.toHaveProperty('history')
  expect(JSON.stringify(calls[1]).split(edited)).toHaveLength(2)
  expect((await api.inspectSource(query)).groups).toHaveLength(0)
  expect((await api.selectSource({...query,sourceRef:ref,selected:[0]})).text).toBe('【混合来源】\n赛琳')
  await expect(api.compose(extract)).rejects.toThrow('E_SOURCE')
  expect(calls).toHaveLength(2)
  expect((await api.history({world:point.world,branch:point.branch,errorsOnly:false}))[0]?.text).not.toContain(edited)
})

it('uses the transmitted directory for ID checks and removes history when its authorization narrows',async()=>{
  const {api,request}=await authoring()
  const calls=mockResponses([{kind:'answer',text:'钟表行会',recordIds:[]},{kind:'answer',text:'继续',recordIds:[]},
    {kind:'draft',edits:[{op:'assert',subject:'lin',predicate:'memberOf',target:'guild',holder:null,basis:'stated',evidence:'林'}]}])
  await api.compose({...request,includeEntities:true,text:'介绍钟表行会'})
  expect(calls[0]!.entities).toEqual([{id:'guild',name:'钟表行会',type:'guild'}])
  await api.compose({...request,text:'继续'})
  expect(calls[1]!.history).toBeUndefined()
  await expect(api.compose({...request,includeEntities:true,text:'林'})).rejects.toThrow('E_SCOPE')
  expect(calls[2]!.entities).toEqual([{id:'lin',name:'林',type:'person'}])
})

it.each(['acp','headless'] as const)('applies the same candidate scope to a single %s delegation',async transport=>{
  const {api,world}=open()
  const {world:key,rev,branch,tick}=world.create({template:'time-market',name:'时间集市'})
  vi.spyOn(agy,'probe').mockResolvedValue({path:'/fixture/agy',version:'1.5.32',identity:'test'})
  const delegate=vi.spyOn(agy,'delegate').mockResolvedValue(JSON.stringify(creation))
  const connection=await api.connect({kind:'agy',personalPlanConfirmed:true,transport})
  if(connection.kind!=='agy')throw Error('missing connection')
  const point={world:key,rev,branch,at:tick}
  const result=await api.compose({...point,thread:randomUUID(),connection:connection.id,model:'',text:'完整设计国家及人物',
    includeEntities:false,intent:'auto'})
  if(result.kind!=='answer'||!result.sourceRef)throw Error('missing source')
  const query={...point,sourceRef:result.sourceRef}
  expect((await api.inspectSource(query)).selected).toEqual([0])
  expect((await api.selectSource({...query,selected:[1]})).draft.edits).toHaveLength(1)
  expect(JSON.parse(delegate.mock.calls[0]![2].input).entities).toEqual([])
  expect(delegate).toHaveBeenCalledTimes(1)
})

it('only sends chosen paragraphs and caches the supplemental result separately from the original groups',async()=>{
  const {api,request,point}=await authoring()
  const text=prose+'\n钟塔位于海岸。'
  const calls=mockResponses([{...creation,text},{kind:'draft',definitions:[{kind:'entity',key:'tower',label:'建筑'}],
    edits:[{op:'create',ref:'@tower',name:'钟塔',type:'tower',basis:'stated',evidence:'钟塔'}]}])
  const reply=await api.compose(request)
  if(reply.kind!=='answer'||!reply.sourceRef)throw Error('missing source')
  const query={...point,sourceRef:reply.sourceRef}
  const instruction='拆解实体'
  const fragment={...query,paragraphs:[1],instruction}
  const ref=await api.excerptSource(fragment)
  await api.compose({...request,text:instruction,sourceRef:ref,intent:'extract'})
  expect(calls[1]!.source).toEqual('钟塔位于海岸。')
  expect(JSON.stringify(calls[1])).not.toContain('赛琳')
  expect(await api.excerptSource(fragment)).toEqual(ref)
  expect((await api.inspectSource({...point,sourceRef:ref})).groups[0]?.items[0]?.label).toContain('钟塔')
  expect((await api.inspectSource(query)).groups).toHaveLength(2)
  expect(calls).toHaveLength(2)
})

function reviewKey(card:import('@singularity/contracts').ReviewCard){
  return {draftId:card.draftId,version:card.version}
}
function displayKey(card:import('@singularity/contracts').ReviewCard){
  return {...reviewKey(card),target:card.target,proposalId:card.proposal!.id}
}
function approve(card:import('@singularity/contracts').ReviewCard){
  return {...displayKey(card),via:'button' as const,text:'',confirmed:card.required.map(r=>r.id)}
}
const relationship={
  kind:'amend',text:'钟表行会在刻轮公国经商。',changes:[{op:'add',group:{
    group:'贸易',definitions:[{kind:'relation',key:'tradesIn',label:'经商',subject:'guild',target:'country',many:true}],
    edits:[{op:'create',ref:'@org',type:'guild',name:'钟表行会'},
      {op:'assert',subject:'@org',predicate:'tradesIn',target:'@c',holder:null}].map((command,i)=>({
        command,basis:i?'inferred':'stated',evidence:[{messageId:'manuscript',quote:'钟表行会在刻轮公国经商。'}]
      })),assumptions:[{text:'推断经商关系',editIndexes:[1]}]
  }}]
}

it('automatically previews, amends by stable ID, resolves a local identity and commits only the displayed version once',async()=>{
  const {api,request,point,world,v}=await authoring()
  const calls=mockResponses([creation,relationship])
  const validate=vi.spyOn(world,'validateDraft')
  const first=(await api.compose({...request,reviewTarget:'trial'})).review!
  expect(first.version).toBe(1)
  expect(first.action?.draft.edits).toHaveLength(1)
  expect(validate).not.toHaveBeenCalled()
  expect(world.recover(point.world)).toBeNull()
  expect(()=>world.accept(first.proposal!.id)).toThrow('E_CONFIRM')
  expect(()=>world.reject(first.proposal!.id)).toThrow('E_CONFIRM')
  await expect(api.approveReview(approve(first))).rejects.toThrow('E_CONFIRM')
  await api.displayed(displayKey(first))
  const next=(await api.compose({...request,text:'加上行会的经商关系',amend:reviewKey(first)})).review!
  expect(next.version).toBe(2)
  expect(next.draftId).toBe(first.draftId)
  expect(next.items[0]!.id).toBe(first.items[0]!.id)
  expect(next.proposal).toBeUndefined()
  expect(next.questions).toHaveLength(1)
  expect(calls[1]!.pending.items).toHaveLength(1)
  expect(JSON.stringify(calls[1])).not.toContain('赛琳')
  expect(JSON.stringify(calls[1])).not.toContain(first.draftId)
  await expect(api.approveReview(approve(first))).rejects.toThrow('E_STALE')
  const current=(await api.updateReview({...reviewKey(next),op:'identify',key:next.questions[0]!.key,choice:'guild'}))!
  expect(current.action!.draft.assumptions).toEqual(['推断经商关系'])
  expect(current.required).toHaveLength(2)
  expect(current.proposal!.next.links.filter(l=>l.key==='tradesIn')).toHaveLength(1)
  expect(current.proposal!.next.nodes.filter(n=>n.type==='guild')).toHaveLength(1)
  await api.displayed(displayKey(current))
  const ok=approve(current)
  await expect(api.approveReview({...ok,confirmed:ok.confirmed.slice(1)})).rejects.toThrow('E_CONFIRM')
  for(const text of ['好','不同意','确认，但改一下','「'+current.phrase+'」','确认把这份提案落墨到正史']){
    await expect(api.approveReview({...ok,via:'text',text})).rejects.toThrow('E_CONFIRM')
  }
  expect(world.read({world:point.world,branch:'canon'})).toEqual(v)
  const written=await api.approveReview({...ok,via:'text',text:current.phrase})
  expect(written.history).toHaveLength(2)
  expect(written.heads.canon).toBe(v.rev)
  expect((await api.approveReview(ok)).rev).toBe(written.rev)
  expect(world.read({world:v.world,branch:'trial'}).history).toHaveLength(2)
  expect(calls).toHaveLength(2)
})

it.each(['acp','headless'] as const)('limits the %s amendment to authorized commands without resending the manuscript',async transport=>{
  const {api,world}=open()
  const {world:key,rev,branch}=world.create({template:'time-market',name:'时间集市'})
  vi.spyOn(agy,'probe').mockResolvedValue({path:'/fixture/agy',version:'1.5.32',identity:'test'})
  const delegate=vi.spyOn(agy,'delegate').mockResolvedValueOnce(JSON.stringify(creation))
    .mockResolvedValueOnce(JSON.stringify(relationship))
  const connection=await api.connect({kind:'agy',personalPlanConfirmed:true,transport})
  if(connection.kind!=='agy')throw Error('missing connection')
  const request={world:key,rev,branch,thread:randomUUID(),connection:connection.id,model:'',includeEntities:false,intent:'auto' as const}
  const first=(await api.compose({...request,text:'创建一个国家',reviewTarget:'trial'})).review!
  const next=(await api.compose({...request,text:'加上行会的经商关系',amend:reviewKey(first)})).review!
  expect(next.draftId).toBe(first.draftId)
  expect(next.questions).toHaveLength(1)
  const input=delegate.mock.calls[1]![2].input
  expect(JSON.parse(input).pending.items).toEqual([{item:'i0',command:creation.groups[0]!.edits[0]!.command}])
  expect(input).not.toMatch(/赛琳|turnId|history|evidence/)
  expect(delegate).toHaveBeenCalledTimes(2)
})

it('checks the historical target before sending and requires a separate date approval',async()=>{
  const {api,request}=await authoring()
  const calls=mockResponses([creation])
  await expect(api.compose({...request,at:-1,reviewTarget:'trial'})).rejects.toThrow('E_STALE')
  expect(calls).toHaveLength(0)
  const card=(await api.compose({...request,at:-1,reviewTarget:'canon'})).review!
  expect(card.required.map(r=>r.id)).toEqual(['date'])
  await api.displayed(displayKey(card))
  await expect(api.approveReview({...approve(card),confirmed:[]})).rejects.toThrow('E_CONFIRM')
  const written=await api.approveReview(approve(card))
  expect(written.history.at(-1)?.action).toMatchObject({kind:'date',tick:-1})
  expect(written.tick).toBe(0)
})

it('leaves manual review intact, then rotates approvals on target change and reload',async()=>{
  const {api,world,win}=open()
  const v=world.create({template:'time-market',name:'集市'})
  const point={world:v.world,branch:v.branch,rev:v.rev,at:0}
  const cx=await api.connect({...options,remember:false})
  if(cx.kind!=='api')throw Error('missing API')
  mockResponses([creation])
  const change={world:v.world,branch:v.branch,rev:v.rev,action:{kind:'manuscript' as const,text:'手工草稿'}}
  const manual=world.preview(change)
  const paused=(await api.compose({...point,thread:randomUUID(),model:options.model,connection:cx.id,text:'创建一个国家',
    intent:'auto',includeEntities:false,reviewTarget:'trial'})).review!
  expect(paused.issue).toBe('E_REVIEW_BUSY')
  expect(world.recover(v.world)).toEqual(change)
  world.reject(manual.id)
  const trial=(await api.updateReview({...reviewKey(paused),op:'resume'}))!
  await api.displayed(displayKey(trial))
  expect(()=>world.preview(change)).toThrow('E_REVIEW_BUSY')
  const canon=(await api.updateReview({...reviewKey(trial),op:'target',target:'canon'}))!
  await expect(api.approveReview(approve(trial))).rejects.toThrow('E_STALE')
  await api.displayed(displayKey(canon))
  win.webContents.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false})
  const recovery=(await api.currentReview(point))!
  expect(recovery.prose).toBe(prose)
  expect(recovery.proposal).toBeUndefined()
  const newCard=(await api.updateReview({...reviewKey(recovery),op:'resume'}))!
  await expect(api.approveReview(approve(canon))).rejects.toThrow('E_STALE')
  await expect(api.approveReview(approve(newCard))).rejects.toThrow('E_CONFIRM')
  await api.displayed(displayKey(newCard))
  world.store.db.exec("CREATE TRIGGER fail BEFORE INSERT ON revision BEGIN SELECT raise(ABORT,'rollback'); END;")
  await expect(api.approveReview(approve(newCard))).rejects.toThrow('rollback')
  expect(world.read({world:v.world,branch:'canon'})).toEqual(v)
  await expect(api.approveReview(approve(newCard))).rejects.toThrow('E_STALE')
  expect((await api.currentReview(point))?.issue).toBe('E_PAUSED')
})

it('rejects an unoffered item or invalid amendment atomically and retains good prose for recovery',async()=>{
  const {api,request,point}=await authoring()
  const calls=mockResponses([creation,
    {kind:'amend',text:'保留这段文字',changes:[{op:'drop',item:'i0'},{op:'drop',item:'i77'}]},
    {kind:'amend',text:'新国名叫星环国。',changes:[{op:'replace',item:'i0',edit:{
      command:{op:'create',type:'country',ref:'@c',name:'星环国'},basis:'stated',
      evidence:[{messageId:'source',quote:'星环国'}]}}]}])
  const first=(await api.compose({...request,reviewTarget:'trial'})).review!
  const bad=await api.compose({...request,text:'删除不存在的内容',amend:reviewKey(first)})
  expect(bad).toMatchObject({kind:'answer',text:'保留这段文字',warning:expect.any(String)})
  expect(bad.review).toBeUndefined()
  const paused=(await api.currentReview(point))!
  expect(paused.items).toEqual(first.items)
  expect(paused.proposal).toBeUndefined()
  const changed=(await api.compose({...request,text:'改名星环国',amend:reviewKey(paused)})).review!
  expect(changed.items[0]!.id).toBe(first.items[0]!.id)
  expect(changed.action!.text).toContain('【作者补充】星环国')
  expect(changed.changes[0]).toContain('刻轮公国')
  expect(calls).toHaveLength(3)
})

it('ignores a cancelled amendment even when the provider returns a usable late answer',async()=>{
  const {api,request,point,world}=await authoring()
  mockResponses([creation])
  const first=(await api.compose({...request,reviewTarget:'trial'})).review!
  await api.displayed(displayKey(first))
  let resolve!:(response:Response)=>void
  const delayed=new Promise<Response>(done=>{resolve=done})
  vi.stubGlobal('fetch',()=>delayed)
  const running=api.compose({...request,amend:reviewKey(first),text:'加上经商关系'})
  expect(()=>world.accept(first.proposal!.id)).toThrow('E_STALE')
  await api.cancel()
  resolve(Response.json({status:'completed',output:[
    {type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(relationship)}]}
  ]}))
  await expect(running).rejects.toThrow('E_CANCELLED')
  const card=(await api.currentReview(point))!
  expect(card.issue).toBe('E_PAUSED')
  expect(card.items).toEqual(first.items)
  expect(card.version).toBeGreaterThan(first.version)
  await expect(api.updateReview({...reviewKey(first),op:'resume'})).rejects.toThrow('E_STALE')
  await api.updateReview({...reviewKey(card),op:'discard'})
  expect(await api.currentReview(point)).toBeNull()
})

it('requires a distinct overwrite confirmation, and omits ungranted existing IDs from further turns',async()=>{
  const {api,request,point}=await authoring()
  const text='林有 32 日寿命。'
  const calls=mockResponses([{kind:'draft',assumptions:[],edits:[{
    command:{op:'assert',subject:'lin',predicate:'timeCredit',value:32,holder:null},
    basis:'stated',evidence:[{messageId:'source',quote:text}]
  }]},{kind:'amend',text:'删除旧条目',changes:[{op:'drop',item:'i0'}]}])
  const first=(await api.compose({...request,text,includeEntities:true,reviewTarget:'canon'})).review!
  expect(first.required[0]?.label).toContain('覆盖原值 40')
  await api.displayed(displayKey(first))
  await expect(api.approveReview({...approve(first),confirmed:[]})).rejects.toThrow('E_CONFIRM')
  const bad=await api.compose({...request,text:'删除第一项',amend:reviewKey(first)})
  expect(bad).toMatchObject({warning:expect.any(String)})
  expect(calls[1]!.pending.items).toEqual([])
  expect(calls[1]!.history).toBeUndefined()
  const stored=(await api.currentReview(point))!
  const next=(await api.updateReview({...reviewKey(stored),op:'resume'}))!
  await api.displayed(displayKey(next))
  const accepted=await api.approveReview(approve(next))
  expect(accepted.nodes.find(n=>n.id==='lin')?.values.timeCredit).toBe(32)
})

it('invalidates old selections and handles a dropped item without carrying confirmation indices forward',async()=>{
  const {api,request}=await authoring()
  mockResponses([creation,{kind:'amend',text:'删去公国，只保留赛琳。',changes:[{op:'drop',item:'i0'}]}])
  const first=(await api.compose({...request,reviewTarget:'trial'})).review!
  const person=first.items[1]!
  const next=(await api.updateReview({...reviewKey(first),op:'select',items:[first.items[0]!.id,person.id]}))!
  expect(next.version).toBe(first.version+1)
  expect(next.proposal!.id).not.toBe(first.proposal!.id)
  await expect(api.displayed(displayKey(first))).rejects.toThrow('E_STALE')
  const last=(await api.compose({...request,text:'删去公国',amend:reviewKey(next)})).review!
  expect(last.items[0]!.id).toBe(person.id)
  expect(last.action?.draft.definitions).toBeUndefined()
  expect(last.action?.draft.edits).toHaveLength(1)
  expect(last.changes[0]).toContain('移除待审项')
})

it('restores durable content, never authorization, and checks out versions without destroying newer edits',async()=>{
  profile.path=mkdtempSync(join(tmpdir(),'singularity-p3-'))
  const before=open(profile.path)
  const view=before.world.create({template:'time-market',name:'时间集市'})
  const point={world:view.world,branch:view.branch,rev:view.rev,at:view.tick}
  const cx=await before.api.connect({...options,remember:false})
  if(cx.kind!=='api')throw Error()
  const request={...point,connection:cx.id,model:cx.model,thread:randomUUID(),text:'创建一个国家',
    intent:'auto' as const,includeEntities:false}
  const calls=mockResponses([creation,relationship])
  const first=await before.api.compose({...request,reviewTarget:'trial'})
  if(first.kind!=='answer'||!first.sourceRef)throw Error()
  const second=(await before.api.compose({...request,amend:reviewKey(first.review!),text:'加上经商关系'})).review!
  const third=(await before.api.updateReview({...reviewKey(second),op:'identify',key:second.questions[0]!.key,choice:'guild'}))!
  await before.api.displayed(displayKey(third))
  expect(third.versions).toEqual([3,2,1])
  for(const db of stores.splice(0))db.close()
  const bytes=readFileSync(join(profile.path,'creation.db'))
  for(const value of [options.key,third.proposal!.id,'confirmed','proposalId'])expect(bytes.includes(value)).toBe(false)
  const {api,world}=open(profile.path)
  const recovered=(await api.currentReview(point))!
  expect(recovered.issue).toBe('E_PAUSED')
  expect(recovered.proposal).toBeUndefined()
  expect(recovered.items.map(i=>i.id)).toEqual(third.items.map(i=>i.id))
  await expect(api.approveReview(approve(third))).rejects.toThrow('E_STALE')
  const query={...point,sourceRef:first.sourceRef}
  expect((await api.inspectSource(query)).groups).toHaveLength(2)
  const comparison=await api.compareReview({...reviewKey(recovered),snapshot:1})
  expect(comparison.prose).toBe(prose)
  expect(comparison.changes.join()).toContain('经商')
  const undo=(await api.updateReview({...reviewKey(recovered),op:'checkout',snapshot:1}))!
  expect(undo.versions).toEqual([4,3,2,1])
  expect(undo.items).toEqual(first.review!.items)
  await expect(api.approveReview(approve(undo))).rejects.toThrow('E_CONFIRM')
  const redo=(await api.updateReview({...reviewKey(undo),op:'checkout',snapshot:3}))!
  expect(redo.required).toHaveLength(2)
  expect(redo.proposal!.id).not.toBe(third.proposal!.id)
  await api.updateReview({...reviewKey(redo),op:'park'})
  expect(await api.currentReview(point)).toBeNull()
  const saved=await api.reopenReview({...point,id:redo.draftId})
  expect(saved.issue).toBe('E_PAUSED')
  const current=(await api.updateReview({...reviewKey(saved),op:'resume'}))!
  await api.displayed(displayKey(current))
  await api.approveReview(approve(current))
  expect(await api.currentReview(point)).toBeNull()
  expect((await api.materials(point)).map(m=>m.kind)).toEqual(['source'])
  expect(world.exportArchive(point.world)).not.toContain(redo.draftId)
  await api.removeMaterial({...point,id:first.sourceRef.id})
  await expect(api.inspectSource(query)).rejects.toThrow('E_SOURCE')
  expect(calls).toHaveLength(2)
})

it('pins a single local entity or paragraph, isolates history and rejects broken/mismatched references before sending',async()=>{
  const {api,request,point,world}=await authoring()
  const answer={kind:'answer',text:'只引用这段\n未选的秘密段落',recordIds:[]}
  const calls=mockResponses([answer,answer,answer,answer])
  const result=await api.compose(request)
  if(result.kind!=='answer'||!result.sourceRef)throw Error()
  const ref={kind:'passage' as const,...result.sourceRef,paragraph:0}
  const next={...request,text:'继续设计'}
  await api.compose({...next,reference:ref})
  expect(calls[1]!.passage).toBe('只引用这段')
  expect(JSON.stringify(calls[1])).not.toMatch(/未选|history|sourceRef/)
  await api.compose({...next,reference:{kind:'entity',id:'guild'}})
  expect(calls[2]!.entities).toEqual([{id:'guild',name:'钟表行会',type:'guild'}])
  expect(calls[2]!.focus).toBe('guild')
  expect(JSON.stringify(calls[2])).not.toMatch(/history|未选|timeCredit":10|rumor/)
  await api.compose(next)
  expect(calls[3]!.history).toBeUndefined()
  await expect(api.compose({...next,reference:{...ref,version:2}})).rejects.toThrow('E_SOURCE')
  await expect(api.compose({...next,reference:{...ref,paragraph:8}})).rejects.toThrow('E_SOURCE')
  await expect(api.compose({...next,reference:{kind:'entity',id:'future'}})).rejects.toThrow('E_SCOPE')
  await expect(api.compose({...next,at:-1,reference:ref})).rejects.toThrow('E_SOURCE')
  const trial=world.accept(world.preview({world:point.world,rev:point.rev,branch:'trial',action:{kind:'manuscript',text:'试演'}}).id)
  await expect(api.compose({...next,rev:trial.rev,branch:trial.branch,reference:ref})).rejects.toThrow('E_SOURCE')
  expect(calls).toHaveLength(4)
})

it('keeps stale prose available but never rebinds old commands or aliases to a newer revision',async()=>{
  const {api,request,point,world}=await authoring()
  mockResponses([creation])
  const first=(await api.compose({...request,reviewTarget:'canon'})).review!
  await api.updateReview({...reviewKey(first),op:'park'})
  const {rev}=world.accept(world.preview({world:point.world,branch:point.branch,rev:point.rev,
    action:{kind:'advance',tick:1}}).id)
  const changed={...point,rev,at:1,id:first.draftId}
  expect((await api.readMaterial(changed)).text).toBe(prose)
  expect(await api.currentReview({...point,rev,at:1})).toBeNull()
  await expect(api.reopenReview(changed)).rejects.toThrow('E_STALE')
  await expect(api.materials(point)).rejects.toThrow('E_STALE')
})

it('treats semantic hints only as quoted suggestions and falls back if they invent metadata',async()=>{
  const {api,request}=await authoring()
  const quote='渡河者须出示王印'
  const body={kind:'answer',text:'渡河者须出示王印。',recordIds:[]}
  const idea={kind:'rule',messageId:'manuscript',quote}
  mockResponses([{...body,ideas:[idea,{...idea,quote:'收取金币'}]},
    {...body,ideas:[{...idea,rate:30}]},{...body,ideas:[{...idea,messageId:'source'}]}])
  expect((await api.compose(request)).ideas).toEqual([{kind:'rule',quote,origin:'模型手稿'}])
  expect(await api.compose(request)).toMatchObject(body)
  expect((await api.compose(request)).ideas).toBeUndefined()
})

it('reconciles a committed first trial after interrupted draft cleanup, without resurrecting it on canon',async()=>{
  const {world,api,creationStore}=open()
  const {world:key,branch,rev,tick:at}=world.create({template:'time-market',name:'集市'})
  const point={world:key,branch,rev,at}
  const connection=await api.connect({...options,remember:false})
  if(connection.kind!=='api')throw Error()
  mockResponses([creation])
  const card=(await api.compose({...point,thread:randomUUID(),connection:connection.id,model:connection.model,
    text:'创建一个国家',includeEntities:false,intent:'auto',reviewTarget:'trial'})).review!
  await api.displayed(displayKey(card))
  vi.spyOn(console,'error').mockImplementation(()=>{})
  vi.spyOn(creationStore,'remove').mockImplementationOnce(()=>{throw Error('interrupted')})
  const accepted=await api.approveReview(approve(card))
  expect(creationStore.active(point)?.receipt).toBe(accepted.rev)
  expect(await api.currentReview(point)).toBeNull()
  expect(creationStore.active(point)).toBeUndefined()
  expect((await api.approveReview(approve(card))).rev).toBe(accepted.rev)
})

it('reuses a published manuscript only in its own visible branch and transmits only the chosen paragraph',async()=>{
  const {api,request,point,world}=await authoring()
  const {world:key,branch,rev}=point
  const saved=world.accept(world.preview({world:key,branch,rev,action:{kind:'manuscript',text:'本机保留\n公开段落'}}).id)
  const q={...point,rev:saved.rev}
  const items=await api.materials(q)
  expect(items[0]?.kind).toBe('published')
  await expect(api.removeMaterial({...q,id:saved.rev})).rejects.toThrow('E_ACCESS')
  const calls=mockResponses([{kind:'answer',text:'收到',recordIds:[]}])
  await api.compose({...request,rev:saved.rev,reference:{kind:'passage',id:saved.rev,version:1,paragraph:1}})
  expect(calls[0]?.passage).toBe('公开段落')
  expect(JSON.stringify(calls)).not.toContain('本机保留')
  const trial=world.accept(world.preview({world:key,branch:'trial',rev:saved.rev,action:{kind:'advance',tick:1}}).id)
  expect(await api.materials({...q,rev:trial.rev,branch:'trial'})).toEqual([])
})

it('reviews attributed relationships from one local manuscript and keeps record identity host-owned',async()=>{
  const {api,request,point,world}=await authoring()
  const text='赛琳是雾港行会的代表，票权为 50。'
  const link={op:'assert',subject:'@s',target:'@g',predicate:'delegateOf',holder:null,attributes:{power:50}}
  const response=(relation:object)=>({kind:'creation',text,groups:[{
    group:'授权',definitions:[{kind:'relation',key:'delegateOf',label:'代表',subject:'person',target:'guild',many:true,
      relation:{parallel:false,attributes:[{key:'power',label:'票权',type:'integer',minimum:0,maximum:100}]}}],
    edits:[{op:'create',type:'person',ref:'@s',name:'赛琳'},{op:'create',type:'guild',ref:'@g',name:'雾港行会'},relation]
      .map(command=>({command,basis:'stated',evidence:[{messageId:'manuscript',quote:text}]}))
  }]})
  const calls=mockResponses([response(link),response({...link,id:'fake'})])
  const reply=await api.compose({...request,text,reviewTarget:'trial'})
  if(reply.kind!=='answer'||!reply.sourceRef||!reply.review)throw Error('missing review')
  const options=await api.inspectSource({...point,sourceRef:reply.sourceRef})
  expect(options.groups[0]?.items[2]?.label).toContain('票权 50')
  expect(calls).toHaveLength(1)
  const card=(await api.updateReview({...reviewKey(reply.review),op:'select',items:reply.review.items.map(i=>i.id)}))!
  expect(card.proposal?.next.relations?.find(r=>r.key==='delegateOf')).toMatchObject({attributes:{power:50}})
  await api.displayed(displayKey(card))
  const next=await api.approveReview(approve(card))
  expect(next.relations?.find(r=>r.key==='delegateOf')?.sourceRev).toBe(next.rev)
  expect(world.read({world:point.world,branch:'canon'}).rev).toBe(point.rev)
  const bad=await api.compose({...request,text,thread:randomUUID()})
  expect(bad).toMatchObject({kind:'answer',text,warning:expect.any(String)})
  expect(bad.review).toBeUndefined()
})

it('plans from the personal menu only and spends no model requests on unauthorized runs or replay',async()=>{
  const {api,world}=open()
  const v=world.create({template:'fog-harbor',name:'私密港务档案'})
  const cx=await api.connect({...options,remember:false})
  if(cx.kind!=='api')throw Error('E_CONNECTION')
  const strategy={seed:'1',threshold:0.1,epsilon:0.001,volatility:0}
  const request={world:v.world,branch:'trial' as const,rev:v.rev,connection:cx.id,model:options.model,
    actors:['office','east','west'],steps:3,budget:0,mode:'script' as const,strategy,authorized:true}
  const spy=vi.fn(async(_:string,init:RequestInit)=>{
    const text='{"choice":"request"}'
    const content=JSON.parse(String(init.body)).input[0].content[0].text
    expect(content).not.toMatch(/office|west|西塔|港务档案|航次|busy|秘密|部件|history/)
    expect(content).toContain('空闲')
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]})
  })
  vi.stubGlobal('fetch',spy)
  const {cursor}=await api.runSimulation(request)
  const live={...request,rev:cursor.rev,mode:'model' as const,budget:1,actors:['east']}
  await expect(api.runSimulation({...live,authorized:false})).rejects.toThrow('E_ACCESS')
  await expect(api.runSimulation({...live,connection:'stale'})).rejects.toThrow('E_CONNECTION')
  expect(spy).not.toHaveBeenCalled()
  const result=await api.runSimulation(live)
  expect(result).toMatchObject({completed:1,requests:1,reason:'budget'})
  const raw=world.exportArchive(v.world)
  expect(raw).not.toContain(cx.id)
  const copy=world.importArchive(raw)
  const last=world.read({world:copy.world,branch:'trial'}).events.at(-1)!.step!
  expect(last.receipt).toMatchObject({mode:'model',requests:1,model:'fixture'})
  expect(last.minds.east?.beliefs.申请?.value).toBe('本次补给延期')
  expect(spy).toHaveBeenCalledTimes(1)
})

it('offers a local intent edge for a rebel goal, including reuse of the same manuscript without resending it',async()=>{
  const {api,world}=open()
  const v=world.create({template:'council',name:'王室与议会'})
  const connection=await api.connect({...options,remember:false})
  if(connection.kind!=='api')throw Error('missing connection')
  const point={world:v.world,branch:v.branch,rev:v.rev,at:v.tick}
  const request={...point,connection:connection.id,model:connection.model,thread:randomUUID(),
    text:'补充一个叛军组织',includeEntities:false,intent:'auto' as const}
  const text='断冠会是暗中活动的叛军组织，目标是推翻王室。'
  const goal={op:'assert',subject:'@r',predicate:'goal',holder:null,value:'推翻王室'}
  const calls=mockResponses([{kind:'creation',text,groups:[{
    group:'组织',definitions:[{kind:'string',key:'goal',label:'目标',subject:'body'}],
    edits:[{op:'create',ref:'@r',type:'body',name:'断冠会'},goal]
      .map(command=>({command,basis:'stated',evidence:[{messageId:'manuscript',quote:text}]}))
  }]},{kind:'amend',text:'改为保护议会。',changes:[{op:'replace',item:'i1',edit:{
    command:{...goal,value:'保护议会'},basis:'stated',evidence:[{messageId:'source',quote:'保护议会'}]
  }}]}])
  const reply=await api.compose({...request,reviewTarget:'trial'})
  if(reply.kind!=='answer'||!reply.sourceRef||!reply.review)throw Error('missing review')
  const draft=await api.selectSource({...point,sourceRef:reply.sourceRef,selected:[0,1]})
  expect(draft.draft.edits[2]).toMatchObject({basis:'inferred',command:{subject:'@r',target:'court'}})
  const selected=reply.review.items.map(i=>i.id)
  const card=(await api.updateReview({...reviewKey(reply.review),op:'select',items:selected}))!
  expect(calls).toHaveLength(1)
  expect(card.required.map(i=>i.label)).toContain('确认推断 · 断冠会 → 意图推翻 → 王室')
  expect(card.proposal?.next.links).toHaveLength(v.links.length+1)
  const without=(await api.updateReview({...reviewKey(card),op:'select',items:selected}))!
  expect(without.proposal?.next.links).toEqual(v.links)
  expect(without.action?.draft.definitions?.map(d=>d.key)).toEqual(['goal'])
  const restored=(await api.updateReview({...reviewKey(without),op:'select',items:without.items.map(i=>i.id)}))!
  await api.displayed(displayKey(restored))
  await expect(api.approveReview({...approve(restored),confirmed:[]})).rejects.toThrow('E_CONFIRM')
  const changed=(await api.compose({...request,text:'目标改为保护议会',amend:reviewKey(restored)})).review!
  expect(JSON.stringify(calls[1]!.pending)).not.toContain('court')
  expect(changed.required.map(i=>i.label)).toContain('确认推断 · 断冠会 → 意图保护 → 议会')
  await api.displayed(displayKey(changed))
  const result=await api.approveReview(approve(changed))
  const rebel=result.nodes.find(n=>n.name==='断冠会')!
  expect(rebel.values.goal).toBe('保护议会')
  expect(result.links.filter(l=>l.from===rebel.id)).toEqual([expect.objectContaining({to:'house'})])
  expect(result.events).toEqual(v.events)
  expect(world.read({world:v.world,branch:'canon'}).rev).toBe(v.rev)
})
