// Headless stream-json test double. No CLI, credentials or network required.
import { createInterface } from 'node:readline'
const input = createInterface({ input: process.stdin })
for await (const line of input) {
  const task = JSON.parse(line)
  if (task.type !== 'user') throw Error('Expected user task')
  const denied = process.argv.includes('--denied')
  console.log(JSON.stringify({
    type: 'result',
    status: denied ? 'error' : 'success',
    response: denied ? 'permission denied' : JSON.stringify({
      kind: 'clarify', question: '你说的是哪位林？', candidates: ['lin', 'lin2']
    })
  }))
  break
}
