import { parseModels, acpArgs, parseAgy, runProcess, agyArgs, agyStatusArgs, checkAccount } from '../packages/agent/src/agy'
import { parseReply } from '../packages/agent/src/compose'
import { Worlds } from '../packages/application/src/worlds'
import { Store } from '../packages/storage/src/database'
import { fileURLToPath } from 'node:url'
import Ajv from 'ajv'
import { expect, it, vi } from 'vitest'
import schema from '../docs/agent/response.schema.json'
import { fixedModel } from './fixtures/model'

const author = new Ajv({ strictTypes: false }).compile(schema)
it('checks a fixed model response against the author contract', async () => {
  expect(author(await fixedModel())).toBe(true)
})
const script=fileURLToPath(new URL('./fixtures/agy.mjs',import.meta.url))
const stdin=JSON.stringify({event:'user',message:{content:'林是谁？'}})+'\n'
it.each([true, false])('distinguishes CLI status from process exit, denied=%s', async denied => {
  const child=await runProcess(process.execPath,[script,...agyArgs,...(denied?['--denied']:[])],AbortSignal.timeout(5000),stdin)
  expect(child.code).toBe(0)
  if (denied) expect(()=>parseAgy(child)).toThrow('E_PERMISSION')
  else expect(author(JSON.parse(parseAgy(child)))).toBe(true)
})

it('terminates a blocked CLI request', async()=>{
  await expect(runProcess(process.execPath,[script,'--hang'],AbortSignal.timeout(150),stdin)).rejects.toThrow('E_CANCELLED')
})

it('rejects unexpected CLI tools, quota exhaustion and failed processes',()=>{
  const run=(event:unknown,code=0)=>parseAgy({out:JSON.stringify(event),code,err:''})
  expect(()=>run({event:'step_update',step_update:{step_type:'tool',tool_name:'run_command'}})).toThrow('E_PERMISSION')
  expect(()=>run({event:'tool_call'})).toThrow('E_PERMISSION')
  expect(()=>run({event:'result',result:{error:'quota exhausted'}})).toThrow('E_QUOTA')
  expect(()=>run({event:'result',result:{status:'SUCCESS',response:'{}'}},1)).toThrow('E_RESPONSE')
})

it('uses the account override during status and delegation without inheriting the Gemini gateway',async()=>{
  vi.stubEnv('GEMINI_API_KEY','fake-key')
  vi.stubEnv('GOOGLE_GEMINI_BASE_URL','https://gateway.invalid')
  try {
    const status=await runProcess(process.execPath,[script,...agyStatusArgs],AbortSignal.timeout(5000))
    checkAccount(status)
    const task=await runProcess(process.execPath,[script,...agyArgs],AbortSignal.timeout(5000),stdin)
    expect(JSON.parse(parseAgy(task)).kind).toBe('clarify')
  } finally {vi.unstubAllEnvs()}
})

it.each([
  [0,'Signed in via Gemini API key (GEMINI_API_KEY).','E_AGY_PROVIDER'],
  [1,'Error: modelProvider is set to "gemini", but the GEMINI_API_KEY environment variable is not set.','E_AGY_PROVIDER'],
  [1,'Not signed in. Run agy login.','E_AGY_LOGIN'],
  [1,'Unable to read keychain.','E_AGY_STATUS'],
  [0,'Unrecognized identity.','E_AGY_STATUS'],
  [2,'Signed in as test@example.invalid (Google OAuth).','E_AGY_STATUS']
] as const)('rejects ambiguous and non-account login results (%s, %s)',(code,err,expected)=>{
  expect(()=>checkAccount({code,err,out:''})).toThrow(expected)
})

it('isolates ACP sessions and joins only the completed public answer',async()=>{
  const result=await runProcess(process.execPath,[script,...acpArgs],AbortSignal.timeout(5000),'原文')
  expect(JSON.parse(result.out)).toEqual({kind:'clarify',text:'请补充'})
})
it.each([['tool','E_PERMISSION'],['permission','E_PERMISSION'],['other','E_RESPONSE'],
  ['quota','E_QUOTA'],['incomplete','E_RESPONSE'],['hang','E_CANCELLED']])('rejects ACP %s',async(mode,code)=>{
  await expect(runProcess(process.execPath,[script,...acpArgs],AbortSignal.timeout(mode==='hang'?250:5000),mode))
    .rejects.toThrow(code)
})

it.each(['acp','headless'])('keeps %s draft variants behind evidence and inference checks',async transport=>{
  const acp=transport==='acp'
  const input=acp?'雾港':JSON.stringify({event:'user',message:{content:'雾港'}})+'\n'
  const result=await runProcess(process.execPath,[script,...(acp?acpArgs:agyArgs)],AbortSignal.timeout(5000),input)
  const worlds=new Worlds(new Store(':memory:'))
  try {
    const view=worlds.create({template:'empty-world',name:'海岸'})
    const action=parseReply(acp?result.out:parseAgy(result),view,'雾港',false,'extract')
    if(action.kind!=='author')throw Error('expected draft')
    const {world,branch,rev}=view
    const {id}=worlds.preview({world,branch,rev,action})
    expect(()=>worlds.accept(id)).toThrow('E_CONFIRM')
    expect(worlds.read({world,branch})).toEqual(view)
    expect(worlds.accept({id,confirmed:[0]}).nodes[0]?.name).toBe('雾港')
  } finally {worlds.store.close()}
})

it('matches Google account identities without retaining the CLI status text',()=>{
  const identify=(email:string)=>checkAccount({code:0,out:'Signed in as '+email+' (Google OAuth).',err:''})
  const identity=identify('user@example.invalid')
  expect(identity).toMatch(/^[a-f0-9]{64}$/)
  expect(identity).toBe(identify('USER@example.invalid'))
  expect(identity).not.toBe(identify('other@example.invalid'))
  expect(identify('unknown')).toBeUndefined()
})

it('groups advertised agy model variants and applies both ACP options before prompting',async()=>{
  const models=parseModels(['gemini-test-xhigh\tGemini Test (XHigh)','gemini-test-low\tGemini Test (Low)',
    'other\tOther','unexpected notice'].join('\n'))
  expect(models).toEqual([
    {id:'gemini-test',name:'Gemini Test',efforts:['low','xhigh'],variants:{low:'gemini-test-low',xhigh:'gemini-test-xhigh'}},
    {id:'other',name:'Other',efforts:[],variants:{}}
  ])
  const selection={id:'gemini-test',name:'Gemini Test',variant:'gemini-test-xhigh',effort:'xhigh'} as const
  const result=await runProcess(process.execPath,[script,...acpArgs],AbortSignal.timeout(5000),'custom',selection)
  expect(JSON.parse(result.out)).toEqual({kind:'clarify',text:'请补充'})
  await expect(runProcess(process.execPath,[script,...acpArgs],AbortSignal.timeout(5000),'custom',
    {...selection,effort:'max'})).rejects.toThrow('E_EFFORT')
})
