import type {CreationPoint,MaterialQuery,Material,WorldView} from '../../../contracts/src'
import type {CreationStore} from '../../../storage/src/creation'
import {check,fields,id,tick} from '../input'
import type {Worlds} from '../worlds'

// Only this boundary projects the engine's current records into the author's workspace.
export type CreationWorld=Pick<Worlds,'read'|'readAt'|'validateDraft'|'preview'|'reject'|'accept'>
export function snapshot(worlds:CreationWorld,p:CreationPoint){
  const {world,branch,rev,at}=p
  const view=worlds.read({world,branch})
  check(view.rev===id(rev),'E_STALE')
  if(tick(at)!==view.tick)Object.assign(view,worlds.readAt({world,branch,rev,at}))
  return view
}

export class Workspace {
  constructor(private worlds:CreationWorld,private store:CreationStore){}
  private visible(view:WorldView,p:CreationPoint){
    const revisions=new Map(view.history.map(r=>[r.rev,r]))
    const ancestors=new Set<string>()
    let rev:string|null=p.rev
    while(rev){
      ancestors.add(rev)
      rev=revisions.get(rev)?.parent??null
    }
    const items:Material[]=this.store.list(p).filter(m=>ancestors.has(m.rev) && !this.committed(view,m))
    for(const key of ancestors){
      const r=revisions.get(key)!
      if(r.branch===p.branch && r.tick<=p.at && r.action.kind==='manuscript'){
        items.push({id:key,kind:'published',rev:key,at:r.tick,title:r.action.text.slice(0,90),version:1,updated:0})
      }
    }
    return items
  }
  private committed(view:WorldView,m:Pick<Material,'id'> & {receipt:string|null}){
    if(!m.receipt || !view.history.some(r=>r.rev===m.receipt))return false
    this.store.remove(m.id)
    return true
  }
  list(p:CreationPoint):Material[]{
    fields(p,['world','branch','rev','at'])
    return this.visible(snapshot(this.worlds,p),p).map(({id,kind,rev,at,title,version,updated})=>
      ({id,kind,rev,at,title,version,updated}))
  }
  find(q:MaterialQuery){
    fields(q,['world','branch','rev','at','id'])
    const item=this.visible(snapshot(this.worlds,q),q).find(m=>m.id===id(q.id))
    check(item,'E_SOURCE')
    return item
  }
  read(q:MaterialQuery){
    const m=this.find(q)
    if(m.kind==='published'){
      const action=snapshot(this.worlds,q).history.find(r=>r.rev===m.rev)?.action
      check(action?.kind==='manuscript','E_SOURCE')
      return {text:action.text,version:m.version}
    }
    const record=this.store.read<{text?:string,prose?:string}>({...q,rev:m.rev,at:m.at},m.id,m.version,m.kind)
    const text=m.kind==='draft'?record.prose:record.text
    check(typeof text==='string','E_SOURCE')
    // Old snapshots stay readable as prose, never as current entity bindings.
    return {text,version:m.version,sourceRef:m.kind==='source' && m.rev===q.rev && m.at===q.at?{id:m.id,version:m.version}:undefined}
  }
  active(p:CreationPoint){
    const m=this.store.active(p)
    return m && !this.committed(snapshot(this.worlds,p),m)?m:undefined
  }
}
