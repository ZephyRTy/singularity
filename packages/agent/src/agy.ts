import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { check } from '../../application/src/input'
import { efforts, type Effort, type ModelOption } from '../../contracts/src'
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

export const acpArgs=['--settings',JSON.stringify(settings),'--disable-slash-commands','acp',
  '--stdio','--sandbox','--include-default-customizations=false','--disable-telemetry']

export type AgyModel=ModelOption & {variants:Partial<Record<Effort,string>>}
export type AgySelection={id:string,name:string,variant:string,effort?:Effort}

export function parseModels(out:string){
  const models=new Map<string,AgyModel>()
  for(const line of out.split(/\r?\n/)){
    const match=/^([a-zA-Z0-9][a-zA-Z0-9._:/-]{0,149})\t([^\x00-\x1f]{1,160})$/.exec(line)
    if(!match)continue
    const variant=match[1]!,label=match[2]!
    const level=efforts.find(e=>variant.endsWith('-'+e) && label.toLowerCase().endsWith('('+e+')'))
    const id=level?variant.slice(0,-level.length-1):variant
    const name=level?label.slice(0,-level.length-2).trim():label
    const model=models.get(id)??{id,name,variants:{} as AgyModel['variants']}
    if(level)model.variants[level]=variant
    models.set(id,model)
  }
  check(models.size && models.size<=500,'E_MODELS')
  return [...models.values()].map(m=>({...m,efforts:efforts.filter(e=>m.variants[e])}))
}

export async function agyModels(path:string,identity:string|undefined,signal:AbortSignal){
  check(checkAccount(await runProcess(path,agyStatusArgs,signal))===identity,'E_AGY_CHANGED')
  const result=await runProcess(path,['--settings',JSON.stringify(accountSettings),'models'],signal)
  check(result.code===0,'E_MODELS')
  return parseModels(result.out)
}

// Only model and thought-level values offered by this ACP session may be set.
function option(config:any,values:string[]){
  const options=Array.isArray(config?.options)?config.options.flatMap((v:any)=>v.options??[v]):[]
  for(const value of values){
    const found=options.find((v:any)=>typeof v.value==='string' &&
      (v.value.toLowerCase()===value.toLowerCase() || v.name?.toLowerCase()===value.toLowerCase()))
    if(found)return found.value as string
  }
}

// Each delegation starts a fresh client with no filesystem, terminal or MCP
// capabilities. Only the completed turn's public text is exposed to compose.
function acpTurn(cwd:string,text:string,write:(line:string)=>void,selection?:AgySelection){
  let pending='',changedModel=false,expected:{key:string,value:string}|undefined
  let step=0,sessionId='',answer='',done=false
  function send(method:string,params:object){
    pending=method
    write(JSON.stringify({jsonrpc:'2.0',id:++step,method,params})+'\n')
  }
  function configure(result:any){
    if(selection){
      const {id,name,variant,effort}=selection
      const configs=Array.isArray(result?.configOptions)?result.configOptions:[]
      const find=(key:string)=>configs.find((c:any)=>c.id===key || c.category===key)
      if(expected)check(find(expected.key)?.currentValue===expected.value,'E_MODEL')
      function set(key:string,value:string){
        expected={key,value}
        send('session/set_config_option',{sessionId,configId:find(key).id,value})
      }
      if(!changedModel){
        changedModel=true
        const model=find('model')
        const value=option(model,[id,variant,name])
        check(value,'E_MODEL')
        if(value!==model.currentValue)return set('model',value)
      }
      if(effort && find('model')?.currentValue!==variant){
        const thought=find('thought_level')
        const value=option(thought,effort==='xhigh'?['xhigh','extra','extra_high']:[effort])
        check(value,'E_EFFORT')
        if(value!==thought.currentValue)return set('thought_level',value)
      }
    }
    send('session/prompt',{sessionId,prompt:[{type:'text',text}]})
  }
  send('initialize',{protocolVersion:1,clientCapabilities:{}})
  return {
    receive(line:string){
      const msg=decode(line)
      check(msg?.jsonrpc==='2.0' && !done,'E_RESPONSE')
      if(msg.method){
        check(!('id' in msg) && msg.method==='session/update','E_PERMISSION')
        const update=msg.params?.update
        check(sessionId && msg.params?.sessionId===sessionId && update,'E_RESPONSE')
        if(update.sessionUpdate==='agent_message_chunk'){
          check(pending==='session/prompt' && update.content?.type==='text' && typeof update.content.text==='string','E_RESPONSE')
          answer+=update.content.text
        }else check(['agent_thought_chunk','plan','usage_update','available_commands_update',
          'current_mode_update','config_option_update','session_info_update'].includes(update.sessionUpdate),'E_PERMISSION')
        return false
      }
      check(msg.id===step,'E_RESPONSE')
      if(msg.error){
        if(/quota|limit|exhausted/i.test(msg.error.message))throw Error('E_QUOTA')
        if(msg.error.code===-32000)throw Error('E_AGY_LOGIN')
        throw Error('E_RESPONSE')
      }
      const result=msg.result
      if(step===1){
        check(result?.protocolVersion===1 && result.agentCapabilities,'E_CLI')
        send('session/new',{cwd,mcpServers:[]})
      }else if(step===2){
        check(typeof result?.sessionId==='string' && result.sessionId.length,'E_RESPONSE')
        sessionId=result.sessionId
        configure(result)
      }else if(pending==='session/set_config_option'){
        check(step<=4,'E_MODEL')
        configure(result)
      }else{
        check(result?.stopReason==='end_turn' && answer.trim(),'E_RESPONSE')
        done=true
      }
      return done
    },
    result(){
      check(done,'E_RESPONSE')
      return answer
    }
  }
}

export async function runProcess(file:string,args:string[],signal:AbortSignal,stdin='',selection?:AgySelection) {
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
      child.stdin.on('error',()=>stop('E_CLI'))
      const acp=args.includes('acp') && !args.includes('--help')?acpTurn(cwd,stdin,line=>child.stdin.write(line),selection):undefined
      child.stdout.setEncoding('utf8').on('data',chunk=>{
        if (!failure) out+=chunk
        if (out.length>1024*1024) return stop('E_RESPONSE')
        if (acp || args.includes('--input-format')) {
          let end
          while ((end=out.indexOf('\n',offset))>=0) {
            const line=out.slice(offset,end).trim()
            offset=end+1
            if (!line) continue
            try {
              if(!acp)allowedEvent(decode(line))
              else if(acp.receive(line))child.stdin.end()
            }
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
        else if(acp){
          try {
            check(!/permission.denied|not authorized/i.test(err),'E_PERMISSION')
            check(code===0 && !out.slice(offset).trim(),'E_RESPONSE')
            resolve({code,out:acp.result(),err:''})
          }catch(e){reject(e)}
        }else resolve({code,out,err})
      })
      if(!acp)child.stdin.end(stdin)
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
  // Match the user confirmed during setup without exposing CLI output or email.
  const accounts=new Set(status.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g))
  if(accounts.size===1)return createHash('sha256').update([...accounts][0]!).digest('hex')
}

export async function probe(signal:AbortSignal,transport:'acp'|'headless'='headless') {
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
    if(transport==='acp'){
      const acp=await runProcess(file,[...acpArgs,'--help'],signal)
      check(acp.code===0 && /agy acp/.test(acp.out+acp.err),'E_CLI')
    }
    const identity=checkAccount(await runProcess(file,agyStatusArgs,signal))
    return {path:file,version,identity}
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

export async function delegate(path:string,version:string,prompt:Prompt,signal:AbortSignal,transport:'acp'|'headless'='headless',identity?:string,selection?:AgySelection) {
  const current=await probe(signal,transport)
  check(current.identity===identity,'E_AGY_CHANGED')
  check(path===current.path && version===current.version,'E_CLI')
  const content=prompt.instructions+'\n'+prompt.input
  if(transport==='acp')return (await runProcess(path,acpArgs,signal,content,selection)).out
  const stdin=JSON.stringify({event:'user',message:{content}})+'\n'
  const args=selection?[...agyArgs,'--model',selection.variant]:agyArgs
  return parseAgy(await runProcess(path,args,signal,stdin))
}
