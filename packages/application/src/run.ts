import {setImmediate as yieldTurn} from 'node:timers/promises'
import {parsePlan,plannerPrompt} from '../../agent/src/planner'
import type {Prompt} from '../../agent/src/responses'
import type {Cursor,Intent,RunRequest,RunResult} from '../../contracts/src'
import {viewTemplate} from '../../templates/src'
import {validateStrategy} from '../../world-engine/src/propagate'
import {branch,check,fields,id} from './input'
import type {Worlds} from './worlds'

type Ask=(prompt:Prompt,signal:AbortSignal)=>Promise<string>
// No authorization survives this invocation. Resume starts at the last
// committed head and requires a new, explicit request budget.
export async function runSimulation(db:Worlds,request:RunRequest,signal:AbortSignal,ask?:Ask):Promise<RunResult>{
  fields(request,['world','branch','rev','actors','steps','budget','connection','model','strategy','mode','authorized'])
  const {actors,steps,budget,mode,strategy,model}=structuredClone(request)
  const target=branch(request.branch),world=id(request.world)
  check(target!=='canon' && request.authorized===true,'E_ACCESS')
  check(mode==='script'||mode==='model' && ask && request.connection && typeof model==='string' && model.length>0 && model.length<=150,'E_CONNECTION')
  check(Number.isInteger(steps) && steps>0 && steps<=20 && Number.isInteger(budget) && budget>=0 && budget<=100,'E_BUDGET')
  validateStrategy(strategy)
  check(Array.isArray(actors) && actors.length>0 && actors.length<=100 && new Set(actors).size===actors.length,'E_SCOPE')
  const owner=Symbol('simulation')
  let cursor:Cursor={world,branch:target,rev:id(request.rev)}
  let completed=0,requests=0
  const stop=(reason:string,proposal?:string):RunResult=>({cursor,completed,requests,reason,...(proposal?{proposal}:{})})
  function current(){
    const canon=db.read({world,branch:'canon'})
    const v=target==='trial' && !canon.heads.trial?canon:db.read({world,branch:target})
    check(v.rev===cursor.rev,'E_STALE')
    return v
  }
  let view=current()
  cursor.branch=view.branch
  const policy=viewTemplate(view).model.simulation
  check(policy && actors.every(a=>typeof a==='string' && Object.hasOwn(policy.minds,a) && view.nodes.some(n=>n.id===a)),'E_SCOPE')
  const cast=actors.sort()
  for(;completed<steps;completed++){
    await yieldTurn()
    signal.throwIfAborted()
    view=current()
    check(view.history.length<1000,'E_SIZE')
    const prior=view.events.flatMap(e=>e.step?[e.step]:[])
    const script=policy.script[prior.length]
    if(mode==='script' && !script && !prior.at(-1)?.pending.length)return stop('end')
    if(mode==='model' && requests+cast.length>budget)return stop('budget')
    const intents:Intent[]=[]
    for(const actor of cast){
      if(mode==='script'){intents.push({actor,choice:script?.[actor]??'wait'});continue}
      const held=view.beliefs.filter(b=>b.holder===actor).map(b=>({
        subject:view.nodes.find(n=>n.id===b.subject)?.name??'未知',field:b.key,value:String(b.value)
      }))
      const prompt=plannerPrompt(policy,actor,prior.at(-1)?.minds[actor],view.tick,held)
      requests++
      const raw=await ask!(prompt,signal)
      signal.throwIfAborted()
      current()
      const plan=parsePlan(policy,actor,raw)
      if(plan.proposal)return stop('review',view.nodes.find(n=>n.id===actor)!.name+' · '+plan.proposal)
      intents.push(plan)
    }
    if(intents.every(i=>i.choice==='wait') && !prior.at(-1)?.pending.length)return stop('wait')
    const preview=db.preview({world,branch:target,rev:view.rev,action:{kind:'step',intents,strategy}},owner,
      {mode,model:mode==='script'?'':model,step:completed+1,limit:steps,requests,budget})
    try{
      signal.throwIfAborted()
      const next=db.accept(preview.id,owner)
      cursor={world,branch:target,rev:next.rev}
    }catch(error){db.reject(preview.id,owner);throw error}
  }
  return stop('steps')
}
