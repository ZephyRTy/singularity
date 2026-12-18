import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { vi, it, expect, afterEach } from 'vitest'
import { Worlds } from '../../../packages/application/src/worlds'
import { Store } from '../../../packages/storage/src/database'
import { createAgent } from './agent'

const profile=vi.hoisted(()=>({path:'',available:true}))
vi.mock('electron',()=>({
  app:{getPath:()=>profile.path,once:vi.fn()},
  safeStorage:{
    isAsyncEncryptionAvailable:async()=>profile.available,
    encryptStringAsync:async(text:string)=>Buffer.from(text).reverse(),
    decryptStringAsync:async(bytes:Buffer)=>({result:Buffer.from(bytes).reverse().toString()})
  }
}))

const options={kind:'api',key:'fixture-secret',base:'https://example.com/v1',model:'fixture',remember:true} as const
function open() {
  const world=new Worlds(new Store(':memory:'))
  stores.push(world.store)
  const win=Object.assign(new EventEmitter(),{webContents:new EventEmitter()})
  return {api:createAgent(win as unknown as BrowserWindow,world),world,win}
}
const stores:Store[]=[]
afterEach(()=>{
  for(const s of stores.splice(0)) s.close()
  if (profile.path) rmSync(profile.path,{recursive:true,force:true})
  profile.path=''
  profile.available=true
  vi.unstubAllGlobals()
})

it('keeps secrets out of renderer metadata, uses explicit restore and clears the binding on disconnect',async()=>{
  profile.path=mkdtempSync(join(tmpdir(),'test-agent-'))
  const {api}=open()
  profile.available=false
  await expect(api.connect(options)).rejects.toThrow('E_VAULT')
  expect(await api.status()).toEqual({kind:'offline'})
  profile.available=true
  const info=await api.connect(options)
  expect(info).toMatchObject({kind:'api',remembered:true})
  expect(info).not.toHaveProperty('key')
  expect(readFileSync(join(profile.path,'connections.bin')).includes(options.key)).toBe(false)
  const another=open().api
  expect(await another.status()).toEqual({kind:'offline'})
  await expect(another.connect(options)).rejects.toThrow('E_SAVED')
  expect(await another.connect({kind:'restore'})).toMatchObject({kind:'api',remembered:true})
  await another.disconnect()
  await expect(another.connect({kind:'restore'})).rejects.toThrow('E_NO_SAVED')
})

it('rejects stale replies and stops an active request when the workbench reloads',async()=>{
  const {api,world,win}=open()
  const v=world.create({template:'empty-world',name:'港'})
  const info=await api.connect({...options,remember:false})
  if (info.kind!=='api') throw Error('missing API connection')
  const cursor={world:v.world,branch:v.branch,rev:v.rev}
  const request={...cursor,text:'雾港',includeEntities:false,model:info.model,connection:info.id}
  const fetch=vi.fn().mockImplementationOnce(async()=>{
    world.accept(world.preview({...cursor,action:{kind:'add',name:'港湾'}}).id)
    const text=JSON.stringify({kind:'clarify',question:'哪座港？',candidates:[]})
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]})
  }).mockImplementationOnce((_,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))))
  vi.stubGlobal('fetch',fetch)
  await expect(api.compose(request)).rejects.toThrow('E_STALE')
  const latest=world.read({world:v.world,branch:v.branch})
  const pending=api.compose({...request,rev:latest.rev})
  await expect(api.disconnect()).rejects.toThrow('E_BUSY')
  win.webContents.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false})
  await expect(pending).rejects.toThrow('E_CANCELLED')
  expect(world.read({world:v.world,branch:v.branch})).toEqual(latest)
  expect(fetch).toHaveBeenCalledTimes(2)
})
