import type { BaseAction, Definition, EntryInfo, Revision, Seed, Timeline } from '../../contracts/src'
import type { Row } from '../../storage/src/database'
import { extend, type Template } from '../../templates/src'
import { check, tick } from './input'
import { calculate, initial } from './operations'

type Step={id:string,at:number,edit:BaseAction,until?:{ref:string,index:number}}
export type Program=Timeline & {steps:Step[],seeded:boolean,origin:string}

function title(t:Template,a:BaseAction){
  switch(a.kind){
    case 'step': return '整步推演'
    case 'reweight': return '调整票权'
    case 'add': return '新增 '+a.name
    case 'act': return t.model.actions[a.action]?.label ?? a.action
    case 'author': return a.text.slice(0,48)
    case 'remove':return '移除实体'
    case 'repair':return '修复重复实体'
    case 'relationEdit':return a.attributes?'修改关系属性':'结束关系'
    case 'relation':return '修订关系'
    case 'revise':return '修订档案'
    case 'manuscript':return '文字手稿'
    case 'link':return '建立关联'
  }
}
function subjects(a:BaseAction,id:string):string[]{
  switch(a.kind){
    case 'step':return a.intents.map(i=>i.actor)
    case 'add':return ['n-'+id]
    case 'remove':return [a.entity]
    case 'act':return Object.values(a.args).filter((x):x is string=>typeof x==='string')
    case 'relationEdit':return [a.edge.from,a.edge.to]
    case 'relation':return [a.edge.from,a.edge.to,...(a.replacement?[a.replacement.from,a.replacement.to]:[])]
    case 'link':case 'repair':return [a.from,a.to]
    case 'revise':return Object.keys(a.names)
    case 'author': {
      const refs=new Map(a.draft.edits.flatMap(({command:c},i)=>c.op==='create'?[[c.ref,'n'+i+'-'+id] as const]:[]))
      return a.draft.edits.flatMap(({command:c})=>c.op==='create'?[c.ref]:
        [c.subject,...('target' in c?[c.target]:[]),...(c.holder?[c.holder]:[])]).map(k=>refs.get(k)??k)
    }
    default:return []
  }
}

export function modelFor(t:Template,defs:Definition[]){
  const keys=new Set([...Object.keys(t.model.entityTypes),...Object.keys(t.model.predicates)])
  check(defs.length<=256,'E_LIMIT')
  for(const d of defs){
    check(!keys.has(d.key),'E_DUPLICATE')
    keys.add(d.key)
  }
  const next=extend(t,defs)
  for(const d of defs) if(d.kind!=='entity'){
    check(Object.hasOwn(next.model.entityTypes,d.subject),'E_TYPE')
    if(d.kind==='relation') check(Object.hasOwn(next.model.entityTypes,d.target),'E_TYPE')
  }
  return next
}

// Resolve the reference graph without inventing dates for partial orders.
// Bounds are inclusive internally. Reject even an unanchored reference cycle.
function resolve(entries:EntryInfo[]){
  const byId=new Map(entries.map(e=>[e.id,e]))
  const path=new Set<string>()
  const done=new Map<string,[number,number]>()
  function visit(e:EntryInfo):[number,number]{
    const prev=done.get(e.id)
    if(prev)return prev
    check(!path.has(e.id),'E_TIME_ORDER')
    path.add(e.id)
    const w=e.when
    let lo=-Infinity,hi=Infinity
    if(w.kind==='exact')lo=hi=w.tick
    else if(w.kind==='window'){lo=w.from;hi=w.to-1}
    else if(w.kind!=='unknown'){
      const parent=byId.get(w.ref)
      check(parent,'E_REF')
      const [a,b]=visit(parent)
      if(w.kind==='offset'){lo=a+w.delta;hi=b+w.delta}
      if(w.kind==='before')hi=b-1
      if(w.kind==='after')lo=a+1
    }
    if(Number.isFinite(lo))tick(lo)
    if(Number.isFinite(hi))tick(hi)
    e.tick=lo===hi?lo:null
    check(e.category==='note'||e.tick!==null,'E_TIME_UNRESOLVED')
    check(e.end===null || (e.tick!==null && e.end>e.tick),'E_TIME_RANGE')
    done.set(e.id,[lo,hi])
    path.delete(e.id)
    return [lo,hi]
  }
  for(const e of entries)visit(e)
}

export function program(t:Template,history:Revision[],rev:string):Program{
  const all=new Map(history.map(r=>[r.rev,r]))
  const chain:Revision[]=[]
  const seen=new Set<string>()
  let cursor:string|null=rev
  while(cursor){
    const r:Revision|undefined=all.get(cursor)
    check(r && !seen.has(cursor),'E_REVISION')
    seen.add(cursor)
    chain.push(r)
    cursor=r.action.kind==='fork'?r.action.source:r.parent
  }
  let entries:EntryInfo[]=[],steps:Step[]=[],seeded=true
  const definitions:Definition[]=[]
  let calendar={name:'',unit:t.defaultTickUnit,anchor:0,span:1,zero:true}
  for(const r of chain.reverse()){
    const a=r.action,id=r.rev
    if(a.kind==='create'||a.kind==='advance')continue
    if(a.kind==='calendar'){calendar=a.calendar;continue}
    if(a.kind==='define'){definitions.push(...a.definitions);continue}
    if(a.kind==='fork'){
      resolve(entries)
      seeded=seeded && a.tick>=0
      entries=entries.filter(e=>e.tick!==null && e.tick<=a.tick)
      const kept=new Map(entries.map(e=>[e.id,e]))
      for(const e of entries)if('ref' in e.when && !kept.has(e.when.ref))e.when={kind:'exact',tick:e.tick!}
      steps=steps.filter(s=>kept.has(s.id))
      // A future ending caused by an event on the source branch is not a lease.
      for(const s of steps)if(s.until && !kept.has(s.until.ref))delete s.until
      continue
    }
    if(a.kind==='move'){
      check(!['step','reweight','repair'].includes(all.get(a.ref)?.action.kind??''),'E_HISTORY_IMPACT')
      const e=entries.find(e=>e.id===a.ref)
      check(e,'E_REF')
      e.when=a.when
      continue
    }
    if(a.kind==='note'){
      entries.push({id,title:a.title,text:a.text,tick:null,when:a.when,end:a.end,subjects:[],category:'note'})
      continue
    }
    const edit=a.kind==='date'?a.edit:a
    if(edit.kind==='manuscript')continue
    if(edit.kind==='author' && edit.draft.definitions)definitions.push(...edit.draft.definitions)
    const at=a.kind==='date'?a.tick:r.tick
    steps.push({id,at,edit,until:a.kind==='date'?a.until:undefined})
    entries.push({id,title:title(t,edit),text:edit.kind==='author'?edit.text:'',when:{kind:'exact',tick:at},tick:at,
      end:null,subjects:subjects(edit,id),category:edit.kind==='act'||edit.kind==='step'?'event':'edit'})
  }
  resolve(entries)
  const clock=all.get(rev)!.tick
  const positions=new Map(entries.map(e=>[e.id,e.tick]))
  for(const s of steps){
    s.at=positions.get(s.id)!
    check(s.at<=clock,'E_TIME_RANGE')
  }
  const ends:Step[]=[]
  for(const s of steps)if(s.until){
    const ending=entries.find(e=>e.id===s.until!.ref)
    check(ending?.category==='note','E_REF')
    check(ending.tick!==null,'E_TIME_UNRESOLVED')
    check(ending.tick>s.at && ending.tick<=clock,'E_TIME_RANGE')
    const entity=s.edit.kind==='add'?'n-'+s.id:'n'+s.until.index+'-'+s.id
    ending.subjects.push(entity)
    ends.push({id:ending.id,at:ending.tick,edit:{kind:'remove',entity}})
  }
  // End boundaries are exclusive. Apply them before ordinary commands at that tick.
  steps=[...ends,...steps].sort((a,b)=>a.at-b.at)
  entries.sort((a,b)=>(a.tick??Infinity)-(b.tick??Infinity))
  return {origin:chain[0]!.rev,entries,steps,clock,seeded,calendar,definitions}
}

export function active(rows:Row[],at:number){
  return rows.filter(r=>r.kind!=='tombstone' && r.valid_from<=at && (r.valid_to==null||r.valid_to>at))
}

// Rebuild in world order. Revisions remain in approval order. Branch roots
// inherit only the commands that actually occurred by their cut.
export function replay(t:Template,seed:Seed,p:Program){
  const records=new Map<string,Row>()
  let seeded=false
  function init(){
    if(seeded||!p.seeded)return
    for(const row of initial(t,seed,p.origin))records.set(row.record_id,row)
    seeded=true
  }
  for(const s of p.steps){
    if(s.at>=0)init()
    const rows=active([...records.values()],s.at)
    const result=calculate(t,rows,s.edit,s.id,s.edit.kind==='act'||s.edit.kind==='step'||s.edit.kind==='reweight'?tick(s.at-1):s.at)
    for(const r of result.changes)records.set(r.record_id,r)
  }
  init()
  return [...records.values()].filter(r=>r.kind!=='tombstone')
}

export function impacts(old:Program,next:Program){
  const lines:string[]=[]
  const previous=new Map(old.entries.map(e=>[e.id,e]))
  for(const e of next.entries){
    const before=previous.get(e.id)
    if(before && before.tick!==e.tick)lines.push(e.title+' · '+(before.tick??'待定')+' → '+(e.tick??'待定'))
  }
  return lines
}
