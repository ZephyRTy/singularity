import { acpArgs, parseAgy, runProcess, agyArgs, agyStatusArgs, checkAccount } from '../packages/agent/src/agy'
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
