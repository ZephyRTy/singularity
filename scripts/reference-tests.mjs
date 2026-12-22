import { run } from 'node:test'
import { spec } from 'node:test/reporters'

const suite = run({ files: [
  'docs/reference/model.test.mjs',
  'docs/wdl/wdl.test.mjs',
  'docs/wdl/attributes.test.mjs',
  'docs/agent/contract.test.mjs'
] })
suite.on('test:fail', () => { process.exitCode = 1 })
suite.on('test:pass', ({ skip, todo }) => {
  if (skip || todo) process.exitCode = 1
})
suite.compose(spec).pipe(process.stdout)
