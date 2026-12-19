import { spawn } from 'node:child_process'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { check } from '../../application/src/input'
import { decode, type Prompt } from './responses'

const deny = ['command','read_file','write_file','read_url','execute_url','mcp'].map(k=>k+'(*)')
// Override a global Gemini API provider for this process only. The CLI parses
// --settings as a root flag, so it must precede the login subcommand.
const accountSettings = {modelProvider:''}
export const agyStatusArgs = ['--settings',JSON.stringify(accountSettings),'login','--status']
const settings = {...accountSettings,toolPermission:'strict',permissions:{deny}}
export const agyArgs = ['--input-format','stream-json','--output-format','stream-json',
  '--disable-slash-commands','--sandbox','--settings',JSON.stringify(settings),'--print-timeout','115s']

// Don't inherit API keys, shell hooks or the application's working directory.
function environment() {
  const env:NodeJS.ProcessEnv = {}
  for (const k of ['HOME','USER','USERPROFILE','APPDATA','LOCALAPPDATA','SystemRoot','TEMP','TMP','TMPDIR','LANG','PATH']) {
    if (process.env[k]) env[k]=process.env[k]
  }
  return env
}

function allowedEvent(event:Record<string,any>) {
  check(typeof event?.event==='string','E_RESPONSE')
  const step=event.step_update
  check(!/permission|tool/i.test(event.event) && !event.tool_call && !event.result?.permission_denials?.length &&
    !step?.tool_info && !step?.tool_name && !/tool|permission/i.test(step?.step_type ?? ''),'E_PERMISSION')
  check(['init','step_update','result'].includes(event.event),'E_RESPONSE')
}

export async function runProcess(file:string,args:string[],signal:AbortSignal,stdin='') {
  const cwd=await mkdtemp(join(tmpdir(),'singularity-agent-'))
  try {
    return await new Promise<{code:number|null,out:string,err:string}>((resolve,reject)=>{
      signal.throwIfAborted()
      const posix=process.platform!=='win32'
      const child=spawn(file,args,{cwd,env:environment(),shell:false,windowsHide:true,detached:posix})
      let out='',err='',failure='',offset=0
      function stop(reason:string) {
        if (failure) return
        failure=reason
        if (!child.pid) return
        if (posix) {
          try { process.kill(-child.pid,'SIGKILL') } catch { child.kill('SIGKILL') }
        } else {
          const kill=spawn(join(process.env.SystemRoot!,'System32','taskkill.exe'),
            ['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'})
          kill.on('error',()=>child.kill())
          kill.on('close',()=>{ if (child.exitCode===null) child.kill() })
        }
      }
      const abort=()=>stop('E_CANCELLED')
      signal.addEventListener('abort',abort,{once:true})
      child.on('error',()=>{failure='E_CLI'})
      child.stdout.setEncoding('utf8').on('data',chunk=>{
        if (!failure) out+=chunk
        if (out.length>1024*1024) return stop('E_RESPONSE')
        if (args.includes('--input-format')) {
          let end
          while ((end=out.indexOf('\n',offset))>=0) {
            const line=out.slice(offset,end).trim()
            offset=end+1
            if (!line) continue
            try { allowedEvent(decode(line)) }
            catch (e) { return stop(e instanceof Error ? e.message : 'E_RESPONSE') }
          }
        }
      })
      child.stderr.setEncoding('utf8').on('data',chunk=>{
        if (!failure) err+=chunk
        if (err.length>65536) stop('E_CLI')
      })
      child.on('close',code=>{
        signal.removeEventListener('abort',abort)
        if (failure) reject(Error(failure))
        else resolve({code,out,err})
      })
      child.stdin.on('error',()=>stop('E_CLI'))
      child.stdin.end(stdin)
    })
  } finally { await rm(cwd,{recursive:true,force:true,maxRetries:3}) }
}

export function checkAccount({code,out,err}:{code:number|null,out:string,err:string}) {
  // Exit code 0 can mean API-key authentication. Never forward CLI output,
  // which may contain the account address or local configuration details.
  const status=out+'\n'+err
  if (/modelProvider|GEMINI_API_KEY|API[ _-]?key|vertex ai/i.test(status)) throw Error('E_AGY_PROVIDER')
  if (code===1 && /not (?:signed|logged) in|no (?:active |saved )?(?:account|credentials)|agy login\b|unauthenticated/i.test(status)) {
    throw Error('E_AGY_LOGIN')
  }
  check(code===0 && /\bGoogle OAuth\b/i.test(status),'E_AGY_STATUS')
}

export async function probe(signal:AbortSignal) {
  const folders=[join(homedir(),'.local','bin'),'/opt/homebrew/bin','/usr/local/bin']
  if (process.platform==='win32') folders.splice(1,2,
    join(process.env.LOCALAPPDATA ?? homedir(),'Programs','Antigravity','bin'))
  const binary=process.platform==='win32'?'agy.exe':'agy'
  for (const dir of folders) {
    const file=join(dir,binary)
    if (!(await stat(file).catch(()=>null))?.isFile()) continue
    const ver=await runProcess(file,['--version'],signal)
    const version=(ver.out+ver.err).trim()
    const help=await runProcess(file,['--help'],signal)
    const flags=help.out+help.err
    const [major=0,minor=0,patch=0]=version.split('.').map(Number)
    check(major>1 || (major===1 && (minor>5 || (minor===5 && patch>=32))),'E_CLI')
    check(ver.code===0 && help.code===0 && /^\d+\.\d+\.\d+$/.test(version) &&
      ['--settings','--sandbox','--disable-slash-commands','--input-format','stream-json'].every(k=>flags.includes(k)),'E_CLI')
    checkAccount(await runProcess(file,agyStatusArgs,signal))
    return {path:file,version}
  }
  throw Error('E_CLI')
}

export function parseAgy({out,code,err}:{out:string,code:number|null,err:string}) {
  check(!/permission.denied|not authorized/i.test(err),'E_PERMISSION')
  let result
  for (const line of out.split(/\r?\n/).filter(s=>s.trim())) {
    const event=decode(line)
    allowedEvent(event)
    check(!result,'E_RESPONSE')
    if (event.event==='result') {
      check(event.result,'E_RESPONSE')
      result=event.result
    }
  }
  if (/quota|limit|exhausted/i.test(result?.error ?? err)) throw Error('E_QUOTA')
  if (/permission|denied/i.test(result?.error ?? '')) throw Error('E_PERMISSION')
  check(code===0 && result?.status==='SUCCESS' && !result.error && typeof result.response==='string','E_RESPONSE')
  return result.response as string
}

export async function delegate(path:string,version:string,prompt:Prompt,signal:AbortSignal) {
  const current=await probe(signal)
  check(path===current.path && version===current.version,'E_CLI')
  const content=prompt.instructions+'\n'+prompt.input
  const stdin=JSON.stringify({event:'user',message:{content}})+'\n'
  return parseAgy(await runProcess(path,agyArgs,signal,stdin))
}
