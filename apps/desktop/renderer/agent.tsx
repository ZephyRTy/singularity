import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ConnectionLog, BoundDraft, ComposeIntent, ComposeResult, Connect, Connection, FormSuggestion, WorldView, SourceRef, SourceOptions, SourceQuery } from '@singularity/contracts'
import { efforts, type Effort, type ModelOption } from '@singularity/contracts'
import { localForms } from '../../../packages/templates/src'
import type { ReviewController } from './review'
import type {ContextRef} from '@singularity/contracts'
import {Materials} from './materials'
import {ideasFor,type Idea} from '../../../packages/application/src/creation/ideas'
import './agent.css'

const api=window.singularity.agent
let current:Connection={kind:'offline'}
const listeners=new Set<()=>void>()
function publish(value:Connection) {
  current=value
  listeners.forEach(notify=>notify())
}
function subscribe(fn:()=>void) {
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
function snapshot(){return current}
export function useConnection(){return useSyncExternalStore(subscribe,snapshot)}
let restoring=true
void api.startup().catch(error=>({kind:'offline' as const,warning:'自动恢复失败，已保留本地配置。'+message(error)}))
  .then(connection=>{
    restoring=false
    publish(connection)
  })

const hints:Record<string,string>={
  E_SOURCE:'手稿引用失效，请重新选择原回复。',
  E_DEPENDENCY:'所选关系缺少主体、目标或持有人，请同时选择相关实体，或移除此关系。',
  E_SIZE:'所选原文过长，请减少本批条目。',
  E_GPT_BROWSER:'无法打开系统浏览器，请检查默认浏览器后重试。',
  E_GPT_GRANT:'ChatGPT 授权码已失效。请再次点击 Continue with ChatGPT，使用新打开的页面授权。',
  E_GPT_CLIENT:'OpenAI 未接受应用注册，请重新发起 ChatGPT 授权。',
  E_GPT_REQUEST:'OpenAI 未接受令牌交换参数。请记录此错误码和应用版本。',
  E_GPT_FORBIDDEN:'OpenAI 拒绝了令牌交换，请检查账号和网络访问权限。',
  E_GPT_TOKEN_NETWORK:'回调后无法连接 auth.openai.com，请检查网络或代理并重新授权。',
  E_GPT_EXCHANGE:'OpenAI 未能完成授权码交换。请关闭旧授权页后重新授权。',
  E_GPT_TOKEN_RESPONSE:'OpenAI 返回的授权信息不完整，请重新授权。',
  E_GPT_UNAVAILABLE:'OpenAI 授权服务暂时不可用，请稍后重试。',
  E_GPT_KEYS:'无法获取 OpenAI 验签公钥，请检查网络后重新授权。',
  E_GPT_IDENTITY:'ChatGPT 身份校验失败，请检查系统时间并重新授权。',
  E_GPT_ACCOUNT:'当前账号与原注册账号不同。如需更换，请点击「切换账号或工作区」。',
  E_GPT_WORKSPACE:'OpenAI 拒绝了当前工作区的授权。请切换账号或工作区，或请管理员核对登录和套餐使用权限。',
  E_GPT_REFRESH:'ChatGPT 会话刷新失败，请稍后重试。',
  E_GPT_EXPIRED:'ChatGPT 会话已失效。断开或清除已保存连接，再重新授权。',
  E_GPT_MODELS_NETWORK:'已保存授权，但无法连接 api.openai.com。请检查网络后点击「恢复已保存连接」。',
  E_GPT_MODELS:'已保存授权，但读取模型列表失败。请稍后点击「恢复已保存连接」。',
  E_HISTORY:'未能保存本地对话，请检查磁盘空间和用户数据目录的读写权限。',
  E_MODELS:'无法读取模型列表。可以继续使用原模型。',
  E_MODEL:'模型不可用，请刷新列表或切换模型。',
  E_EFFORT:'当前服务未接受此设置，请调整思考强度或使用默认设置。',
  E_ENDPOINT:'使用 HTTPS 地址，或本机 HTTP 地址。请移除用户信息、参数和片段。',
  E_CALLBACK:'无法启动本机授权回调，请检查本机回环网络权限。',
  E_DRAFT:'模型返回的草稿结构不完整，未写入世界。',
  E_DRAFT_DEFINITION:'模型返回的类型、属性或关系定义格式有误。',
  E_DRAFT_ASSUMPTIONS:'模型返回的假设列表格式有误。',
  E_DRAFT_EDITS:'模型没有返回可用的建档条目列表。',
  E_DRAFT_LIMIT:'模型返回的草稿超过 64 条，请分段整理。',
  E_DRAFT_COMMAND:'模型返回的实体、属性或关系指令格式有误。',
  E_DRAFT_EVIDENCE:'模型缺少有效的原文摘录。',
  E_DRAFT_BASIS:'模型未正确标明条目是原文明示还是推断。',
  E_DRAFT_EDIT:'模型返回的条目含有无效字段。',
  E_PROTECTED:'草稿尝试修改受世界规则保护的状态，请使用行动。', E_REF:'提案中的实体引用无效。', E_TYPE:'条目不符合当前世界模板。',
  E_INPUT:'请检查模型 ID、密钥和输入长度。', E_AUTH:'授权失败或已过期，请检查密钥或重新授权。',
  E_PLAN:'请核对个人订阅和推理权限。', E_PERMISSION:'委托要求额外权限，已停止。',
  E_PROVIDER:'服务不可用，请核对接口地址、网络与模型。', E_QUOTA:'额度不足或请求过于频繁，请检查用量。',
  E_VAULT:'无法使用系统加密存储。请检查系统密钥权限，或取消勾选记住 API 或 agy 连接。', E_CLI:'未找到支持安全委托的 agy，请检查安装位置和版本。',
  E_AGY_CHANGED:'agy 的 Google 账号已变化或无法核对。请核对 CLI 登录，切换账号时先清除原连接。',
  E_AGY_IDENTITY:'agy 未提供可核对的账号信息。取消勾选自动恢复后可仅连接本次。',
  E_AGY_LOGIN:`未检测到 Google 账号登录。请在终端运行 agy --settings '{"modelProvider":""}' login 后重试。`,
  E_AGY_PROVIDER:'agy 仍在使用 API 或其他服务。个人订阅入口只接受 Google 账号登录，请检查 CLI 版本和配置。',
  E_AGY_STATUS:`无法确认 agy 登录方式。请在终端运行 agy --settings '{"modelProvider":""}' login --status 检查。`,
  E_CANCELLED:'已取消。', E_TIMEOUT:'请求超时，请缩短原文后重试。',
  E_BUSY:'已有请求正在进行。', E_CONNECTION:'连接已变化，请重新选择。', E_SAVED:'本机已保存其他连接。请恢复或清除它，也可以取消勾选记住连接，仅本次使用。',
  E_NO_SAVED:'本机没有保存的连接。', E_STALE:'当前分支已经更新，请回到最新修订。',
  E_RESPONSE:'模型回复不完整或格式不受支持。', E_EVIDENCE:'模型提供的摘录无法在原文中核实，未写入世界。',
  E_SCOPE:'模型引用了未发送的实体。', E_CONTEXT:'实体目录过大，请取消附带目录。',
  E_NO_CHANGE:'这些设定已存在。', E_CONFLICT:'提案存在冲突，请拆分原文。', E_DUPLICATE:'提案含重复项，请核对名称。'
}
function message(error:unknown){
  const match=String(error).match(/\b(E_[A-Z_]+)\b(?::(\d{1,2}))?/)
  const code=match?.[1] || 'E_PROVIDER'
  const position=match?.[2]?'第 '+match[2]+(code==='E_DRAFT_DEFINITION'?' 项定义':' 条设定')+' · ':''
  return code+' · '+position+(hints[code] || '提案未通过世界规则校验，请调整原文或手动建档。')
}
function Provider({connection:c}:{connection:Exclude<Connection,{kind:'offline'}>}) {
  if (c.kind==='api') return <div>API · {c.model} · 按服务商计费<div>{c.base}</div></div>
  if (c.kind==='agy') return <div>Antigravity · agy {c.version} · {c.transport==='acp'?'ACP':'Headless'} · Google 账号登录<div>{c.path}</div></div>
  return <div>Using ChatGPT plan · {c.account} <button className="usage-link" type="button" onClick={()=>void api.usage()}>Manage usage ↗</button></div>
}

function ConnectionDiagnostics(){
  const [events,setEvents]=useState<ConnectionLog[]>([])
  const [error,setError]=useState('')
  const [confirm,setConfirm]=useState(false)
  async function refresh(clear=false){
    setConfirm(false)
    setError('')
    try {
      if(clear)await api.clearConnectionLogs()
      setEvents(await api.connectionLogs())
    }catch{setError('无法访问本机诊断记录。')}
  }
  return <details className="connection-diagnostics" onToggle={e=>{if(e.currentTarget.open)void refresh()}}>
    <summary>本机连接诊断</summary>
    <div className="model-actions">
      <span>最近 100 次操作</span>
      <button type="button" className="usage-link" onClick={()=>void refresh()}>刷新</button>
      {!!events.length && <button type="button" className="usage-link" onClick={()=>confirm?void refresh(true):setConfirm(true)}>
        {confirm?'确认清空连接记录':'清空连接记录'}</button>}
      {confirm && <button type="button" onClick={()=>setConfirm(false)}>取消</button>}
    </div>
    <pre>{error || events.map(e=>[new Date(e.started).toLocaleString('zh-CN'),e.operation,e.provider,e.result,
      e.elapsed+'ms','v'+e.version].join(' · ')).join('\n') || '暂无连接记录'}</pre>
  </details>
}

export function Connections() {
  const connection=useConnection()
  const [kind,setKind]=useState('api')
  const [confirmed,setConfirmed]=useState(false)
  const [autoRestore,setAutoRestore]=useState(true)
  const [pending,setPending]=useState('')
  const [error,setError]=useState('')
  async function configure(choice?:Connect) {
    setPending(choice?.kind ?? 'disconnect')
    setError('')
    try {
      publish(await (choice ? api.connect(choice) : api.disconnect()))
      setConfirmed(false)
    }
    catch (e) {publish(await api.status());setError(message(e))}
    finally {setPending('')}
  }
  return <section className="model-panel">
    <strong>AI 连接</strong>
    {restoring ? <div className="model-actions" role="status">正在恢复 AI 连接…
      <button className="btn-ob btn-ob-ghost" onClick={()=>void api.cancel()}>取消恢复</button>
    </div> : pending ? <div className="model-actions" role="status">
      {pending==='chatgpt'?'请在系统浏览器完成 ChatGPT 授权…':'正在更新连接…'}
      {pending!=='disconnect' && pending!=='preference' && <button className="btn-ob btn-ob-ghost" onClick={()=>void api.cancel()}>取消连接</button>}
      {pending==='chatgpt' && <div className="model-note">若浏览器提示 3p_login_workspace_scope_denied，请先取消连接，再点「切换账号或工作区」。</div>}
    </div> : connection.kind!=='offline' ? <>
      <Provider connection={connection}/>
      <div className="text-muted-ob">{connection.kind==='api' ? '仅完成配置，首次整理时验证接口。' : '仅在你发起整理时发送设定。'}
      {connection.kind==='chatgpt' ? connection.autoRestore?'启动时自动恢复。':'启动后需手动恢复。':
        connection.remembered?'启动时自动恢复。':'仅本次使用。'}
      {connection.kind==='agy'?'断开不影响 CLI 登录。':null}</div>
      {connection.kind==='chatgpt' && <label className="model-check">
        <input type="checkbox" checked={connection.autoRestore} onChange={e=>{
          setPending('preference')
          setError('')
          void api.autoRestore(e.target.checked).then(publish).catch(e=>setError(message(e))).finally(()=>setPending(''))
        }}/>启动时自动恢复并联网核对模型列表</label>}
      {(connection.kind==='chatgpt'||connection.remembered) && <div className="text-muted-ob">断开会清除本机保存的连接。</div>}
      <div><button className="btn-ob btn-ob-ghost" onClick={()=>void configure()}>断开连接</button></div>
    </> : <>
      {connection.warning && <div role="alert">{connection.warning}</div>}
      <select aria-label="连接方式" className="ob-select" value={kind} onChange={e=>{setKind(e.target.value);setConfirmed(false);setError('')}}>
        <option value="api">OpenAI API / 兼容网关</option>
        <option value="chatgpt">ChatGPT 官方订阅</option>
        <option value="agy">Google Antigravity · agy</option>
      </select>
      <form key={kind} autoComplete="off" onSubmit={event=>{
        event.preventDefault()
        const form=event.currentTarget
        const data=new FormData(form)
        if (kind==='api') {
          const key=String(data.get('key')).trim()
          form.querySelector<HTMLInputElement>('[name=key]')!.value=''
          void configure({kind,base:String(data.get('base')).trim(),model:String(data.get('model')).trim(),key,remember:data.has('remember')})
        } else if (kind==='chatgpt') void configure({kind,autoRestore})
        else void configure({kind:'agy',personalPlanConfirmed:data.has('confirmed'),remember:data.has('remember'),transport:data.get('transport')==='acp'?'acp':'headless'})
      }}>
        {kind==='api' ? <>
          <label>Responses API 基址<input className="ob-input" name="base" type="url" defaultValue="https://api.openai.com/v1" required
            onChange={e=>{e.target.form!.querySelector<HTMLInputElement>('[name=key]')!.value=''}}/></label>
          <div className="model-pair">
            <label>模型 ID<input className="ob-input" name="model" required maxLength={150}/></label>
            <label>API Key<input className="ob-input" type="password" name="key" required maxLength={4096} autoComplete="off"/></label>
          </div>
          <label className="model-check"><input type="checkbox" name="remember"/>加密保存 API 连接，启动时自动恢复</label>
          <div className="text-muted-ob">请核对基址。整理时将向该地址发送密钥和所选资料，按服务商计费。</div>
        </> : kind==='chatgpt' ? <>
          <div>将在系统浏览器授权并加密保存。整理会使用 ChatGPT 套餐额度，可能消耗额外点数。</div>
          <label className="model-check"><input type="checkbox" checked={autoRestore} onChange={e=>setAutoRestore(e.target.checked)}/>启动时自动恢复并联网核对模型列表</label>
        </> :
          <>
            <label>委托方式<select className="ob-input" name="transport">
              <option value="acp">ACP · 独立会话</option>
              <option value="headless">Headless · 单次委托</option>
            </select></label>
            <div className="text-muted-ob">仅使用 agy 登录的 Google 账号。此连接忽略 Gemini API Key，保留终端原有配置。</div>
            <label className="model-check"><input type="checkbox" name="remember" defaultChecked/>记住委托方式，启动时核对 agy 账号并自动恢复</label>
            <label className="model-check"><input type="checkbox" required name="confirmed" checked={confirmed}
              onChange={e=>setConfirmed(e.target.checked)}/>我已核对 Google 账号和个人套餐。委托会消耗账号额度，资料可能留在 CLI 会话历史中。</label>
          </>}
        <div className="model-actions">
          <button className="btn-ob btn-ob-canon">{kind==='api'?'使用 API':kind==='chatgpt'?'Continue with ChatGPT':'检测并使用 agy'}</button>
          {kind==='chatgpt' && <button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void configure({kind,newAccount:true,autoRestore})}>切换账号或工作区</button>}
          <button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void configure({kind:'restore'})}>恢复已保存连接</button>
          <button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void configure()}>清除已保存连接</button>
        </div>
      </form>
    </>}
    {error && <div role="alert">{error}</div>}
    <ConnectionDiagnostics/>
  </section>
}

type Turn = {
  text:string
  intent:ComposeIntent
  provider:string
  started:number
  thread:string
  query?:SourceQuery
} & ({phase:'options',options:SourceOptions} | {phase:'items',version:number,labels:string[]} |
  {phase:'waiting'} | {phase:'failed',error:string} | {phase:'done',reply:ComposeResult})

function isBreakdown(text:string) {
  return !/创建|设计|生成|创作|[：:\n]/.test(text) && /拆解|拆分|提取|抽取|列出|整理/.test(text) &&
    /实体|图谱|人物|组织|国家|派系|角色|设定/.test(text)
}

export function useConversation(view:WorldView,review:ReviewController,initialText='') {
  // A phrase belongs to the preview on screen when typing started.
  const typedFor=useRef<string|undefined>(undefined)
  const pasted=useRef(false)
  const [text,setText]=useState(initialText)
  const [intent,setIntent]=useState<ComposeIntent>('auto')
  const [turns,setTurns]=useState<Turn[]>([])
  const [ideas,setIdeas]=useState<Idea[]>([])
  const [pinned,attach]=useState<{ref:ContextRef,label:string,sourceRef?:SourceRef}>()
  function rememberIdeas(items:Idea[]){
    if(!items.length)return
    setIdeas(prev=>Array.from(new Map([...prev,...items].map(i=>[i.kind+'\n'+i.quote,i])).values()).slice(-32))
  }
  useEffect(()=>{
    if(review.card?.issue==='E_PAUSED' || review.card?.changes[0]?.startsWith('已从 v'))
      setIdeas(review.card.ideas)
  },[review.card,turns.length])
  const [topic,setTopic]=useState<{id:string,connection:string,model:string,clarifying:boolean}>()
  const [directoryFor,setDirectoryFor]=useState<string>()
  const [choice,setChoice]=useState<{connection:string,model:string,effort?:Effort}>()
  const [catalog,setCatalog]=useState<{connection:string,list:ModelOption[],error?:string,loading?:boolean}>()
  const connection=useConnection()
  const include=connection.kind!=='offline' && directoryFor===connection.id
  function setInclude(enabled:boolean) {
    setDirectoryFor(enabled && connection.kind!=='offline'?connection.id:undefined)
  }
  const sending=useRef(false)
  const textarea=useRef<HTMLTextAreaElement>(null)
  const binding=connection.kind==='offline'?'':connection.id
  useEffect(()=>{attach(undefined)},[binding])
  const selected=choice?.connection===binding?choice:undefined
  const loaded=catalog?.connection===binding?catalog:undefined
  const models=connection.kind==='chatgpt'?connection.models:loaded?.list??[]
  const fallback=connection.kind==='api'?connection.model:connection.kind==='chatgpt'?connection.models[0]!.id:''
  const model=selected?.model??fallback
  const active=models.find(m=>m.id===model)
  const levels=active?.efforts??(connection.kind==='agy'?[]:efforts)
  const effort=selected?.effort
  const loading=!!loaded?.loading
  function select(model:string,level?:Effort){
    review.park()
    attach(undefined)
    setIdeas([])
    const available=models.find(m=>m.id===model)?.efforts
    setChoice({connection:binding,model,effort:level??(connection.kind==='agy'?available?.[0]:undefined)})
    setTopic(undefined)
  }
  async function loadModels(){
    if(!binding||loading||sending.current)return
    setCatalog({connection:binding,list:models,loading:true})
    try {
      const list=await api.models(binding)
      setCatalog({connection:binding,list})
      if(connection.kind==='agy' && model && !list.some(m=>m.id===model && (!effort||m.efforts?.includes(effort))))select('')
    }catch(e){
      setCatalog({connection:binding,list:models,error:message(e)})
    }
  }
  const context=!pinned && connection.kind!=='offline' && intent==='auto' && topic?.connection===connection.id &&
    topic.model===model?topic:undefined
  function newTopic() {
    review.park()
    attach(undefined)
    setIdeas([])
    setTopic(undefined)
    textarea.current?.focus()
  }
  function reset(keepInput:boolean,release=true,completed?:Idea) {
    attach(undefined)
    if(release)review.park()
    if(completed)setIdeas(list=>list.filter(i=>i!==completed))
    else if(release)setIdeas([])
    setTurns([])
    setTopic(undefined)
    setInclude(false)
    if (!keepInput || !text) {
      setText('')
      setIntent('auto')
    }
  }
  function type(next:string){
    if(!text)typedFor.current=pasted.current?undefined:review.card?.proposal?.id
    if(pasted.current || !next)typedFor.current=undefined
    pasted.current=false
    setText(next)
    if(!next)setIntent('auto')
  }
  function fill(source:string,task:ComposeIntent) {
    attach(undefined)
    typedFor.current=undefined
    setText(source)
    setIntent(task)
    requestAnimationFrame(()=>{
      textarea.current?.focus()
      textarea.current?.setSelectionRange(source.length,source.length)
    })
  }
  function queryFor(sourceRef:SourceRef):SourceQuery{
    return {world:view.world,branch:view.branch,rev:view.rev,at:view.tick,sourceRef}
  }
  const latest=turns.at(-1)
  const confirmation=intent==='auto' && !!review.card && text===review.card.phrase
  const localRequest=intent==='auto' && (isBreakdown(text)||confirmation)
  async function send(explicit?:SourceRef,additional?:Turn) {
    if (sending.current || review.busy) return
    if(!explicit && !additional && confirmation){
      if(!typedFor.current || review.card?.proposal?.id!==typedFor.current || !review.ready){
        review.fail(Error('E_CONFIRM'))
        return
      }
      setText('')
      review.approve(text)
      return
    }
    if(!explicit && !additional && review.card && intent==='auto' &&
        (/^(好|好的|可以|同意|不同意|不用|不要|否|确认|落墨|确认落墨|不确认)[。！! ]*$/.test(text.trim()) ||
          /确认把这份提案落墨到/.test(text))){
      review.fail(Error('E_CONFIRM'))
      return
    }
    const instruction=additional?.text??(explicit?'拆解实体':text)
    const local=!additional && (explicit || localRequest)
    const previous=latest?.thread===topic?.id ? latest : undefined
    const ref=explicit??additional?.query?.sourceRef??(local && pinned?
      pinned.sourceRef:local?
      (previous?.phase==='done' && previous.reply.kind==='answer'?previous.reply.sourceRef:previous?.query?.sourceRef):undefined)
    const query=ref?queryFor(ref):undefined
    const task=query?'extract':intent
    if (!instruction.trim() || (!local && (loading || connection.kind==='offline'))) return
    const thread=additional?.thread??review.card?.thread??context?.id??(local?topic?.id:undefined)??crypto.randomUUID()
    const provider=local?'本机':(connection.kind==='agy'?'agy':connection.kind==='api'?'API':'ChatGPT')+' · '+(active?.name??model)
      +(effort?' · '+levelLabels[effort]:'')
    const auto=!query && task==='auto' && review.enabled && !local
    const amend=auto?review.amend:undefined
    const turn:Turn={text:instruction,intent:task,provider,started:Date.now(),phase:'waiting',thread,query}
    sending.current=true
    setTurns(list=>[...list,turn])
    if(!explicit && !additional){
      setText('')
      setIntent('auto')
    }
    if(!local)setInclude(false)
    if(!additional)attach(undefined)
    textarea.current?.focus()
    function finish(result:Turn) {
      setTurns(list=>list.map(item=>item===turn?result:item))
    }
    try {
      if(local && !query){
        if(pinned){
          finish({...turn,phase:'done',reply:{kind:'clarify',question:'本机拆解需要当前修订和时刻的手稿。请在素材库里打开手稿，点击「本机拆解实体」。',candidates:[]}})
          return
        }
        if(review.card){
          finish({...turn,phase:'items',version:review.card.versions[0]??review.card.version,labels:review.card.items.map(i=>i.group+' · '+i.label)})
          return
        }
        finish({...turn,phase:'done',reply:{kind:'clarify',question:'请在要拆解的手稿下点击「拆解实体」，或选择「用作整理原文」。',candidates:[]}})
        return
      }
      if(query){
        const options=await api.inspectSource(query)
        if(local || options.groups.length){
          finish({...turn,phase:'options',options})
          return
        }
      }
      if(connection.kind==='offline')throw Error('E_CONNECTION')
      if(amend)review.replace(null)
      const {review:next,ideas:suggestions,...reply}=await api.compose({world:view.world,branch:view.branch,rev:view.rev,connection:connection.id,
        model,...(effort?{effort}:{}),text:instruction,includeEntities:include,intent:task,thread,at:view.tick,
        ...(pinned && !query && task==='auto'?{reference:pinned.ref}:{}),
        ...(query?{sourceRef:query.sourceRef}:{}),...(amend?{amend}:auto?{reviewTarget:review.target}:{})})
      if(next)review.replace(next)
      else if(amend)await review.restore()
      if(!query && task==='auto'){
        rememberIdeas((suggestions??[]).filter(i=>reply.kind!=='chronicle' || i.kind!=='note'))
      }
      if(query && reply.kind==='author'){
        finish({...turn,phase:'options',options:await api.inspectSource(query)})
        return
      }
      if(!query)setTopic(task==='auto' && !pinned?{id:thread,connection:connection.id,model,clarifying:reply.kind==='clarify'}:undefined)
      finish({...turn,phase:'done',reply})
    } catch(e) {
      if(amend)await review.restore()
      if(auto && String(e).includes('E_EVIDENCE'))rememberIdeas(ideasFor(instruction,'作者原文'))
      finish({...turn,phase:'failed',error:message(e)})
    }
    finally {sending.current=false}
  }
  return {text,type,markPaste:()=>{pasted.current=true},intent,setIntent,turns,include,setInclude,connection,model,select,textarea,context,newTopic,
    pinned,attach,draftId:review.card?.draftId,canReopen:review.enabled,
    reopen:(id:string)=>{reset(true,false);setIntent('auto');void review.reopen(id)},
    ideas,inspectManuscript:(text:string)=>rememberIdeas(ideasFor(text,'已存手稿')),
    dismissIdea:(idea:Idea)=>setIdeas(list=>list.filter(i=>i!==idea)),
    effort,levels,active,models,loading,loadModels,modelError:loaded?.error,
    pending:latest?.phase==='waiting'||review.busy,send,fill,reset,localRequest,queryFor,confirmation,
    amending:!!review.card && intent==='auto' && review.enabled}
}

export type ConversationState=ReturnType<typeof useConversation>

function Waiting({started}:{started:number}) {
  const [seconds,setSeconds]=useState(0)
  const [cancelling,setCancelling]=useState(false)
  useEffect(()=>{
    const id=setInterval(()=>setSeconds(Math.floor((Date.now()-started)/1000)),1000)
    return ()=>clearInterval(id)
  },[started])
  return <div className="ai-wait">
    <span className="ai-spinner" aria-hidden="true"/>
    <span role="status">{cancelling?'正在取消…':'等待回复…'}</span>
    <span className="mono" aria-hidden="true">{seconds} 秒</span>
    <button type="button" className="btn-ms btn-ms-ghost" disabled={cancelling}
      onClick={()=>{setCancelling(true);void api.cancel().catch(()=>setCancelling(false))}}>
      取消请求
    </button>
  </div>
}

export function Conversation({view,chat,ready,write,canEdit,openForm,record}:{
  view:WorldView,chat:ConversationState,ready:(draft:BoundDraft)=>void,write:(text:string,ref?:SourceRef)=>void,canEdit:boolean
  record:(note:Extract<ComposeResult,{kind:"chronicle"}>)=>void
  openForm:(form:FormSuggestion)=>void
}) {
  const response=useRef<HTMLDivElement>(null)
  const latest=chat.turns.at(-1)
  useLayoutEffect(()=>{
    const node=response.current
    const feed=node?.closest('.manuscript-feed')
    if (!node || !feed) return
    // Keep the pending row visible, then start long replies at their first line.
    if (latest?.phase==='waiting') feed.scrollTop=feed.scrollHeight
    else node.scrollIntoView({block:'nearest'})
  },[latest])
  if (!latest) return null
  return <section className="ai-thread" role="log" aria-label="本次 AI 对话" aria-live="polite">
    {chat.turns.map((turn,i)=>{
      const reply=turn.phase==='done'?turn.reply:undefined
      const recover=!turn.query && (turn.phase==='failed' || reply?.kind==='clarify')
      const source=turn.query?.sourceRef
      const original=source?chat.turns.findIndex(t=>t.phase==='done' && t.reply.kind==='answer' && t.reply.sourceRef?.id===source.id):-1
      return <article className="ai-turn" key={i} id={'ai-turn-'+i}>
        <div className="ai-request">
          <div className="turn-meta">你{source && (original>=0?
            <button type="button" className="usage-link" onClick={()=>document.getElementById('ai-turn-'+original)?.scrollIntoView()}>
              引用第 {original+1} 轮手稿 v{source.version}</button>:' · 引用手稿 v'+source.version)}</div>
          <p className="turn-narrative">{turn.text}</p>
        </div>
        <div className="ai-reply" ref={turn===latest?response:null}>
          <div className="turn-meta"><strong>{turn.provider}</strong>
            {reply?.kind==='answer'?'创作手稿':reply?.kind==='author'?'建档草稿':reply?.kind==='clarify'?'需要补充':reply?.kind==='form'?'待核对':''}
          </div>
          {turn.phase==='options' && turn.query && <CandidatePicker query={turn.query} options={turn.options}
            instruction={turn.text} disabled={chat.pending||!canEdit} ready={ready}
            supplement={chat.connection.kind!=='offline'?ref=>void chat.send(undefined,{...turn,query:{...turn.query!,sourceRef:ref}}):undefined}/>}
          {turn.phase==='items' && <div className="candidate-group">
            <strong>提案 v{turn.version} · 已识别 {turn.labels.length} 项</strong>
            {turn.labels.map((label,index)=><div key={index}>{label}</div>)}
          </div>}
          {turn.phase==='waiting' && <Waiting started={turn.started}/>}
          {turn.phase==='failed' && <p role="alert" className="turn-narrative ai-error-text">{turn.error}</p>}
          {reply?.kind==='clarify' && <>
            <p className="turn-narrative">{reply.question}</p>
            {reply.candidates.map(id=><div key={id} className="model-note">{view.nodes.find(n=>n.id===id)?.name} · <span className="mono">{id.slice(0,10)}</span></div>)}
          </>}
          {(recover || (!turn.query && turn.phase==='failed' && /^(E_DRAFT|E_EVIDENCE)/.test(turn.error))) && <div className="model-actions">
            {!turn.query && turn.phase==='failed' && /^(E_DRAFT|E_EVIDENCE)/.test(turn.error) &&
              <button type="button" className="btn-ms btn-ms-ghost" disabled={chat.pending||!canEdit}
                title="把原文带到批量建档，不再调用模型"
                onClick={()=>ready({kind:'author',text:turn.text,draft:{kind:'draft',edits:[],assumptions:[]}})}>
                手动整理原文
              </button>}
            {recover && <button type="button" className="btn-ms btn-ms-ghost"
              disabled={chat.pending || !!chat.text} title={chat.text?'请先处理输入框中的内容':'填入原文，可修改后再发送'}
              onClick={()=>{if (reply) chat.newTopic();chat.fill(turn.text,turn.intent)}}>{reply?'重写原文':'填回原文'}</button>}
          </div>}
          {reply?.kind==='chronicle' && <>
            <p className="turn-narrative">{reply.title}</p>
            <div className="model-actions"><button type="button" className="btn-ms btn-ms-primary" disabled={chat.pending}
              onClick={()=>record(reply)}>核对纪事</button></div>
          </>}
          {reply?.kind==='form' && <>
            <p className="turn-narrative">请核对「{reply.label}」的对象和参数，预览后再决定是否落墨。</p>
            <div className="model-actions"><button type="button" className="btn-ms btn-ms-primary" disabled={chat.pending}
              onClick={()=>openForm(reply)}>核对{reply.label}</button></div>
          </>}
          {reply?.kind==='answer' && <>
            <p className="turn-narrative">{reply.text}</p>
            {reply.warning && <div className="model-note">{reply.warning}</div>}
            <div className="model-actions">
              <button type="button" className="btn-ms btn-ms-primary" disabled={chat.pending}
                onClick={()=>write(reply.text,reply.sourceRef)}>编辑手稿</button>
              {reply.sourceRef && <button type="button" className="btn-ms btn-ms-ghost" disabled={chat.pending}
                title="引用此版本，先在本机查看已有候选" onClick={()=>void chat.send(reply.sourceRef)}>拆解实体</button>}
            </div>
          </>}
          {reply?.kind==='author' && <>
            <p className="turn-narrative">已整理 {reply.draft.edits.length} 条设定，尚未落墨。</p>
            <div className="model-actions">
              {canEdit ? <button type="button" className="btn-ms btn-ms-primary" disabled={chat.pending}
                onClick={()=>ready(reply)}>核对草稿</button> : <span className="model-note">请先在「批量建档」处理现有草稿。</span>}
            </div>
          </>}
        </div>
      </article>
    })}
  </section>
}

const levelLabels:Record<Effort,string>={none:'关闭',minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'超高',max:'最大'}

function ModelPicker({chat}:{chat:ConversationState}){
  const {connection:c,model,models,levels,select,effort,loading,pending}=chat
  const [custom,setCustom]=useState('')
  if(c.kind==='offline')return null
  const label=chat.active?.name||model||'默认模型'
  return <>
    <button type="button" className="model-toggle" aria-label="模型与思考强度" title={label}
      popoverTarget="model-picker" disabled={pending} onClick={()=>{
        if(c.kind==='agy' && !models.length && !loading)void chat.loadModels()
      }}>{label} · {effort?levelLabels[effort]:'默认'} ▾</button>
    <div id="model-picker" className="composer-tools model-picker ms-scope" popover="auto">
      <div className="flex-between"><strong>模型与思考强度</strong>
        {c.kind!=='chatgpt' && <button type="button" className="usage-link" disabled={loading||pending}
          onClick={()=>void chat.loadModels()}>{loading?'正在读取…':models.length?'刷新列表':'获取模型列表'}</button>}</div>
      <label>模型<select aria-label="本次模型" value={model} disabled={loading||pending}
        onChange={e=>select(e.target.value)}>
        {c.kind==='agy' && <option value="">跟随 agy 默认模型</option>}
        {c.kind==='api' && [...new Set([c.model,model])].filter(id=>!models.some(m=>m.id===id)).map(id=><option key={id} value={id}>{id}</option>)}
        {models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
      {c.kind==='api' && <div className="model-custom">
        <input placeholder="或输入其他模型 ID" aria-label="其他模型 ID" maxLength={150} value={custom}
          onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>setCustom(e.target.value)}/>
        <button type="button" className="usage-link" disabled={loading||pending||!/^[a-zA-Z0-9._:/-]{1,150}$/.test(custom.trim())}
          onClick={()=>{select(custom.trim());setCustom('')}}>使用</button>
      </div>}
      <label>思考强度<select aria-label="思考强度" disabled={pending||loading||!levels.length} value={effort??''}
        onChange={e=>select(model,(e.target.value||undefined) as Effort|undefined)}>
        {(!levels.length||c.kind!=='agy') && <option value="">服务默认</option>}
        {levels.map(level=><option key={level} value={level}>{levelLabels[level]} · {level}</option>)}
      </select></label>
      <span className="model-note">{c.kind==='agy'?'按账号可用的模型版本选择。':'支持的强度由模型决定，不确定时选服务默认。'}切换后开始新话题，费用和耗时可能变化。</span>
      {chat.modelError && <span role="alert">{chat.modelError}</span>}
    </div>
  </>
}

export function Composer({view,chat,openForm}:{view:WorldView,chat:ConversationState,openForm:(key:string)=>void}) {
  const {connection:c,intent,setIntent,pending:busy,include,setInclude}=chat
  const tools=useRef<HTMLDivElement>(null)
  const offline=c.kind==='offline'
  return <div className="ai-compose">
    {chat.pinned && <button type="button" className="source-tag context-ref" aria-label="移除本次引用"
      title={chat.pinned.label} onClick={()=>chat.attach(undefined)}>引用 · {chat.pinned.label.slice(0,42)} ×</button>}
    {intent==='extract' && <button type="button" className="source-tag" onClick={()=>setIntent('auto')}
      aria-label="取消从手稿提取">从手稿提取 ×</button>}
    <textarea ref={chat.textarea} className="composer-textarea" rows={3} value={chat.text}
      aria-label="输入世界设定" maxLength={8192}
      placeholder={busy?'可以先写下一条，收到回复后再发送。':chat.context?.clarifying?'直接回答上面的问题，无需重复原文。':'写下设定，或告诉我你想创作、修改或试演什么…'}
      onPaste={chat.markPaste} onDrop={chat.markPaste} onChange={e=>chat.type(e.target.value)}/>
    <div className="ai-send">
      <button type="button" className="tools-toggle" popoverTarget="composer-tools" disabled={busy}>
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M8 2.5v11M2.5 8h11"/>
        </svg>工具
      </button>
      {intent==='auto' && <Materials view={view} chat={chat}/>}
      {!offline && <ModelPicker key={c.id} chat={chat}/>}
      {(chat.amending || chat.context) && !busy && <button type="button" className="source-tag" onClick={chat.newTopic}
        aria-label="开始新话题" title={chat.amending?'暂存当前提案，开始新话题。':'发送时附带最近最多 6 轮对话。点击开始新话题，保留上方记录和输入。'}>
        {chat.amending?'修改提案':chat.context?.clarifying?'接着回答':'带上文'} ×</button>}
      {include && <button type="button" className="source-tag" disabled={busy} onClick={()=>setInclude(false)}
        aria-label="移除实体目录">实体目录 ×</button>}
      {offline && !chat.localRequest ?
        <button type="button" className="btn-ms btn-ms-primary" data-compose
          onClick={()=>document.querySelector<HTMLDialogElement>('#dialog-settings')?.showModal()}>连接 AI</button> :
        <button type="button" className="btn-ms btn-ms-primary" data-compose disabled={busy || chat.loading || !chat.text.trim()}
          title={chat.confirmation?'仅在本机确认当前提案':chat.localRequest?'本机拆解，不发送正文':'发送本条和模板结构'+(chat.pinned?'、本次引用':'')+(chat.amending?'、获准的已选条目及必要定义':chat.context?'、近期对话':'')+(include?'及实体目录':'')+'，取消仍可能计费'}
          onClick={()=>void chat.send()}>发送</button>}
    </div>
    <div id="composer-tools" popover="auto" className="composer-tools ms-scope" ref={tools}>
      {(()=>{
        const all=localForms(view)
        const editOrder=['add','link','author','revise','relation','remove']
        const timeOrder=['note','advance','move','calendar','fork']
        const groups=[
          {title:'世界行动',items:all.filter(i=>!editOrder.includes(i.key) && !timeOrder.includes(i.key) && i.key!=='define')},
          {title:'设定与档案',items:editOrder.map(k=>all.find(i=>i.key===k)).filter((i):i is NonNullable<typeof i>=>!!i)},
          {title:'时间与分支',items:timeOrder.map(k=>all.find(i=>i.key===k)).filter((i):i is NonNullable<typeof i>=>!!i)},
          {title:'世界模型',items:all.filter(i=>i.key==='define')}
        ].filter(g=>g.items.length>0)
        return groups.map(group=><div key={group.title} className="tools-group">
          <div className="tools-heading">{group.title}</div>
          <div className="tool-grid">
            {group.items.map(item=><button type="button" key={item.key} disabled={busy}
              className={item.key==='remove'?'is-destructive':undefined}
              onClick={()=>{tools.current?.hidePopover();openForm(item.key)}}>{item.label}</button>)}
          </div>
        </div>)
      })()}
      {!offline && <div className="send-options">
        {!!view.nodes.length && <label className="model-check"><input type="checkbox" checked={include} disabled={busy}
          onChange={e=>setInclude(e.target.checked)}/>本次附带原文提及的实体目录</label>}
        <div className="model-note">发送本条和模板结构。{chat.amending?'修改提案时附带获准的已选条目和必要定义，不附带历史对话。':'延续话题时附带最近最多 6 轮对话。'}目录仅含匹配对象的名称、类型与 ID，仅附带一次。取消请求仍可能计费。</div>
      </div>}
    </div>
  </div>
}

function CandidatePicker({query,options,instruction,disabled,ready,supplement}:{
  query:SourceQuery,options:SourceOptions,instruction:string,disabled:boolean,
  ready:(draft:BoundDraft)=>void,supplement?:(ref:SourceRef)=>void
}){
  const [selected,setSelected]=useState(options.selected)
  const [error,setError]=useState('')
  const [working,setWorking]=useState(false)
  const [paragraphs,setParagraphs]=useState<number[]>([])
  const categories=instruction.match(/人物|角色|国家|组织|派系|城市|行会/g)?.map(word=>word==='角色'?'人物':word)
  const groups=options.groups.map(g=>({...g,items:g.items.filter(i=>!categories ||
    (i.category && categories.some(c=>i.category!.includes(c))))})).filter(g=>g.items.length)
  const visible=groups.flatMap(g=>g.items.map(i=>i.index))
  const picked=selected.filter(i=>visible.includes(i))
  function toggle(indices:number[],on:boolean){
    setError('')
    setSelected(prev=>on?[...new Set([...prev,...indices])]:prev.filter(i=>!indices.includes(i)))
  }
  async function select(){
    setWorking(true)
    try{ready(await api.selectSource({...query,selected:picked}))}
    catch(e){setError(message(e))}
    finally{setWorking(false)}
  }
  async function extract(){
    setWorking(true)
    try{
      const ref=await api.excerptSource({...query,paragraphs,instruction})
      supplement?.(ref)
    }catch(e){setError(message(e))}
    finally{setWorking(false)}
  }
  return <section className="candidate-list" aria-label="手稿拆解">
    <div className="model-note">{options.origin} · 已识别 {visible.length} 项 · 已选 {picked.length} 项</div>
    {groups.map(group=>{
      const ids=group.items.map(i=>i.index)
      return <div key={group.label} className="candidate-group">
        <label><input type="checkbox" checked={ids.every(i=>picked.includes(i))}
          onChange={e=>toggle(ids,e.target.checked)}/><strong>{group.label}</strong></label>
        {group.items.map(item=><label key={item.index}>
          <input type="checkbox" checked={picked.includes(item.index)} onChange={e=>toggle([item.index],e.target.checked)}/>
          {item.label}
        </label>)}
      </div>
    })}
    {error && <p role="alert">{error}</p>}
    {visible.length>0?<button type="button" className="btn-ms btn-ms-primary"
      disabled={disabled||working||!picked.length} onClick={()=>void select()}>核对所选草稿</button>:
      <div className="model-note">未找到对应候选。{!supplement?'连接 AI 后可以补充提取。':''}</div>}
    {!!options.paragraphs.length && supplement && <details>
      <summary>还有遗漏？选择原文段落补充提取</summary>
      <div className="candidate-group">
        {options.paragraphs.map((line,i)=><label key={i}>
          <input type="checkbox" checked={paragraphs.includes(i)} onChange={e=>setParagraphs(e.target.checked?
            [...paragraphs,i]:paragraphs.filter(n=>n!==i))}/>
          第 {i+1} 段 · {line}{line.length===40?'…':''}
        </label>)}
      </div>
      <button type="button" className="btn-ms btn-ms-ghost" disabled={disabled||working||!paragraphs.length}
        onClick={()=>void extract()}>发送选中段落和拆解要求（可能计费）</button>
    </details>}
  </section>
}
