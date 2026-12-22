import type {ImpactGraph,Influence,NetworkEdge,Propagation} from '../../contracts/src'
import {decimal,requireValue as check} from './numbers.ts'
export const standard:Propagation={seed:'1',threshold:0.1,epsilon:0.001,volatility:0}
const unit=(n:number)=>Number.isFinite(n) && n>=0 && n<=1 && Math.round(n*1e6)/1e6===n
export function validateStrategy(s:Propagation){
  check(s && Object.keys(s).length===4 && typeof s.seed==='string' && s.seed.length>0 && s.seed.length<=64 &&
    unit(s.threshold) && s.threshold>0 && unit(s.epsilon) && s.epsilon<1 && unit(s.volatility) && s.volatility<1,'E_STRATEGY')
}
// Stable pilot sampler, v1. No shared random stream or dependence on iteration order.
function sample(parts:string[]){
  let h=2166136261
  for(const c of JSON.stringify(parts))h=Math.imul(h^c.charCodeAt(0),16777619)
  h=Math.imul(h^(h>>>16),0x7feb352d)
  h=Math.imul(h^(h>>>15),0x846ca68b)
  return ((h^(h>>>16))>>>0)%1000000/1e6
}
const order=(a:string,b:string)=>a<b?-1:a>b?1:0
type Pulse={id:string,n:number,via:string[]}
type Checkpoint={step:number,front:Pulse[],sent:[string,number][],graph:ImpactGraph,fingerprint:string}
export type Network={root:string,source:string,intensity:number,edges:NetworkEdge[],power:Record<string,number>,strategy:Propagation}
export function propagate(input:Network,budget=256,checkpoint?:Checkpoint,signal?:AbortSignal,draws?:[number,number][]){
  const {root,source,intensity,power,strategy:s}=input
  validateStrategy(s)
  check(unit(intensity) && Object.values(power).every(unit),'E_VALUE')
  const edges=input.edges.slice().sort((a,b)=>order(a.id,b.id))
  check(new Set(edges.map(e=>e.id)).size===edges.length && edges.every(e=>unit(e.strength) && unit(e.reverse??0)),'E_CONFLICT')
  const fingerprint=JSON.stringify([root,source,intensity,edges,Object.entries(power).sort(),s])
  check(!checkpoint||checkpoint.fingerprint===fingerprint,'E_STALE')
  const state=checkpoint?structuredClone(checkpoint):undefined
  let round=state?.step??0
  const graph=state?.graph??{root,edges:[],trace:[],rounds:0} as ImpactGraph
  let front=state?.front??[{id:source,n:intensity,via:[]}]
  const sent=new Map(state?.sent),best=new Map(graph.edges.map(e=>[e.id,e]))
  while(front.length){
    signal?.throwIfAborted()
    if(budget--<=0)return {paused:{step:round,front,sent:[...sent],graph,fingerprint}}
    round++
    const active=new Map(front.map(f=>[f.id,f]))
    for(const f of front)sent.set(f.id,f.n)
    const next=new Map<string,Pulse>()
    for(const edge of edges){
      const {id,from,to,strength,reverse=0}=edge
      const prior=best.get(id)
      const options=[{from,to,strength},{from:to,to:from,strength:reverse}]
        .filter(d=>d.strength>0 && active.has(d.from) && (!prior || prior.from===d.from))
        .map(d=>({...d,base:decimal(active.get(d.from)!.n,'multiply',d.strength)}))
        .sort((a,b)=>b.base-a.base||order(a.from,b.from))
      const d=options[0]
      if(!d)continue
      const pulse=active.get(d.from)!
      const key=[s.seed,root,id,d.from,d.to]
      const draw:[number,number]=prior?.draw??(draws?draws[best.size]!:[sample([...key,'direction']),sample([...key,'size'])])
      check(draw && draw.length===2 && unit(draw[0]) && unit(draw[1]) && draw[0]<1 && draw[1]<1,'E_REPLAY')
      const delta=decimal(s.volatility,'multiply',draw[1])*(draw[0]<(power[d.from]??0.5)?1:-1)
      const output=Math.min(1,decimal(d.base,'multiply',decimal(1,'add',delta)))
      const row:Influence={id,from:d.from,to:d.to,round,input:pulse.n,output,strength:d.strength,draw,via:pulse.via}
      check(graph.trace.length<10000,'E_LIMIT')
      graph.trace.push(row)
      graph.rounds=round
      if(!prior||output>prior.output)best.set(id,row)
      if(output<s.threshold)continue
      const old=next.get(d.to)
      if(old){old.n=Math.max(old.n,output);old.via.push(id)}
      else next.set(d.to,{id:d.to,n:output,via:[id]})
    }
    graph.edges=[...best.values()].sort((a,b)=>order(a.id,b.id))
    front=[...next.values()].filter(p=>p.n>=s.threshold &&
      (!sent.has(p.id)||decimal(p.n,'subtract',sent.get(p.id)!)>s.epsilon))
  }
  return {graph}
}
