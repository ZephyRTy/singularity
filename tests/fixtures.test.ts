import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import Ajv from 'ajv'
import { expect, it } from 'vitest'
import schema from '../docs/agent/response.schema.json'
import { fixedModel } from './fixtures/model'

const author = new Ajv({ strictTypes: false }).compile(schema)
it('checks a fixed model response against the author contract', async () => {
  expect(author(await fixedModel())).toBe(true)
})
it.each([true, false])('distinguishes CLI status from process exit, denied=%s', denied => {
  const script = fileURLToPath(new URL('./fixtures/agy.mjs', import.meta.url))
  const child = spawnSync(process.execPath, [script, ...(denied ? ['--denied'] : [])], {
    input: JSON.stringify({ type: 'user', content: '林是谁？' }) + '\n', encoding: 'utf8', timeout: 5000
  })
  expect(child.status, child.stderr).toBe(0)
  const result = JSON.parse(child.stdout)
  expect(result.status).toBe(denied ? 'error' : 'success')
  if (!denied) expect(author(JSON.parse(result.response))).toBe(true)
})
