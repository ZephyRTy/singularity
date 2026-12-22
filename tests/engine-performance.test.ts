import {it,expect} from 'vitest'
import {cpus} from 'node:os'
import {Worlds} from '../packages/application/src/worlds'
import {Store} from '../packages/storage/src/database'
import {templateFor} from '../packages/templates/src'
import {snapshot} from '../packages/world-engine/src/snapshot.mjs'
import {evaluate} from '../packages/world-engine/src/attributes'
import {standard} from '../packages/world-engine/src/propagate'
import {program,replay} from '../packages/application/src/timeline'
import {initial} from '../packages/application/src/operations'
import type {Step} from '../packages/contracts/src'

const full=process.env.SINGULARITY_BENCH_M3==='1'
it('replays a fixed history and reports local engine capacity on demand',{timeout:120000},()=>{
  const db=new Worlds(new Store(':memory:'))
  try{
    const t=templateFor('golden-kingdom')
    const seed={template:t.key,name:'Golden',fields:{}}
    const n=full?100:3
    let v=db.create(seed)
    const times:Record<string,number[]>={}
    const measure=<T>(key:string,work:()=>T)=>{
      const start=performance.now()
      const result=work()
      ;(times[key]??=[]).push(performance.now()-start)
      return result
    }
    const step:Step={kind:'step',strategy:{...standard,volatility:0.25},intents:[{actor:'king',choice:'tax'}]}
    const rows=initial(t,seed)
    for(let i=0;i<n;i++){
      measure('snapshot',()=>snapshot(rows))
      measure('attributes',()=>evaluate(t.model,v))
      v=measure('previewCommitRead',()=>db.accept(db.preview({world:v.world,branch:'trial',rev:v.rev,action:step}).id))
    }
    const plan=program(t,v.history,v.rev)
    const archive=db.exportArchive(v.world)
    const restored=db.importArchive(archive)
    expect(db.read({world:restored.world,branch:'trial'}).events).toEqual(v.events)
    for(let i=0;i<(full?30:1);i++){
      const rebuilt=measure('replay',()=>replay(t,seed,plan))
      expect(rebuilt.filter(r=>r.kind==='event')).toHaveLength(n)
    }
    if(full){
      const metrics=Object.fromEntries(Object.entries(times).map(([key,all])=>{
        const sorted=all.slice(3).sort((a,b)=>a-b)
        return [key,[0.5,0.95].map(p=>Number(sorted[Math.ceil(sorted.length*p)-1]!.toFixed(3)))]
      }))
      process.stdout.write(JSON.stringify({node:process.version,cpu:cpus()[0]?.model,platform:process.platform,
        steps:n,archiveBytes:Buffer.byteLength(archive),peakRSSKiB:process.resourceUsage().maxRSS,metrics})+'\n')
    }
  }finally{db.store.close()}
})
