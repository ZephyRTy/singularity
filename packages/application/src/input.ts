import Ajv, {type ErrorObject} from 'ajv'
import schema from '../../../docs/agent/response.schema.json'
import type { AuthorDraft } from '../../contracts/src'
import { inputs, templateFor } from '../../templates/src'
import type { When, Definition, Action, Seed, Branch, Change } from '../../contracts/src'

export function check(condition: unknown, code = 'E_INPUT'): asserts condition {
  if (!condition) throw new Error(code)
}

export function fields(input: unknown, keys: string[]) {
  check(input && typeof input === 'object' && !Array.isArray(input))
  check(Object.keys(input).length === keys.length && keys.every(k => Object.hasOwn(input, k)))
  return input as Record<string, unknown>
}

export function id(value: unknown): string {
  check(typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value))
  return value
}

export function branch(value: unknown): Branch {
  if (value === 'canon' || value === 'trial') return value
  check(typeof value==='string' && value.startsWith('trial-'))
  return `trial-${id(value.slice(6))}`
}

function label(value: unknown) {
  check(typeof value === 'string' && value.trim().length && value.length <= 48 && !/[\x00-\x1f]/.test(value))
  return value.trim()
}

function integer(value: unknown) {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  return value
}

function dictionary(input: unknown) {
  check(input && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype)
  return input as Record<string, unknown>
}

export function seed(input: unknown): Seed {
  const obj = dictionary(input)
  const v = fields(obj,['template','name',...(obj.fields===undefined?[]:['fields']),...(obj.origin===undefined?[]:['origin'])])
  const template = templateFor(v.template)
  const defaults = inputs(template)
  const custom = v.fields === undefined ? {} : dictionary(v.fields)
  check(Object.keys(custom).every(k => defaults.some(f => f.key === k)))
  const values = defaults.map(f => {
    const val = Object.hasOwn(custom,f.key) ? custom[f.key] : f.value
    return [f.key, typeof f.value === 'number' ? integer(val) : label(val)]
  })
  const seed:Seed={ template:template.key, name:label(v.name), fields:Object.fromEntries(values) }
  if(v.origin!==undefined){
    const origin=fields(v.origin,['unit','year'])
    check(template.key==='empty-world' && ['年','日','步'].includes(String(origin.unit)))
    seed.origin={unit:label(origin.unit),year:tick(origin.year)}
  }
  return seed
}

// v0.0.2 stored the market profile directly, without a template key.
export function storedSeed(input: unknown): Seed {
  if ('template' in dictionary(input)) return seed(input)
  const v = fields(input, ['name','person','guild','belief','credit','treasury'])
  return seed({ template:'time-market', name:v.name, fields:{
    lin:v.person, guild:v.guild, rumor:v.belief, 'lin.timeCredit':v.credit, 'guild.timeCredit':v.treasury
  } })
}

export function storedAction(input: unknown): Action {
  const v = dictionary(input)
  if (v.kind === 'pay') {
    fields(v,['kind','amount'])
    return { kind:'act', action:'payTime', args:{from:'lin',to:'guild',amount:integer(v.amount)} }
  }
  if (v.kind === 'edit') {
    fields(v,['kind','person','guild','belief'])
    return { kind:'revise', names:{lin:label(v.person),guild:label(v.guild)}, beliefs:{rumor:integer(v.belief)} }
  }
  return action(input)
}

function record<T>(input: unknown, parse: (value:unknown) => T): Record<string,T> {
  return Object.fromEntries(Object.entries(dictionary(input)).map(([k,v]) => [k,parse(v)]))
}

type CandidateGroup = {
  group:string, definitions?:Definition[], edits:AuthorDraft['edits'],
  assumptions?:{text:string,editIndexes:number[]}[]
}
export const validCreation = new Ajv({strictTypes:false,ownProperties:true}).compile<{
  kind:'creation',text:string,groups:CandidateGroup[]
}>({...schema,$ref:'#/definitions/creation'})

export const validHints = new Ajv({strictTypes:false,ownProperties:true}).compile<import('../../contracts/src').IdeaHint[]>({
  ...schema,$ref:'#/definitions/ideaHints'
})
export type Amendment = {kind:'amend',text:string,changes:(
  | {op:'drop',item:string}
  | {op:'replace',item:string,edit:AuthorDraft['edits'][number]}
  | {op:'add',group:CandidateGroup}
)[]}
export const validAmend = new Ajv({strictTypes:false,ownProperties:true}).compile<Amendment>({
  ...schema,$ref:'#/definitions/amend'
})

const validDraft = new Ajv({strictTypes:false,ownProperties:true}).compile<AuthorDraft>({
  ...schema, $ref:'#/definitions/draft'
})

// Expose only a known section and a 1-based position. Ajv messages and
// additional property names can contain arbitrary model output.
export class DraftFormatError extends Error {
  readonly code:string
  constructor(issue?:ErrorObject) {
    super('E_DRAFT')
    const [,section,index,field]=(issue?.instancePath??'').split('/')
    const key=section || issue?.params.missingProperty
    const position=index && /^\d{1,2}$/.test(index)?':'+(Number(index)+1):''
    if(key==='definitions')this.code='E_DRAFT_DEFINITION'+position
    else if(key==='assumptions')this.code='E_DRAFT_ASSUMPTIONS'
    else if(key!=='edits')this.code='E_DRAFT'
    else if(!position)this.code=issue?.keyword==='maxItems'?'E_DRAFT_LIMIT':'E_DRAFT_EDITS'
    else {
      const part=field || issue?.params.missingProperty
      const area=part==='evidence'?'EVIDENCE':part==='command'?'COMMAND':part==='basis'?'BASIS':'EDIT'
      this.code='E_DRAFT_'+area+position
    }
  }
}

function edge(input:unknown) {
  const e = fields(input,['from','key','to'])
  return {from:label(e.from),key:label(e.key),to:label(e.to)}
}

export function tick(n:unknown) {
  check(typeof n==='number' && Number.isSafeInteger(n),'E_TIME_RANGE')
  return n
}

function when(input:unknown):When {
  const v=dictionary(input)
  const {kind}=v
  if(kind==='exact') {fields(v,['kind','tick']);return {kind,tick:tick(v.tick)}}
  if(kind==='unknown') {fields(v,['kind']);return {kind}}
  if(kind==='window') {
    fields(v,['kind','from','to'])
    const from=tick(v.from),to=tick(v.to)
    check(from<to,'E_TIME_RANGE')
    return {kind,from,to}
  }
  fields(v,['kind','ref','delta'])
  check(kind==='offset'||kind==='before'||kind==='after')
  check(kind==='offset'||v.delta===0)
  return {kind,ref:id(v.ref),delta:tick(v.delta)}
}
const validDefinitions=new Ajv({strictTypes:false,ownProperties:true}).compile<Definition[]>({
  ...schema,$ref:'#/definitions/definitionsList'
})
function definitions(input:unknown) {
  check(validDefinitions(input),'E_TYPE')
  for(const d of input){
    label(d.label)
    check(!['self','it','prototype'].includes(d.key) && !(d.key in Object.prototype),'E_TYPE')
  }
  return structuredClone(input)
}
function action(input: unknown, nested=false): Action {
  const v = dictionary(input)
  if (!nested) switch(v.kind){
    case 'repair': {
      fields(v,['kind','from','to','winners'])
      check(Array.isArray(v.winners) && v.winners.length<=256 && new Set(v.winners).size===v.winners.length)
      return {kind:'repair',from:label(v.from),to:label(v.to),winners:v.winners.map(label)}
    }
    case 'note': {
      fields(v,['kind','title','text','when','end'])
      check(typeof v.text==='string' && v.text.length<=8192)
      return {kind:v.kind,title:label(v.title),text:v.text,when:when(v.when),end:v.end===null?null:tick(v.end)}
    }
    case 'move':
      fields(v,['kind','ref','when'])
      return {kind:v.kind,ref:id(v.ref),when:when(v.when)}
    case 'advance':
      fields(v,['kind','tick'])
      return {kind:v.kind,tick:tick(v.tick)}
    case 'calendar': {
      fields(v,['kind','calendar'])
      const c=fields(v.calendar,['name','unit','anchor','span','zero'])
      check(typeof c.zero==='boolean' && (c.zero || c.anchor!==0) && integer(c.span)>0)
      return {kind:v.kind,calendar:{name:label(c.name),unit:label(c.unit),anchor:tick(c.anchor),span:integer(c.span),zero:c.zero}}
    }
    case 'fork':
      fields(v,['kind','name','tick','source'])
      return {kind:v.kind,name:label(v.name),tick:tick(v.tick),source:id(v.source)}
    case 'date': {
      fields(v,['kind','tick','edit',...(Object.hasOwn(v,'until')?['until']:[])])
      const edit=action(v.edit,true)
      check(edit.kind==='author'||edit.kind==='remove'||edit.kind==='relation'||edit.kind==='add'||edit.kind==='link'||edit.kind==='act')
      if(v.until!==undefined){
        const until=fields(v.until,['ref','index'])
        const index=integer(until.index)
        check((edit.kind==='add' && index===0) ||
          (edit.kind==='author' && edit.draft.edits[index]?.command.op==='create'),'E_REF')
        return {kind:v.kind,tick:tick(v.tick),edit,until:{ref:id(until.ref),index}}
      }
      return {kind:v.kind,tick:tick(v.tick),edit}
    }
    case 'define':
      fields(v,['kind','definitions'])
      return {kind:v.kind,definitions:definitions(v.definitions)}
  }
  switch (v.kind) {
    case 'manuscript':
      fields(v,['kind','text'])
      check(typeof v.text==='string' && v.text.trim() && v.text.length<=8192)
      return {kind:'manuscript',text:v.text}
    case 'remove':
      fields(v,['kind','entity'])
      return {kind:'remove',entity:label(v.entity)}
    case 'relation':
      fields(v,['kind','edge','replacement'])
      return {kind:'relation',edge:edge(v.edge),replacement:v.replacement===null ? null : edge(v.replacement)}
    case 'author': {
      fields(v,['kind','text','draft'])
      const text = v.text
      check(typeof text === 'string' && text.trim() && text.length <= 8192,'E_EVIDENCE')
      if(!validDraft(v.draft))throw new DraftFormatError(validDraft.errors?.[0])
      if (v.draft.definitions) definitions(v.draft.definitions)
      for (const edit of v.draft.edits) {
        if (edit.command.op === 'create') label(edit.command.name)
        for (const e of edit.evidence) {
          check(e.messageId === 'source' && e.quote.trim() && text.includes(e.quote),'E_EVIDENCE')
        }
      }
      return {kind:'author',text,draft:structuredClone(v.draft)}
    }
    case 'act': {
      fields(v, v.option === undefined ? ['kind','action','args'] : ['kind','action','args','option'])
      const args = record(v.args, a => typeof a === 'number' ? integer(a) : label(a))
      return {kind:'act',action:label(v.action),args,...(v.option === undefined ? {} : {option:integer(v.option)})}
    }
    case 'revise':
      fields(v,['kind','names','beliefs'])
      return {kind:'revise',names:record(v.names,label),beliefs:record(v.beliefs,integer)}
    case 'add':
      fields(v,['kind','name'])
      return {kind:'add',name:label(v.name)}
    case 'link':
      fields(v,['kind','from','to'])
      return {kind:'link',from:label(v.from),to:label(v.to)}
    default: throw Error('E_ACTION')
  }
}

export function change(input: unknown): Change {
  const v = fields(input,['world','branch','rev','action'])
  return {world:id(v.world),branch:branch(v.branch),rev:id(v.rev),action:action(v.action)}
}
