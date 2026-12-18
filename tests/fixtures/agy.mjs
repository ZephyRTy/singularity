// Offline Headless process. Exercise the adapter's stdin and JSON event contract.
import { createInterface } from 'node:readline'
const input = createInterface({input:process.stdin})
for await (const line of input) {
  const task=JSON.parse(line)
  if (task.event!=='user' || !task.message.content) throw Error('Expected user task')
  if (process.argv.includes('--hang')) await new Promise(resolve=>setTimeout(resolve,20000))
  const result=process.argv.includes('--denied') ? {status:'ERROR',error:'permission denied'} :
    {status:'SUCCESS',response:JSON.stringify({kind:'clarify',question:'你说的是哪位林？',candidates:['lin','lin2']})}
  console.log(JSON.stringify({event:'result',result}))
  break
}
