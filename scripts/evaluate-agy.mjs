import {spawnSync} from 'node:child_process'
const run=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run','tests/creation-eval.test.ts','--retry=0'],{
  stdio:'inherit',env:{...process.env,SINGULARITY_EVAL_AGY:'1'}
})
process.exitCode=run.status??1
