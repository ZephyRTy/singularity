import {useRef,useState} from 'react'
import type {AgentAPI,ContextRef,Material,WorldView} from '@singularity/contracts'
import {suggestedEntities} from '../../../packages/application/src/creation/matching'
import {viewTemplate} from '../../../packages/templates/src'
import type {ConversationState} from './agent'
import {dateLabel} from './timeline'

const api=window.singularity.agent
type Detail=Awaited<ReturnType<AgentAPI['readMaterial']>> & {item:Material}

export function Materials({chat,view}:{chat:ConversationState,view:WorldView}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [items,set]=useState<Material[]>([])
  const [selected,select]=useState<Detail>()
  const [confirm,ask]=useState('')
  const [query,search]=useState('')
  const [loading,wait]=useState(false)
  const [error,fail]=useState(false)
  const {world,rev,branch,tick:at}=view
  const point={world,rev,branch,at}
  const matches=suggestedEntities(view,query||chat.text)
  const types=viewTemplate(view).model.entityTypes
  const entities=query?view.nodes.filter(n=>matches.some(m=>m.node===n) || n.name.includes(query)||n.id===query):
    matches.map(m=>m.node)
  async function read(work:()=>Promise<void>){
    wait(true);fail(false);ask('')
    try{await work()}catch{fail(true)}finally{wait(false)}
  }
  function attach(ref:ContextRef,label:string,sourceRef?:Detail['sourceRef']){
    chat.attach({ref,label,sourceRef})
    dialog.current?.close()
    chat.textarea.current?.focus()
  }
  const active=chat.draftId
  return <>
    <button type="button" className="tools-toggle" disabled={chat.pending} onClick={()=>{
      search('');select(undefined);set([])
      dialog.current?.showModal()
      void read(async()=>set(await api.materials(point)))
    }}>素材库</button>
    <dialog ref={dialog} className="sg-dialog ob-scope history-dialog material-dialog" aria-label="本地素材库"
      onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}
      onKeyDown={e=>e.stopPropagation()}>
      <div className="dialog-head">
        <div>
          <h2 className="dialog-title">本地素材库</h2>
          <div className="text-muted-ob">未落墨的手稿与草稿以明文保存在本机，不随世界导出。引用仅用于下一次发送，不附带对话历史。</div>
        </div>
        <button type="button" className="icon-btn-dark" onClick={()=>dialog.current?.close()} aria-label="关闭">✕</button>
      </div>
      <div className="dialog-body">
        <input type="search" className="ob-input material-search" aria-label="查找素材" placeholder="搜索实体名称、别名或手稿标题…" value={query}
          onChange={e=>{search(e.target.value.trim());select(undefined);ask('')}}/>
        {loading && <p className="text-muted-ob" role="status">读取中…</p>}
        {error && <div className="history-error" role="alert">素材不可用，请检查当前分支和修订。</div>}
        {entities.length>0 && <section className="ob-panel material-section">
          <div className="drawer-section-title"><span>实体 · {query?'搜索结果':'根据输入建议'}</span></div>
          {entities.map(n=><div key={n.id} className="history-line material-entity-row">
            <span><strong>{n.name}</strong> <span className="text-muted-ob">· {types[n.type]?.label} · <span className="mono">{n.id.length>12?n.id.slice(0,10)+'…':n.id}</span> · {matches.find(m=>m.node===n)?.reason??'匹配'}</span></span>
            <button type="button" className="btn-ob btn-ob-ghost" disabled={loading} onClick={()=>attach({kind:'entity',id:n.id},n.name+' · '+n.id)}>引用实体</button>
          </div>)}
        </section>}
        {!loading && !items.length && !entities.length && <div className="ob-panel text-muted-ob">没有保存的手稿或草稿。输入名称查找本地实体。</div>}
        <div className="history-list">
          {items.filter(m=>m.title.includes(query)).map(m=>{
            const here=m.rev===rev && m.at===at
            const detail=selected?.item.id===m.id?selected:undefined
            const kindBadge=m.kind==='published'?'badge-ob-canon':m.kind==='draft'?'badge-ob-trial':'badge-ob-neutral'
            const kindText=m.kind==='published'?'已落墨手稿':(m.kind==='source'?'手稿':'草稿')+' v'+m.version
            return <section key={m.id} className="history-entry">
              <div className="history-line">
                <div className="flex-row" style={{flexWrap:'wrap'}}>
                  <span className={'badge mono '+kindBadge}>{kindText}</span>
                  <span className="mono text-muted-ob">{dateLabel(view,m.at)} · r{view.history.findIndex(r=>r.rev===m.rev)}{m.updated>0 && ' · '+new Date(m.updated).toLocaleString('zh-CN',{hour12:false})}</span>
                </div>
                {m.id===active?<span className="badge badge-ob-trial">当前提案</span>:m.kind!=='published' && <button type="button" className="btn-ob btn-ob-ghost is-danger-btn" disabled={loading}
                  onClick={()=>confirm!==m.id?ask(m.id):void read(async()=>{
                    await api.removeMaterial({...point,id:m.id})
                    if(detail)select(undefined)
                    set(items.filter(i=>i.id!==m.id))
                  })}>{confirm===m.id?'确认删除全部版本':'删除'}</button>}
              </div>
              <p className="history-prompt">{m.title}</p>
              <div className="history-line">
                <div className="flex-row">
                  {m.kind==='draft' && here && !active && <button type="button" className="btn-ob btn-ob-canon" disabled={loading || !chat.canReopen}
                    onClick={()=>{dialog.current?.close();chat.reopen(m.id)}}>恢复草稿</button>}
                  <button type="button" className="btn-ob btn-ob-ghost" disabled={loading} onClick={()=>detail?select(undefined):void read(async()=>{
                    select({item:m,...await api.readMaterial({...point,id:m.id})})
                  })}>{detail?'收起原文':'查看原文'}</button>
                </div>
                {!here && m.kind!=='published' && <span className="badge badge-ob-neutral">旧版本 · 仅可参考原文</span>}
              </div>
              {detail && <div className="material-detail">
                {detail.sourceRef && <button type="button" className="btn-ob btn-ob-canon" disabled={loading}
                  onClick={()=>{dialog.current?.close();void chat.send(detail.sourceRef)}}>本机拆解实体</button>}
                {detail.text.split(/\r?\n/).filter(t=>t.trim()).map((line,i)=><div key={i} className="material-passage">
                  <p>{line}</p>
                  <button type="button" className="btn-ob btn-ob-ghost" disabled={loading} onClick={()=>attach({
                    kind:'passage',id:m.id,version:m.version,paragraph:i
                  },'v'+m.version+' · 第 '+(i+1)+' 段 · '+line,detail.sourceRef)}>引用第 {i+1} 段</button>
                </div>)}
              </div>}
            </section>
          })}
        </div>
      </div>
    </dialog>
  </>
}
