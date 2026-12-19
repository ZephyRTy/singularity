import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AuthorAction, ComposeIntent, ComposeResult, Connect, Connection, FormSuggestion, WorldView } from '@singularity/contracts'
import { localForms } from '../../../packages/templates/src'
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
void api.status().then(publish)

const hints:Record<string,string>={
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
  E_ENDPOINT:'使用 HTTPS 地址，或本机 HTTP 地址。请移除用户信息、参数和片段。',
  E_CALLBACK:'无法启动本机授权回调，请检查本机回环网络权限。', E_DRAFT:'模型返回的条目格式有误，请调整原文后再试。',
  E_PROTECTED:'草稿尝试修改受世界规则保护的状态，请使用行动。', E_REF:'提案中的实体引用无效。', E_TYPE:'条目不符合当前世界模板。',
  E_INPUT:'请检查模型 ID、密钥和输入长度。', E_AUTH:'授权失败或已过期，请检查密钥或重新授权。',
  E_PLAN:'请核对个人订阅和推理权限。', E_PERMISSION:'委托要求额外权限，已停止。',
  E_PROVIDER:'服务不可用，请核对接口地址、网络与模型。', E_QUOTA:'额度不足或请求过于频繁，请检查用量。',
  E_VAULT:'无法使用系统加密存储，请检查系统密钥权限。', E_CLI:'未找到支持安全委托的 agy，请检查安装位置和版本。',
  E_AGY_LOGIN:`未检测到 Google 账号登录。请在终端运行 agy --settings '{"modelProvider":""}' login 后重试。`,
  E_AGY_PROVIDER:'agy 仍在使用 API 或其他服务。个人订阅入口只接受 Google 账号登录，请检查 CLI 版本和配置。',
  E_AGY_STATUS:`无法确认 agy 登录方式。请在终端运行 agy --settings '{"modelProvider":""}' login --status 检查。`,
  E_CANCELLED:'已取消。', E_TIMEOUT:'请求超时，请缩短原文后重试。',
  E_BUSY:'已有请求正在进行。', E_CONNECTION:'连接已变化，请重新选择。', E_SAVED:'已有保存的连接，请先恢复或清除。',
  E_NO_SAVED:'本机没有保存的连接。', E_STALE:'当前分支已经更新，请回到最新修订。',
  E_RESPONSE:'模型回复不完整或格式不受支持。', E_EVIDENCE:'摘录与原文不一致，请补充更明确的表述。',
  E_SCOPE:'模型引用了未发送的实体。', E_CONTEXT:'实体目录过大，请取消附带目录。',
  E_NO_CHANGE:'这些设定已存在。', E_CONFLICT:'提案存在冲突，请拆分原文。', E_DUPLICATE:'提案含重复项，请核对名称。'
}
function message(error:unknown){
  const code=String(error).match(/\bE_[A-Z_]+\b/)?.[0] || 'E_PROVIDER'
  return code+' · '+(hints[code] || '提案未通过世界规则校验，请调整原文或手动建档。')
}
function Provider({connection:c}:{connection:Exclude<Connection,{kind:'offline'}>}) {
  if (c.kind==='api') return <div>API · {c.model} · 按服务商计费<div>{c.base}</div></div>
  if (c.kind==='agy') return <div>Antigravity · agy {c.version} · {c.transport==='acp'?'ACP':'Headless'} · Google 账号登录<div>{c.path}</div></div>
  return <div>Using ChatGPT plan · {c.account} <button className="usage-link" type="button" onClick={()=>void api.usage()}>Manage usage ↗</button></div>
}

export function Connections() {
  const connection=useConnection()
  const [kind,setKind]=useState('api')
  const [confirmed,setConfirmed]=useState(false)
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
    {pending ? <div className="model-actions" role="status">
      {pending==='chatgpt'?'请在系统浏览器完成 ChatGPT 授权…':'正在更新连接…'}
      {pending!=='disconnect' && <button className="btn-ob btn-ob-ghost" onClick={()=>void api.cancel()}>取消连接</button>}
      {pending==='chatgpt' && <div className="model-note">若浏览器提示 3p_login_workspace_scope_denied，请先取消连接，再点「切换账号或工作区」。</div>}
    </div> : connection.kind!=='offline' ? <>
      <Provider connection={connection}/>
      <div className="text-muted-ob">{connection.kind==='api' ? '仅完成配置，首次整理时验证接口。' : '仅在你发起整理时发送设定。'}
      {connection.kind==='agy' ? '断开不影响 CLI 登录。' : connection.kind==='api' && !connection.remembered ? '关闭应用即忘记密钥。' : '断开会清除本机保存的授权。'}</div>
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
        } else if (kind==='chatgpt') void configure({kind})
        else void configure({kind:'agy',personalPlanConfirmed:data.has('confirmed'),transport:data.get('transport')==='acp'?'acp':'headless'})
      }}>
        {kind==='api' ? <>
          <label>Responses API 基址<input className="ob-input" name="base" type="url" defaultValue="https://api.openai.com/v1" required
            onChange={e=>{e.target.form!.querySelector<HTMLInputElement>('[name=key]')!.value=''}}/></label>
          <div className="model-pair">
            <label>模型 ID<input className="ob-input" name="model" required maxLength={150}/></label>
            <label>API Key<input className="ob-input" type="password" name="key" required maxLength={4096} autoComplete="off"/></label>
          </div>
          <label className="model-check"><input type="checkbox" name="remember"/>用系统加密存储记住连接</label>
          <div className="text-muted-ob">请核对基址。整理时将向该地址发送密钥和所选资料，按服务商计费。</div>
        </> : kind==='chatgpt' ? <div>将在系统浏览器授权并加密保存。整理会使用 ChatGPT 套餐额度，可能消耗额外点数。</div> :
          <>
            <label>委托方式<select className="ob-input" name="transport">
              <option value="acp">ACP · 独立会话</option>
              <option value="headless">Headless · 单次委托</option>
            </select></label>
            <div className="text-muted-ob">仅使用 agy 登录的 Google 账号。此连接忽略 Gemini API Key，保留终端原有配置。</div>
            <label className="model-check"><input type="checkbox" required name="confirmed" checked={confirmed}
              onChange={e=>setConfirmed(e.target.checked)}/>我已核对 Google 账号和个人套餐。委托会消耗账号额度，资料可能留在 CLI 会话历史中。</label>
          </>}
        <div className="model-actions">
          <button className="btn-ob btn-ob-canon">{kind==='api'?'使用 API':kind==='chatgpt'?'Continue with ChatGPT':'检测并使用 agy'}</button>
          {kind==='chatgpt' && <button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void configure({kind,newAccount:true})}>切换账号或工作区</button>}
          <button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void configure({kind:'restore'})}>恢复已保存连接</button>
          <button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void configure()}>清除已保存连接</button>
        </div>
      </form>
    </>}
    {error && <div role="alert">{error}</div>}
  </section>
}

type Turn = {
  text:string
  intent:ComposeIntent
  provider:string
  started:number
} & ({phase:'waiting'} | {phase:'failed',error:string} | {phase:'done',reply:ComposeResult})

export function useConversation(view:WorldView,initialText='') {
  const [text,setText]=useState(initialText)
  const [intent,setIntent]=useState<ComposeIntent>('auto')
  const [turns,setTurns]=useState<Turn[]>([])
  const [topic,setTopic]=useState<{id:string,connection:string,model:string,clarifying:boolean}>()
  const [directoryFor,setDirectoryFor]=useState<string>()
  const [selected,select]=useState('')
  const connection=useConnection()
  const include=connection.kind!=='offline' && directoryFor===connection.id
  function setInclude(enabled:boolean) {
    setDirectoryFor(enabled && connection.kind!=='offline'?connection.id:undefined)
  }
  const sending=useRef(false)
  const textarea=useRef<HTMLTextAreaElement>(null)
  const model=connection.kind==='api'?connection.model:connection.kind==='chatgpt'?
    (connection.models.find(m=>m.id===selected) ?? connection.models[0])!.id:''
  const context=connection.kind!=='offline' && intent==='auto' && topic?.connection===connection.id &&
    topic.model===model?topic:undefined
  function newTopic() {
    setTopic(undefined)
    textarea.current?.focus()
  }
  function reset(keepInput:boolean) {
    setTurns([])
    setTopic(undefined)
    setInclude(false)
    if (!keepInput || !text) {
      setText('')
      setIntent('auto')
    }
  }
  function fill(source:string,task:ComposeIntent) {
    setText(source)
    setIntent(task)
    requestAnimationFrame(()=>{
      textarea.current?.focus()
      textarea.current?.setSelectionRange(source.length,source.length)
    })
  }
  async function send(textOverride?:string) {
    const source=textOverride??text
    const task=textOverride?'extract':intent
    if (sending.current || connection.kind==='offline' || !source.trim()) return
    sending.current=true
    const thread=(!textOverride&&context?.id)||crypto.randomUUID()
    const provider=connection.kind==='agy'?'agy':(connection.kind==='api'?'API':'ChatGPT')+' · '+model
    const turn:Turn={text:source,intent:task,provider,started:Date.now(),phase:'waiting'}
    setTurns(list=>[...list,turn])
    setText('')
    setIntent('auto')
    setInclude(false)
    textarea.current?.focus()
    function finish(result:Turn) {
      setTurns(list=>list.map(item=>item===turn?result:item))
    }
    try {
      const reply=await api.compose({world:view.world,branch:view.branch,rev:view.rev,connection:connection.id,
        model,text:source,includeEntities:include,intent:task,thread,at:view.tick})
      setTopic(task==='auto'?{id:thread,connection:connection.id,model,clarifying:reply.kind==='clarify'}:undefined)
      finish({...turn,phase:'done',reply})
    } catch(e) {finish({...turn,phase:'failed',error:message(e)})}
    finally {sending.current=false}
  }
  return {text,setText,intent,setIntent,turns,include,setInclude,connection,model,select,textarea,context,newTopic,
    pending:turns.at(-1)?.phase==='waiting',send,fill,reset}
}

type ConversationState=ReturnType<typeof useConversation>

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
  view:WorldView,chat:ConversationState,ready:(draft:AuthorAction)=>void,write:(text:string)=>void,canEdit:boolean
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
      const recover=turn.phase==='failed' || reply?.kind==='clarify'
      return <article className="ai-turn" key={i}>
        <div className="ai-request">
          <div className="turn-meta">你</div>
          <p className="turn-narrative">{turn.text}</p>
        </div>
        <div className="ai-reply" ref={turn===latest?response:null}>
          <div className="turn-meta"><strong>{turn.provider}</strong>
            {reply?.kind==='answer'?'创作手稿':reply?.kind==='author'?'建档草稿':reply?.kind==='clarify'?'需要补充':reply?.kind==='form'?'待核对':''}
          </div>
          {turn.phase==='waiting' && <Waiting started={turn.started}/>}
          {turn.phase==='failed' && <p role="alert" className="turn-narrative">{turn.error}</p>}
          {reply?.kind==='clarify' && <>
            <p className="turn-narrative">{reply.question}</p>
            {reply.candidates.map(id=><div key={id}>{view.nodes.find(n=>n.id===id)?.name} · {id}</div>)}
          </>}
          {recover && <button type="button" className="btn-ms btn-ms-ghost"
            disabled={chat.pending || !!chat.text} title={chat.text?'请先处理输入框中的内容':'填入原文，可修改后再发送'}
            onClick={()=>{if (reply) chat.newTopic();chat.fill(turn.text,turn.intent)}}>{reply?'重写原文':'填回原文'}</button>}
          {reply?.kind==='chronicle' && <>
            <p>{reply.title}</p><button type="button" className="btn-ms btn-ms-primary" disabled={chat.pending}
              onClick={()=>record(reply)}>核对纪事</button>
          </>}
          {reply?.kind==='form' && <>
            <p className="turn-narrative">请核对「{reply.label}」的对象和参数，预览后再决定是否落墨。</p>
            <button type="button" className="btn-ms btn-ms-primary" disabled={chat.pending}
              onClick={()=>openForm(reply)}>核对{reply.label}</button>
          </>}
          {reply?.kind==='answer' && <>
            <p className="turn-narrative">{reply.text}</p>
            <button type="button" className="btn-ms btn-ms-primary" disabled={chat.pending}
              onClick={()=>write(reply.text)}>编辑手稿</button>
            <button type="button" className="btn-ms btn-ms-ghost" disabled={chat.pending||!!chat.text||!canEdit||chat.connection.kind==='offline'}
              title="发送此手稿和模板结构，提取待审图谱，可能计费" onClick={()=>void chat.send(reply.text)}>发送并提取图谱</button>
          </>}
          {reply?.kind==='author' && <>
            <p className="turn-narrative">已整理 {reply.draft.edits.length} 条设定，尚未落墨。</p>
            {canEdit ? <button type="button" className="btn-ms btn-ms-primary" disabled={chat.pending}
              onClick={()=>ready(reply)}>核对草稿</button> : <span className="model-note">请先在「批量建档」处理现有草稿。</span>}
          </>}
        </div>
      </article>
    })}
  </section>
}

export function Composer({view,chat,openForm}:{view:WorldView,chat:ConversationState,openForm:(key:string)=>void}) {
  const {connection:c,intent,setIntent,pending:busy,model,select,include,setInclude}=chat
  const tools=useRef<HTMLDivElement>(null)
  const offline=c.kind==='offline'
  return <div className="ai-compose">
    {intent==='extract' && <button type="button" className="source-tag" onClick={()=>setIntent('auto')}
      aria-label="取消从手稿提取">从手稿提取 ×</button>}
    <textarea ref={chat.textarea} className="composer-textarea" rows={3} value={chat.text}
      aria-label="输入世界设定" maxLength={8192}
      placeholder={busy?'可以先写下一条，收到回复后再发送。':chat.context?.clarifying?'直接回答上面的问题，无需重复原文。':'写下设定，或告诉我你想创作、修改或试演什么…'}
      onChange={e=>{chat.setText(e.target.value);if (!e.target.value) setIntent('auto')}}/>
    <div className="ai-send">
      <button type="button" className="tools-toggle" popoverTarget="composer-tools" disabled={busy}>
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M8 2.5v11M2.5 8h11"/>
        </svg>工具
      </button>
      {chat.context && !busy && <button type="button" className="source-tag" onClick={chat.newTopic}
        aria-label="开始新话题" title="发送时附带最近最多 6 轮对话。点击开始新话题，保留上方记录和输入。">
        {chat.context.clarifying?'接着回答':'带上文'} ×</button>}
      {include && <button type="button" className="source-tag" disabled={busy} onClick={()=>setInclude(false)}
        aria-label="移除实体目录">实体目录 ×</button>}
      {offline ?
        <button type="button" className="btn-ms btn-ms-primary" data-compose
          onClick={()=>document.querySelector<HTMLDialogElement>('#dialog-settings')?.showModal()}>连接 AI</button> :
        <button type="button" className="btn-ms btn-ms-primary" data-compose disabled={busy || !chat.text.trim()}
          title={'发送本条和模板结构'+(chat.context?'、近期对话':'')+(include?'及实体目录':'')+'，取消仍可能计费'}
          onClick={()=>void chat.send()}>发送</button>}
    </div>
    <div id="composer-tools" popover="auto" className="composer-tools ms-scope" ref={tools}>
      <div className="tools-heading">手动操作</div>
      <div className="tool-grid">
        {localForms(view).map(item=><button type="button" key={item.key} disabled={busy}
          onClick={()=>{tools.current?.hidePopover();openForm(item.key)}}>{item.label}</button>)}
      </div>
      {!offline && <div className="send-options">
        {c.kind==='chatgpt' && <label>模型<select value={model} disabled={busy} onChange={e=>{chat.newTopic();select(e.target.value)}}>
          {c.models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
        {!!view.nodes.length && <label className="model-check"><input type="checkbox" checked={include} disabled={busy}
          onChange={e=>setInclude(e.target.checked)}/>本次附带实体目录（{view.nodes.length} 项）</label>}
        <div className="model-note">发送本条和模板结构。延续话题时附带最近最多 6 轮对话。目录包含名称、类型与 ID，仅附带一次。取消请求仍可能计费。</div>
      </div>}
    </div>
  </div>
}
