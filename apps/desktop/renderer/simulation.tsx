import {useRef,useState} from 'react'
import type {Action,Branch,Connection,Projection,RunRequest,StepLog,WorldView} from '@singularity/contracts'
import {viewTemplate} from '../../../packages/templates/src'
import {standard} from '../../../packages/world-engine/src/propagate'
import {branchTitle} from './timeline'

export function StepDetails({log,p}:{log:StepLog,p:Projection}){
  const name=(id:string)=>p.nodes.find(n=>n.id===id)?.name??id
  return <div className="step-details">
    {log.receipt && <div>{log.receipt.mode==='script'?'固定剧本':log.receipt.model} · 授权步数 {log.receipt.step}/{log.receipt.limit} · 请求 {log.receipt.requests}/{log.receipt.budget}</div>}
    <strong>{log.decisions.join(' · ')||'等待送达'}</strong>
    {log.consequences.map((text,i)=><div key={i}>{text}</div>)}
    {log.graphs.map(g=><details key={g.root}>
      <summary>{g.root} · {g.rounds} 轮 · {new Set(g.edges.map(e=>e.to)).size} 个触达节点 · {g.edges.length} 条影响</summary>
      {g.trace.map((e,i)=><div key={i}>第 {e.round} 轮 · {name(e.from)} → {name(e.to)} · {e.input} × {e.strength} → {e.output}
        <div className="mono">{e.id} ← {e.via.join(' / ')||'根行动'} · 抽样 {e.draw.join(' / ')}</div></div>)}
    </details>)}
    <details><summary>观察 {log.observations.length} · 待送达 {log.pending.length} · 主体 {Object.keys(log.minds).length}</summary>
      {[...log.observations,...log.pending].map((o,i)=><div key={i}>T{o.at} → T{o.delivered} · {name(o.to)} · {Object.values(o.fields).join('，')}</div>)}
      {Object.entries(log.minds).map(([id,m])=><div key={id}>{name(id)} · {m.goal} · {m.emotion} · 压力 {m.pressure}
        {m.experiences.filter(e=>e.at===log.tick).map(e=><div key={e.id}>{e.evidence.join('、')} → {e.reflection} · {e.before} → {e.after}</div>)}</div>)}
    </details>
  </div>
}

export function PrivateView({view}:{view:WorldView}){
  const m=view.mind
  if(!m)return null
  return <div className="step-details">
    <strong>{m.goal} · {m.emotion} · 压力 {m.pressure}</strong>
    {Object.entries(m.beliefs).map(([key,b])=><div key={key}>{key} · {b.value}</div>)}
    <details><summary>已收到的消息与经历</summary>
      {view.observations?.map(o=><p key={o.id}>T{o.delivered} · {Object.values(o.fields).join('，')}</p>)}
      {m.experiences.map(e=><div key={e.id}>T{e.at} · {e.reflection} · 压力变化 {e.pressure} · {e.before} → {e.after}</div>)}
    </details>
    <details><summary>当前记忆 · {m.memories.length}</summary>
      {m.memories.map(e=><div key={e.id}>{e.text} · 保留到 T{e.until}</div>)}
    </details>
  </div>
}

type Props={view:WorldView,connection:Connection,model:string,propose:(action:Action,branch:Branch)=>void,
  review:(text:string)=>void,display:(v:WorldView)=>void,disabled:boolean}
const reasons:Record<string,string>={steps:'已到授权步数',wait:'全员等待',budget:'剩余预算不足一整步',end:'固定剧本结束',review:'新行动待作者审核'}
export function SimulationPanel({view,connection,model,propose,display,review,disabled}:Props){
  const modal=useRef<HTMLDialogElement>(null)
  const [busy,setBusy]=useState(false),[status,setStatus]=useState('')
  const [mode,setMode]=useState<'manual'|'script'|'model'>('manual')
  const [authorized,authorize]=useState(false)
  const policy=viewTemplate(view).model.simulation!
  const steps=view.events.filter(e=>e.step)
  const next=policy.script[steps.length]
  const cast=Object.keys(policy.minds).filter(id=>view.nodes.some(n=>n.id===id))
  const name=(id:string)=>view.nodes.find(n=>n.id===id)?.name??id
  const weights=view.template==='northern-alliance'?view.relations?.filter(r=>r.key==='member')??[]:[]
  const target=view.branch==='canon'&&!view.heads.trial?'trial':view.branch
  const live=connection.kind==='api'||connection.kind==='chatgpt'
  const api=window.singularity
  async function run(request:RunRequest){
    setBusy(true);authorize(false);setStatus('正在收集意图，完整结算后才会保存。')
    try{
      const r=await api.agent.runSimulation(request)
      const v=await api.worlds.read(r.cursor)
      display(v)
      if(r.proposal){modal.current?.close();review(r.proposal)}
      setStatus((reasons[r.reason]??r.reason)+' · 已提交 '+r.completed+' 步 · 请求 '+r.requests+' 次 '+(r.proposal??''))
    }catch(error){
      const code=String(error).match(/E_[A-Z_]+/)?.[0]??'E_STORAGE'
      setStatus('已停止 · '+code+'。未完成的步骤没有写入。重新授权会重新规划，可能重复计费。')
      const canon=await api.worlds.read({world:view.world,branch:'canon'}).catch(()=>null)
      if(canon)display(canon.heads[target]?await api.worlds.read({world:view.world,branch:target}):canon)
    }finally{setBusy(false)}
  }
  function preview(a:Action){
    modal.current?.close()
    propose(a,target)
  }
  return <>
    <button className="btn-ms btn-ms-ghost" disabled={disabled} onClick={()=>modal.current?.showModal()}>推演</button>
    <dialog ref={modal} aria-label="世界推演" className="sg-dialog ob-scope sim-dialog"
      onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>authorize(false)}>
      <div className="dialog-head"><strong>世界推演 · {branchTitle(view,target)} · T{view.tick}</strong>
        <button className="icon-btn-dark" disabled={busy} aria-label="关闭推演" onClick={()=>modal.current?.close()}>✕</button></div>
      <div className="dialog-body">
        {target==='canon' && <p>正史仅允许逐步预览与确认。连续运行请先切换到试演分支。</p>}
        {weights.length>0 && <form key={'weights'+view.rev} onSubmit={e=>{
          e.preventDefault()
          const data=new FormData(e.currentTarget)
          preview({kind:'reweight',changes:weights.map(r=>({id:r.id,power:Number(data.get(r.id))}))})
        }}><fieldset disabled={busy}><legend>调整成员票权 · 下一刻生效</legend>
          <div className="sim-row">{weights.map(r=><label key={r.id}>{name(r.from)}
            <input name={r.id} required type="number" min={0} max={100} defaultValue={Number(r.attributes.votingPower??0)}/></label>)}</div>
          <button className="btn-ob btn-ob-ghost">预览票权变化</button>
        </fieldset></form>}
        <form key={view.rev} onChange={e=>{if((e.target as HTMLElement).getAttribute('name')!=='authorize')authorize(false)}} onSubmit={e=>{
          e.preventDefault()
          const data=new FormData(e.currentTarget)
          const strategy={...standard,seed:String(data.get('seed')),volatility:Number(data.get('volatility')),
            threshold:Number(data.get('threshold')),epsilon:Number(data.get('epsilon'))}
          if(mode==='manual')return preview({kind:'step',strategy,intents:cast.map(actor=>({actor,choice:String(data.get(actor))}))})
          void run({world:view.world,branch:target,rev:view.rev,actors:data.getAll('actor').map(String),strategy,mode,
            steps:Number(data.get('steps')),budget:Number(data.get('budget')),authorized,
            connection:mode==='model' && live?connection.id:'',model:mode==='model'?model:''})
        }}>
          <fieldset disabled={busy}><legend>决策方式</legend>
            <select aria-label="决策方式" value={mode} onChange={e=>setMode(e.target.value as typeof mode)}>
              <option value="manual">手动指定 · 单步预览</option>
              <option value="script" disabled={target==='canon'}>固定剧本 · 离线连续试演</option>
              <option value="model" disabled={!live||!model||target==='canon'}>角色自主决策 · {live?model:'需要 API 或 ChatGPT 连接'}</option>
            </select>
            {cast.map(actor=><label key={actor}>{mode==='manual'?<>{name(actor)}
              <select name={actor} defaultValue={next?.[actor]??'wait'}><option value="wait">等待</option>
                {policy.actions.filter(a=>a.actor===actor).map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></>:
              <><input name="actor" type="checkbox" value={actor} defaultChecked/>{name(actor)}</>}</label>)}
            <details><summary>传播策略</summary><div className="sim-row">
              <label>种子<input name="seed" required maxLength={64} defaultValue={standard.seed}/></label>
              {(['threshold','epsilon','volatility'] as const).map((key,i)=><label key={key}>{['阈值','最小增量','波动'][i]}
                <input name={key} type="number" min={i===0?0.000001:0} max={i===0?1:0.999999} step="0.000001" required defaultValue={standard[key]}/></label>)}
            </div></details>
            {mode!=='manual' && <>
              <div className="sim-row"><label>最多步数<input name="steps" type="number" required min="1" max="20" defaultValue={Math.min(20,Math.max(1,policy.script.length-steps.length))}/></label>
              {mode==='model' && <label>请求预算<input name="budget" type="number" required min="1" max="100" defaultValue={cast.length}/></label>}</div>
              <p>{mode==='model'?'使用 '+(connection.kind==='api'?connection.base:'ChatGPT')+' · '+model+'。发送选中主体各自的目标、情绪、信念、有效记忆和行动菜单，可能产生费用。':'本地执行固定意图，不发送模型请求。'}
              全员等待且无在途消息、预算不足、需审核或出现错误时停止。</p>
              <label><input name="authorize" type="checkbox" required checked={authorized} onChange={e=>authorize(e.target.checked)}/>
                授权本轮逐步写入「{branchTitle(view,target)}」，从上次已完成的步骤继续</label>
            </>}
            <button className="btn-ob btn-ob-amber" disabled={!cast.length||mode!=='manual'&&!authorized}>{mode==='manual'?'预览一步':'开始试演'}</button>
          </fieldset>
        </form>
        {busy && <button className="btn-ob btn-ob-ghost" onClick={()=>api.agent.cancel()}>暂停试演</button>}
        <p role="status">{status}</p>
        {steps.at(-1)?.step && <StepDetails log={steps.at(-1)!.step!} p={view}/>}
      </div>
    </dialog>
  </>
}
