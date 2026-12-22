import type { RepairPair, RepairReport, WorldView } from '../../../contracts/src'
import type { Row } from '../../../storage/src/database'
import { attributeLabel, managed, templateFor, type Template } from '../../../templates/src'
import { check } from '../input'

const touches=(r:Row,id:string)=>r.subject_id===id || r.target_id===id || r.holder_id===id
const order=(a:Row,b:Row)=>a.record_id<b.record_id?-1:a.record_id>b.record_id?1:0
const refers=(event:WorldView['events'][number],id:string)=>
  Object.values(event.args).includes(id) || event.writes?.some(w=>w.subject===id)

// Derive the same groups from base records during inspection, preview, commit and replay.
// A projected value may be derived and must never be copied into a base fact.
export function planRepair(t:Template,rows:Row[],{from,to}:RepairPair){
  const entities=new Map(rows.filter(r=>r.kind==='entity').map(r=>[r.record_id,r]))
  const source=entities.get(from),target=entities.get(to)
  const name=(r:Row):string=>JSON.parse(r.payload!).name.trim()
  check(from!==to && source && target && source.type_key===target.type_key && name(source)===name(target),'E_IDENTITY')
  const node=(id:string)=>name(entities.get(id)!)+(id===from||id===to?' ['+id+']':'')
  const blocked=new Set<string>()
  if(t.actors.some(n=>n.id===from))blocked.add('模板中的初始对象只能保留，请交换方向')
  for(const r of rows)if(r.kind==='event'){
    const p=JSON.parse(r.payload!)
    if(refers({...p,args:p.args??p},from))blocked.add('待合并对象参与过事件，保留原结算 · '+r.record_id)
  }
  const facts=rows.filter(r=>r.kind==='fact' && (touches(r,from)||touches(r,to))).sort(order)
  const base=templateFor(t.key).model.predicates
  function describe(r:Row){
    const spec=t.model.predicates[r.type_key]!
    const value=r.target_id?node(r.target_id):String(JSON.parse(r.payload!))+(spec.value?.unit??'')
    return (r.holder_id?node(r.holder_id)+' 认为 ':'')+node(r.subject_id!)+' · '+spec.label+' → '+value+attributeLabel(t.model,r.type_key,r.relation?.attributes)
  }
  const map=(key?:string|null)=>key===from?to:key
  const groups=new Map<string,{old:Row,next:Row}[]>()
  for(const old of facts){
    const next={...old,subject_id:map(old.subject_id),target_id:map(old.target_id),holder_id:map(old.holder_id)}
    const spec=t.model.predicates[old.type_key]!
    if(touches(old,from)){
      if(next.subject_id===next.target_id)blocked.add('迁移将产生自环 · '+describe(old))
      if(old.event_id || managed(t,old.type_key) || (!old.holder_id && !old.target_id && Object.hasOwn(base,old.type_key)))
        blocked.add('涉及模板状态、余额或事件记录 · '+describe(old))
    }
    const instance=t.model.relationTypes?.[old.type_key]?.parallel?old.relation?.id:null
    const slot=JSON.stringify([instance,next.subject_id,next.type_key,next.holder_id,
      spec.cardinality==='one'?null:next.target_id])
    const group=groups.get(slot)??[]
    group.push({old,next})
    groups.set(slot,group)
  }
  const report:RepairReport={sides:[from,to].map(id=>({id,facts:facts.filter(r=>touches(r,id)).map(describe),references:[]})),
    conflicts:[],blocked:[],moves:[]}
  const ends:Row[]=[source],adds:Row[]=[]
  const choices:{old:Row,next:Row}[][]=[]
  for(const group of groups.values()){
    if(!group.some(g=>touches(g.old,from)))continue
    if(group.length>1 && group.some(g=>g.old.relation)){
      blocked.add('独立关系不可自动合并，请先核对并结束冲突关系 · '+describe(group[0]!.old))
      continue
    }
    const values=new Set(group.map(g=>JSON.stringify([g.next.target_id,g.next.payload])))
    if(values.size>1){
      report.conflicts.push(group.map(g=>({id:g.old.record_id,label:describe(g.old)})))
      choices.push(group)
      if(group.some(g=>g.old.event_id))blocked.add('冲突涉及事件写入记录，不能覆盖')
      continue
    }
    const winner=group.find(g=>!touches(g.old,from))??group[0]!
    for(const g of group)if(touches(g.old,from))ends.push(g.old)
    if(touches(winner.old,from))adds.push(winner.next)
    report.moves.push((group.length>1?'去重':'迁移')+' · '+describe(winner.next))
  }
  if(choices.length>256)blocked.add('冲突超过 256 项，无法一次裁决')
  report.blocked=[...blocked]
  function resolve(winners:string[],rev:string,tick:number){
    check(!report.blocked.length,'E_REPAIR_BLOCKED')
    check(winners.length===choices.length,'E_CONFLICT')
    const end=ends.slice(),add=adds.slice()
    const impact=['合并 '+node(from)+' → '+node(to)+'，保留旧修订和历史引用',...report.moves]
    for(const group of choices){
      const selected=group.filter(g=>winners.includes(g.old.record_id))
      check(selected.length===1,'E_CONFLICT')
      const winner=selected[0]!
      for(const g of group){
        if(g!==winner || touches(g.old,from))end.push(g.old)
        impact.push((g===winner?'采纳':'不再沿用')+' · '+describe(g.old))
      }
      if(touches(winner.old,from))add.push(winner.next)
    }
    const insert=add.map((row,i):Row=>({...row,record_id:'m'+i+'-'+rev,valid_from:tick,valid_to:null,
      ...(row.relation?{relation:{...row.relation,sourceRev:rev}}:{})}))
    return {end,insert,impact}
  }
  return {report,resolve}
}

// Timeline entries already incorporate branch cuts and moved dates. Never scan unrelated revisions.
export function withReferences(report:RepairReport,view:WorldView,t:Template){
  for(const side of report.sides){
    const node=view.nodes.find(n=>n.id===side.id)!
    for(const [key,value] of Object.entries(node.values)){
      const spec=t.model.predicates[key]!
      if(value===null && spec.value?.unit && !managed(t,key))
        side.facts.push(spec.label+' · 未知')
    }
    if(t.actors.some(n=>n.id===side.id)){
      const root=view.history.find(r=>r.action.kind==='create')!
      side.references.push({rev:root.rev,tick:0,title:'初始建档'})
    }
    const events=new Set(view.events.filter(e=>refers(e,side.id)).map(e=>e.id.split(':')[0]))
    for(const entry of view.timeline!.entries){
      if(entry.tick===null || entry.tick>view.tick)continue
      if(entry.subjects.includes(side.id)||events.has('e-'+entry.id))
        side.references.push({rev:entry.id,tick:entry.tick,title:entry.title})
    }
  }
  return report
}
