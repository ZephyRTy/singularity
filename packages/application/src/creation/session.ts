import { randomUUID } from 'node:crypto'
import type { AgentAPI, AuthorAction, BoundDraft, Cursor, SourceOptions, SourceQuery, SourceRef, WorldView } from '../../../contracts/src'
import { attributeLabel, viewTemplate } from '../../../templates/src'
import { change, check, fields, id } from '../input'
import { modelFor } from '../timeline'
import {snapshot,type CreationWorld} from './workspace'
import {CreationStore} from '../../../storage/src/creation'
import {appendGoalLink,goalLinks} from './goal-links'
import { prune, references, resolve } from './resolve'

export type Candidates={action:AuthorAction,groups:string[],notes:{text:string,indexes:number[]}[]}
type Manuscript={
  version:number,text:string,scope:{country:boolean,politics:boolean,extensive:boolean},origin:SourceOptions['origin'],candidates?:Candidates
  excerpts?:[string,SourceRef][],parent?:string
}
type Point=Cursor & {at:number}

// A new key with an existing display label must not bypass identity matching.
export function canonicalTypes(view:WorldView,action:AuthorAction):AuthorAction{
  const defs=action.draft.definitions??[]
  if(!defs.length)return action
  const template=viewTemplate(view)
  modelFor(template,defs)
  const aliases=new Map<string,string>()
  const types=Object.entries(template.model.entityTypes)
  for(const d of defs)if(d.kind==='entity'){
    const same=types.filter(([,t])=>t.label.trim()===d.label.trim())
    check(same.length<=1,'E_TYPE')
    if(same.length)aliases.set(d.key,same[0]![0])
    else types.push([d.key,d])
  }
  if(!aliases.size)return action
  const key=(k:string)=>aliases.get(k)??k
  const definitions=defs.filter(d=>!aliases.has(d.key)).map(d=>d.kind==='entity'?d:
    d.kind==='relation'?{...d,subject:key(d.subject),target:key(d.target)}:{...d,subject:key(d.subject)})
  const edits=action.draft.edits.map(e=>e.command.op==='create'?
    {...e,command:{...e.command,type:key(e.command.type)}}:e)
  return {...action,draft:prune({...action.draft,edits,definitions})}
}

function options(view:WorldView,source:Manuscript):SourceOptions {
  const {origin,candidates,scope}=source
  const paragraphs=source.excerpts?source.text.split(/\r?\n/).filter(p=>p.trim()).map(p=>p.slice(0,40)):[]
  if(!candidates)return {origin,selected:[],groups:[],paragraphs}
  const {action:{draft},groups}=candidates
  const model=modelFor(viewTemplate(view),draft.definitions??[]).model
  const names=new Map(view.nodes.map(n=>[n.id,n.name]))
  for(const {command:c} of draft.edits)if(c.op==='create')names.set(c.ref,c.name)
  const rows=new Map<string,SourceOptions['groups'][number]>()
  const selected:number[]=[]
  const {country,politics,extensive}=scope
  const countries:number[]=[]
  draft.edits.forEach(({command:c},index)=>{
    const group=groups[index]!
    if(!rows.has(group))rows.set(group,{label:group,items:[]})
    const category=c.op==='create'?model.entityTypes[c.type]!.label:undefined
    const label=c.op==='create'?category+' · '+c.name:
      (c.holder?names.get(c.holder)+'认为 ':'')+names.get(c.subject)+' · '+model.predicates[c.predicate]!.label+
      ' → '+('target' in c?names.get(c.target)+attributeLabel(model,c.predicate,c.attributes):String(c.value))
    rows.get(group)!.items.push({index,label,category})
    if(category && /^(国家|王国|公国|帝国|国度)$/.test(category))countries.push(index)
    if(politics && c.op==='assert' && !c.subject.startsWith('@') && !c.holder &&
      /政治制度|政体/.test(model.predicates[c.predicate]!.label))selected.push(index)
  })
  // Unknown or ambiguous creative scope starts unselected. A group name never authorizes writes.
  if(!politics && country && countries.length===1)selected.push(countries[0]!)
  if(!politics && !country && !extensive && draft.edits.length===1 && draft.edits[0]!.command.op==='create')selected.push(0)
  return {groups:[...rows.values()],selected,origin,paragraphs}
}

export class CreationSession {
  private drafts=new Map<string,{point:Point,action:AuthorAction,origin?:SourceOptions['origin']}>()
  constructor(private worlds:CreationWorld,private store=new CreationStore()){}
  clear(){this.drafts.clear()}

  private snapshot(point:Point){
    return snapshot(this.worlds,point)
  }
  private validate(view:WorldView,action:AuthorAction){
    const {world,branch,rev,tick}=view
    this.worlds.validateDraft({world,branch,rev,action:tick===view.timeline!.clock?action:{kind:'date',tick,edit:action}})
  }
  private add(point:Point,source:Manuscript,key:string=randomUUID()):SourceRef{
    this.store.save(point,key,source.version,'source',source.text,source,source.parent)
    return {id:key,version:source.version}
  }
  save(view:WorldView,request:string,text:string,candidates?:Candidates,auto=false){
    const scope={country:/国家|王国|公国|帝国/.test(request),politics:/政治制度|政体/.test(request),
      extensive:/完整|详细|全面|派系|组织|人物|冲突/.test(request)}
    const source:Manuscript={text,scope,version:1,origin:'模型创作',excerpts:[]}
    let warning:string|undefined
    if(candidates){
      try{
        candidates={...candidates,action:canonicalTypes(view,candidates.action)}
        if(!auto)this.validate(view,candidates.action)
        source.candidates=candidates
      }catch{warning='候选未通过世界校验，已保留手稿。'}
    }
    return {sourceRef:this.add({...view,at:view.tick},source),warning}
  }
  read(q:SourceQuery){
    const {sourceRef:ref}=q
    fields(ref,['id','version'])
    check(Number.isSafeInteger(ref.version),'E_SOURCE')
    const source=this.store.read<Manuscript>(q,id(ref.id),ref.version,'source')
    check(source.version===ref.version && typeof source.text==='string' && source.text.length<=8192,'E_SOURCE')
    return source
  }
  initial(view:WorldView,sourceRef:SourceRef){
    const source=this.read({...view,at:view.tick,sourceRef})
    if(!source.candidates)return
    return {candidates:source.candidates,selected:options(view,source).selected}
  }
  inspect(q:SourceQuery){
    fields(q,['world','branch','rev','at','sourceRef'])
    return options(this.snapshot(q),this.read(q))
  }
  edit(q:SourceQuery & {text:string}){
    fields(q,['world','branch','rev','at','sourceRef','text'])
    this.snapshot(q)
    const source=this.read(q)
    check(typeof q.text==='string' && q.text.trim() && q.text.length<=8192)
    if(q.text===source.text)return q.sourceRef
    return this.add(q,{...source,version:source.version+1,text:q.text,origin:'混合来源',candidates:undefined,excerpts:[],parent:undefined})
  }
  excerpt(q:SourceQuery & {paragraphs:number[],instruction:string}){
    fields(q,['world','branch','rev','at','sourceRef','paragraphs','instruction'])
    this.snapshot(q)
    const source=this.read(q)
    check(source.excerpts && typeof q.instruction==='string' && q.instruction.length<=8192,'E_SOURCE')
    const lines=source.text.split(/\r?\n/).filter(p=>p.trim())
    check(Array.isArray(q.paragraphs) && q.paragraphs.length && q.paragraphs.length<=lines.length)
    const selected=new Set(q.paragraphs)
    const chosen=lines.filter((_,i)=>selected.has(i))
    check(chosen.length===q.paragraphs.length)
    const text=chosen.join('\n')
    const key=JSON.stringify([text,q.instruction])
    const cached=source.excerpts.find(([k])=>k===key)?.[1]
    if(cached)return cached
    const ref=this.add(q,{...source,text,candidates:undefined,excerpts:undefined,parent:q.sourceRef.id})
    source.excerpts.push([key,ref])
    this.add(q,source,q.sourceRef.id)
    return ref
  }
  attach(q:SourceQuery,action:AuthorAction){
    const source=this.read(q)
    check(!source.candidates && action.text===source.text,'E_SOURCE')
    const view=this.snapshot(q)
    action=canonicalTypes(view,action)
    this.validate(view,action)
    source.candidates={action,groups:action.draft.edits.map(()=>'补充提取'),notes:[]}
    this.add(q,source,q.sourceRef.id)
  }
  select(q:SourceQuery & {selected:number[]}){
    fields(q,['world','branch','rev','at','sourceRef','selected'])
    const view=this.snapshot(q)
    const {origin,candidates}=this.read(q)
    check(candidates && Array.isArray(q.selected) && q.selected.length>0 && q.selected.length<=64,'E_SOURCE')
    const {action,notes}=candidates
    const selected=new Set(q.selected)
    const edits=action.draft.edits.filter((_,i)=>selected.has(i))
    check(edits.length===q.selected.length)
    const refs=new Set(edits.flatMap(({command:c})=>c.op==='create'?[c.ref]:[]))
    check(edits.every(e=>references(e.command).every(r=>!r.startsWith('@')||refs.has(r))),'E_DEPENDENCY')
    const assumptions=notes.length?notes.filter(n=>n.indexes.every(i=>selected.has(i))).map(n=>n.text):
      edits.length===action.draft.edits.length?action.draft.assumptions:[]
    const omitted=action.draft.edits.filter((_,i)=>!selected.has(i))
    return this.bind(view,{...action,draft:prune({...action.draft,edits,assumptions})},origin,false,omitted)
  }
  bind(view:WorldView,action:AuthorAction,origin?:SourceOptions['origin'],auto=false,omitted:AuthorAction['draft']['edits']=[]):BoundDraft{
    const {world,branch,rev,tick:at}=view
    const draft=prune(canonicalTypes(view,action).draft)
    if(!auto)for(const link of goalLinks(view,draft,omitted))appendGoalLink(draft,link)
    const text=origin?'【'+origin+'】\n'+[...new Set(draft.edits.flatMap(e=>e.evidence.map(v=>v.quote)))].join('\n'):action.text
    check(text.length<=8192,'E_SIZE')
    const bound={...action,text,draft}
    if(!auto)this.validate(view,bound)
    const draftId=randomUUID()
    this.drafts.set(draftId,{point:{world,branch,rev,at},action:structuredClone(bound),origin})
    return {...bound,draftId}
  }
  preview(input:Parameters<AgentAPI['previewDraft']>[0]){
    fields(input,['draftId','choices','change'])
    const bound=this.drafts.get(id(input.draftId))
    check(bound,'E_SOURCE')
    const view=this.snapshot(bound.point)
    const parsed=change(input.change)
    const {action:a,world,rev,branch}=parsed
    check(world===view.world && rev===view.rev && (branch===view.branch ||
      (branch==='trial' && !view.heads.trial && view.branch==='canon' && view.tick===view.timeline!.clock)),'E_STALE')
    const base=a.kind==='date'?a.edit:a
    check(base.kind==='author' && (a.kind==='date'?a.tick:view.timeline!.clock)===view.tick,'E_STALE')
    check(input.choices && typeof input.choices==='object' && !Array.isArray(input.choices))
    if(bound.origin)check(base.text===bound.action.text,'E_EVIDENCE')
    const result=resolve(view,canonicalTypes(view,base).draft,input.choices)
    const edit={...base,draft:result.draft}
    if(a.kind==='date' && a.until){
      const index=result.indexes.get(a.until.index)
      check(index!==undefined,'E_REF')
      a.until.index=index
    }
    const action=a.kind==='date'?{...a,edit}:edit
    const proposal=this.worlds.preview({...parsed,action})
    proposal.impact=[...result.impact,...(proposal.impact??[])]
    return {action,proposal}
  }
}
