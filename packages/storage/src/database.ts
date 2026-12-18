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
  constructor(file: string) {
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
        } else if (version !== 1) throw Error('E_DATABASE_VERSION')
      })
    } catch (error) {
      this.db.close()
      throw error
    }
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
