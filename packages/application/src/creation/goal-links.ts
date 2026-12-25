import type {AuthorDraft,AuthorEdit,Definition,WorldView} from '../../../contracts/src'
import {extend,viewTemplate} from '../../../templates/src'

// An intention is a directed relation, never an event or a reciprocal attitude.
const verbs = new Map([
  ['推翻','aimsToOverthrow'],['颠覆','aimsToSubvert'],['保护','aimsToProtect'],
  ['对抗','aimsToOppose'],['控制','aimsToControl'],['解救','aimsToRescue']
])
const goal=/^(?:主要|核心|组织|最终|政治|战略|行动)?(?:目标|目的|宗旨|诉求|使命|意图)$/
type Entity={id:string,name:string,type:string}
type Suggestion={index:number,label:string,edit:AuthorEdit,definition?:Definition}

// Only use local, objective facts. No extra entity catalog is sent to the provider.
// Without a draft, suggest repairs for already published facts, one at a time.
export function goalLinks(view:WorldView,draft?:AuthorDraft,omitted:AuthorEdit[]=[]){
  const definitions=draft?.definitions??[]
  const {model}=extend(viewTemplate(view),definitions)
  const entities=new Map<string,Entity>()
  const byName=new Map<string,Entity|null>()
  function add(n:Entity){
    entities.set(n.id,n)
    const name=n.name.trim()
    byName.set(name,byName.has(name)?null:n)
  }
  view.nodes.forEach(add)
  // Respect links already supplied in this batch, even if the author deselected one.
  const explicit=new Set<string>()
  const pair=(from:string,to:string)=>JSON.stringify([from,to])
  const links=[...view.links]
  for(const {command:c} of draft?.edits??[]){
    if(c.op==='create')add({id:c.ref,name:c.name,type:c.type})
    else if('target' in c){
      explicit.add(pair(c.subject,c.target))
      links.push({from:c.subject,to:c.target,key:c.predicate})
    }
  }
  for(const {command:c} of omitted){
    if(c.op==='assert' && 'target' in c)explicit.add(pair(c.subject,c.target))
  }
  const suggestions:Suggestion[]=[]
  const added:Definition[]=[]
  function consider(index:number,subject:string,key:string,value:string,evidence:AuthorEdit['evidence']){
    const field=model.predicates[key]
    if(field?.value?.type!=='string' || !goal.test(field.label.trim()))return
    const phrase=value.trim().replace(/[。！!]$/u,'').trim()
    const verb=phrase.slice(0,2),base=verbs.get(verb)
    if(!base || !evidence.some(({quote})=>{
      const start=quote.indexOf(value)
      return start>=0 && !/(?:不|无意|并非|不是|放弃|不再|阻止|避免|拒绝|从未|否认)\s*$/.test(quote.slice(0,start))
    }))return
    const from=entities.get(subject),to=byName.get(phrase.slice(2).trim())
    if(!from || !to || from.id===to.id)return
    const label='意图'+verb
    if(explicit.has(pair(subject,to.id)) || links.some(l=>l.from===subject && l.to===to.id &&
      model.predicates[l.key]?.label.includes(verb)))return
    const matches=Object.entries(model.predicates).filter(([,p])=>p.label===label &&
      p.subject.includes(from.type) && p.target?.includes(to.type))
    let predicate=matches[0]?.[0]
    let definition:Definition|undefined
    if(predicate){
      if(matches.length>1 || model.relationTypes?.[predicate] ||
        (model.predicates[predicate]!.cardinality==='one' && links.some(l=>l.from===subject && l.key===predicate)))return
    }else{
      definition=added.find(d=>d.kind==='relation' && d.label===label && d.subject===from.type && d.target===to.type)
      if(!definition){
        if(definitions.length+added.length>=32 || (view.timeline?.definitions.length??0)+definitions.length+added.length>=256)return
        predicate=base
        for(let i=2;predicate in model.predicates || predicate in model.entityTypes || added.some(d=>d.key===predicate);i++)predicate=base+i
        definition={kind:'relation',key:predicate,label,subject:from.type,target:to.type,many:true}
        added.push(definition)
      }
      predicate=definition.key
    }
    suggestions.push({index,definition,label:from.name+' → '+label+' → '+to.name,
      edit:{basis:'inferred',evidence,command:{op:'assert',subject,predicate,target:to.id,holder:null}}})
    explicit.add(pair(subject,to.id))
    links.push({from:subject,to:to.id,key:predicate})
  }
  if(draft){
    for(const [index,{command:c,evidence}] of draft.edits.entries()){
      if(draft.edits.length+suggestions.length>=64)break
      if(c.op==='assert' && c.holder===null && 'value' in c && typeof c.value==='string')
        consider(index,c.subject,c.predicate,c.value,evidence)
    }
  }else for(const n of view.nodes)for(const [key,value] of Object.entries(n.values)){
    if(typeof value==='string')consider(-1,n.id,key,value,[{messageId:'source',quote:value}])
  }
  return suggestions
}

export function appendGoalLink(draft:AuthorDraft,{edit,definition}:Suggestion){
  if(definition && !draft.definitions?.some(d=>d.key===definition.key)){
    draft.definitions=[...draft.definitions??[],definition]
  }
  draft.edits=[...draft.edits,edit]
}
