import {expect,it} from 'vitest'
import {Worlds} from '../packages/application/src/worlds'
import {Store} from '../packages/storage/src/database'
import {standard} from '../packages/world-engine/src/propagate'
import {runSimulation} from '../packages/application/src/run'
import {probe,delegate} from '../packages/agent/src/agy'
import {plannerPrompt,parsePlan} from '../packages/agent/src/planner'
import type {Policy} from '../packages/contracts/src'

const policy:Policy={minds:{keeper:{goal:'保证灯塔不断灯，备件用尽时申请补给'}},channels:{},script:[],
  actions:[{actor:'keeper',id:'request',label:'申请灯塔备件',intensity:0.4},
    {actor:'other',id:'hidden',label:'秘密行动',intensity:0.6}]}
const prompt=plannerPrompt(policy,'keeper',{goal:policy.minds.keeper!.goal,emotion:'担心',pressure:1,
  beliefs:{库存:{value:'备件用尽',at:3,source:'不可见'}},experiences:[],memories:[{text:'已遗忘',id:'old',until:2}]},3)
it('limits a fictional planner to its own information and menu',()=>{
  expect(prompt.input).not.toMatch(/不可见|已遗忘|秘密行动|hidden/)
  for(const raw of ['{"choice":"hidden"}','{"choice":"request","effects":[]}','null'])
    expect(()=>parsePlan(policy,'keeper',raw)).toThrow('E_PLAN')
  expect(parsePlan(policy,'keeper','{"choice":"wait"}')).toEqual({actor:'keeper',choice:'wait'})
})

const live=process.env.SINGULARITY_EVAL_PLANNER==='1'
it(live?'one live agy decision through settlement and replay':'one fixed decision through settlement and replay',
  {timeout:live?330000:5000,retry:0},async()=>{
  const signal=AbortSignal.timeout(live?300000:5000)
  const db=new Worlds(new Store(':memory:'))
  try{
    const v=db.create({name:'虚构测试',template:'golden-kingdom'})
    let calls=0
    const start=Date.now()
    const result=await runSimulation(db,{world:v.world,branch:'trial',rev:v.rev,steps:1,budget:1,mode:'model',
      authorized:true,actors:['king'],strategy:standard,connection:live?'agy-acp':'fixture',model:live?'agy-default':'fixture'},signal,async prompt=>{
      expect(++calls).toBe(1)
      expect(prompt.input).not.toMatch(/worker|请愿|realm|税率|商会/)
      if(!live)return '{"choice":"tax"}'
      const c=await probe(signal,'acp')
      console.log('ACP ready',Date.now()-start,'ms')
      const raw=await delegate(c.path,c.version,prompt,signal,'acp',c.identity)
      console.log('ACP decision received',Date.now()-start,'ms')
      return raw
    })
    expect(result).toMatchObject({completed:1,requests:1,reason:'steps'})
    const trial=db.read(result.cursor)
    const log=trial.events[0]!.step!
    expect(log.graphs[0]?.edges).toHaveLength(8)
    expect(log.graphs[0]?.rounds).toBe(5)
    expect(log.minds.worker?.pressure).toBe(1)
    expect(trial.nodes.find(n=>n.id==='realm')?.values.tax).toBe(11)
    const copy=db.importArchive(db.exportArchive(v.world))
    expect(db.read({world:copy.world,branch:'trial'}).events).toEqual(trial.events)
    expect(copy.rev).toBe(v.rev)
    const approval=db.preview({world:v.world,rev:v.rev,branch:'canon',action:{kind:'step',intents:log.intents,strategy:log.strategy}})
    const adopted=db.accept(approval.id).events[0]!.step!
    expect(adopted.receipt).toBeUndefined()
    expect(adopted).toEqual({...log,receipt:undefined})
    expect(calls).toBe(1)
    if(live)console.log('Verified decision',log.intents[0]?.choice,'rounds',log.graphs[0]?.rounds,'calls including replay',calls)
  }finally{db.store.close()}
})
