import { efforts, type Effort, type ModelOption } from '../../contracts/src'

export function optionsForModel(m:Record<string,unknown>,id:string,name:string):ModelOption {
  const supported=m.supported_reasoning_levels??m.supported_reasoning_efforts
  if(!Array.isArray(supported))return {id,name}
  const values=supported.map(x=>typeof x==='string'?x:x?.effort)
  return {id,name,efforts:efforts.filter(e=>values.includes(e))}
}

export const validModel=(value:unknown):value is string=>typeof value==='string' && /^[a-zA-Z0-9._:/-]{1,150}$/.test(value)

export async function apiModels(base:string,key:string,signal:AbortSignal):Promise<ModelOption[]> {
  const res=await fetch(endpoint(base)+'/models',{signal,redirect:'error',headers:{Authorization:'Bearer '+key}})
  const list=decode(await readBody(res)).data
  if(!Array.isArray(list))throw Error('E_MODELS')
  const models=list.filter(m=>validModel(m?.id)).slice(0,1000).map(m=>optionsForModel(m,m.id,m.id))
  if(!models.length)throw Error('E_MODELS')
  return models
}

export const official = 'https://api.openai.com/v1'

export function endpoint(input:string) {
  let url:URL
  try { url = new URL(input) } catch { throw Error('E_ENDPOINT') }
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol!=='https:' && !(local && url.protocol==='http:'))) throw Error('E_ENDPOINT')
  return url.href.replace(/\/+$/,'')
}

export async function readBody(response:Response, limit=1024*1024) {
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status===429) throw Error('E_QUOTA')
    if ([401,403].includes(response.status)) throw Error('E_AUTH')
    throw Error('E_PROVIDER')
  }
  if (!response.body) throw Error('E_RESPONSE')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0, text = ''
  while (true) {
    const {done,value} = await reader.read()
    if (done) break
    size += value.byteLength
    if (size>limit) {
      await reader.cancel()
      throw Error('E_RESPONSE')
    }
    text += decoder.decode(value,{stream:true})
  }
  return text + decoder.decode()
}

export function decode(text:string) {
  try { return JSON.parse(text) } catch { throw Error('E_RESPONSE') }
}

// Ignore incremental text. Only a complete final response can become a draft.
export function finalText(body:string, stream:boolean):string {
  let result
  if (stream) {
    for (const frame of body.split(/\r?\n\r?\n/)) {
      const data = frame.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5).trimStart()).join('\n')
      if (!data || data.trim()==='[DONE]') continue
      const event = decode(data)
      if (['error','response.failed','response.incomplete'].includes(event?.type)) {
        const code = event.code ?? event.response?.error?.code
        throw Error(/quota|limit/.test(code) ? 'E_QUOTA' : 'E_RESPONSE')
      }
      if (event?.type==='response.completed') {
        if (result) throw Error('E_RESPONSE')
        result=event.response
      }
    }
  } else result=decode(body)
  if (result?.status!=='completed' || !Array.isArray(result.output)) throw Error('E_RESPONSE')
  const parts:string[] = []
  for (const item of result.output) {
    if (item?.type==='reasoning') continue
    if (item?.type!=='message' || item.role!=='assistant' || !Array.isArray(item.content)) throw Error('E_RESPONSE')
    for (const part of item.content) {
      if (part?.type!=='output_text' || typeof part.text!=='string') throw Error('E_RESPONSE')
      parts.push(part.text)
    }
  }
  if (!parts.length) throw Error('E_RESPONSE')
  return parts.join('')
}

export interface Prompt { instructions:string, input:string }
export async function responses(base:string,key:string,model:string,prompt:Prompt,stream:boolean,signal:AbortSignal,effort?:Effort) {
  const response = await fetch(endpoint(base)+'/responses',{
    method:'POST', signal,redirect:'error',
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({model,store:false,stream,...(effort?{reasoning:{effort}}:{}),instructions:prompt.instructions,
      input:[{role:'user',content:[{type:'input_text',text:prompt.input}]}]})
  })
  if(effort && response.status===400){
    await response.body?.cancel()
    throw Error('E_EFFORT')
  }
  return finalText(await readBody(response),stream)
}
