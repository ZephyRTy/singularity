import type {Ability,Effect,Governance,Message,Mind,Observation,Policy,Projection,Step,StepLog} from '../../contracts/src'
import {decimal,requireValue as check} from './numbers'
import {propagate,validateStrategy} from './propagate'

const order=(a:string,b:string)=>a<b?-1:a>b?1:0
const compare=(a:Ability,b:Ability)=>(b.priority??0)-(a.priority??0)||order(a.actor,b.actor)||order(a.id,b.id)
export function authorize(g:Governance,ballots:Ability[],view:Projection){
  const voters=new Map<string,number>()
  let total=0
  for(const id of new Set(g.members)){
    if(!view.nodes.some(n=>n.id===id))continue
    const links=view.relations?.filter(l=>l.key===g.membership && l.from===id && l.to===g.body)??[]
    if(g.membership && links.length===0)continue
    check(links.length<=1,'E_CONFLICT')
    const power=g.power?links[0]?.attributes[g.power]:1
    check(typeof power==='number' && Number.isSafeInteger(power) && power>=0,'E_UNKNOWN')
    total=decimal(total,'add',power)
    const delegates=view.relations?.filter(r=>r.key===g.representative && r.from===id)??[]
    if(g.representative && !delegates.length)continue
    check(delegates.length<=1,'E_CONFLICT')
    const voter=delegates[0]?.to??id
    check(!voters.has(voter),'E_CONFLICT')
    voters.set(voter,power)
  }
  const votes=new Map<string,boolean>()
  for(const a of ballots){
    if(a.vote?.body!==g.body||!voters.has(a.actor))continue
    check(!votes.has(a.actor),'E_CONFLICT')
    votes.set(a.actor,a.vote.yes)
  }
  if(g.rule==='delegate'){
    const office=view.relations?.filter(r=>r.from===g.body && r.key===g.office)??[]
    if(g.office && office.length!==1)return false
    const holder=g.office?office[0]?.to:g.delegate
    check(holder!==g.body,'E_CYCLE')
    return !!holder && votes.get(holder)===true
  }
  let yes=0
  for(const [id,weight] of voters){
    if(votes.get(id))yes=decimal(yes,'add',weight)
  }
  return total>0 && (g.rule==='majority'?yes>total/2:yes===total && votes.size===voters.size)
}

export function remember(mind:Mind,spec:Policy['minds'][string],message:Observation,tick:number){
  const {id,at,fields,reaction:r}=message
  if(mind.experiences.some(e=>e.id===id))return
  const learn=(key:string,value:string)=>{
    if((mind.beliefs[key]?.at??-Infinity)<=at)mind.beliefs[key]={value,at,source:id}
  }
  for(const [key,value] of Object.entries(fields))learn(key,value)
  if(r?.belief)learn('判断',r.belief)
  const before=mind.goal,pressure=r?.pressure??0
  mind.pressure=decimal(mind.pressure,'add',pressure)
  if(r){
    mind.emotion=r.emotion
    if(!spec.protected && r.goal && mind.pressure>=(spec.threshold??1))mind.goal=r.goal
  }
  const text=Object.entries(fields).map(([key,value])=>key+' · '+value).join('，')
  mind.experiences.push({id,at:tick,evidence:Object.keys(fields),reflection:r?.belief??r?.emotion??'确认消息',
    importance:r?.importance??1,pressure,before,after:mind.goal})
  mind.memories.push({id,text,until:tick+(spec.memorySteps??8)})
}

// Every stage reads the same objective snapshot. Only the host can supply
// policies. Intents carry no consequences, conditions or visibility grants.
export function simulate(policy:Policy,view:Projection,prior:StepLog|undefined,step:Step,tick:number){
  validateStrategy(step.strategy)
  const intents=step.intents.slice().sort((a,b)=>order(a.actor,b.actor))
  check(new Set(intents.map(i=>i.actor)).size===intents.length,'E_CONFLICT')
  const nodes=new Map(view.nodes.map(n=>[n.id,n]))
  const log:StepLog={version:1,tick,...(step.receipt?{receipt:step.receipt}:{}),strategy:step.strategy,intents,decisions:[],graphs:[],
    observations:[],pending:[],minds:{},consequences:[]}
  const queue=structuredClone(prior?.pending??[])
  for(const [actor,spec] of Object.entries(policy.minds)){
    if(!nodes.has(actor))continue
    const mind=log.minds[actor]=structuredClone(prior?.minds[actor]??{
      goal:spec.goal,emotion:'平静',pressure:0,beliefs:{},experiences:[],memories:[]})
    mind.memories=mind.memories.filter(m=>m.until>=tick)
  }
  function enqueue(a:Ability,tools:Message[]=[]){
    tools.forEach((message,i)=>{
      check(log.minds[message.to] && Number.isSafeInteger(message.delay) && message.delay>=0,'E_SCOPE')
      const id=message.evidence??[tick,a.actor,a.id,i].join('/')
      queue.push({...message,id,at:tick,delivered:tick+message.delay})
    })
  }
  function eligible(a:Ability){
    for(const condition of a.requires??[]){
      const value=nodes.get(condition.subject)?.values[condition.key]
      check(value!=null,'E_UNKNOWN')
      if(value!==condition.is){
        log.decisions.push(a.label+' · 条件未满足')
        enqueue(a,a.denied)
        return false
      }
    }
    return true
  }
  const selected:Ability[]=[]
  for(const i of intents){
    check(Object.hasOwn(log.minds,i.actor),'E_SCOPE')
    if(i.choice==='wait')continue
    const a=policy.actions.find(a=>a.actor===i.actor && a.id===i.choice)
    check(a,'E_PLAN')
    if(eligible(a))selected.push(a)
  }
  const governments=policy.governments??[]
  for(const body of governments){
    const seen=new Set<string>()
    let g:Governance|undefined=body
    while(g?.rule==='delegate'){
      check(!seen.has(g.body),'E_CYCLE')
      seen.add(g.body)
      const next:string|undefined=g.delegate
      g=governments.find(b=>b.body===next)
    }
  }
  const candidates=selected.filter(a=>!a.vote)
  for(const g of governments){
    if(!selected.some(a=>a.vote?.body===g.body))continue
    check(nodes.has(g.body) && g.enact.actor===g.body,'E_SCOPE')
    if(authorize(g,selected,view) && eligible(g.enact))candidates.push(g.enact)
    else log.decisions.push(g.enact.label+' · 授权不足')
  }
  const resources=new Set<string>()
  const roots=candidates.sort(compare).filter(a=>{
    if(!a.resource)return true
    if(resources.has(a.resource)){log.decisions.push(a.label+' · 资源已占用');return false}
    resources.add(a.resource)
    return true
  })
  const network=(view.relations??[]).flatMap(r=>{
    const channel=policy.channels[r.key]
    return channel?[{id:r.id,from:r.from,to:r.to,...channel}]:[]
  })
  const moves:NonNullable<Ability['move']>[]=[],effects:Effect[]=[]
  const draws:[number,number][][]=[]
  for(const [index,a] of roots.entries()){
    const blocked=a.against && roots.some(other=>other.id===a.against)
    log.decisions.push(a.label)
    if(blocked){
      check(a.intercepted,'E_CONFLICT')
      log.consequences.push(a.intercepted.label)
      enqueue(a,a.intercepted.messages)
    }else{
      effects.push(...a.effects??[])
      if(a.move)moves.push(a.move)
      enqueue(a,a.messages)
    }
    const root=[tick,a.actor,a.id].join('/')
    const saved=step.seal?.draws[index]
    check(!step.seal||saved,'E_REPLAY')
    const {graph}=propagate({root,source:a.actor,intensity:a.intensity,edges:network,power:policy.influence??{},
      strategy:step.strategy},256,undefined,undefined,saved)
    check(graph,'E_BUDGET')
    log.graphs.push(graph)
    draws.push([...new Map(graph.trace.map(e=>[e.id,e.draw])).values()])
  }
  for(const c of policy.consequences??[]){
    check(c.effect.subject===c.subject,'E_SCOPE')
    if(log.graphs.some(g=>g.edges.some(e=>e.to===c.subject && e.output>=c.threshold)))effects.push(c.effect)
  }
  for(const message of queue){
    if(message.delivered>tick){log.pending.push(message);continue}
    const mind=log.minds[message.to]
    if(!mind||mind.experiences.some(e=>e.id===message.id))continue
    remember(mind,policy.minds[message.to]!,message,tick)
    log.observations.push(message)
  }
  check(log.decisions.length||log.observations.length||prior?.pending.length,'E_WAIT')
  return {log,moves,effects,draws}
}
