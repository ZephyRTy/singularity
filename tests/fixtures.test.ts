import { parseAgy, runProcess, agyArgs } from '../packages/agent/src/agy'
import { fileURLToPath } from 'node:url'
import Ajv from 'ajv'
import { expect, it } from 'vitest'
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
