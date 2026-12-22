import { app, safeStorage, shell, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AgentAPI, Connect, Connection, ComposeRequest, ComposeResult, ReviewCard } from '@singularity/contracts'
import { efforts,type HistoryScope,type ModelOption } from '../../../packages/contracts/src'
import type { Journal } from '../../../packages/storage/src/journal'
import {CreationStore} from '../../../packages/storage/src/creation'
import { check, fields, validAmend, id, branch as parseBranch, DraftFormatError } from '../../../packages/application/src/input'
import type { Worlds } from '../../../packages/application/src/worlds'
import { amendmentPrompt, decodeAmendment, buildPrompt, parseCreation, parseReply, remember, separateIdeas, type Exchange } from '../../../packages/agent/src/compose'
import {suggestIdeas} from '../../../packages/application/src/creation/ideas'
import { ReviewService, targetFor } from '../../../packages/application/src/creation/review'
import { CreationSession } from '../../../packages/application/src/creation/session'
import { endpoint, official, responses, apiModels, validModel } from '../../../packages/agent/src/responses'
import { catalog, renew, revoke, signIn, type Registration, type Session } from '../../../packages/agent/src/chatgpt'
import { delegate, probe, agyModels, type AgyModel, type AgySelection } from '../../../packages/agent/src/agy'

type Account = {kind:'chatgpt', session:Session,autoRestore?:boolean} | Extract<Connect,{kind:'api'}>
  | {kind:'agy',transport:'acp'|'headless',identity?:string}
type Vault = {host:string,registration?:Registration,saved?:Account}

async function load():Promise<Vault> {
  try {
    const encrypted=await readFile(join(app.getPath('userData'),'connections.bin'))
    return JSON.parse((await safeStorage.decryptStringAsync(encrypted)).result)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code==='ENOENT') return {host:'urn:uuid:'+randomUUID()}
    throw Error('E_VAULT')
  }
}
async function save(value:Vault) {
  const path=join(app.getPath('userData'),'connections.bin')
  const temp=path+'.'+randomUUID()+'.tmp'
  try {
    check(await safeStorage.isAsyncEncryptionAvailable(),'E_VAULT')
    const bytes=await safeStorage.encryptStringAsync(JSON.stringify(value))
    await writeFile(temp,bytes,{mode:0o600,flag:'wx',flush:true})
    await rename(temp,path)
  } catch { throw Error('E_VAULT') }
  finally { await unlink(temp).catch(()=>{}) }
}

import {runSimulation} from '../../../packages/application/src/run'
export function createAgent(win:BrowserWindow,worlds:Worlds,journal:Journal,store=new CreationStore()):AgentAPI {
  let available:ModelOption[]=[]
  let cliModels:AgyModel[]=[]
  function scopeOf(scope:HistoryScope){
    const world=id(scope.world),branch=parseBranch(scope.branch)
    check(worlds.list().some(w=>w.id===world),'E_WORLD')
    return {world,branch}
  }
  let current:Connection={kind:'offline'}
  let account:Account|undefined
  let running:AbortController|undefined
  const drafts=new CreationSession(worlds,store)
  const reviews=new ReviewService(worlds,store)
  let conversation:{scope:string,history:Exchange[],visible:Set<string>}|undefined
  const cancel=()=>running?.abort()
  const reset=()=>{cancel();conversation=undefined;drafts.clear();reviews.suspend()}
  win.webContents.on('did-start-navigation',e=>{if (e.isMainFrame && !e.isSameDocument) reset()})
  win.on('closed',reset)
  app.once('before-quit',reset)

  async function tracked<T>(operation:string,provider:string,work:(signal:AbortSignal)=>Promise<T>){
    const started=Date.now()
    let result='OK'
    try {return await task(work)}
    catch(e){
      result=e instanceof Error && /^E_[A-Z_]+$/.test(e.message)?e.message:'E_PROVIDER'
      throw e
    }finally{
      if(operation!=='自动恢复' || current.kind!=='offline' || result!=='OK'){
        const kind=operation==='自动恢复' && current.kind!=='offline'?current.kind:provider
        const safe=['api','chatgpt','agy','offline','restore'].includes(kind)?kind:'unknown'
        try{journal.event(operation,safe,started,result)}catch{console.error('E_HISTORY_WRITE')}
      }
    }
  }

  async function task<T>(work:(signal:AbortSignal)=>Promise<T>):Promise<T> {
    check(!running,'E_BUSY')
    const control=running=new AbortController()
    const signal=AbortSignal.any([control.signal,AbortSignal.timeout(120000)])
    try {
      const value=await work(signal)
      signal.throwIfAborted()
      return value
    } catch (error) {
      if (signal.aborted) throw Error(control.signal.aborted?'E_CANCELLED':'E_TIMEOUT')
      if (error instanceof Error && /^E_[A-Z_]+$/.test(error.message)) throw error
      throw Error('E_PROVIDER')
    } finally { running=undefined }
  }

  async function activate(chosen:Account,signal:AbortSignal):Promise<Connection> {
    const id=randomUUID()
    signal.throwIfAborted()
    if(chosen.kind==='agy'){
      const {transport}=chosen
      check(transport==='headless'||transport==='acp','E_CLI')
      const {path,version,identity}=await probe(signal,transport)
      signal.throwIfAborted()
      check(identity && identity===chosen.identity,'E_AGY_CHANGED')
      current={kind:'agy',id,path,version,transport,remembered:true}
    }else if (chosen.kind==='api') {
      current={kind:'api',base:chosen.base,model:chosen.model,id,remembered:chosen.remember}
    }else{
      const session=await renew(chosen.session,signal)
      if (session!==chosen.session) {
        chosen.session=session
        await save({...await load(),saved:chosen})
      }
      const models=await catalog(session,signal)
      signal.throwIfAborted()
      current={kind:'chatgpt',account:session.account,models,id,autoRestore:chosen.autoRestore===true}
    }
    account=chosen
    return current
  }

  async function connect(options:Connect,signal:AbortSignal):Promise<Connection> {
    check(current.kind==='offline' && options && typeof options==='object','E_CONNECTION')
    let chosen:Account
    if (options.kind==='agy') {
      fields(options,['kind','personalPlanConfirmed',...['transport','remember'].filter(k=>Object.hasOwn(options,k))])
      const transport=options.transport??'headless'
      check(transport==='headless'||transport==='acp','E_CLI')
      check(options.personalPlanConfirmed===true,'E_PLAN')
      check(options.remember===undefined||typeof options.remember==='boolean','E_INPUT')
      const {path,version,identity}=await probe(signal,transport)
      signal.throwIfAborted()
      chosen={kind:'agy',transport,identity}
      if(options.remember){
        check(identity,'E_AGY_IDENTITY')
        const vault=await load()
        check(!vault.saved,'E_SAVED')
        signal.throwIfAborted()
        await save({...vault,saved:chosen})
      }
      account=chosen
      return current={kind:'agy',id:randomUUID(),path,version,transport,remembered:!!options.remember}
    }
    if (options.kind==='api') {
      fields(options,['kind','base','model','key','remember'])
      check(typeof options.base==='string' && options.base.length<=1024 && typeof options.model==='string' &&
        validModel(options.model) && typeof options.key==='string' &&
        /^[!-~]{1,4096}$/.test(options.key) && typeof options.remember==='boolean','E_INPUT')
      chosen={...options,base:endpoint(options.base)}
      if (chosen.remember) {
        const vault=await load()
        check(!vault.saved,'E_SAVED')
        await save({...vault,saved:chosen})
      }
    } else if (options.kind==='chatgpt') {
      fields(options,['kind',...(options.newAccount===true?['newAccount']:[]),...(Object.hasOwn(options,'autoRestore')?['autoRestore']:[])])
      check(options.autoRestore===undefined || typeof options.autoRestore==='boolean','E_INPUT')
      const vault=await load()
      check(!vault.saved,'E_SAVED')
      await save(vault)
      const previous=options.newAccount ? undefined : vault.registration
      const session=await signIn(vault.host,previous,url=>shell.openExternal(url),signal,async client=>{
        // Retain the verified registration until the replacement identity is validated.
        if (vault.registration?.subject) return
        vault.registration={client}
        await save(vault)
      }).catch(async error=>{
        if (error instanceof Error && error.message==='E_GPT_CLIENT' && !vault.registration?.subject) {
          delete vault.registration
          await save(vault)
        }
        throw error
      })
      chosen={kind:'chatgpt',session,autoRestore:options.autoRestore===true}
      vault.registration={client:session.client,subject:session.subject}
      await save({...vault,saved:chosen})
    } else {
      fields(options,['kind'])
      check(options.kind==='restore','E_CONNECTION')
      const vault=await load()
      check(vault.saved,'E_NO_SAVED')
      chosen=vault.saved
    }
    return activate(chosen,signal)
  }

  // Restore once per main process. Renderer reloads only observe the current
  // binding. A failed probe leaves the saved account available for manual retry.
  let started=false
  let starting:Promise<Connection>|undefined
  async function startup():Promise<Connection>{
    if(starting)return starting
    if(started || current.kind!=='offline' || running)return current
    started=true
    starting=tracked('自动恢复','restore',async signal=>{
      const {saved}=await load()
      if(!saved || (saved.kind==='chatgpt' && !saved.autoRestore))return current
      return activate(saved,signal)
    })
    try {return await starting}
    finally {starting=undefined}
  }

  async function compose(input:ComposeRequest,signal:AbortSignal) {
    fields(input,['world','branch','rev','connection','thread','text','model','includeEntities','intent',
      ...['at','effort','sourceRef','amend','reviewTarget','reference'].filter(k=>Object.hasOwn(input,k))])
    const effort=input.effort
    check(effort===undefined || efforts.includes(effort),'E_EFFORT')
    const {world,branch,rev,connection,text,model,includeEntities,intent}=input
    const selected=current
    check(selected.kind!=='offline' && connection===selected.id,'E_CONNECTION')
    const view=worlds.read({world,branch,rev})
    check(view.heads[branch]===rev,'E_STALE')
    const original=view.tick
    if(input.at!==undefined && input.at!==original)Object.assign(view,worlds.readAt({world,branch,rev,at:input.at}))
    let selection:AgySelection|undefined
    if(selected.kind==='agy'){
      if(model!==''){
        const chosen=cliModels.find(m=>m.id===model)
        check(chosen,'E_MODEL')
        const variant=effort?chosen.variants[effort]:chosen.efforts?.length?undefined:model
        check(variant,'E_EFFORT')
        selection={id:model,name:chosen.name,variant,effort}
      }else check(!effort,'E_EFFORT')
    }else{
      const choice=(selected.kind==='api'?available:selected.models).find(m=>m.id===model)
      check(choice || (selected.kind==='api' && validModel(model)),'E_MODEL')
      check(!effort || !choice?.efforts || choice.efforts.includes(effort),'E_EFFORT')
    }
    const scope=JSON.stringify([connection,model,effort,world,branch,rev,view.tick,id(input.thread)])
    check(typeof text==='string' && text.trim() && text.length<=8192,'E_INPUT')
    const ref=input.sourceRef
    const query=ref?{world,branch,rev,at:view.tick,sourceRef:ref}:undefined
    const source=query?drafts.read(query):undefined
    if(source)check(intent==='extract' && !source.candidates,'E_SOURCE')
    const {amend,reviewTarget}=input
    if(amend || reviewTarget!==undefined){
      check(!source && intent==='auto' && !(amend && reviewTarget!==undefined))
      if(reviewTarget!==undefined)targetFor(view,reviewTarget)
    }
    const reference=input.reference
    let history=conversation?.scope===scope && !source && !amend && !reference?conversation.history:[]
    let prompt=buildPrompt(view,source?.text??text,includeEntities,intent,history)
    if(history.length && [...conversation!.visible].some(key=>!prompt.visible.has(key))){
      history=[]
      prompt=buildPrompt(view,text,includeEntities,intent)
    }
    if(source){
      prompt.input=JSON.stringify({...JSON.parse(prompt.input),instruction:text})
      check(Buffer.byteLength(prompt.input)<=65536,'E_CONTEXT')
      prompt.instructions+='\ninstruction 只限定提取范围，证据只能逐字引用 source。'
    }
    if(reference){
      check(!source && intent==='auto','E_SOURCE')
      const data=JSON.parse(prompt.input)
      if(reference.kind==='entity'){
        fields(reference,['kind','id'])
        const n=view.nodes.find(n=>n.id===reference.id)
        check(n,'E_SCOPE')
        if(!prompt.visible.has(n.id))data.entities.push({id:n.id,type:n.type,name:n.name})
        prompt.visible.add(n.id)
        data.focus=n.id
      }else{
        fields(reference,['kind','id','version','paragraph'])
        check(reference.kind==='passage' && Number.isSafeInteger(reference.paragraph),'E_SOURCE')
        const doc=reviews.workspace.read({world,branch,rev,at:view.tick,id:reference.id})
        check(doc.version===reference.version,'E_SOURCE')
        const passage=doc.text.split(/\r?\n/).filter(p=>p.trim())[reference.paragraph]
        check(passage,'E_SOURCE')
        if(!text.includes(passage))data.passage=passage
      }
      prompt.input=JSON.stringify(data)
      check(Buffer.byteLength(prompt.input)<=65536,'E_CONTEXT')
    }
    const turn=amend?reviews.begin(view,amend,input.thread,prompt.visible):undefined
    if(turn){
      try{prompt=amendmentPrompt(prompt,turn)}
      catch(error){reviews.stop(turn.turnId);throw error}
    }
    const secrets=account?.kind==='api'?[account.key]:account?.kind==='chatgpt'?[account.session.access,account.session.refresh]:[]
    let finish:ReturnType<Journal['begin']>|undefined
    try{
      finish=journal.begin({world,branch,rev,tick:view.tick,thread:input.thread,
      provider:selected.kind==='agy'?'agy/'+selected.transport:selected.kind,
      model:selection?.variant??model,effort:effort??'',intent,text:ref?'引用手稿 v'+ref.version+' · '+text:text,directory:prompt.visible.size,
      context:JSON.parse(prompt.input).history?.length??0},secrets)
    }catch{console.error('E_HISTORY_WRITE')}
    let raw:string|undefined,stage='request',answer='',failure:string|null=null
    try {
      if (selected.kind==='agy') {
        check(account?.kind==='agy','E_CONNECTION')
        raw=await delegate(selected.path,selected.version,prompt,signal,selected.transport,account.identity,selection)
      } else if (selected.kind==='api') {
        check(account?.kind==='api','E_CONNECTION')
        raw=await responses(account.base,account.key,model,prompt,false,signal,effort)
      } else {
        check(account?.kind==='chatgpt','E_CONNECTION')
        const session=await renew(account.session,signal)
        if (session!==account.session) {
          account.session=session
          secrets.push(session.access,session.refresh)
          await save({...await load(),saved:account})
        }
        raw=await responses(official,session.access,model,prompt,true,signal,effort)
      }
      signal.throwIfAborted()
      stage='parse'
      let review:ReviewCard|undefined
      let reply:ComposeResult
      const {body,hints}=intent==='auto'?separateIdeas(raw):{body:raw,hints:[]}
      if(turn){
        const patch=decodeAmendment(body)
        stage='validate'
        check(worlds.read({world,branch}).rev===rev,'E_STALE')
        if(patch?.kind==='amend'){
          check(typeof patch.text==='string' && patch.text.trim() && patch.text.length<=8192,'E_RESPONSE')
          reply={kind:'answer',text:patch.text,recordIds:[]}
          try{
            check(validAmend(patch),'E_DRAFT')
            review=reviews.finish(turn.turnId,patch,text,hints)
          }catch(error){
            if(error instanceof Error && error.message==='E_STALE')throw error
            reply.warning='修改未通过校验，已保留上版草稿。请重新预览或补充说明。'
          }
        }else{
          check(patch?.kind==='clarify'||patch?.kind==='answer','E_RESPONSE')
          reply=parseReply(body,view,text,prompt.visible)
        }
      }else{
        const creation=intent!=='extract'?parseCreation(body,view,prompt.visible):undefined
        reply=creation?{kind:'answer',text:creation.text,recordIds:[]}:
          parseReply(body,view,prompt.source,prompt.visible,intent,intent!=='extract')
        stage='validate'
        check(worlds.read({world,branch}).rev===rev,'E_STALE')
        if(reply.kind==='answer'){
          let saved:ReturnType<typeof drafts.save>|undefined
          try{
            saved=drafts.save(view,text,reply.text,creation?.candidates,!!reviewTarget)
            reply={...reply,...saved,warning:creation?.warning??saved.warning}
          }catch{
            reply.warning='未能保存到本机素材库，请在离开前复制本轮正文。'
          }
          if(saved && reviewTarget && creation?.candidates){
            try{
              const initial=drafts.initial(view,saved.sourceRef)
              if(initial)review=reviews.start(view,reviewTarget,input.thread,initial.candidates,initial.selected,'模型创作',
                suggestIdeas(text,reply.text,hints))
            }catch{
              reply.warning='暂时无法自动预览，已保留原文。可拆解后核对候选。'
            }
          }
        }else if(reply.kind==='author'){
          if(query)drafts.attach(query,reply)
          else{
            reply=drafts.bind(view,reply,intent==='extract'?'混合来源':undefined,!!reviewTarget)
            if(reviewTarget){
              const {kind,text:originalText,draft}=reply
              review=reviews.start(view,reviewTarget,input.thread,{
                action:{kind,text:originalText,draft},groups:draft.edits.map(()=>'作者陈述'),notes:[]
              },draft.edits.map((_,i)=>i),'作者陈述',suggestIdeas(text,''))
            }
          }
        }
      }
      if(!source)conversation=intent==='auto' && !reference?{scope,history:remember(history,text,reply),visible:prompt.visible}:undefined
      answer=reply.kind==='answer'?reply.text:reply.kind==='clarify'?reply.question:reply.kind==='chronicle'?reply.title:
        reply.kind==='form'?reply.label:'已整理 '+reply.draft.edits.length+' 条设定'
      stage='done'
      const ideas=intent==='auto'?suggestIdeas(text,reply.kind==='answer'?reply.text:'',hints):[]
      return {...reply,...(review?{review}:{}),...(ideas.length?{ideas}:{})}
    }catch(error){
      failure=signal.aborted?(signal.reason?.name==='TimeoutError'?'E_TIMEOUT':'E_CANCELLED'):
        error instanceof DraftFormatError?error.code:
        error instanceof Error && /^E_[A-Z_]+$/.test(error.message)?error.message:'E_PROVIDER'
      throw error
    }finally{
      if(turn)reviews.stop(turn.turnId)
      // A logging failure must never turn a completed, potentially billed request into a retry.
      try {finish?.(stage,answer,raw,failure)}catch{console.error('E_HISTORY_WRITE')}
    }
  }
  return {
    materials:async point=>reviews.workspace.list(point),
    readMaterial:async input=>reviews.workspace.read(input),
    removeMaterial:async input=>{check(!running,'E_BUSY');reviews.remove(input)},
    reopenReview:async input=>{check(!running,'E_BUSY');return reviews.reopen(input)},
    compareReview:async input=>reviews.compare(input),
    currentReview:async point=>reviews.current(point),
    updateReview:async update=>{
      check(!running,'E_BUSY')
      return reviews.update(update)
    },
    displayed:async key=>reviews.displayed(key),
    approveReview:async input=>{
      check(!running,'E_BUSY')
      return reviews.approve(input)
    },
    inspectSource:async query=>drafts.inspect(query),
    excerptSource:async query=>drafts.excerpt(query),
    editSource:async query=>drafts.edit(query),
    selectSource:async query=>drafts.select(query),
    previewDraft:async input=>drafts.preview(input),
    startup,
    history:async query=>{
      fields(query,['world','branch','errorsOnly',...(Object.hasOwn(query,'before')?['before']:[])])
      check(typeof query.errorsOnly==='boolean' && (query.before===undefined||Number.isSafeInteger(query.before)))
      return journal.history({...scopeOf(query),before:query.before,errorsOnly:query.errorsOnly})
    },
    detail:async query=>{
      fields(query,['world','branch','requestId'])
      return journal.detail({...scopeOf(query),requestId:id(query.requestId)})
    },
    clearHistory:async scope=>{
      fields(scope,['world','branch'])
      check(!running,'E_BUSY')
      journal.clear(scopeOf(scope))
      conversation=undefined
    },
    connectionLogs:async()=>journal.events(),
    clearConnectionLogs:async()=>journal.clearEvents(),
    models:connection=>tracked('读取模型',current.kind,async signal=>{
      check(current.kind!=='offline' && connection===current.id,'E_CONNECTION')
      if(current.kind==='chatgpt')return current.models
      if(current.kind==='api'){
        check(account?.kind==='api','E_CONNECTION')
        available=await apiModels(account.base,account.key,signal)
        return available
      }
      check(account?.kind==='agy','E_CONNECTION')
      cliModels=await agyModels(current.path,account.identity,signal)
      return cliModels.map(({id,name,efforts})=>({id,name,efforts}))
    }),
    autoRestore:enabled=>task(async()=>{
      check(typeof enabled==='boolean' && current.kind==='chatgpt' && account?.kind==='chatgpt','E_CONNECTION')
      const vault=await load()
      check(vault.saved?.kind==='chatgpt' && vault.saved.session.subject===account.session.subject,'E_CONNECTION')
      await save({...vault,saved:{...account,autoRestore:enabled}})
      account.autoRestore=enabled
      return current={...current,autoRestore:enabled}
    }),
    status:async()=>current,
    cancel:async()=>cancel(),
    usage:async()=>shell.openExternal('https://chatgpt.com/settings/usage'),
    connect:options=>tracked('连接',options?.kind,signal=>connect(options,signal)),
    runSimulation:request=>task(async signal=>{
      if(request.mode==='script')return runSimulation(worlds,request,signal)
      const selected=current,provider=account
      check((selected.kind==='chatgpt'||selected.kind==='api') && request.connection===selected.id,'E_CONNECTION')
      const {model}=request
      check(validModel(model) && (selected.kind==='api'?model===selected.model||available.some(m=>m.id===model):
        selected.models.some(m=>m.id===model)),'E_MODEL')
      return runSimulation(worlds,request,signal,async prompt=>{
        check(current===selected && account===provider,'E_CONNECTION')
        if(provider?.kind==='api')return responses(provider.base,provider.key,model,prompt,false,signal)
        check(provider?.kind==='chatgpt','E_CONNECTION')
        const session=await renew(provider.session,signal)
        if(session!==provider.session){
          provider.session=session
          await save({...await load(),saved:provider})
        }
        return responses(official,session.access,model,prompt,true,signal)
      })
    }),
    compose:request=>task(signal=>compose(request,signal)),
    disconnect:()=>tracked('断开或清除',current.kind,async()=>{
      const clear=current.kind==='offline' || current.kind==='chatgpt' || current.remembered
      current={kind:'offline'}
      conversation=undefined
      account=undefined
      available=[]
      cliModels=[]
      if (!clear) return current
      const vault=await load()
      let warning:string|undefined
      if (vault.saved?.kind==='chatgpt') {
        try { await revoke(vault.saved.session,AbortSignal.timeout(8000)) }
        catch { warning='未能确认远端撤销，请在 ChatGPT 设置中检查授权。' }
      }
      delete vault.saved
      await save(vault)
      return current={kind:'offline',warning}
    })
  }
}
