import {it,expect} from 'vitest'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Worlds} from '../packages/application/src/worlds'
import {ReviewService} from '../packages/application/src/creation/review'
import {Store} from '../packages/storage/src/database'
import {CreationStore} from '../packages/storage/src/creation'
import {snapshot} from '../packages/world-engine/src/snapshot.mjs'
import legacy from '../fixtures/engine/time-market-v1.json'
import baseline from '../fixtures/engine/desktop-0.0.20.json'
import type {Branch,CreationPoint} from '../packages/contracts/src'

// Captured with desktop 0.0.20 before adding relation metadata. Never regenerate during tests.
for(const {archive,expected} of baseline.cases){
  const data=archive??legacy
  it('replays desktop v'+data.data.format+' '+(archive?.data.seed.template??'time-market'),()=>{
    const db=new Worlds(new Store(':memory:'))
    try{
      const {world}=db.importArchive(JSON.stringify(data))
      const view=db.read({world,branch:expected.branch as Branch})
      expect(view).toMatchObject(expected)
      expect(view.relations?.map(({from,key,to})=>({from,key,to}))).toEqual(expected.links)
      if(archive)expect(JSON.parse(db.exportArchive(world))).toEqual(archive)
    }finally{db.store.close()}
  })
}

it('restores a 0.0.20 review without inheriting approval after restart',()=>{
  const dir=mkdtempSync(join(tmpdir(),'sg-compat-'))
  const db=new Worlds(new Store(':memory:'))
  const file=join(dir,'creation.db')
  let store=new CreationStore(file)
  try{
    const {draft}=baseline
    const origin=baseline.cases.find(c=>c.archive?.data.source===draft.point.world)!
    const {world}=db.importArchive(JSON.stringify(origin.archive))
    const point={...draft.point,world} as CreationPoint
    store.save(point,draft.draftId,1,'draft',draft.prose,{...draft,point})
    store.close()
    store=new CreationStore(file)
    const service=new ReviewService(db,store)
    const restored=service.current(point)!
    expect(restored.issue).toBe('E_PAUSED')
    expect(restored.proposal).toBeUndefined()
    const review=service.update({draftId:draft.draftId,version:restored.version,op:'resume'})!
    expect(review.proposal?.next.nodes.map(n=>n.name)).toEqual(['雾港'])
  }finally{store.close();db.store.close();rmSync(dir,{recursive:true,force:true})}
})

it('serializes legacy and weighted edges without changing the WDL 0.2 pairs',()=>{
  const fact={kind:'fact',type_key:'member',subject_id:'a',target_id:'b',valid_from:1}
  const state=snapshot([{...fact,record_id:'old'},{...fact,record_id:'term2',
    relation:{id:'seat',sourceRev:'second',attributes:{power:20}}}])
  expect(JSON.parse(JSON.stringify(state))).toMatchObject({wdl:{edges:{member:[['a','b'],['a','b']]}},
    relations:[{id:'old',versionId:'old',attributes:{}},{id:'seat',versionId:'term2',sourceRev:'second',attributes:{power:20}}]})
})
