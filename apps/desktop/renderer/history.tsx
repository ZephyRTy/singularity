import { useRef, useState } from 'react'
import type { HistoryItem, HistoryDetail, HistoryScope } from '@singularity/contracts'

const api=window.singularity.agent
const stages:Record<string,string>={request:'请求模型',parse:'解析回复',validate:'校验草稿',done:'完成'}

function Entry({item,onReuse}:{item:HistoryItem,onReuse?:((text:string)=>void)|undefined}) {
  const [detail,setDetail]=useState<HistoryDetail>()
  const [failed,setFailed]=useState(false)
  const {world,branch,requestId}=item
  async function expand(){
    if(detail)return
    try {setDetail(await api.detail({world,branch,requestId}))}
    catch {setFailed(true)}
  }
  return <article className="history-entry">
    <div className="history-line">
      <time className="mono">{new Date(item.started).toLocaleString('zh-CN',{hour12:false})}</time>
      <span className="badge badge-ob-neutral mono">{item.provider} · {item.model||'默认模型'} · {item.effort||'默认强度'}</span>
    </div>
    <p className="history-prompt">{item.text}</p>
    {item.error?<div className="history-error" role="status">{item.error} · {stages[item.stage]}</div>:
      <p className="history-answer">{item.answer||'等待回复…'}</p>}
    <div className="history-entry-footer">
      <details className="history-diag" onToggle={e=>{if(e.currentTarget.open)void expand()}}>
        <summary>诊断详情</summary>
        {detail?<pre>{[
          '请求 '+requestId+' · v'+item.version,
          '话题 '+item.thread,
          '世界 '+world+' · '+branch+' · '+item.rev+' · tick '+item.tick,
          '阶段 '+stages[item.stage]+' · '+(item.elapsed===null?'耗时未知':item.elapsed+' ms'),
          '任务 '+item.intent+' · 上文 '+item.context+' 轮 · 实体目录 '+item.directory+' 项',
          '', '模型返回正文'+(detail.truncated?'（已截断）':''),detail.raw??'未收到可记录的正文'
        ].join('\n')}</pre>:failed?'无法读取详情':'读取中…'}
      </details>
      {onReuse && <button type="button" className="btn-ob btn-ob-ghost history-reuse-btn" onClick={()=>onReuse(item.text)}>填回原文</button>}
    </div>
  </article>
}

export function HistoryPanel({scope,blocked,onClear,onReuse}:{scope:HistoryScope,blocked:boolean,
  onClear:()=>void,onReuse:((text:string)=>void)|undefined}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [rows,setRows]=useState<HistoryItem[]>([])
  const [errorsOnly,setErrors]=useState(false)
  const [more,setMore]=useState(false)
  const [busy,setBusy]=useState(false)
  const [confirm,setConfirm]=useState(false)
  const [error,setError]=useState('')
  async function load(filter:boolean,before?:number){
    setError('')
    setErrors(filter)
    setBusy(true)
    setConfirm(false)
    try{
      const page=await api.history({...scope,errorsOnly:filter,...(before?{before}:{})})
      setRows(prev=>before?[...prev,...page]:page)
      setMore(page.length===20)
    }catch{setErrors(errorsOnly);setError('读取本地对话失败，请重试。')}
    finally{setBusy(false)}
  }
  async function clear(){
    setBusy(true)
    try{
      await api.clearHistory(scope)
      setRows([])
      setMore(false)
      setError('')
      onClear()
    }catch{setError('清空失败，请等待当前请求完成后重试。')}
    finally{setBusy(false);setConfirm(false)}
  }
  return <>
    <button type="button" className="folio-archive-toggle" disabled={busy}
      onClick={()=>{dialog.current?.showModal();void load(false)}}>对话历史</button>
    <dialog className="sg-dialog ob-scope history-dialog" ref={dialog} aria-label="对话历史"
      onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}
      onClose={()=>{setRows([]);setConfirm(false);setMore(false)}}>
      <div className="dialog-head">
        <div>
          <h2 className="dialog-title">对话历史</h2>
          <div className="text-muted-ob">当前分支的对话与诊断以明文保存在本机 ai-history.sqlite，不随世界导出，不会自动发给模型。</div>
        </div>
        <button type="button" className="icon-btn-dark" onClick={()=>dialog.current?.close()} aria-label="关闭">✕</button>
      </div>
      <div className="dialog-body">
        <div className="dialog-toolbar">
          <label className="dialog-check"><input type="checkbox" checked={errorsOnly} disabled={busy}
            onChange={e=>void load(e.target.checked)}/> 只看失败</label>
          <div className="flex-row">
            <button type="button" className="btn-ob btn-ob-ghost" disabled={busy} onClick={()=>void load(errorsOnly)}>刷新</button>
            <button type="button" className="btn-ob btn-ob-ghost is-danger-btn" disabled={busy||blocked} onClick={()=>setConfirm(true)}>清空本分支记录</button>
          </div>
        </div>
        {confirm && <div className="ob-panel history-confirm">
          <span>将永久删除本分支全部对话和诊断，保留世界设定及素材库中的手稿和草稿。</span>
          <div className="flex-row">
            <button type="button" className="btn-ob btn-ob-ghost" disabled={busy} onClick={()=>setConfirm(false)}>取消</button>
            <button type="button" className="btn-ob btn-ob-danger" disabled={busy||blocked} onClick={()=>void clear()}>确认清空</button>
          </div>
        </div>}
        {error && <div className="history-error" role="alert">{error}</div>}
        <div className="history-list">
          {rows.map(item=><Entry key={item.requestId+item.elapsed+item.error} item={item} onReuse={onReuse && (text=>{
            dialog.current?.close()
            onReuse(text)
          })}/>)}
        </div>
        {busy?<p className="text-muted-ob">处理中…</p>:more?<button type="button" className="btn-ob btn-ob-ghost" onClick={()=>void load(errorsOnly,rows.at(-1)?.seq)}>加载更早记录</button>:
          !rows.length && !error && <div className="ob-panel text-muted-ob">{errorsOnly?'没有失败记录':'暂无对话记录'}</div>}
      </div>
    </dialog>
  </>
}
