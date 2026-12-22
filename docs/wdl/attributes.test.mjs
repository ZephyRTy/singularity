import test from 'node:test'
import assert from 'node:assert/strict'
import {compileAttributes,evaluate} from '../../packages/world-engine/src/attributes.ts'
import {decimal} from '../../packages/world-engine/src/numbers.ts'
import {propagate,standard} from '../../packages/world-engine/src/propagate.ts'

const value=(unit='')=>({subject:['person'],value:{type:'number',unit}})
const path=[{via:'leads',direction:'out'}]
const rel=(id,from,to)=>({id,from,to,key:'leads',attributes:{weight:0}})
const node=(id,balance)=>({id,name:id,type:'person',values:{balance,debt:2,total:null}})
const base={nodes:[node('a',5),node('b',4),node('c',8),node('d',11)],
  relations:[rel('ab','a','b'),rel('ac','a','c'),rel('bd','b','d'),rel('cd','c','d')]}
const model=(expr,modifiers=[])=>({wdlVersion:'0.3',entityTypes:{person:{}},
  predicates:{total:value(),balance:value(),debt:value(),leads:{target:['person']}},
  relationTypes:{leads:{attributes:[{key:'weight'}]}},
  calculus:{version:'0.3',complete:['leads'],derived:{total:expr},modifiers}})
const select={of:'it',read:'balance'}
const agg=(op,more={})=>({op,path,distinctBy:'entity',select,...more})
const result=(e,b=base)=>evaluate(model(e),b).nodes[0].values.total
test('WDL 0.3 · 净资产、分支与单位',()=>{
  const net={op:'subtract',args:[{read:'balance'},{read:'debt'}]}
  assert.equal(result({op:'case',branches:[{when:{op:'greater',args:[net,0]},then:net}],otherwise:0}),3)
  const spec=model(net)
  spec.predicates.debt=value('日')
  assert.throws(()=>compileAttributes(spec),/E_UNIT/)
  assert.throws(()=>compileAttributes(model({op:'untrusted'})),/E_VERSION/)
  assert.throws(()=>compileAttributes({...model(net),wdlVersion:'0.2'}),/E_VERSION/)
  assert.equal(decimal(-1,'divide',128),-0.007813)
  assert.throws(()=>decimal(2,'divide',0),/E_DIV_ZERO/)
  assert.throws(()=>decimal(9000000000,'multiply',1000),/E_OVERFLOW/)
  assert.throws(()=>decimal(0.0000001,'add',1),/E_PRECISION/)
})
test('WDL 0.3 · 共同指挥按底层实体去重，未完整覆盖、空集、歧义与零权重',()=>{
  const both=agg('sum',{path:[...path,...path]})
  assert.equal(result(both),11)
  assert.equal(result({...both,distinctBy:'edge'}),22)
  const incomplete=model(both)
  incomplete.calculus.complete=[]
  assert.equal(evaluate(incomplete,base).nodes[0].values.total,null)
  for(const [op,n] of Object.entries({sum:12,count:2,average:6,variance:4,min:4,max:8,lookup:null}))
    assert.equal(result(agg(op)),n)
  const high={op:'greater',args:[select,5]}
  assert.equal(result(agg('lookup',{where:high})),8)
  assert.equal(result(agg('ratio',{select:high})),0.5)
  for(const op of ['exists','every']){
    const spec=model(agg(op,{select:high}))
    spec.predicates.total.value.type='boolean'
    assert.equal(evaluate(spec,base).nodes[0].values.total,op==='exists')
  }
  const none={...base,relations:[]}
  assert.equal(result(agg('count'),none),0)
  assert.equal(result(agg('sum'),none),0)
  assert.equal(result(agg('average'),none),null)
  assert.equal(result(agg('weightedAverage',{weight:{read:'weight',of:'edge'}})),null)
})
test('WDL 0.3 · 原始依赖、叠加与冲突不取决于声明顺序',()=>{
  const add={id:'a',source:'person',property:'balance',operation:'add',value:{read:'balance',mode:'raw'}}
  const calc=(...items)=>evaluate(model({read:'balance'},items),base).nodes[0].values.total
  assert.equal(calc(add),10)
  assert.throws(()=>calc({...add,value:{read:'total'}}),/E_CYCLE/)
  assert.throws(()=>calc({...add,when:{read:'balance'}}),/E_CYCLE/)
  const set=operation=>({...add,operation,value:7})
  for(const operation of ['override','floor']){
    assert.throws(()=>calc(set(operation),{...set(operation==='floor'?'cap':'override'),id:'b',value:4}),/E_CONFLICT/)
  }
  for(const [stack,expected] of Object.entries({all:15,unique:9,highest:11,lowest:9})){
    const first={...add,stack,group:'test',value:4},second={...first,id:'b',value:6}
    assert.equal(calc(first,second),expected)
    assert.equal(calc(second,first),expected)
  }
  const exclusive={...add,stack:'exclusive',group:'g'}
  assert.throws(()=>calc(exclusive,{...exclusive,id:'b'}),/E_CONFLICT/)
  assert.equal(calc(set('floor'),{...set('multiply'),id:'b',value:0}),7)
  const granted=model(false,[{...add,property:'total',operation:'grant',value:true}])
  granted.predicates.total.value.type='boolean'
  assert.equal(evaluate(granted,base).nodes[0].values.total,true)
})
const edge=(id,from,to,strength)=>({id,from,to,strength})
const network={source:'a',root:'tax',intensity:1,strategy:standard,power:{},
  edges:[edge('ab','a','b',0.1),edge('ac','a','c',1),edge('bc','b','d',1),edge('cb','c','b',0.101)]}
test('传播 · 阈值等于时继续，恰好 ε 不重发，乱序及中断恢复一致',()=>{
  const {graph}=propagate(network)
  assert.equal(graph.trace.length,4)
  assert.equal(graph.edges.find(e=>e.to==='d').output,0.1)
  const partial=propagate(network,1)
  assert.equal(partial.graph,undefined)
  assert.deepEqual(propagate({...network,edges:network.edges.toReversed()},10,partial.paused).graph,graph)
  assert.throws(()=>propagate({...network,intensity:0.5},1,partial.paused),/E_STALE/)
  const lock=propagate({...network,edges:[...network.edges.slice(0,2),{...edge('x','b','c',1),reverse:1}]}).graph
  assert.equal(lock.edges.find(e=>e.id==='x').from,'c')
  assert.equal(lock.trace.filter(e=>e.id==='x').length,1)
})
test('传播 · 迟到的强路径复用波动并替换同一条边',()=>{
  const input={...network,intensity:0.8,strategy:{...standard,volatility:0.5,threshold:0.15},
    edges:[edge('1','a','b',0.95),edge('2','b','c',0.8),edge('3','b','d',0.6),
      edge('4','c','d',0.7),edge('5','d','a',0.4)]}
  const draws=[[0,0.4],[0,0.2],[0.6,0.3],[0,0.4],[0.6,0.5]]
  const {graph}=propagate(input,20,undefined,undefined,draws)
  assert.deepEqual(graph.trace.map(e=>e.output),[0.912,0.80256,0.46512,0.67415,0.139536,0.202245])
  assert.equal(graph.edges.length,5)
  assert.equal(graph.edges.at(-1).output,0.202245)
  assert.deepEqual(propagate(input).graph,propagate({...input,edges:input.edges.toReversed()}).graph)
})
