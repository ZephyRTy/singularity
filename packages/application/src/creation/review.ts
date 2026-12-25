import {randomUUID} from 'node:crypto'
import type {
  AuthorAction,AuthorEdit,Branch,Cursor,Definition,DisplayKey,IdentityChoices,
  ReviewApproval,ReviewCard,ReviewKey,ReviewUpdate,WorldView,MaterialQuery,CreationIdea,IdeaHint
} from '../../../contracts/src'
import {attributeLabel,viewTemplate} from '../../../templates/src'
import {branch,check,fields,id,storedAction,type Amendment} from '../input'
import {modelFor} from '../timeline'
import type {CreationStore} from '../../../storage/src/creation'
import {Workspace,snapshot,type CreationWorld} from './workspace'
import {collisions,prune,references,resolve} from './resolve'
import {canonicalTypes,type Candidates} from './session'
import {ideasFor,suggestIdeas} from './ideas'
import {appendGoalLink,goalLinks} from './goal-links'
import {matchName} from './matching'

type Point=Cursor & {at:number}
type Item={id:string,edit:AuthorEdit,group:string,selected:boolean,origin:string}
type State=ReviewKey & {
  skippedLinks?:string[]
  ideas:CreationIdea[]
  point:Point,target:Branch,thread:string,items:Item[],definitions:Definition[],choices:IdentityChoices
  notes:{text:string,items:string[]}[],prose:string,changes:string[]
}
type Ticket={card:ReviewCard,shown:boolean,inferred:number[]}
type Turn={turnId:string,allowed:Map<string,string>,visible:Set<string>}
const samePoint=(a:Point,b:Point)=>a.world===b.world && a.branch===b.branch && a.rev===b.rev && a.at===b.at
const keyOf=(view:WorldView):Point=>({world:view.world,branch:view.branch,rev:view.rev,at:view.tick})
const fresh=()=>randomUUID()

export function targetFor(view:WorldView,value:Branch){
  const target=branch(value)
  check(target===view.branch || (target==='trial' && view.branch==='canon' && !view.heads.trial &&
    view.tick===view.timeline!.clock),'E_STALE')
  return target
}

function describe(view:WorldView,s:State){
  const names=new Map(view.nodes.map(n=>[n.id,n.name]))
  const model=modelFor(viewTemplate(view),s.definitions).model
  for(const {edit:{command:c}} of s.items)if(c.op==='create')names.set(c.ref,c.name)
  const name=(key:string)=>names.get(key)??key
  return (c:AuthorEdit['command'])=>c.op==='create'?
    '新增'+(model.entityTypes[c.type]?.label??c.type)+' · '+c.name:
    (c.holder?name(c.holder)+'认为 ':'')+name(c.subject)+' · '+(model.predicates[c.predicate]?.label??c.predicate)+
    ' → '+('target' in c?name(c.target)+attributeLabel(model,c.predicate,c.attributes):String(c.value))
}

// Selection, identity bindings and evidence never come from a renderer-supplied Change.
function compile(s:State,items:Item[]):AuthorAction {
  const selected=new Set(items.map(i=>i.id))
  const assumptions=s.notes.filter(note=>note.items.every(i=>selected.has(i))).map(note=>note.text)
  const draft=prune({kind:'draft',edits:items.map(i=>i.edit),definitions:s.definitions,assumptions})
  const lines=new Set(items.flatMap(i=>i.edit.evidence.map(e=>'【'+i.origin+'】'+e.quote)))
  const text=[...lines].join('\n')
  check(text.length<=8192,'E_SIZE')
  const action=storedAction({kind:'author',text,draft})
  check(action.kind==='author','E_DRAFT')
  return action
}

function checkRefs(items:Item[]){
  const refs=new Set<string>()
  for(const {edit:{command:c}} of items)if(c.op==='create'){
    check(!refs.has(c.ref),'E_DUPLICATE')
    refs.add(c.ref)
  }
  for(const {edit} of items)for(const r of references(edit.command))
    check(!r.startsWith('@')||refs.has(r),'E_DEPENDENCY')
}

function amendState(view:WorldView,s:State,turn:Turn,patch:Amendment,source:string){
  const next=structuredClone(s)
  const touched=new Set<string>()
  const offered=new Set(turn.allowed.values())
  const hiddenRefs=new Set(s.items.flatMap(i=>!offered.has(i.id) && i.edit.command.op==='create'?[i.edit.command.ref]:[]))
  const label=describe(view,s)
  next.prose=s.prose+'\n\n'+patch.text
  next.changes=[]
  function normalize(edit:AuthorEdit){
    const copy=structuredClone(edit)
    const origin=copy.evidence[0]!.messageId
    check(origin==='source'||origin==='manuscript','E_EVIDENCE')
    for(const e of copy.evidence){
      check(e.messageId===origin && (origin==='source'?source:patch.text).includes(e.quote),'E_EVIDENCE')
      check(!('value' in copy.command || 'attributes' in copy.command) || !ideasFor(e.quote,'作者原文').length,'E_EVIDENCE')
      e.messageId='source'
    }
    for(const ref of references(copy.command)){
      check(!hiddenRefs.has(ref),'E_SCOPE')
      if(ref.startsWith('@'))continue
      check(turn.visible.has(ref),'E_SCOPE')
      const n=view.nodes.find(n=>n.id===ref)!
      check(view.nodes.filter(o=>o.name===n.name && o.type===n.type).length===1 ||
        source.split(/[^a-zA-Z0-9_-]+/).includes(ref),'E_IDENTITY')
    }
    return {edit:copy,origin:origin==='source'?'作者补充':'模型创作'}
  }
  for(const change of patch.changes){
    if(change.op==='add'){
      const group=change.group
      check(group.group.trim(),'E_DRAFT')
      next.definitions.push(...group.definitions??[])
      const added=group.edits.map(edit=>({id:fresh(),group:group.group,selected:true,...normalize(edit)}))
      for(const note of group.assumptions??[]){
        check(note.editIndexes.every(i=>i<added.length),'E_DRAFT')
        next.notes.push({text:note.text,items:note.editIndexes.map(i=>added[i]!.id)})
      }
      next.items.push(...added)
      next.changes.push('补充「'+group.group+'」')
    }else{
      const key=turn.allowed.get(change.item)
      check(key && !touched.has(key),'E_SCOPE')
      touched.add(key)
      const found=next.items.find(i=>i.id===key)!
      const old=label(found.edit.command)
      next.notes=next.notes.filter(note=>!note.items.includes(key))
      if(change.op==='drop'){
        next.changes.push('移除待审项 · '+old)
        next.items=next.items.filter(i=>i!==found)
      }else{
        Object.assign(found,normalize(change.edit))
        next.changes.push('已替换 · '+old)
      }
    }
    check(next.items.length<=64 && next.definitions.length<=32 && next.notes.length<=32,'E_LIMIT')
  }
  checkRefs(next.items)
  if(next.items.length){
    const action=canonicalTypes(view,compile(next,next.items))
    next.definitions=action.draft.definitions??[]
    next.items.forEach((item,i)=>item.edit=action.draft.edits[i]!)
  }else next.definitions=[]
  return next
}

export class ReviewService {
  private readonly owner=Symbol('conversation')
  private state?:State
  private ticket?:Ticket
  private turn?:Turn
  private receipts=new Map<string,{key:DisplayKey,world:string}>()
  readonly workspace:Workspace
  constructor(private worlds:CreationWorld,private store:CreationStore){
    this.workspace=new Workspace(worlds,store)
  }

  private active(key:ReviewKey){
    const s=this.state
    check(s && s.draftId===key.draftId && s.version===key.version,'E_STALE')
    return s
  }
  private snapshot(s:State){
    const view=snapshot(this.worlds,s.point)
    targetFor(view,s.target)
    return view
  }
  private invalidate(){
    const proposal=this.ticket?.card.proposal
    if(proposal)this.worlds.reject(proposal.id,this.owner)
    this.ticket=undefined
    this.turn=undefined
    if(this.state)this.state.version++
  }
  suspend(){
    this.invalidate()
  }
  private load(p:Point,draftId:string,version:number){
    check(Number.isSafeInteger(version) && version>0,'E_SOURCE')
    const s=this.store.read<State>(p,id(draftId),version,'draft')
    check(s.draftId===draftId && s.version===version && samePoint(p,s.point),'E_SOURCE')
    id(s.thread)
    check(s.items.length<=64 && new Set(s.items.map(i=>id(i.id))).size===s.items.length,'E_SOURCE')
    checkRefs(s.items)
    if(s.items.length)compile(s,s.items)
    return s
  }
  private restore(p:Point,draftId:string,version:number){
    check(!this.turn && !this.ticket?.card.proposal,'E_REVIEW_BUSY')
    const s=this.load(p,draftId,version)
    const view=this.snapshot(s)
    const card=this.summary(view,s,'E_PAUSED')
    this.store.activate(p,s)
    this.state=s
    this.ticket=undefined
    return card
  }
  reopen(q:MaterialQuery){
    const m=this.workspace.find(q)
    check(!this.state && m.kind==='draft' && m.at===q.at && m.rev===q.rev,'E_STALE')
    return this.restore(q,m.id,m.version)
  }
  remove(q:MaterialQuery){
    const m=this.workspace.find(q)
    check(m.kind!=='published','E_ACCESS')
    check(m.id!==this.state?.draftId,'E_BUSY')
    this.store.remove(m.id)
  }
  compare(input:ReviewKey & {snapshot:number}){
    fields(input,['draftId','version','snapshot'])
    const s=this.active(input)
    const before=this.load(s.point,s.draftId,input.snapshot)
    const view=this.snapshot(s)
    const old=describe(view,before),now=describe(view,s)
    const changes:string[]=[]
    const label=(i:Item,describeItem:ReturnType<typeof describe>)=>
      (i.selected?'已选':'未选')+' · '+i.group+' · '+describeItem(i.edit.command)
    if(before.target!==s.target)changes.push('目标 · '+before.target+' → '+s.target)
    for(const b of before.items){
      const a=s.items.find(i=>i.id===b.id)
      if(!a)changes.push('移除 · '+label(b,old))
      else if(JSON.stringify(a)!==JSON.stringify(b)){
        changes.push(label(b,old)+' → '+label(a,now))
        if(a.edit.basis!==b.edit.basis)changes.push('依据 · '+(a.edit.basis==='inferred'?'改为推断':'改为明示'))
        if(JSON.stringify(b.edit.evidence)!==JSON.stringify(a.edit.evidence))
          changes.push('摘录 · '+b.edit.evidence.map(e=>e.quote).join('、')+' → '+a.edit.evidence.map(e=>e.quote).join('、'))
      }
    }
    for(const i of s.items)if(!before.items.some(b=>b.id===i.id))changes.push('新增 · '+label(i,now))
    if(JSON.stringify(before.choices)!==JSON.stringify(s.choices))changes.push('身份选择 · '+Object.values(before.choices).join('、')+' → '+Object.values(s.choices).join('、'))
    if(JSON.stringify(before.definitions)!==JSON.stringify(s.definitions))changes.push('定义 · '+before.definitions.map(d=>d.label).join('、')+' → '+s.definitions.map(d=>d.label).join('、'))
    return {prose:before.prose,changes}
  }
  current(point:Point){
    fields(point,['world','branch','rev','at'])
    const s=this.state
    if(!s){
      const saved=this.workspace.active(point)
      return saved?this.restore(point,saved.id,saved.version):null
    }
    if(!s || !samePoint(s.point,point))return null
    return this.ticket?.card??this.summary(this.snapshot(s),s,'E_PAUSED')
  }
  start(view:WorldView,target:Branch,thread:string,candidates:Candidates,selected:number[],origin:string,ideas:CreationIdea[]=[]){
    check(!this.ticket?.card.proposal && !this.turn,'E_REVIEW_BUSY')
    const {action,notes,groups}=candidates
    const items=action.draft.edits.map((edit,i)=>({
      id:fresh(),edit,group:groups[i]!,origin,selected:selected.includes(i)
    }))
    checkRefs(items)
    const s:State={draftId:fresh(),version:1,thread:id(thread),point:keyOf(view),target:targetFor(view,target),
      prose:action.text,items,definitions:action.draft.definitions??[],choices:{},changes:[],ideas,
      notes:notes.length?notes.map(n=>({text:n.text,items:n.indexes.map(i=>items[i]!.id)})):
        action.draft.assumptions.map(text=>({text,items:items.map(i=>i.id)}))}
    return this.publish(view,s)
  }
  begin(view:WorldView,key:ReviewKey,thread:string,visible:Set<string>){
    fields(key,['draftId','version'])
    const s=this.active(key)
    check(!this.turn && s.thread===thread && samePoint(keyOf(view),s.point),'E_STALE')
    this.invalidate()
    const allowed=new Map<string,string>()
    const offered=s.items.filter(i=>i.selected && references(i.edit.command).every(r=>r.startsWith('@')||visible.has(r)))
    const items=offered.map((item,i)=>{
      const handle='i'+i
      allowed.set(handle,item.id)
      return {item:handle,command:item.edit.command}
    })
    const turnId=fresh()
    this.turn={turnId,allowed,visible}
    const definitions=prune({kind:'draft',definitions:s.definitions,edits:offered.map(i=>i.edit),assumptions:[]}).definitions
    return {turnId,items,definitions}
  }
  finish(turnId:string,patch:Amendment,source:string,hints:IdeaHint[]=[]){
    const s=this.state,turn=this.turn
    check(s && turn && turn.turnId===turnId,'E_STALE')
    this.turn=undefined
    const view=this.snapshot(s)
    const next=amendState(view,s,turn,patch,source)
    next.ideas=[...s.ideas,...suggestIdeas(source,patch.text,hints)].slice(-32)
    return this.publish(view,next)
  }
  stop(turnId:string){
    if(this.turn?.turnId===turnId)this.turn=undefined
  }
  update(input:ReviewUpdate){
    const s=this.active(input)
    check(!this.turn,'E_BUSY')
    if(input.op==='discard'||input.op==='park'){
      fields(input,['draftId','version','op'])
      if(input.op==='discard')this.store.remove(s.draftId)
      else this.store.park(s.draftId)
      this.invalidate()
      this.state=undefined
      return null
    }
    const view=this.snapshot(s)
    const next=input.op==='checkout'?this.load(s.point,s.draftId,input.snapshot):structuredClone(s)
    targetFor(view,next.target)
    if(input.op==='checkout'){
      fields(input,['draftId','version','op','snapshot'])
      next.changes=['已从 v'+input.snapshot+' 恢复，旧版本仍可查看']
    }
    else if(input.op==='resetIdentity')next.choices={}
    else if(input.op==='target')next.target=targetFor(view,input.target)
    else if(input.op==='select'){
      const suggestions=this.ticket?.card.items.filter(i=>i.id.startsWith('goal-'))??[]
      check(Array.isArray(input.items) && input.items.length<=64 &&
        input.items.every(i=>s.items.some(item=>item.id===i)||suggestions.some(item=>item.id===i)),'E_SCOPE')
      const skipped=new Set(s.skippedLinks)
      for(const {id} of suggestions){
        if(input.items.includes(id))skipped.delete(id)
        else skipped.add(id)
      }
      next.skippedLinks=[...skipped]
      next.items.forEach(i=>i.selected=input.items.includes(i.id))
    }else if(input.op==='identify'){
      const question=this.ticket?.card.questions.find(q=>q.key===input.key)
      check(question?.options.some(o=>o.id===input.choice),'E_IDENTITY')
      next.choices[input.key]=input.choice
    }else check(input.op==='resume')
    this.invalidate()
    next.version=s.version
    return this.publish(view,next,input.op!=='resume')
  }
  private summary(view:WorldView,s:State,issue?:string):ReviewCard{
    const label=describe(view,s)
    const fork=view.history.find(r=>r.branch===s.target && r.action.kind==='fork')
    const name=s.target==='canon'?'正史':fork?.action.kind==='fork'?fork.action.name:'试演'
    return {draftId:s.draftId,version:s.version,thread:s.thread,target:s.target,at:s.point.at,ideas:s.ideas,
      versions:this.store.versions(s.draftId),
      phrase:'确认把这份提案落墨到'+name,changes:s.changes,prose:s.prose,
      items:s.items.map(i=>({id:i.id,label:label(i.edit.command),selected:i.selected,group:i.group})),
      hasIdentityChoices:Object.keys(s.choices).length>0,required:[],questions:[],issue}
  }
  private publish(view:WorldView,s:State,save=true){
    const card=this.summary(view,s)
    const inferred:number[]=[]
    const items=s.items.filter(i=>i.selected)
    if(!items.length)card.issue='E_SELECTION'
    else {
      const input=compile(s,items)
      for(const [ref,match] of collisions(view,input.draft)){
        const choice=s.choices[match.key]
        const item=items.find(i=>i.edit.command.op==='create' && i.edit.command.ref===ref)!
        const row=card.items.find(i=>i.id===item.id)!
        const proposed=item.edit.command
        check(proposed.op==='create','E_DRAFT')
        if(choice){
          row.label=choice==='new'?'另建 · '+proposed.name:'复用 · '+match.options.find(o=>o.id===choice)!.name
          continue
        }
        row.label='待核对 · '+proposed.name
        const options=match.options.map(n=>{
          const linked=view.links.filter(l=>l.from===n.id||l.to===n.id).slice(0,3).map(l=>
            view.nodes.find(other=>other.id===(l.from===n.id?l.to:l.from))?.name)
          const found=view.nodes.find(o=>o.id===n.id)
          const reason=found && matchName(view,found,proposed.name)
          return {id:n.id,label:'复用 '+n.name+' · '+n.id+(reason && reason!=='同名'?' · '+reason:'')+(linked.length?' · 关联 '+linked.join('、'):'')}
        })
        options.push({id:'new',label:'同名另建'})
        card.questions.push({key:match.key,label:proposed.name+' · '+ref,options})
      }
      if(card.questions.length)card.issue='E_IDENTITY'
      else try{
        checkRefs(items)
        const result=resolve(view,input.draft,s.choices)
        const kept=compile(s,items.filter((_,i)=>result.indexes.has(i)))
        const action={...kept,draft:{...result.draft,assumptions:kept.draft.assumptions}}
        const labels=describe(view,s)
        for(const [from,index] of result.indexes){
          const item=items[from]!,edit=result.draft.edits[index]!
          const c=edit.command
          if(edit.basis==='inferred'){
            inferred.push(index)
            card.required.push({id:item.id,label:'确认推断 · '+labels(c)})
          }
          if(c.op==='assert'){
            const old=c.holder?view.beliefs.find(b=>b.holder===c.holder&&b.subject===c.subject&&b.key===c.predicate)?.value:
              view.nodes.find(n=>n.id===c.subject)?.values[c.predicate]
            if('target' in c && (!c.subject.startsWith('@') || !c.target.startsWith('@')))
              card.required.push({id:'link-'+item.id,label:'涉及已有对象 · '+labels(c)})
            if('value' in c && old!=null && old!==c.value)
              card.required.push({id:'overwrite-'+item.id,label:'覆盖原值 '+String(old)+' · '+labels(c)})
          }
        }
        // Compute after identity resolution. Keep local matches out of the model's amendment context.
        const sources=new Map([...result.indexes].map(([from,index])=>[index,items[from]!]))
        const omitted=s.items.filter(i=>!i.selected).map(i=>i.edit)
        for(const link of goalLinks(view,action.draft,omitted)){
          if(card.items.length>=64)break
          const id='goal-'+sources.get(link.index)!.id
          const selected=!s.skippedLinks?.includes(id)
          card.items.push({id,selected,label:link.label,group:'目标关系（本机建议）'})
          if(!selected)continue
          inferred.push(action.draft.edits.length)
          card.required.push({id,label:'确认推断 · '+link.label})
          const c=link.edit.command
          if(c.op==='assert' && 'target' in c && (!c.subject.startsWith('@') || !c.target.startsWith('@')))
            card.required.push({id:'link-'+id,label:'涉及已有对象 · '+link.label})
          appendGoalLink(action.draft,link)
        }
        const {world,rev,at}=s.point
        const past=at!==view.timeline!.clock
        if(past)card.required.push({id:'date',label:'已核对补史时刻与后续影响'})
        const proposal=this.worlds.preview({world,branch:s.target,rev,action:past?{kind:'date',tick:at,edit:action}:action},this.owner)
        card.proposal={...proposal,impact:[...result.impact,...proposal.impact??[]]}
        card.action=action
      }catch(error){
        if(!(error instanceof Error) || !['E_NO_CHANGE','E_DEPENDENCY','E_REVIEW_BUSY'].includes(error.message))throw error
        card.issue=error.message
      }
    }
    if(save){
      try{this.store.save(s.point,s.draftId,s.version,'draft',s.prose,s)}
      catch(error){
        if(card.proposal)this.worlds.reject(card.proposal.id,this.owner)
        throw error
      }
      card.versions.unshift(s.version)
    }
    this.state=s
    this.ticket={card,shown:false,inferred}
    return card
  }
  private verify(key:DisplayKey){
    const s=this.active(key)
    const ticket=this.ticket
    check(ticket && ticket.card.proposal && ticket.card.proposal.id===key.proposalId && s.target===key.target,'E_STALE')
    return ticket
  }
  displayed(key:DisplayKey){
    fields(key,['draftId','version','proposalId','target'])
    this.verify(key).shown=true
  }
  approve(input:ReviewApproval){
    fields(input,['draftId','version','proposalId','target','via','text','confirmed'])
    const receipt=this.receipts.get(input.proposalId)
    if(receipt){
      const {key,world}=receipt
      check(key.draftId===input.draftId && key.version===input.version && key.target===input.target,'E_STALE')
      return this.worlds.read({world,branch:key.target,rev:key.proposalId})
    }
    const ticket=this.verify(input)
    const {card}=ticket
    check(ticket.shown && !card.issue && !card.questions.length &&
      ((input.via==='button' && input.text==='')||(input.via==='text' && input.text===card.phrase)),'E_CONFIRM')
    check(Array.isArray(input.confirmed) && input.confirmed.length===card.required.length &&
      card.required.every(r=>input.confirmed.includes(r.id)),'E_CONFIRM')
    const s=this.active(input)
    try{
      this.snapshot(s)
      this.store.committing(s.draftId,input.proposalId)
      const result=this.worlds.accept({id:input.proposalId,confirmed:ticket.inferred},this.owner)
      this.receipts.set(input.proposalId,{world:s.point.world,key:{draftId:s.draftId,version:s.version,
        proposalId:input.proposalId,target:s.target}})
      this.state=undefined
      this.ticket=undefined
      try{this.store.remove(s.draftId)}catch{console.error('E_DRAFT_CLEANUP')}
      return result
    }catch(error){
      this.invalidate()
      throw error
    }
  }
}
