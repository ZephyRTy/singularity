import Ajv from 'ajv'
import schema from '../../../docs/agent/response.schema.json'
import type { AuthorDraft } from '../../contracts/src'
import { inputs, templateFor } from '../../templates/src'
import type { Action, Seed, Branch, Change } from '../../contracts/src'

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
  check(value === 'canon' || value === 'trial')
  return value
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
  const v = fields(obj, obj.fields === undefined ? ['template','name'] : ['template','name','fields'])
  const template = templateFor(v.template)
  const defaults = inputs(template)
  const custom = v.fields === undefined ? {} : dictionary(v.fields)
  check(Object.keys(custom).every(k => defaults.some(f => f.key === k)))
  const values = defaults.map(f => {
    const val = Object.hasOwn(custom,f.key) ? custom[f.key] : f.value
    return [f.key, typeof f.value === 'number' ? integer(val) : label(val)]
  })
  return { template:template.key, name:label(v.name), fields:Object.fromEntries(values) }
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

const validDraft = new Ajv({strictTypes:false,ownProperties:true}).compile<AuthorDraft>({
  ...schema, $ref:'#/definitions/draft'
})

function edge(input:unknown) {
  const e = fields(input,['from','key','to'])
  return {from:label(e.from),key:label(e.key),to:label(e.to)}
}

function action(input: unknown): Action {
  const v = dictionary(input)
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
      check(validDraft(v.draft),'E_DRAFT')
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
