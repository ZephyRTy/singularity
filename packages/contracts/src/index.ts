export const runtimeChannel = 'runtime:describe'

export interface RuntimeInfo {
  version: string
  platform: 'darwin' | 'win32' | 'other'
  packaged: boolean
  mode: 'offline-preview'
}

export interface DesktopAPI {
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
export type Action =
  | { kind: 'act', action: string, args: Record<string, string | number>, option?: number }
  | { kind: 'revise', names: Record<string, string>, beliefs: Record<string, number> }
  | { kind: 'add', name: string }
  | { kind: 'link', from: string, to: string }

export interface Projection {
  nodes: { id:string, type:string, name:string, values:Record<string, Scalar | null> }[]
  links: { from:string, to:string, key:string }[]
  beliefs: { id:string, subject:string, holder:string, key:string, value:number }[]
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
  accept(id: string): Promise<WorldView>
  reject(id: string): Promise<void>
  exportArchive(world: string): Promise<boolean>
  importArchive(): Promise<WorldView | null>
}
