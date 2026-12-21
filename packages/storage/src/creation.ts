import {closeSync,openSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import type {CreationPoint,Material,ReviewKey} from '../../contracts/src'

// Private author documents. No engine rows, connections or approval tickets.
export class CreationStore {
  private connection?:DatabaseSync
  constructor(private file=':memory:'){}
  private get db(){
    if(this.connection)return this.connection
    if(this.file!==':memory:')closeSync(openSync(this.file,'a',0o600))
    const db=new DatabaseSync(this.file)
    try{
      db.exec(`PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=1500;
        CREATE TABLE IF NOT EXISTS documents(
          id TEXT PRIMARY KEY, world TEXT NOT NULL, branch TEXT NOT NULL, rev TEXT NOT NULL, at INTEGER NOT NULL,
          kind TEXT NOT NULL, title TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL,
          active INTEGER NOT NULL DEFAULT 0, receipt TEXT, parent TEXT REFERENCES documents(id) ON DELETE CASCADE
        ) STRICT;
        CREATE INDEX IF NOT EXISTS by_scope ON documents(world,branch,rev,at);
        CREATE TABLE IF NOT EXISTS snapshots(
          id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, version INTEGER NOT NULL,
          payload TEXT NOT NULL, PRIMARY KEY(id,version)
        ) STRICT;`)
    }catch(error){db.close();throw error}
    return this.connection=db
  }
  close(){this.connection?.close();this.connection=undefined}
  private transaction(fn:()=>void){
    this.db.exec('BEGIN IMMEDIATE')
    try{fn();this.db.exec('COMMIT')}catch(e){this.db.exec('ROLLBACK');throw e}
  }
  private parkPoint(p:CreationPoint){
    this.db.prepare('UPDATE documents SET active=0 WHERE world=? AND branch=? AND rev=? AND at=? AND active=1')
      .run(p.world,p.branch,p.rev,p.at)
  }
  save(p:CreationPoint,id:string,version:number,kind:Material['kind'],title:string,payload:unknown,parent?:string){
    const json=JSON.stringify({format:1,data:payload})
    if(Buffer.byteLength(json)>4*1024*1024)throw Error('E_SIZE')
    this.transaction(()=>{
      if(kind==='draft')this.parkPoint(p)
      const result=this.db.prepare(`INSERT INTO documents(id,world,branch,rev,at,kind,title,version,updated,active,parent)
        VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        title=excluded.title,version=excluded.version,updated=excluded.updated,active=excluded.active,receipt=NULL
        WHERE documents.kind=excluded.kind AND documents.world=excluded.world AND documents.branch=excluded.branch
          AND documents.rev=excluded.rev AND documents.at=excluded.at
          AND (excluded.version>documents.version OR (excluded.kind='source' AND excluded.version=documents.version))`)
        .run(id,p.world,p.branch,p.rev,p.at,kind,title.trim().slice(0,90),version,Date.now(),Number(kind==='draft'),parent??null)
      if(!result.changes)throw Error('E_STALE')
      this.db.prepare(kind==='source'?'INSERT OR REPLACE INTO snapshots VALUES(?,?,?)':'INSERT INTO snapshots VALUES(?,?,?)')
        .run(id,version,json)
    })
  }
  list(p:CreationPoint){
    return this.db.prepare(`SELECT id,kind,rev,at,title,version,updated,receipt FROM documents
      WHERE world=? AND branch=? AND at<=? AND parent IS NULL ORDER BY updated DESC,rowid DESC`)
      .all(p.world,p.branch,p.at) as unknown as (Material & {receipt:string|null})[]
  }
  active(p:CreationPoint){
    return this.db.prepare(`SELECT id,version,receipt FROM documents WHERE world=? AND branch=? AND rev=? AND at=? AND active=1`)
      .get(p.world,p.branch,p.rev,p.at) as {id:string,version:number,receipt:string|null}|undefined
  }
  read<T>(p:CreationPoint,id:string,version:number,kind:Material['kind']){
    const row=this.db.prepare(`SELECT payload FROM snapshots s JOIN documents d USING(id)
      WHERE world=? AND branch=? AND rev=? AND at=? AND kind=? AND id=? AND s.version=?`)
      .get(p.world,p.branch,p.rev,p.at,kind,id,version)
    if(!row)throw Error('E_SOURCE')
    const doc=JSON.parse(String(row.payload))
    if(doc.format!==1 || !doc.data)throw Error('E_SOURCE')
    return doc.data as T
  }
  versions(id:string){
    return this.db.prepare('SELECT version FROM snapshots WHERE id=? ORDER BY version DESC').all(id).map(r=>Number(r.version))
  }
  activate(p:CreationPoint,key:ReviewKey){
    this.transaction(()=>{
      this.parkPoint(p)
      const result=this.db.prepare("UPDATE documents SET active=1 WHERE id=? AND version=? AND kind='draft'")
        .run(key.draftId,key.version)
      if(!result.changes)throw Error('E_STALE')
    })
  }
  park(id:string){this.db.prepare('UPDATE documents SET active=0 WHERE id=?').run(id)}
  // Used only to reconcile a crash between the world transaction and local cleanup.
  committing(id:string,receipt:string){this.db.prepare('UPDATE documents SET receipt=? WHERE id=?').run(receipt,id)}
  remove(id:string){this.db.prepare('DELETE FROM documents WHERE id=?').run(id)}
}
