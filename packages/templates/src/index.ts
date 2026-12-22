import market from '../../../docs/reference/time-market.json'
import memory from '../../../docs/wdl/last-memory.json'
import sword from '../../../docs/wdl/divine-sword.json'
import sea from '../../../docs/reference/resonance.json'

import type { RelationSchema, Scalar, WorldView } from '../../contracts/src'
export interface Model {
  wdlVersion: string
  calculus?:import('../../contracts/src').Calculus
  simulation?:import('../../contracts/src').Policy
  relationTypes?:Record<string,RelationSchema>
  entityTypes: Record<string, { label: string }>
  predicates: Record<string, {
    label: string, subject: string[], target?: string[], derive?: unknown, cardinality: string
    value?: { type: string, unit?: string, minimum?: number, maximum?:number }
  }>
  eventTypes: Record<string, {
    label: string, roles: Record<string, string[]>
    fields: Record<string, { type: string, minimum?: number, unit?: string }>
  }>
  actions: Record<string, { label: string, operator: string, access?: string, emit: string }>
  rules?: Record<string, { label: string, subject: string, condition: unknown, effect: { property?:string, grant?:string, [key:string]:unknown } }>
}
interface Actor {
  id: string
  name: string
  type: string
  values: Record<string, Scalar>
}
export interface Template {
  key: string
  version: string
  name: string
  defaultTickUnit: string
  summary: string
  model: Model
  actors: Actor[]
  links: [string, string, string][]
  linkValues?: Record<string,Scalar>[]
  beliefs?: { id: string, holder: string, subject: string, key: string, value: number }[]
  // Only the host resolves these author-selected options to WDL context.
  choices?: Record<string, { label: string, options: { label: string, context: Record<string, Scalar> }[] }>
  amounts?: Record<string, number>
  authoring?: { type: string, edge: string }
}

const { when, then, ...witness } = memory.model.rules.lastWitness
const god = { alive: true, divine: false, regeneration: false, mourned: false }

export const templates: Template[] = [
  {
    ...market, model: { ...market.model, wdlVersion: '0.2' },
    summary: '以寿命支付会费。支付按客观余额结算，行会的信念独立保留。',
    actors: [
      { id:'lin', type:'person', name:'林', values:{timeCredit:40} },
      { id:'guild', type:'guild', name:'钟表行会', values:{timeCredit:10} }
    ],
    links: [['lin','memberOf','guild']],
    beliefs: [{ id:'rumor', holder:'guild', subject:'lin', key:'timeCredit', value:100 }],
    amounts: { payTime:12 }
  },
  {
    ...memory,
    model: { ...memory.model, wdlVersion:'0.2', rules:{
      lastWitness:{ ...witness, subject:'deity', condition:when, effect:then }
    }},
    summary: '每位活着的记忆者贡献一点神力。最后一位记忆者离世时，其所记得的神明可能消散。',
    actors: [
      { id:'lin', type:'person', name:'林', values:{alive:true} },
      { id:'yu', type:'person', name:'余', values:{alive:true} },
      { id:'river', type:'deity', name:'河神', values:{present:true} },
      { id:'moon', type:'deity', name:'月神', values:{present:true} },
      { id:'sun', type:'deity', name:'日神', values:{present:true} }
    ],
    links: [['lin','remembers','river'],['lin','remembers','moon'],['yu','remembers','moon']]
  },
  {
    ...sword,
    summary: '只有弑神之剑能打破永生。神明陨落时失去自愈，神性永存，并触发天地同悲。',
    actors: ['月神','日神'].map((name,i) => ({id:i ? 'sun':'moon', name, type:'deity', values:god})),
    links: [],
    choices: { death: { label:'武器（由作者指定）', options:[
      { label:'普通铁剑', context:{weapon:'ironSword'} },
      { label:'弑神之剑', context:{weapon:'godSlayerSword'} },
      { label:'武器未知', context:{} },
      { label:'明确未携带武器', context:{weapon:'none'} }
    ] } }
  },
  {
    ...sea, model: { ...sea.model, wdlVersion:'0.2' },
    summary: '两道意识之间可以传递共鸣。共鸣总量守恒，感应关系保留原有方向。',
    actors: [
      {id:'a', type:'mind', name:'潮声', values:{resonance:8}},
      {id:'b', type:'mind', name:'远音', values:{resonance:2}}
    ],
    links: [['a','attunesTo','b']], amounts:{resonate:3}
  },
  {
    key:'empty-world', version:'1.0.0', name:'空白世界', defaultTickUnit:'日',
    summary:'从空白画布开始，手动建立实体与有向关联。此模板没有预设行动或规则。',
    model:{
      wdlVersion:'0.2', entityTypes:{entity:{label:'实体'}},
      predicates:{relatedTo:{label:'关联', subject:['entity'], target:['entity'], cardinality:'many'}},
      eventTypes:{}, actions:{}
    },
    actors:[], links:[], authoring:{type:'entity', edge:'relatedTo'}
  }
]

import {advanced} from './advanced'
export const worldTemplates=[...templates,...advanced]
export function templateFor(key: unknown): Template {
  const template = worldTemplates.find(t => t.key === key)
  if (!template) throw Error('E_TEMPLATE')
  return template
}

export function inputs(t: Template) {
  if(t.model.simulation)return []
  return [
    ...t.actors.map(a => ({key:a.id, label:t.model.entityTypes[a.type]!.label + '名称 · ' + a.name, value:a.name})),
    ...t.actors.flatMap(a => Object.entries(a.values).flatMap(([key,value]) =>
      typeof value === 'number' ? [{key:a.id+'.'+key, label:a.name+' · '+t.model.predicates[key]!.label+'（'+t.model.predicates[key]!.value?.unit+'）', value}] : [])),
    ...(t.beliefs ?? []).map(b => ({key:b.id, label:t.actors.find(a=>a.id===b.holder)!.name+'的信念 · '+t.model.predicates[b.key]!.label, value:b.value}))
  ]
}

export function intents(t: Template) {
  return Object.entries(t.model.actions).filter(([, spec]) => spec.access !== 'rule')
}

// The list sent to the model depends on the template only, never on private world data.
export function suggestedForms(t:Template) {
  return [
    ...intents(t).map(([key,spec])=>{
      const {roles,fields}=t.model.eventTypes[spec.emit]!
      return {key,label:spec.label,roles,fields}
    }),
    {key:'revise',label:'修订档案'},
    {key:'relation',label:'修订关系'},
    {key:'remove',label:'删除实体'}
  ]
}

export function localForms(view:WorldView) {
  const t=viewTemplate(view)
  const list:{key:string,label:string}[]=[]
  for (const form of suggestedForms(t)) {
    if (!view.nodes.length || (form.key==='relation' && !view.links.length)) continue
    if ('roles' in form) {
      const candidates=(role:string)=>view.nodes.filter(n=>form.roles[role]!.includes(n.type))
      if (!Object.keys(form.roles).every(role=>candidates(role).length)) continue
      if (form.roles.from && form.roles.to && !candidates('from').some(a=>candidates('to').some(b=>a.id!==b.id))) continue
    }
    list.push({key:form.key,label:form.label})
  }
  if (t.authoring) {
    list.push({key:'add',label:'新增实体'})
    if (view.nodes.length>1) list.push({key:'link',label:'建立关联'})
  }
  list.push({key:'author',label:'批量建档'})
  if(view.timeline)list.push({key:'note',label:'记录纪事'},{key:'advance',label:'推进时间'},
    {key:'move',label:'调整时间'},{key:'calendar',label:'设置纪年'},{key:'define',label:'扩展世界模型'},{key:'fork',label:'从此处试演'})
  return list
}

// Derived and continuously supplied attributes are never base facts.
export function managed(t:Template, key:string) {
  return t.model.calculus?.derived[key]!==undefined || !!t.model.predicates[key]?.derive || Object.values(t.model.rules ?? {})
    .some(r=>r.effect.property===key || r.effect.grant===key)
}

import type { Calendar, Definition } from '../../contracts/src'

export function extend(t:Template,definitions:Definition[]) {
  if (!definitions.length) return t
  const model=structuredClone(t.model)
  for (const d of definitions) {
    if(d.kind==='relation' && d.relation)(model.relationTypes??={})[d.key]=d.relation
    if (d.kind==='entity') model.entityTypes[d.key]={label:d.label}
    else model.predicates[d.key]={label:d.label,subject:[d.subject],
      cardinality:d.kind==='relation' && d.many?'many':'one',
      ...(d.kind==='relation'?{target:[d.target]}:{value:{type:d.kind}})}
  }
  return {...t,model}
}

export function viewTemplate(view:WorldView) {
  return extend(templateFor(view.template),view.timeline?.definitions ?? [])
}

// Convert a label to the whole unit. A year alone cannot locate a day.
export function calendarWindow(c:Calendar,label:number) {
  const ordinal=(n:number)=>c.zero || n<0?n:n-1
  const from=(ordinal(label)-ordinal(c.anchor))*c.span
  const to=from+c.span
  if(!Number.isSafeInteger(label) || (!c.zero && label===0) ||
    !Number.isSafeInteger(from) || !Number.isSafeInteger(to)) throw Error('E_TIME_RANGE')
  return {kind:'window' as const,from,to}
}

export function formatTick(c:Calendar,tick:number) {
  const n=Math.floor(tick/c.span)+(c.zero || c.anchor<0?c.anchor:c.anchor-1)
  const value=c.zero || n<0?n:n+1
  const offset=tick-Math.floor(tick/c.span)*c.span
  return (c.name?c.name+' ':'第 ')+value+' '+c.unit+(offset?' +'+offset:'')
}

// Shared by the draft editor, local extraction and the conversation review.
export function attributeLabel(model:Model,key:string,values?:Record<string,Scalar>){
  return Object.entries(values??{}).map(([field,value])=>{
    const label=model.relationTypes?.[key]?.attributes.find(f=>f.key===field)?.label??field
    return ' · '+label+' '+(value===true?'是':value===false?'否':value)
  }).join('')
}
