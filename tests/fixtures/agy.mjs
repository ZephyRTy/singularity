// Offline Headless process. Exercise the adapter's stdin and JSON event contract.
import {realpathSync} from 'node:fs'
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
const draft=JSON.stringify({kind:'draft',definitions:[],edits:[
  {op:'create',ref:'@port',name:'雾港',type:'entity',basis:'inferred',evidence:'雾港'}
]})
const input = createInterface({input:process.stdin})
const configOptions=[
  {id:'model',currentValue:'auto',options:[{value:'auto'},{value:'gemini-test',name:'Gemini Test'}]},
  {id:'thought_level',currentValue:'low',options:[{value:'low'},{value:'extra_high'}]}
]
for await (const line of input) {
  const task=JSON.parse(line)
  if(process.argv.includes('acp')){
    const send=data=>console.log(JSON.stringify({jsonrpc:'2.0',...data}))
    const result=data=>send({id:task.id,result:data})
    const update=(sessionId,update)=>send({method:'session/update',params:{sessionId,update}})
    if(task.method==='initialize'){
      if(Object.keys(task.params.clientCapabilities).length)throw Error('Unexpected capabilities')
      result({protocolVersion:1,agentCapabilities:{}})
    }else if(task.method==='session/new'){
      if(realpathSync(task.params.cwd)!==realpathSync(process.cwd())||task.params.mcpServers.length)throw Error('Unexpected environment')
      result({sessionId:'local',configOptions})
    }else if(task.method==='session/set_config_option'){
      if(task.params.sessionId!=='local')throw Error('Unexpected session')
      const config=configOptions.find(c=>c.id===task.params.configId)
      if(!config?.options.some(o=>o.value===task.params.value))throw Error('Invalid option')
      config.currentValue=task.params.value
      result({configOptions})
    }else if(task.method==='session/prompt'){
      const text=task.params.prompt[0].text
      if(text==='custom' && (configOptions[0].currentValue!=='gemini-test' ||
        configOptions[1].currentValue!=='extra_high'))throw Error('Expected model and effort')
      if(text==='permission')send({method:'session/request_permission',id:8,params:{}})
      if(text==='tool')update('local',{sessionUpdate:'tool_call'})
      if(text==='quota')send({id:task.id,error:{message:'quota exhausted'}})
      if(text==='hang')await new Promise(resolve=>setTimeout(resolve,20000))
      const id=text==='other'?'outside':'local'
      update(id,{sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'not public'}})
      const chunks=text==='雾港'?[draft.slice(0,23),draft.slice(23)]:['{"kind":"clarify",','"text":"请补充"}']
      for(const chunk of chunks)
        update(id,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:chunk}})
      result({stopReason:text==='incomplete'?'max_tokens':'end_turn'})
    }else throw Error('Unexpected method')
    continue
  }
  if (task.event!=='user' || !task.message.content) throw Error('Expected user task')
  if (process.argv.includes('--hang')) await new Promise(resolve=>setTimeout(resolve,20000))
  const result=process.argv.includes('--denied') ? {status:'ERROR',error:'permission denied'} :
    {status:'SUCCESS',response:task.message.content==='雾港'?draft:JSON.stringify({kind:'clarify',question:'你说的是哪位林？',candidates:['lin','lin2']})}
  console.log(JSON.stringify({event:'result',result}))
  break
}
