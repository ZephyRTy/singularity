import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import schema from '../../../docs/reference/schema.sql?raw'
import asOf from '../../../docs/reference/as-of.sql?raw'

export interface Row {
  record_id: string
  type_key: string
  kind: 'fact' | 'event' | 'entity' | 'tombstone'
  valid_from: number
  valid_to?: number | null
  subject_id?: string | null
  holder_id?: string | null
  target_id?: string | null
  event_id?: string | null
  payload?: string | null
}

export class Store {
  readonly db: DatabaseSync
  constructor(private readonly file: string) {
    this.db = new DatabaseSync(file)
    try {
      this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;')
      this.transaction(() => {
        const version = this.db.prepare('PRAGMA user_version').get()?.user_version
        if (version === 0) {
          this.db.exec(schema)
          this.db.exec(`CREATE TABLE lineage (
            world_id TEXT PRIMARY KEY REFERENCES world(id), source_id TEXT NOT NULL
          ) STRICT;
          PRAGMA user_version=1;`)
        } else if (version !== 1 && version !== 2 && version !== 3) throw Error('E_DATABASE_VERSION')
      })
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  get version(){return Number(this.db.prepare('PRAGMA user_version').get()?.user_version)}

  // VACUUM must run outside the transaction that enables new commands.
  prepareUpgrade(target:2|3=2) {
    if (this.file === ':memory:' || this.version>=target) return
    if (!this.db.prepare('SELECT 1 FROM world LIMIT 1').get()) return
    this.db.prepare('VACUUM INTO ?').run(this.file + '.v'+this.version+'-' + randomUUID() + '.bak')
  }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  records(world:string,rev:string) {
    return this.db.prepare(`WITH RECURSIVE ancestors(id,depth) AS (
      SELECT ?,0 UNION ALL SELECT parent_rev,depth+1 FROM revision JOIN ancestors
      ON revision.id=ancestors.id WHERE world_id=? AND parent_rev IS NOT NULL
    ), ranked AS (
      SELECT v.*,row_number() OVER(PARTITION BY record_id ORDER BY depth) priority
      FROM record_version v JOIN ancestors ON v.rev=ancestors.id WHERE v.world_id=?
    ) SELECT record_id,kind,type_key,valid_from,valid_to,subject_id,target_id,holder_id,event_id,payload
      FROM ranked WHERE priority=1 AND kind!='tombstone' ORDER BY record_id`).all(rev,world,world) as unknown as Row[]
  }

  active(world: string, rev: string, tick: number) {
    return this.db.prepare(asOf).all({ $world: world, $rev: rev, $tick: tick }) as unknown as Row[]
  }

  append(world: string, rev: string, changes: Row[]) {
    const insert = this.db.prepare('INSERT INTO record_version VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    for (const r of changes) {
      insert.run(world, rev, r.record_id, r.kind, r.type_key, r.valid_from, r.valid_to ?? null,
        r.subject_id ?? null, r.target_id ?? null, r.holder_id ?? null, r.event_id ?? null, r.payload ?? null)
    }
  }

  close() { this.db.close() }
}
