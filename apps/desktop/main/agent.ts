import { app, safeStorage, shell, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AgentAPI, Connect, Connection, ComposeRequest } from '@singularity/contracts'
import { check, fields, id } from '../../../packages/application/src/input'
import type { Worlds } from '../../../packages/application/src/worlds'
import { buildPrompt, parseReply, remember, type Exchange } from '../../../packages/agent/src/compose'
import { endpoint, official, responses } from '../../../packages/agent/src/responses'
import { catalog, renew, revoke, signIn, type Registration, type Session } from '../../../packages/agent/src/chatgpt'
import { delegate, probe } from '../../../packages/agent/src/agy'

type Account = {kind:'chatgpt', session:Session} | Extract<Connect,{kind:'api'}>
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

export function createAgent(win:BrowserWindow,worlds:Worlds):AgentAPI {
  let current:Connection={kind:'offline'}
  let account:Account|undefined
  let running:AbortController|undefined
  let conversation:{scope:string,history:Exchange[]}|undefined
  const cancel=()=>running?.abort()
  const reset=()=>{cancel();conversation=undefined}
  win.webContents.on('did-start-navigation',e=>{if (e.isMainFrame && !e.isSameDocument) reset()})
  win.on('closed',reset)
  app.once('before-quit',reset)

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

  async function connect(options:Connect,signal:AbortSignal):Promise<Connection> {
    check(current.kind==='offline' && options && typeof options==='object','E_CONNECTION')
    const id=randomUUID()
    if (options.kind==='agy') {
      fields(options,['kind','personalPlanConfirmed',...(Object.hasOwn(options,'transport')?['transport']:[])])
      const transport=options.transport??'headless'
      check(transport==='headless'||transport==='acp','E_CLI')
      check(options.personalPlanConfirmed===true,'E_PLAN')
      const cli=await probe(signal,transport)
      signal.throwIfAborted()
      return current={kind:'agy',id,...cli,transport}
    }
    let chosen:Account
    if (options.kind==='api') {
      fields(options,['kind','base','model','key','remember'])
      check(typeof options.base==='string' && options.base.length<=1024 && typeof options.model==='string' &&
        /^[a-zA-Z0-9._:/-]{1,150}$/.test(options.model) && typeof options.key==='string' &&
        /^[!-~]{1,4096}$/.test(options.key) && typeof options.remember==='boolean','E_INPUT')
      chosen={...options,base:endpoint(options.base)}
      if (chosen.remember) {
        const vault=await load()
        check(!vault.saved,'E_SAVED')
        await save({...vault,saved:chosen})
      }
    } else if (options.kind==='chatgpt') {
      fields(options,options.newAccount===true?['kind','newAccount']:['kind'])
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
      chosen={kind:'chatgpt',session}
      vault.registration={client:session.client,subject:session.subject}
      await save({...vault,saved:chosen})
    } else {
      fields(options,['kind'])
      check(options.kind==='restore','E_CONNECTION')
      const vault=await load()
      check(vault.saved,'E_NO_SAVED')
      chosen=vault.saved
    }
    if (chosen.kind==='api') {
      signal.throwIfAborted()
      current={kind:'api',base:chosen.base,model:chosen.model,id,remembered:chosen.remember}
    } else {
      const session=await renew(chosen.session,signal)
      if (session!==chosen.session) {
        chosen.session=session
        await save({...await load(),saved:chosen})
      }
      const models=await catalog(session,signal)
      signal.throwIfAborted()
      current={kind:'chatgpt',account:session.account,models,id}
    }
    account=chosen
    return current
  }

  async function compose(input:ComposeRequest,signal:AbortSignal) {
    fields(input,['world','branch','rev','connection','thread','text','model','includeEntities','intent',...(input?.at===undefined?[]:['at'])])
    const {world,branch,rev,connection,text,model,includeEntities,intent}=input
    const selected=current
    check(selected.kind!=='offline' && connection===selected.id,'E_CONNECTION')
    const view=worlds.read({world,branch,rev})
    check(view.heads[branch]===rev,'E_STALE')
    const original=view.tick
    if(input.at!==undefined && input.at!==original)Object.assign(view,worlds.readAt({world,branch,rev,at:input.at}))
    const scope=JSON.stringify([connection,model,world,branch,rev,view.tick,id(input.thread)])
    const history=conversation?.scope===scope?conversation.history:[]
    const prompt=buildPrompt(view,text,includeEntities,intent,history)
    let raw:string
    if (selected.kind==='agy') {
      check(model==='','E_CONNECTION')
      raw=await delegate(selected.path,selected.version,prompt,signal,selected.transport)
    } else if (selected.kind==='api') {
      check(account?.kind==='api' && model===account.model,'E_CONNECTION')
      raw=await responses(account.base,account.key,model,prompt,false,signal)
    } else {
      check(account?.kind==='chatgpt' && selected.models.some(m=>m.id===model),'E_CONNECTION')
      const session=await renew(account.session,signal)
      if (session!==account.session) {
        account.session=session
        await save({...await load(),saved:account})
      }
      raw=await responses(official,session.access,model,prompt,true,signal)
    }
    signal.throwIfAborted()
    const reply=parseReply(raw,view,prompt.source,includeEntities,intent)
    check(worlds.read({world,branch}).rev===rev,'E_STALE')
    if (reply.kind==='author') worlds.validateDraft({world,branch,rev,action:view.tick===original?reply:{kind:'date',tick:view.tick,edit:reply}})
    conversation=intent==='auto'?{scope,history:remember(history,text,reply)}:undefined
    return reply
  }
  return {
    status:async()=>current,
    cancel:async()=>cancel(),
    usage:async()=>shell.openExternal('https://chatgpt.com/settings/usage'),
    connect:options=>task(signal=>connect(options,signal)),
    compose:request=>task(signal=>compose(request,signal)),
    disconnect:()=>task(async()=>{
      const clear=current.kind==='offline' || current.kind==='chatgpt' || (current.kind==='api' && current.remembered)
      current={kind:'offline'}
      conversation=undefined
      account=undefined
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
