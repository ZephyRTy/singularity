export * from './simulation'
import type {Explanation,Step,StepLog,Mind,Observation} from './simulation'

export const runtimeChannel = 'runtime:describe'

export interface RuntimeInfo {
  version: string
  platform: 'darwin' | 'win32' | 'other'
  packaged: boolean
  mode: 'local-first'
}

export interface DesktopAPI {
  agent: AgentAPI
  worlds: WorldAPI
  describe(): Promise<RuntimeInfo>
}

export type Branch = 'canon' | 'trial' | `trial-${string}`
export type RelationField = {key:string,label:string} & (
  | {type:'integer',minimum?:number,maximum?:number}
  | {type:'boolean'|'string'}
)
export type RelationSchema = {attributes:RelationField[],parallel:boolean}
export type Definition =
  | {kind:'entity',key:string,label:string}
  | {kind:'relation',key:string,label:string,subject:string,target:string,many:boolean,relation?:RelationSchema}
  | {kind:'integer'|'boolean'|'string',key:string,label:string,subject:string}
export type Calendar = {name:string,unit:string,anchor:number,span:number,zero:boolean}
export type When =
  | {kind:'unknown'}
  | {kind:'exact',tick:number}
  | {kind:'window',from:number,to:number}
  | {kind:'before'|'after'|'offset',ref:string,delta:number}
export type Chronicle = {kind:'note',title:string,text:string,when:When,end:number|null}
export type TimeAction =
  | Chronicle
  | {kind:'calendar',calendar:Calendar}
  | {kind:'advance',tick:number}
  | {kind:'fork',tick:number,name:string,source:string}
  | {kind:'date',tick:number,edit:BaseAction,until?:{ref:string,index:number}}
  | {kind:'move',ref:string,when:When}
  | {kind:'define',definitions:Definition[]}
export type EntryInfo = {id:string,title:string,text:string,tick:number|null,end:number|null,when:When,
  subjects:string[],category:'note'|'edit'|'event'}
export type Timeline = {clock:number,calendar:Calendar,entries:EntryInfo[],definitions:Definition[]}
export interface At extends Cursor {at:number,perspective?:string}
export interface Slice extends Projection {
  relationHistory?:RelationVersion[]
  tick:number,clock:number,events:WorldEvent[]
}
export type Scalar = string | number | boolean
export interface Seed {
  origin?:{unit:string,year:number}
  name: string
  template: string
  fields?: Record<string, string | number>
}
export type AuthorCommand =
  | { op:'create', ref:string, type:string, name:string }
  | ({ op:'assert', subject:string, predicate:string, holder:string|null } &
      ({ value:Scalar } | { target:string,attributes?:Record<string,Scalar> }))

export interface AuthorEdit {
  command: AuthorCommand
  basis: 'stated' | 'inferred'
  evidence: { messageId:string, quote:string }[]
}
export interface AuthorDraft {
  definitions?:Definition[]
  kind:'draft'
  edits:AuthorEdit[]
  assumptions:string[]
}
export interface AuthorAction {
  kind:'author'
  text:string
  draft:AuthorDraft
}
// Stable across preview, approval and replay. Temporary refs never become IDs.
export const draftEntityId = (revision:string,index:number) => 'n'+index+'-'+revision
export const draftRelationId = (revision:string,index:number) => 'r'+index+'-'+revision
export type Approval = string | { id:string, confirmed:number[] }
export type Edge = {from:string, key:string, to:string}
// id survives attribute changes. versionId denotes one [validFrom, validTo) record.
export type RelationVersion = Edge & {
  id:string, versionId:string, sourceRev:string|null, validFrom:number, validTo:number|null,
  attributes:Record<string,Scalar>
}
export type RepairPair = {from:string,to:string}
export type RepairAction = RepairPair & {kind:'repair',winners:string[]}
export type RepairReport = {
  sides:{id:string,facts:string[],references:{rev:string,tick:number,title:string}[]}[]
  conflicts:{id:string,label:string}[][]
  blocked:string[]
  moves:string[]
}
export type Action = BaseAction | TimeAction
export type BaseAction =
  | RepairAction
  | Step
  | {kind:'reweight',changes:{id:string,power:number}[]}
  | { kind:'manuscript', text:string }
  | { kind:'remove', entity:string }
  | { kind:'relationEdit', id:string, edge:Edge, attributes:Record<string,Scalar>|null }
  | { kind:'relation', edge:Edge, replacement:Edge|null }
  | AuthorAction
  | { kind: 'act', action: string, args: Record<string, string | number>, option?: number }
  | { kind: 'revise', names: Record<string, string>, beliefs: Record<string, number> }
  | { kind: 'add', name: string }
  | { kind: 'link', from: string, to: string }

export interface Projection {
  explanations?:Record<string,Record<string,Explanation>>
  mind?:Mind
  observations?:Observation[]
  relations?: RelationVersion[]
  nodes: { id:string, type:string, name:string, values:Record<string, Scalar | null> }[]
  links: Edge[]
  beliefs: { id:string, subject:string, holder:string, key:string, value:Scalar }[]
}
export interface WorldEvent {
  step?:StepLog
  id:string
  tick:number
  type:string
  args:Record<string, string | number>
  writes?:{subject:string,predicate:string,before:Scalar|null,value:Scalar}[]
  cause:string | null
  rule:string | null
}

export interface Cursor {
  world: string
  branch: Branch
  rev: string
}
export interface Change extends Cursor {
  action: Action
}
export interface Revision {
  rev: string
  parent: string | null
  tick: number
  branch: Branch
  action: Action | { kind: 'create' }
}
export interface WorldView extends Cursor, Projection {
  relationHistory?:RelationVersion[]
  timeline?: Timeline
  name: string
  template: string
  tick: number
  history: Revision[]
  heads: { canon: string, trial?: string } & Partial<Record<Branch,string>>
  events: WorldEvent[]
}
export interface Proposal {
  impact?:string[]
  before?:Projection
  id: string
  next: Projection
  events: WorldEvent[]
  tick: number
}
export interface WorldAPI {
  inspectRepair(input:Cursor & RepairPair):Promise<RepairReport>
  readAt(input:At):Promise<Slice>
  timeline(input:Cursor & {from:number,to:number,entity?:string,offset?:number}):Promise<EntryInfo[]>
  list(): Promise<{ id: string, name: string, template: string }[]>
  create(seed: Seed): Promise<WorldView>
  read(cursor: { world: string, branch: Branch, rev?: string }): Promise<WorldView>
  recover(world:string):Promise<Change|null>
  preview(change: Change): Promise<Proposal>
  accept(id: Approval): Promise<WorldView>
  reject(id: string): Promise<void>
  exportArchive(world: string): Promise<boolean>
  importArchive(): Promise<WorldView | null>
}

export const efforts=['none','minimal','low','medium','high','xhigh','max'] as const
export type Effort=typeof efforts[number]
export type ModelOption={id:string,name:string,efforts?:Effort[]}
export type ConnectionLog={started:number,elapsed:number,operation:string,provider:string,result:string,version:string}
export type HistoryScope={world:string,branch:Branch}
export type HistoryQuery=HistoryScope & {before?:number,errorsOnly:boolean}
export interface HistoryItem extends HistoryScope {
  seq:number, requestId:string, rev:string, tick:number, thread:string, started:number, elapsed:number|null,
  provider:string, model:string, effort:string, intent:string, directory:number, context:number,
  text:string, answer:string, stage:string, error:string|null, version:string
}
export type HistoryDetail=HistoryItem & {raw:string|null,truncated:number}
export type Connect =
  | {kind:'restore'}
  | {kind:'api', base:string, key:string, model:string, remember:boolean}
  | {kind:'chatgpt', newAccount?:true,autoRestore?:boolean}
  | {kind:'agy', personalPlanConfirmed:boolean,remember?:boolean,transport?:'acp'|'headless'}

export type Connection =
  | {kind:'offline', warning?:string}
  | {kind:'api', id:string, base:string, model:string, remembered:boolean}
  | {kind:'chatgpt', id:string, account:string, autoRestore:boolean, models:ModelOption[]}
  | {kind:'agy', id:string, path:string, version:string,remembered:boolean,transport:'acp'|'headless'}

export type ComposeIntent = 'auto' | 'create' | 'extract'
export type SourceRef = {id:string,version:number}
export type CreationPoint=Cursor & {at:number}
export type Material={id:string,kind:'draft'|'source'|'published',rev:string,at:number,title:string,version:number,updated:number}
export type MaterialQuery=CreationPoint & {id:string}
export type ContextRef={kind:'entity',id:string}|{kind:'passage',id:string,version:number,paragraph:number}
export type SourceQuery = Cursor & {at:number,sourceRef:SourceRef}
export type CreationIdea={kind:'note'|'rule',quote:string,origin:'作者原文'|'模型手稿'|'已存手稿'|'提案原文'}
export type IdeaHint={kind:'note'|'rule',quote:string,messageId:'source'|'manuscript'}
export type SourceOptions = {
  groups:{label:string,items:{index:number,label:string,category?:string}[]}[]
  selected:number[]
  paragraphs:string[]
  origin:'模型创作'|'混合来源'
}
export type BoundDraft = AuthorAction & {draftId?:string}
export type IdentityChoices = Record<string,string>
export type ReviewKey = {draftId:string,version:number}
export type DisplayKey = ReviewKey & {proposalId:string,target:Branch}
export type ReviewUpdate = ReviewKey & (
  | {op:'resume'|'discard'|'park'|'resetIdentity'}
  | {op:'checkout',snapshot:number}
  | {op:'target',target:Branch}
  | {op:'select',items:string[]}
  | {op:'identify',key:string,choice:string}
)
export type ReviewApproval = DisplayKey & {confirmed:string[],via:'button'|'text',text:string}
export type ReviewCard = ReviewKey & {
  versions:number[]
  ideas:CreationIdea[]
  thread:string,target:Branch,at:number,phrase:string,prose:string
  hasIdentityChoices:boolean
  items:{id:string,group:string,label:string,selected:boolean}[]
  questions:{key:string,label:string,options:{id:string,label:string}[]}[]
  changes:string[],required:{id:string,label:string}[],issue?:string
  action?:AuthorAction,proposal?:Proposal
}
export interface ComposeRequest extends Cursor {
  reference?:ContextRef
  reviewTarget?:Branch
  amend?:ReviewKey
  sourceRef?:SourceRef
  effort?:Effort
  at?:number
  intent:ComposeIntent
  connection:string
  thread:string
  model:string
  text:string
  includeEntities:boolean
}
export type FormSuggestion = {kind:'form',key:string,label:string,args:Record<string,string|number>}
export type ComposeResult = {kind:'chronicle',title:string,text:string,tick:number|null} | BoundDraft | FormSuggestion | {kind:'clarify',question:string,candidates:string[]} |
  {kind:'answer',text:string,recordIds:[],sourceRef?:SourceRef,warning?:string}
export interface AgentAPI {
  runSimulation(request:import('./simulation').RunRequest): Promise<import('./simulation').RunResult>
  materials(point:CreationPoint):Promise<Material[]>
  readMaterial(input:MaterialQuery):Promise<{text:string,sourceRef?:SourceRef}>
  removeMaterial(input:MaterialQuery):Promise<void>
  reopenReview(input:MaterialQuery):Promise<ReviewCard>
  compareReview(input:ReviewKey & {snapshot:number}):Promise<{prose:string,changes:string[]}>
  currentReview(point:Cursor & {at:number}):Promise<ReviewCard|null>
  updateReview(update:ReviewUpdate):Promise<ReviewCard|null>
  displayed(key:DisplayKey):Promise<void>
  approveReview(input:ReviewApproval):Promise<WorldView>
  inspectSource(query:SourceQuery):Promise<SourceOptions>
  excerptSource(query:SourceQuery & {paragraphs:number[],instruction:string}):Promise<SourceRef>
  editSource(query:SourceQuery & {text:string}):Promise<SourceRef>
  selectSource(query:SourceQuery & {selected:number[]}):Promise<BoundDraft>
  previewDraft(input:{draftId:string,change:Change,choices:IdentityChoices}):Promise<{proposal:Proposal,action:Action}>
  connectionLogs():Promise<ConnectionLog[]>
  clearConnectionLogs():Promise<void>
  models(connection:string):Promise<ModelOption[]>
  history(query:HistoryQuery):Promise<HistoryItem[]>
  detail(query:HistoryScope & {requestId:string}):Promise<HistoryDetail>
  clearHistory(scope:HistoryScope):Promise<void>
  startup():Promise<Connection>
  autoRestore(enabled:boolean):Promise<Connection>
  status(): Promise<Connection>
  connect(options:Connect): Promise<Connection>
  disconnect(): Promise<Connection>
  compose(request:ComposeRequest): Promise<ComposeResult & {review?:ReviewCard,ideas?:CreationIdea[]}>
  cancel(): Promise<void>
  usage(): Promise<void>
}
