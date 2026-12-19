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

export type Branch = 'canon' | 'trial'
export type Scalar = string | number | boolean
export interface Seed {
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
export type Action =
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
  name: string
  template: string
  tick: number
  history: Revision[]
  heads: { canon: string, trial?: string }
  events: WorldEvent[]
}
export interface Proposal {
  id: string
  next: Projection
  events: WorldEvent[]
  tick: number
}
export interface WorldAPI {
  list(): Promise<{ id: string, name: string, template: string }[]>
  create(seed: Seed): Promise<WorldView>
  read(cursor: { world: string, branch: Branch, rev?: string }): Promise<WorldView>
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
  | {kind:'agy', personalPlanConfirmed:boolean}

export type Connection =
  | {kind:'offline', warning?:string}
  | {kind:'api', id:string, base:string, model:string, remembered:boolean}
  | {kind:'chatgpt', id:string, account:string, models:{id:string,name:string}[]}
  | {kind:'agy', id:string, path:string, version:string}

export type ComposeIntent = 'auto' | 'create' | 'extract'
export interface ComposeRequest extends Cursor {
  intent:ComposeIntent
  connection:string
  model:string
  text:string
  includeEntities:boolean
}
export type FormSuggestion = {kind:'form',key:string,label:string,args:Record<string,string|number>}
export type ComposeResult = AuthorAction | FormSuggestion | {kind:'clarify',question:string,candidates:string[]} |
  {kind:'answer',text:string,recordIds:[]}
export interface AgentAPI {
  status(): Promise<Connection>
  connect(options:Connect): Promise<Connection>
  disconnect(): Promise<Connection>
  compose(request:ComposeRequest): Promise<ComposeResult>
  cancel(): Promise<void>
  usage(): Promise<void>
}
