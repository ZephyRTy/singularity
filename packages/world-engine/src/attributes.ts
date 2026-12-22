import Ajv from 'ajv'
import schema from '../../../docs/wdl/attributes.schema.json' with { type: 'json' }
import type {Explanation,Expression,Modifier,Path,Projection,RelationVersion,Scalar} from '../../contracts/src'
import type {Model} from '../../templates/src'
import {decimal as calc,requireValue as check} from './numbers.ts'

const valid=new Ajv().compile(schema)
type Value=Scalar|null
type Scope={self:string,it?:string,edge?:RelationVersion}
const numeric=(v:Value)=>{check(typeof v==='number');return calc(v,'add',0)}
const sum=(ns:number[])=>ns.reduce((v,n)=>calc(v,'add',n),0)
const mean=(ns:number[])=>calc(sum(ns),'divide',ns.length)
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0

// Nodes in this dependency graph are property/mode pairs. An effective
// modifier may depend on its own raw input, never the other way round.
export function compileAttributes(model:Model){
  const c=model.calculus,p=model.predicates
  check(model.wdlVersion==='0.3' && c && valid(c),'E_VERSION')
  const graph=new Map<string,Set<string>>()
  const deps=(key:string)=>{
    if(!graph.has(key))graph.set(key,new Set())
    return graph.get(key)!
  }
  for(const [key,spec] of Object.entries(p))if(spec.value)deps(key).add('raw:'+key)
  for(const key of c.complete)check(p[key]?.target,'E_REF')
  function infer(e:Expression,out:Set<string>,edge?:string):string|undefined{
    if(typeof e!=='object')return undefined // literals take the enclosing unit
    if('read' in e){
      if(e.of==='edge'){
        check(edge && model.relationTypes?.[edge]?.attributes.some(f=>f.key===e.read),'E_REF')
        return ''
      }
      check(e.of!=='it'||edge,'E_SCOPE')
      const spec=p[e.read]?.value
      check(spec,'E_REF')
      out.add((e.mode==='raw'?'raw:':'')+e.read)
      return spec.unit??''
    }
    if('args' in e){
      const a=infer(e.args[0],out,edge),b=infer(e.args[1],out,edge)
      if(e.op==='multiply'){check(!a||!b,'E_UNIT');return a||b}
      if(e.op==='divide'){check(!b||a===b,'E_UNIT');return b?'':a}
      check(a===undefined||b===undefined||a===b,'E_UNIT')
      return e.op==='equal'||e.op==='greater'?'':a??b
    }
    if(e.op==='case'){
      let unit=infer(e.otherwise,out,edge)
      for(const row of e.branches){
        infer(row.when,out,edge)
        const u=infer(row.then,out,edge)
        check(u===undefined||unit===undefined||u===unit,'E_UNIT')
        unit??=u
      }
      return unit
    }
    for(const step of e.path)check(p[step.via]?.target,'E_REF')
    const last=e.path.at(-1)!.via
    if(e.where!==undefined)infer(e.where,out,last)
    check((e.weight!==undefined)===(e.op==='weightedAverage'))
    if(e.weight!==undefined)infer(e.weight,out,last)
    check(e.select!==undefined || ['count','exists','every'].includes(e.op))
    const u=e.select===undefined?'':infer(e.select,out,last)
    return ['count','exists','every','ratio'].includes(e.op)?'':e.op==='variance'&&u?u+'²':u
  }
  for(const [key,expr] of Object.entries(c.derived)){
    check(p[key]?.value && !p[key]?.derive,'E_REF')
    const unit=infer(expr,deps('raw:'+key))
    check(unit===undefined||unit===(p[key].value.unit??''),'E_UNIT')
  }
  const ids=new Set<string>()
  for(const m of c.modifiers){
    const spec=p[m.property]?.value
    check(spec && model.entityTypes[m.source] && !ids.has(m.id),'E_REF')
    ids.add(m.id)
    if(m.target)check(p[m.target.via]?.target,'E_REF')
    const out=deps(m.property)
    if(m.when!==undefined)infer(m.when,out,m.target?.via)
    const u=infer(m.value,out,m.target?.via)
    check(u===undefined||u===(['addPercent','multiply'].includes(m.operation)?'':spec.unit??''),'E_UNIT')
  }
  const seen=new Set<string>(),active=new Set<string>()
  function visit(k:string){
    if(seen.has(k))return
    check(!active.has(k),'E_CYCLE')
    active.add(k)
    graph.get(k)?.forEach(visit)
    active.delete(k)
    seen.add(k)
  }
  graph.forEach((_,k)=>visit(k))
  return c
}

type Contribution={rule:Modifier,source:string,value:Scalar}
function modify(raw:Value,items:Contribution[],lines:string[]):Value{
  const groups=new Map<string,Contribution[]>()
  for(const item of items.sort((a,b)=>cmp(a.rule.id,b.rule.id)||cmp(a.source,b.source))){
    const k=item.rule.group??item.rule.id
    groups.set(k,[...groups.get(k)??[],item])
  }
  const selected=[...groups.values()].flatMap(group=>{
    const policy=group[0]!.rule.stack??'all'
    check(group.every(i=>(i.rule.stack??'all')===policy),'E_CONFLICT')
    check(policy!=='exclusive'||group.length===1,'E_CONFLICT')
    if(policy==='unique')return group.filter((x,i)=>group.findIndex(y=>x.source===y.source)===i)
    if(policy==='highest'||policy==='lowest')return [group.reduce((a,b)=>
      (numeric(a.value)-numeric(b.value))*(policy==='highest'?1:-1)>=0?a:b)]
    return group
  })
  for(const {rule,source,value} of selected)lines.push(rule.id+' · '+source+' · '+rule.operation+' '+value)
  const values=(op:Modifier['operation'])=>selected.filter(i=>i.rule.operation===op).map(i=>i.value)
  const overrides=values('override'),grants=values('grant')
  check(new Set(overrides).size<=1,'E_CONFLICT')
  const floor=Math.max(...values('floor').map(numeric)),cap=Math.min(...values('cap').map(numeric))
  check(floor<=cap,'E_CONFLICT')
  if(grants.length){
    check(grants.every(v=>typeof v==='boolean') && selected.length===grants.length)
    return grants.includes(true)?true:raw
  }
  if(overrides.length)return overrides[0]!
  if(raw===null||!items.length)return raw
  let n=calc(numeric(raw),'add',sum(values('add').map(numeric)))
  n=calc(n,'multiply',calc(1,'add',sum(values('addPercent').map(numeric))))
  for(const factor of values('multiply'))n=calc(n,'multiply',numeric(factor))
  return Math.min(cap,Math.max(floor,n))
}

export function evaluate(model:Model,base:Projection):Projection{
  const c=compileAttributes(model)
  const edges=(base.relations??[]).slice().sort((a,b)=>cmp(a.id,b.id))
  const nodes=new Map(base.nodes.map(n=>[n.id,n]))
  const explanations:NonNullable<Projection['explanations']>={}
  const memo=new Map<string,Value>()
  const links=new Map<string,{edge:RelationVersion,it:string}[]>()
  for(const edge of edges)for(const direction of ['in','out']){
    const [from,it]=direction==='out'?[edge.from,edge.to]:[edge.to,edge.from]
    const k=JSON.stringify([from,edge.key,direction])
    if(!links.has(k))links.set(k,[])
    links.get(k)!.push({edge,it})
  }
  function adjacent(id:string,path:Path){
    return links.get(JSON.stringify([id,path.via,path.direction]))??[]
  }
  function expr(e:Expression,s:Scope,lines:string[]):Value{
    if(typeof e!=='object')return e
    if('read' in e){
      if(e.of==='edge')return s.edge?.attributes[e.read]??null
      return get(e.of==='it'?s.it!:s.self,e.read,e.mode==='raw')
    }
    const run=(x:Expression)=>expr(x,s,lines)
    if('args' in e){
      const [a,b]=e.args.map(run)
      if(a==null||b==null)return null
      if(e.op==='equal')return a===b
      if(e.op==='greater')return numeric(a)>numeric(b)
      return calc(numeric(a),e.op,numeric(b))
    }
    if(e.op==='case'){
      for(const branch of e.branches){
        const v=run(branch.when)
        if(v===null)return null
        check(typeof v==='boolean')
        if(v)return run(branch.then)
      }
      return run(e.otherwise)
    }
    let partial=false
    let paths:{it:string,edge?:RelationVersion}[]=[{it:s.self}]
    for(const path of e.path){
      if(!c.complete.includes(path.via)){
        lines.push('名单不完整')
        if(e.op!=='exists' && e.op!=='every')return null
        partial=true
      }
      paths=paths.flatMap(x=>adjacent(x.it,path))
      check(paths.length<=10000,'E_LIMIT')
    }
    const seen=new Map<string,[Scalar,number]>()
    for(const {it,edge} of paths){
      const read=(x:Expression)=>expr(x,{self:s.self,it,edge},lines)
      const where=e.where===undefined?true:read(e.where)
      if(where===null){partial=true;continue}
      check(typeof where==='boolean')
      if(!where){lines.push(nodes.get(it)!.name+' · 已筛除');continue}
      const key=e.distinctBy==='entity'?it:edge!.id
      const v=e.select===undefined?true:read(e.select),w=e.weight===undefined?1:read(e.weight)
      if(v===null||w===null){partial=true;continue}
      check(numeric(w)>=0,'E_RANGE')
      const prior=seen.get(key)
      if(prior){check(prior[0]===v && prior[1]===w,'E_AMBIGUOUS');continue}
      seen.set(key,[v,w as number])
      lines.push(nodes.get(it)!.name+' · '+edge!.id+' · '+v+(e.weight===undefined?'':' × '+w))
    }
    const rows=[...seen.values()],vs=rows.map(([v])=>v),n=vs.length
    if(partial){
      if(e.op==='exists' && vs.includes(true))return true
      if(e.op==='every' && vs.includes(false))return false
      return null
    }
    if(e.op==='count')return n
    if(e.op==='lookup')return n===1?vs[0]!:(lines.push('匹配 '+n+' 项'),null)
    if(['exists','every','ratio'].includes(e.op)){
      check(vs.every(v=>typeof v==='boolean'))
      return e.op==='exists'?vs.some(Boolean):e.op==='every'?vs.every(Boolean):n?calc(vs.filter(Boolean).length,'divide',n):null
    }
    const ns=vs.map(numeric)
    if(e.op==='sum')return sum(ns)
    if(!n)return null
    if(e.op==='min')return Math.min(...ns)
    if(e.op==='max')return Math.max(...ns)
    if(e.op==='weightedAverage'){
      const total=sum(rows.map(([,w])=>w))
      if(!total){lines.push('总权重为零');return null}
      return calc(sum(rows.map(([v,w])=>calc(numeric(v),'multiply',w))),'divide',total)
    }
    const avg=mean(ns)
    return e.op==='average'?avg:mean(ns.map(x=>{const d=calc(x,'subtract',avg);return calc(d,'multiply',d)}))
  }
  function get(self:string,key:string,rawOnly=false):Value{
    const slot=JSON.stringify([self,key,rawOnly])
    if(memo.has(slot))return memo.get(slot)!
    const node=nodes.get(self),spec=model.predicates[key]!
    check(node && spec.subject.includes(node.type) && spec.value,'E_TYPE')
    const info:Explanation=((explanations[self]??={})[key]??={raw:null,effective:null,lines:[]})
    const lines=info.lines
    let result:Value
    if(rawOnly){
      const d=c.derived[key]
      result=info.raw=d===undefined?node.values[key]??null:expr(d,{self},lines)
    }else{
      const raw=get(self,key,true),items:Contribution[]=[]
      let unknown=false
      for(const rule of c.modifiers.filter(m=>m.property===key)){
        const sources=rule.target?adjacent(self,{via:rule.target.via,direction:rule.target.direction==='in'?'out':'in'}):[{it:self,edge:undefined}]
        for(const source of sources){
          if(nodes.get(source.it)?.type!==rule.source)continue
          const scope={self:source.it,it:self,edge:source.edge}
          const enabled=rule.when===undefined?true:expr(rule.when,scope,lines)
          if(enabled===null){unknown=true;continue}
          check(typeof enabled==='boolean')
          if(!enabled)continue
          const value=expr(rule.value,scope,lines)
          if(value===null)unknown=true
          else items.push({rule,source:source.it,value})
        }
      }
      result=info.effective=unknown?null:modify(raw,items,lines)
      if(result===null)lines.push('缺少确定输入')
    }
    if(result!==null){
      check(spec.value.type==='integer'?Number.isSafeInteger(result):typeof result===spec.value.type)
      if(typeof result==='number')check(numeric(result)>=(spec.value.minimum??-Infinity) && result<=(spec.value.maximum??Infinity),'E_RANGE')
    }
    memo.set(slot,result)
    return result
  }
  return {...base,explanations,nodes:base.nodes.map(n=>({...n,
    values:Object.fromEntries(Object.keys(n.values).map(k=>[k,get(n.id,k)]))}))}
}
