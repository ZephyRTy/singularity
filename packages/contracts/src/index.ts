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
export type Definition =
  | {kind:'entity',key:string,label:string}
  | {kind:'relation',key:string,label:string,subject:string,target:string,many:boolean}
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
export interface Slice extends Projection {tick:number,clock:number,events:WorldEvent[]}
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
      ({ value:Scalar } | { target:string }))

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
export type Approval = string | { id:string, confirmed:number[] }
export type Edge = {from:string, key:string, to:string}
export type Action = BaseAction | TimeAction
export type BaseAction =
  | { kind:'manuscript', text:string }
  | { kind:'remove', entity:string }
  | { kind:'relation', edge:Edge, replacement:Edge|null }
  | AuthorAction
  | { kind: 'act', action: string, args: Record<string, string | number>, option?: number }
  | { kind: 'revise', names: Record<string, string>, beliefs: Record<string, number> }
  | { kind: 'add', name: string }
  | { kind: 'link', from: string, to: string }

export interface Projection {
  nodes: { id:string, type:string, name:string, values:Record<string, Scalar | null> }[]
  links: Edge[]
  beliefs: { id:string, subject:string, holder:string, key:string, value:Scalar }[]
}
export interface WorldEvent {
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

export type Connect =
  | {kind:'restore'}
  | {kind:'api', base:string, key:string, model:string, remember:boolean}
  | {kind:'chatgpt', newAccount?:true}
  | {kind:'agy', personalPlanConfirmed:boolean,transport?:'acp'|'headless'}

export type Connection =
  | {kind:'offline', warning?:string}
  | {kind:'api', id:string, base:string, model:string, remembered:boolean}
  | {kind:'chatgpt', id:string, account:string, models:{id:string,name:string}[]}
  | {kind:'agy', id:string, path:string, version:string,transport:'acp'|'headless'}

export type ComposeIntent = 'auto' | 'create' | 'extract'
export interface ComposeRequest extends Cursor {
  at?:number
  intent:ComposeIntent
  connection:string
  thread:string
  model:string
  text:string
  includeEntities:boolean
}
export type FormSuggestion = {kind:'form',key:string,label:string,args:Record<string,string|number>}
export type ComposeResult = {kind:'chronicle',title:string,text:string,tick:number|null} | AuthorAction | FormSuggestion | {kind:'clarify',question:string,candidates:string[]} |
  {kind:'answer',text:string,recordIds:[]}
export interface AgentAPI {
  status(): Promise<Connection>
  connect(options:Connect): Promise<Connection>
  disconnect(): Promise<Connection>
  compose(request:ComposeRequest): Promise<ComposeResult>
  cancel(): Promise<void>
  usage(): Promise<void>
}
