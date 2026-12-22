import type { AuthorCommand, AuthorDraft, IdentityChoices, WorldView } from '../../../contracts/src'
import {matchName} from './matching'

type Create = Extract<AuthorCommand,{op:'create'}>
export function references(command:AuthorCommand) {
  return command.op==='create'?[]:[command.subject,...(command.holder?[command.holder]:[]),
    ...('target' in command?[command.target]:[])]
}

// Only earlier temporary refs can be reuse targets, so batch aliases cannot form cycles.
export function collisions(view:WorldView,draft:AuthorDraft) {
  const known=new Map<string,{id:string,name:string,type:string}[]>()
  const key=(type:string,name:string)=>JSON.stringify([type,name.trim()])
  function add(n:{id:string,name:string,type:string}) {
    const k=key(n.type,n.name)
    if(!known.has(k))known.set(k,[])
    known.get(k)!.push(n)
  }
  view.nodes.forEach(add)
  const matches=new Map<string,{key:string,options:{id:string,name:string,type:string}[]}>()
  for(const {command:c} of draft.edits){
    if(c.op!=='create')continue
    const exact=known.get(key(c.type,c.name))??[]
    const similar=view.nodes.filter(n=>n.type===c.type && n.name.trim()!==c.name.trim() && matchName(view,n,c.name))
    const options=[...exact,...similar]
    if(options.length)matches.set(c.ref,{key:JSON.stringify([c.ref,c.type,c.name.trim(),options.map(n=>n.id)]),options})
    add({id:c.ref,type:c.type,name:c.name})
  }
  return matches
}

export function prune(draft:AuthorDraft):AuthorDraft {
  const {definitions,...rest}=draft
  const keys=new Set(draft.edits.map(({command:c})=>c.op==='create'?c.type:c.predicate))
  for(const d of definitions??[])if(keys.has(d.key)&&d.kind!=='entity'){
    keys.add(d.subject)
    if(d.kind==='relation')keys.add(d.target)
  }
  const needed=definitions?.filter(d=>keys.has(d.key))
  return needed?.length?{...rest,definitions:needed}:rest
}

export function resolve(view:WorldView,draft:AuthorDraft,choices:IdentityChoices) {
  const matches=collisions(view,draft)
  const aliases=new Map<string,string>()
  const creates=new Map<string,Create>()
  const impact:string[]=[]
  const indexes=new Map<number,number>()
  const edits:AuthorDraft['edits']=[]
  for(const {command:c} of draft.edits){
    if(c.op!=='create')continue
    if(creates.has(c.ref))throw Error('E_DUPLICATE')
    creates.set(c.ref,c)
    const match=matches.get(c.ref)
    if(!match)continue
    const choice=choices[match.key]
    if(choice==='new'){
      impact.push('同名另建 · '+c.name)
      continue
    }
    const target=match.options.find(n=>n.id===choice)
    if(!target)throw Error('E_IDENTITY')
    const id=aliases.get(target.id)??target.id
    aliases.set(c.ref,id)
    impact.push('复用 · '+c.name+' → '+id)
  }
  const versioned=new Set(view.timeline?.definitions.filter(d=>d.kind==='relation' && d.relation).map(d=>d.key))
  const map=(ref:string)=>aliases.get(ref)??ref
  for(const [i,edit] of draft.edits.entries()){
    const c=edit.command
    if(c.op==='create' && aliases.has(c.ref))continue
    const command=c.op==='create'?c:{...c,subject:map(c.subject),holder:c.holder===null?null:map(c.holder),
      ...('target' in c?{target:map(c.target)}:{})}
    if(command.op==='assert' && 'target' in command && !('attributes' in command) &&
      !versioned.has(command.predicate) &&
      view.links.some(l=>l.from===command.subject && l.key===command.predicate && l.to===command.target)){
      impact.push('关系已存在 · '+command.predicate)
      continue
    }
    indexes.set(i,edits.length)
    edits.push({...edit,command})
  }
  if(!edits.length)throw Error('E_NO_CHANGE')
  return {draft:prune({...draft,edits}),indexes,impact}
}
