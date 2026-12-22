import {RelationDefinition,relationSchema} from './relations'
import { useState } from 'react'
import type {Action, Branch, Definition, EntryInfo, WorldView, When} from '@singularity/contracts'
import {calendarWindow,formatTick,viewTemplate} from '../../../packages/templates/src'
import './timeline.css'

export const timeTools = {note:'记录纪事',advance:'推进时间',calendar:'设置纪年',move:'调整时间',fork:'从此处试演',define:'扩展世界模型'}
export function branchTitle(view:WorldView,b:Branch){
  if(b==='canon')return '正史'
  const r=view.history.find(r=>r.branch===b)
  return r?.action.kind==='fork'?r.action.name:'试演'
}
export function dateLabel(v:WorldView,n:number){
  return formatTick(v.timeline!.calendar,n)
}
function position(v:WorldView,n:number){
  const c=v.timeline!.calendar
  return c.span===1 && c.zero?n+c.anchor:n
}
function coordinate(v:WorldView,n:number){
  const c=v.timeline!.calendar
  return c.span===1 && c.zero?n-c.anchor:n
}
export function timelineAction(view:WorldView,mode:string,data:FormData):Action{
  const get=(key:string)=>String(data.get(key))
  const date=(key:string)=>coordinate(view,Number(get(key)))
  if(mode==='advance')return {kind:'advance',tick:date('moment')}
  if(mode==='fork')return {kind:'fork',name:get('line'),source:view.rev,tick:view.tick}
  if(mode==='calendar')return {kind:'calendar',calendar:{name:get('era'),anchor:Number(get('origin')),
    unit:get('unit'),span:Number(get('span')),zero:data.has('zero')}}
  if(mode==='define'){
    const kind=get('definition')
    const base={key:get('key'),label:get('label')}
    const subject=get('subject')
    const d:Definition=kind==='entity'?{...base,kind}:kind==='relation'?{...base,kind,subject,target:get('object'),many:data.has('many'),...relationSchema(data)}:
      {...base,kind:kind==='string'?'string':kind==='boolean'?'boolean':'integer',subject}
    return {kind:'define',definitions:[d]}
  }
  const kind=get('precision')
  const when:When=kind==='unit'?calendarWindow(view.timeline!.calendar,Number(get('label'))):kind==='unknown'?{kind}:kind==='exact'?{kind,tick:date('moment')}:
    kind==='window'?{kind,from:date('moment'),to:date('until')}:
    {kind:kind==='before'?'before':kind==='after'?'after':'offset',ref:get('anchor'),delta:kind==='offset'?Number(get('delta')):0}
  if(mode==='move')return {kind:'move',ref:get('item'),when}
  return {kind:'note',title:get('title'),text:get('body'),when,end:data.get('end')?date('end'):null}
}

export function DefinitionList({items}:{items?:Definition[]}){
  if(!items?.length)return null
  return <div className="definitions">{items.map(d=><div className="definitions-row" key={d.key}>
    <strong>新增{d.kind==='entity'?'类型':d.kind==='relation'?'关系':'属性'} · {d.label}（{d.key}）</strong>
    {d.kind==='relation' && d.relation && <>
      {d.relation.parallel && <span>允许相同端点的独立关系</span>}
      {d.relation.attributes.map(f=><span key={f.key}>{f.label} · {f.key} · {f.type==='integer'?
        '整数 '+(f.minimum??'不限')+' ～ '+(f.maximum??'不限'):f.type==='string'?'文字':'是非'}</span>)}
    </>}
    {d.kind!=='entity' && <span>{d.subject} → {d.kind==='relation'?d.target+(d.many?' · 多值':' · 单值'):d.kind}</span>}
  </div>)}</div>
}

export function TimeFields({view:v,mode,seed}:{view:WorldView,mode:string,seed?:{title:string,text:string,tick:number|null}}){
  const {clock,calendar:c,entries}=v.timeline!
  const [precision,set]=useState(seed?.tick===null?'unknown':'exact')
  const [kind,choose]=useState('entity')
  const types=Object.entries(viewTemplate(v).model.entityTypes).map(([key,t])=><option key={key} value={key}>{t.label}</option>)
  const unit=c.span===1 && c.zero?c.unit:'相对起点的刻数'
  const moment=(tick:number)=><label>时间（{unit}）<input name="moment" type="number" required defaultValue={position(v,tick)}/></label>
  if(mode==='fork')return <><label>试演名称<input name="line" required maxLength={48} defaultValue={'试演 '+Object.keys(v.heads).length}/></label>
    <p>从 {dateLabel(v,v.tick)} 分叉。后续事件留在原线。</p></>
  if(mode==='advance')return <>{moment(clock+1)}<p>推进至指定时间。待定纪事不会自动执行。</p></>
  if(mode==='calendar')return <>
    <label>纪年名称<input required name="era" defaultValue={c.name||'帝国历'}/></label>
    <label>显示单位<input required name="unit" defaultValue={c.name?c.unit:'年'}/></label>
    <label>起点对应数字<input required name="origin" type="number" defaultValue={c.anchor}/></label>
    <label>每单位含多少刻<input required name="span" type="number" min={1} defaultValue={c.span}/></label>
    <label><input name="zero" type="checkbox" defaultChecked={c.zero}/>含零年</label>
    <p>每刻为模板的一个{viewTemplate(v).defaultTickUnit}。仅换算显示，已有事件保持原位。</p>
  </>
  if(mode==='define')return <>
    <label>新定义<select name="definition" value={kind} onChange={e=>choose(e.target.value)}>
      <option value="entity">实体类型</option><option value="relation">关系</option>
      <option value="string">文字属性</option><option value="integer">整数属性</option><option value="boolean">布尔属性</option>
    </select></label>
    <label>显示名称<input required maxLength={48} name="label" placeholder="如 国家"/></label>
    <label>英文标识<input name="key" required pattern="[a-zA-Z][a-zA-Z0-9_]{0,63}" placeholder="如 country"/></label>
    {kind!=='entity' && <label>主体类型<select name="subject">{types}</select></label>}
    {kind==='relation' && <><label>目标类型<select name="object">{types}</select></label><RelationDefinition/></>}
  </>
  const fixed=new Set(v.history.filter(r=>r.action.kind==='repair').map(r=>r.rev))
  const options=entries.map(e=><option key={e.id} value={e.id}>{e.tick===null?'待定':dateLabel(v,e.tick)} · {e.title}</option>)
  return <>
    {mode==='move'?<label className="wide">调整条目<select name="item" required>{options.filter((_,i)=>!fixed.has(entries[i]!.id))}</select></label>:<>
      <label className="wide">纪事标题<input required name="title" maxLength={48} defaultValue={seed?.title}/></label>
      <label className="wide">纪事原文<textarea name="body" maxLength={8192} rows={3} defaultValue={seed?.text}/></label>
    </>}
    <label>时间依据<select name="precision" value={precision} onChange={e=>set(e.target.value)}>
      <option value="exact">确切时间</option><option value="unknown">时间待定</option><option value="window">大致范围</option>
      {c.span>1 && <option value="unit">只知所在{c.unit}</option>}
      <option value="offset">相隔若干刻</option><option value="before">早于</option><option value="after">晚于</option>
    </select></label>
    {['exact','window'].includes(precision)&&moment(seed?.tick??v.tick)}
    {precision==='unit' && <label>{c.name}（{c.unit}）<input required type="number" name="label"/></label>}
    {precision==='window' && <label>早于（{unit}）<input required type="number" name="until"/></label>}
    {precision==='exact' && mode==='note' && <label>结束前（{unit}）<input type="number" name="end" placeholder="可选，填写后为时期"/></label>}
    {['offset','before','after'].includes(precision)&&<label>参照条目<select required name="anchor">{options}</select></label>}
    {precision==='offset' && <label>偏移刻数<input required type="number" name="delta" defaultValue={1}/></label>}
    <p className="wide">纪事保留文字，未来事项列为计划。修改建档时间会复核后续历史。</p>
  </>
}

export function TimeBar({view:v,seek,open,locked,canEdit}:{view:WorldView,seek:(n:number)=>void,open:(k:string)=>void,locked:boolean,canEdit:boolean}){
  const {entries,clock}=v.timeline!
  const [temp,setTemp]=useState<number>()
  const [zoom,setZoom]=useState(1)
  const min=Math.min(-1,v.tick,...entries.map(e=>e.tick??0),clock-1)
  const width=Math.max(1,Math.ceil((clock-min)/zoom))
  const lo=Math.max(min,Math.min(clock-width,v.tick-Math.floor(width/2)))
  const hi=lo+width
  const times=[...new Set(entries.flatMap(e=>e.tick!==null && e.tick<=clock?[e.tick]:[]))]
  function jump(n:number){setTemp(undefined);if(n!==v.tick && n<=clock && Number.isSafeInteger(n))seek(n)}
  return <div className="time-bar">
    <form className="time-jump-form" onSubmit={e=>{e.preventDefault();jump(coordinate(v,Number(new FormData(e.currentTarget).get('jump'))))}}>
      <input name="jump" type="number" disabled={locked} aria-label="跳转时间" required max={position(v,clock)}
        key={v.tick+'-'+v.rev} defaultValue={position(v,v.tick)} title={v.timeline!.calendar.span===1 && v.timeline!.calendar.zero?'输入日期后回车':'输入相对刻数后回车'}/>
    </form>
    <span className="time-bound mono" aria-hidden="true">{position(v,lo)}</span>
    <div className="time-scale">
      <div>{times.filter(n=>n>=lo&&n<=hi).map(n=><i key={n} style={{left:(n-lo)/width*100+'%'}}/>)}</div>
      <input type="range" min={lo} max={hi} step={1} disabled={locked} value={temp??v.tick}
        aria-label="世界时间" aria-valuetext={dateLabel(v,temp??v.tick)} onChange={e=>setTemp(e.target.valueAsNumber)}
        onPointerUp={e=>jump(e.currentTarget.valueAsNumber)} onPointerCancel={()=>setTemp(undefined)}
        onKeyDown={e=>{
          if(!['Home','End','ArrowLeft','ArrowRight'].includes(e.key))return
          e.preventDefault()
          const next=e.key==='ArrowLeft'?-1:1
          jump(e.key==='Home'?Math.min(0,clock):e.key==='End'?clock:e.shiftKey?
            (next<0?times.findLast(n=>n<v.tick)??min:times.find(n=>n>v.tick)??clock):Math.min(clock,v.tick+next))
        }} onKeyUp={e=>{if(temp!==undefined)jump(e.currentTarget.valueAsNumber)}}/>
    </div>
    <span className="time-bound mono" aria-hidden="true">{position(v,hi)}</span>
    <button type="button" className="time-chip mono" disabled={locked} title="更改时间线缩放" onClick={()=>setZoom(zoom===16?1:zoom*2)}>{zoom}×</button>
    <button type="button" className={'time-chip'+(v.tick!==clock?' is-past':'')} disabled={locked} title="回到本稿末端" onClick={()=>jump(clock)}>{dateLabel(v,temp??v.tick)}{v.tick!==clock?' ↦':''}</button>
    <span className="dock-sep" aria-hidden="true"/>
    {canEdit && <button type="button" className="time-action-btn" disabled={locked} onClick={()=>open('note')}>＋ 纪事</button>}
    <button type="button" className="time-action-btn" disabled={locked} onClick={()=>open('fork')}>分叉</button>
  </div>
}

export function Entries({view,seek}:{view:WorldView,seek:(n:number)=>void}){
  const [entity,select]=useState('')
  const [range,filter]=useState('')
  const {entries,clock}=view.timeline!
  const period=entries.find(e=>e.id===range)
  const label=(e:EntryInfo)=>e.tick!==null?dateLabel(view,e.tick)+(e.end!==null?' — '+dateLabel(view,e.end):'')+(e.tick>clock?' · 计划':''):
    e.when.kind==='window'?dateLabel(view,e.when.from)+' 至 '+dateLabel(view,e.when.to)+' 前':
    'ref' in e.when?'时间待定 · '+entries.find(a=>a.id===('ref' in e.when?e.when.ref:''))?.title+
    (e.when.kind==='before'?'之前':e.when.kind==='after'?'之后':' 偏移 '+e.when.delta+' 刻'):'时间待定'
  const filtered=entries.filter(e=>(!entity||e.subjects.includes(entity)) &&
    (!period || (e.tick!==null && e.tick<period.end! && (e.end===null?e.tick>=period.tick!:e.end>period.tick!))))
  return <>
    <div className="subview-toolbar">
      <select aria-label="实体轨迹" value={entity} onChange={e=>select(e.target.value)}>
        <option value="">全部历史 · {entries.length} 条</option>
        {view.nodes.map(n=><option key={n.id} value={n.id}>{n.name}的一生</option>)}
      </select>
      {entries.some(e=>e.end!==null) && <select aria-label="筛选时期" value={range} onChange={e=>filter(e.target.value)}>
        <option value="">全部时期</option>
        {entries.filter(e=>e.end!==null).map(e=><option key={e.id} value={e.id}>{e.title}</option>)}
      </select>}
      <span className="text-muted-ob mono" style={{marginLeft:'auto'}}>共 {filtered.length} 条记录</span>
    </div>
    <ol className="revision-list">{filtered.map(e=>{
      const undated=e.tick===null
      const planned=e.tick!==null && e.tick>clock
      return <li key={e.id} className={undated?'is-undated':planned?'is-planned':''}>
        <button className="timeline-entry-btn" disabled={undated||planned} onClick={()=>e.tick!==null&&seek(e.tick)}>
          <span className={'badge mono '+(undated?'badge-ob-neutral':planned?'badge-ob-trial':'badge-ob-canon')}>{label(e)}</span>
          <span className="timeline-entry-sep" aria-hidden="true"> · </span>
          <strong className="timeline-entry-title">{e.title}</strong>
        </button>
        {e.text && e.text!==e.title && <p className="timeline-entry-body">{e.text}</p>}
        {view.events.filter(event=>event.id.split(':')[0]==='e-'+e.id).map(event=><div className="timeline-subevent" key={event.id}>
          <span>{event.cause?'↳ ':''}{viewTemplate(view).model.eventTypes[event.type]?.label}</span>
          {event.rule && <span className="badge badge-ob-neutral mono">{event.rule}</span>}
        </div>)}
      </li>
    })}</ol>
    {!entries.length && <div className="ob-panel text-muted-ob">在起点写下第一条纪事，日期可以稍后补充。</div>}
  </>
}

export function Lifetime({view,created}:{view:WorldView,created:{index:number,name:string}[]}){
  const [ref,choose]=useState('')
  const endings=view.timeline!.entries.filter(e=>e.category==='note' && e.tick!==null &&
    e.tick>view.tick && e.tick<=view.timeline!.clock)
  if(!endings.length || !created.length)return null
  return <>
    <label>存续期结束于<select name="untilNote" value={ref} onChange={e=>choose(e.target.value)}>
      <option value="">未指定</option>
      {endings.map(e=><option value={e.id} key={e.id}>{dateLabel(view,e.tick!)} · {e.title}</option>)}
    </select></label>
    {ref && <label>届时结束存续的实体<select name="untilIndex" required>
      {created.map(c=><option key={c.index} value={c.index}>{c.name}</option>)}
    </select></label>}
  </>
}
