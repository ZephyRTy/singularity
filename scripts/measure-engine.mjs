// Compare the same deterministic projection locally and over a warm worker.
// Run with Node 24. Includes structured clone on both sides of the worker call.
import {Worker,isMainThread,parentPort} from 'node:worker_threads'
import {once} from 'node:events'
import {evaluate} from '../packages/world-engine/src/attributes.ts'
import {snapshot} from '../packages/world-engine/src/snapshot.mjs'

function load(n){
  const rows=[]
  for(let i=0;i<n;i++){
    const id='n'+i
    rows.push({kind:'entity',record_id:id,type_key:'actor'},
      {kind:'fact',record_id:'v'+i,type_key:'value',subject_id:id,payload:String(i%100)})
    for(let j=1;j<=5;j++)rows.push({kind:'fact',record_id:'r'+i+'-'+j,type_key:'follows',
      subject_id:id,target_id:'n'+((i+j)%n)})
  }
  return rows
}
const scalar={subject:['actor'],value:{type:'integer'}}
const model={wdlVersion:'0.3',entityTypes:{actor:{}},predicates:{value:scalar,total:scalar,
  follows:{subject:['actor'],target:['actor']}},calculus:{version:'0.3',modifiers:[],complete:['follows'],
    derived:{total:{op:'sum',path:[{via:'follows',direction:'out'}],select:{read:'value',of:'it'},distinctBy:'entity'}}}}
function execute(rows){
  const {wdl,relations}=snapshot(rows)
  const nodes=Object.entries(wdl.types).map(([id,type])=>({id,type,name:id,values:{value:wdl.values[id].value,total:null}}))
  return evaluate(model,{nodes,relations,beliefs:[],links:[]}).nodes.map(n=>n.values.total)
}
if(!isMainThread)parentPort.on('message',rows=>parentPort.postMessage(execute(rows)))
else{
  const worker=new Worker(new URL(import.meta.url))
  try{
    for(const n of [1000,10000]){
      const rows=load(n)
      const times={main:[],worker:[]}
      for(let i=0;i<23;i++){
        const t=performance.now()
        const main=execute(rows)
        const start=performance.now()
        worker.postMessage(rows)
        const [result]=await once(worker,'message')
        const end=performance.now()
        if(JSON.stringify(main)!==JSON.stringify(result))throw Error('E_PARITY')
        if(i>=3){times.main.push(start-t);times.worker.push(end-start)}
      }
      const stats=a=>a.sort((x,y)=>x-y).filter((_,i)=>i===9||i===18).map(n=>Number(n.toFixed(2)))
      console.log({n,edges:n*5,main:stats(times.main),worker:stats(times.worker),peakKiB:process.resourceUsage().maxRSS})
    }
  }finally{await worker.terminate()}
}
