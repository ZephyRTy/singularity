import { useState, useSyncExternalStore } from 'react'
import type { AuthorAction, ComposeResult, Connect, Connection, WorldView } from '@singularity/contracts'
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
  E_ENDPOINT:'使用 HTTPS 地址，或本机 HTTP 地址。请移除用户信息、参数和片段。',
  E_CALLBACK:'无法启动本机授权回调，请检查本机回环网络权限。', E_DRAFT:'模型返回的条目格式有误，请调整原文后再试。',
  E_PROTECTED:'草稿尝试修改受世界规则保护的状态，请使用行动。', E_REF:'提案中的实体引用无效。', E_TYPE:'条目不符合当前世界模板。',
  E_INPUT:'请检查模型 ID、密钥和输入长度。', E_AUTH:'授权失败或已过期，请检查密钥或重新授权。',
  E_PLAN:'请核对个人订阅和推理权限。', E_PERMISSION:'委托要求额外权限，已停止。',
  E_PROVIDER:'服务不可用，请核对接口地址、网络与模型。', E_QUOTA:'额度不足或请求过于频繁，请检查用量。',
  E_VAULT:'无法使用系统加密存储，请检查系统密钥权限。', E_CLI:'未找到支持安全委托的 agy，请检查安装位置和版本。',
  E_AGY_LOGIN:'请先在终端运行 agy login 并核对账号。', E_CANCELLED:'已取消。', E_TIMEOUT:'请求超时，请缩短原文后重试。',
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
  if (c.kind==='agy') return <div>Antigravity · agy {c.version} · 使用 CLI 当前账号<div>{c.path}</div></div>
  return <div>Using ChatGPT plan · {c.account} <button className="usage-link" type="button" onClick={()=>void api.usage()}>Manage usage ↗</button></div>
}

export function Connections() {
  const connection=useConnection()
  const [kind,setKind]=useState('api')
  const [pending,setPending]=useState('')
  const [error,setError]=useState('')
  async function configure(choice?:Connect) {
    setPending(choice?.kind ?? 'disconnect')
    setError('')
    try {publish(await (choice ? api.connect(choice) : api.disconnect()))}
    catch (e) {publish(await api.status());setError(message(e))}
    finally {setPending('')}
  }
  return <section className="model-panel">
    <strong>AI 连接</strong>
    {pending ? <div className="model-actions" role="status">
      {pending==='chatgpt'?'请在系统浏览器完成 ChatGPT 授权…':'正在更新连接…'}
      {pending!=='disconnect' && <button className="btn-ob btn-ob-ghost" onClick={()=>void api.cancel()}>取消连接</button>}
    </div> : connection.kind!=='offline' ? <>
      <Provider connection={connection}/>
      <div className="text-muted-ob">{connection.kind==='api' ? '仅完成配置，首次整理时验证接口。' : '仅在你发起整理时发送设定。'}
      {connection.kind==='agy' ? '断开不影响 CLI 登录。' : connection.kind==='api' && !connection.remembered ? '关闭应用即忘记密钥。' : '断开会清除本机保存的授权。'}</div>
      <div><button className="btn-ob btn-ob-ghost" onClick={()=>void configure()}>断开连接</button></div>
    </> : <>
      {connection.warning && <div role="alert">{connection.warning}</div>}
      <select aria-label="连接方式" className="ob-select" value={kind} onChange={e=>{setKind(e.target.value);setError('')}}>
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
        else void configure({kind:'agy',personalPlanConfirmed:data.has('confirmed')})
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
          <label className="model-check"><input type="checkbox" required name="confirmed"/>我已在 agy 核对个人套餐。单次委托使用 CLI 当前账号和额度，资料可能留在 CLI 会话历史中。</label>}
        <div className="model-actions">
          <button className="btn-ob btn-ob-canon">{kind==='api'?'使用 API':kind==='chatgpt'?'Continue with ChatGPT':'检测并使用 agy'}</button>
          <button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void configure({kind:'restore'})}>恢复已保存连接</button>
          <button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void configure()}>清除已保存连接</button>
        </div>
      </form>
    </>}
    {error && <div role="alert">{error}</div>}
  </section>
}

export function Composer({view,input,change,ready,busy,setBusy}:{
  view:WorldView,input:AuthorAction,change:(input:AuthorAction)=>void,ready:(input:AuthorAction)=>void,
  busy:boolean,setBusy:(busy:boolean)=>void
}) {
  const c=useConnection()
  const [include,setInclude]=useState(false)
  const [selected,select]=useState('')
  const [error,setError]=useState('')
  const [question,ask]=useState<Extract<ComposeResult,{kind:'clarify'}>>()
  const model=c.kind==='api'?c.model:c.kind==='chatgpt'?(c.models.find(m=>m.id===selected) ?? c.models[0])!.id:''
  async function compose() {
    if (busy || c.kind==='offline') return
    setBusy(true)
    setError('')
    ask(undefined)
    try {
      const reply=await api.compose({world:view.world,branch:view.branch,rev:view.rev,connection:c.id,model,text:input.text,includeEntities:include})
      if (reply.kind==='clarify') ask(reply)
      else ready(reply)
    } catch(e) {setError(message(e))}
    finally {setBusy(false)}
  }
  if (input.draft.edits.length) return <div>请先在「批量建档」完成或清空现有草稿。</div>
  return <div className="author-editor ai-compose">
    <label>设定原文<textarea rows={5} disabled={busy} value={input.text} maxLength={8192} placeholder="写下人物、地点或关系，AI 会整理成可修改的建档草稿。"
      onChange={e=>change({...input,text:e.target.value})}/></label>
    {c.kind==='offline' ? <button type="button" className="btn-ms btn-ms-ghost" onClick={()=>document.querySelector<HTMLDialogElement>('#dialog-settings')?.showModal()}>设置 AI 连接</button> : <>
      <Provider connection={c}/>
      {c.kind==='chatgpt' && <div className="local-fields"><label>模型<select value={model} disabled={busy} onChange={e=>select(e.target.value)}>
        {c.models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label></div>}
      {!!view.nodes.length && <label className="model-check"><input type="checkbox" checked={include} disabled={busy} onChange={e=>setInclude(e.target.checked)}/>
        附带当前分支的实体目录（{view.nodes.length} 个名称、类型与 ID）</label>}
      <div className="model-note">发送原文、模板结构{include?'和实体目录':''}。生成草稿后由你审核，取消请求仍可能计费。</div>
      {question && <div className="source-quote" role="status">{question.question}
        {question.candidates.map(id=><div key={id}>{view.nodes.find(n=>n.id===id)?.name} · {id}</div>)}
        <div>请在原文中补充说明后再整理。</div></div>}
      {error && <div role="alert">{error}</div>}
      {busy ? <button type="button" className="btn-ms btn-ms-ghost" onClick={()=>void api.cancel()}>取消整理</button> :
        <button type="button" className="btn-ms btn-ms-primary" data-compose disabled={!input.text.trim()} onClick={()=>void compose()}>发送并整理</button>}
    </>}
  </div>
}
