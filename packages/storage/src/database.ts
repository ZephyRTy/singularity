import { randomUUID } from 'node:crypto'
import type {Scalar} from '../../contracts/src'
import { DatabaseSync } from 'node:sqlite'
import schema from '../../../docs/reference/schema.sql?raw'
import asOf from '../../../docs/reference/as-of.sql?raw'

export interface Row {
  last_changed_rev?:string
  origin_rev?:string
  relation?: {id:string,sourceRev:string,attributes:Record<string,Scalar>}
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
        } else if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5) throw Error('E_DATABASE_VERSION')
      })
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  get version(){return Number(this.db.prepare('PRAGMA user_version').get()?.user_version)}

  // VACUUM must run outside the transaction that enables new commands.
  prepareUpgrade(target:2|3|4|5=2) {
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

  // Called inside the first transaction that actually uses versioned relations.
  enableRelations(){
    if(this.version>=4)return
    this.db.exec(`CREATE TABLE relation_detail (
      world_id TEXT NOT NULL, rev TEXT NOT NULL, record_id TEXT NOT NULL,
      relation_id TEXT NOT NULL, source_rev TEXT NOT NULL, attributes TEXT NOT NULL CHECK(json_valid(attributes)),
      PRIMARY KEY(world_id,rev,record_id),
      FOREIGN KEY(world_id,rev,record_id) REFERENCES record_version(world_id,rev,record_id),
      FOREIGN KEY(world_id,source_rev) REFERENCES revision(world_id,id)
    ) STRICT;
    PRAGMA user_version=4;`)
  }

  private select(sql:string,params:Record<string,string|number>):Row[]{
    if(this.version<4)return this.db.prepare(sql).all(params) as unknown as Row[]
    // Select the winning revision first, even when a fork materializes its own prefix.
    const rows=this.db.prepare(`SELECT q.*,d.relation_id,d.source_rev,d.attributes
      FROM (${sql}) q LEFT JOIN relation_detail d ON d.world_id=$world AND d.rev=q.last_changed_rev
      AND d.record_id=q.record_id ORDER BY q.record_id`).all(params)
    return rows.map(({relation_id,source_rev,attributes,...row})=>{
      if(!relation_id)return row as unknown as Row
      return {...row,relation:{id:String(relation_id),sourceRev:String(source_rev),attributes:JSON.parse(String(attributes))}} as unknown as Row
    })
  }

  records(world:string,rev:string) {
    return this.select(`WITH RECURSIVE ancestors(id,depth) AS (
      SELECT $rev,0 UNION ALL SELECT parent_rev,depth+1 FROM revision JOIN ancestors
      ON revision.id=ancestors.id WHERE world_id=$world AND parent_rev IS NOT NULL
    ), ranked AS (
      SELECT v.*,row_number() OVER(PARTITION BY record_id ORDER BY depth) priority,
        first_value(v.rev) OVER(PARTITION BY record_id ORDER BY depth DESC) origin_rev
      FROM record_version v JOIN ancestors ON v.rev=ancestors.id WHERE v.world_id=$world
    ) SELECT record_id,kind,type_key,valid_from,valid_to,subject_id,target_id,holder_id,event_id,payload,origin_rev,rev AS last_changed_rev
      FROM ranked WHERE priority=1 AND kind!='tombstone' ORDER BY record_id`,{$world:world,$rev:rev})
  }

  active(world: string, rev: string, tick: number) {
    return this.select(asOf.trim().replace(/;$/,''),{ $world: world, $rev: rev, $tick: tick })
  }

  append(world: string, rev: string, changes: Row[]) {
    const insert = this.db.prepare('INSERT INTO record_version VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    const detail=this.version>=4?this.db.prepare('INSERT INTO relation_detail VALUES (?,?,?,?,?,?)'):undefined
    for (const r of changes) {
      insert.run(world, rev, r.record_id, r.kind, r.type_key, r.valid_from, r.valid_to ?? null,
        r.subject_id ?? null, r.target_id ?? null, r.holder_id ?? null, r.event_id ?? null, r.payload ?? null)
      if(r.relation){
        if(!detail || r.kind!=='fact' || !r.target_id)throw Error('E_DATABASE_VERSION')
        detail.run(world,rev,r.record_id,r.relation.id,r.relation.sourceRev,JSON.stringify(r.relation.attributes))
      }
    }
  }

  close() { this.db.close() }
}
