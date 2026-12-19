// Offline Headless process. Exercise the adapter's stdin and JSON event contract.
import { createInterface } from 'node:readline'
if (process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_BASE_URL) throw Error('Inherited API configuration')
if (process.argv.includes('--settings')) {
  const settings=JSON.parse(process.argv[process.argv.indexOf('--settings')+1])
  if (settings.modelProvider!=='') throw Error('Expected Google account mode')
}
if (process.argv.includes('login')) {
  if (process.argv[2]!=='--settings' || process.argv[4]!=='login' || process.argv[5]!=='--status') throw Error('Unexpected login arguments')
  console.log('Signed in as test@example.invalid (Google OAuth).')
  process.exit(0)
}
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
