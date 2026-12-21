import { randomUUID } from 'node:crypto'
import { closeSync, openSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { ConnectionLog,HistoryItem,HistoryDetail,HistoryQuery,HistoryScope } from '../../contracts/src'

type Start=Omit<HistoryItem,'seq'|'requestId'|'version'|'started'|'elapsed'|'stage'|'answer'|'error'>
const columns='seq,requestId,world,branch,rev,tick,thread,started,elapsed,provider,model,effort,intent,directory,context,text,answer,stage,error,version'

// Only author text and the final public message enter this store. Never pass
// provider envelopes, command-line output, headers, prompts or error messages.
function redact(text:string,secrets:string[]){
  for(const secret of secrets)if(secret.length>0)text=text.replaceAll(secret,'[已隐藏]')
  return text.replace(/\b(?:Bearer\s+|sk-)[\w.~+\/=-]+/gi,'[已隐藏]')
    .replace(/((?:api[_-]?key|access_token|refresh_token|id_token|authorization|password)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,'$1[已隐藏]')
}

export class Journal {
  private connection?:DatabaseSync
  constructor(private file:string,private version:string){}
  // A failed history migration must not prevent opening a local world.
  private get db(){
    if(this.connection)return this.connection
    const file=this.file
    if(file!==':memory:')closeSync(openSync(file,'a',0o600))
    const db=new DatabaseSync(file)
    try { db.exec(`PRAGMA secure_delete=ON; PRAGMA busy_timeout=1500;
      CREATE TABLE IF NOT EXISTS connections(
        seq INTEGER PRIMARY KEY AUTOINCREMENT, started INTEGER, elapsed INTEGER, operation TEXT,
        provider TEXT, result TEXT, version TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS turns(
        seq INTEGER PRIMARY KEY AUTOINCREMENT, requestId TEXT UNIQUE NOT NULL, world TEXT, branch TEXT, rev TEXT,
        tick INTEGER, thread TEXT, started INTEGER, elapsed INTEGER, provider TEXT, model TEXT, effort TEXT,
        intent TEXT, directory INTEGER, context INTEGER, text TEXT, answer TEXT DEFAULT '', stage TEXT DEFAULT 'request',
        error TEXT, version TEXT, raw TEXT, truncated INTEGER DEFAULT 0
      ) STRICT;
      CREATE INDEX IF NOT EXISTS by_branch ON turns(world,branch,seq);
      UPDATE turns SET error='E_INTERRUPTED' WHERE elapsed IS NULL AND error IS NULL;`)
    }catch(e){db.close();throw e}
    this.connection=db
    return db
  }
  close(){this.connection?.close()}

  event(operation:string,provider:string,started:number,result:string){
    this.db.prepare('INSERT INTO connections(started,elapsed,operation,provider,result,version) VALUES(?,?,?,?,?,?)')
      .run(started,Math.max(0,Date.now()-started),operation,provider,result,this.version)
    this.db.exec('DELETE FROM connections WHERE seq <= (SELECT max(seq)-100 FROM connections)')
  }
  events(){
    return this.db.prepare('SELECT started,elapsed,operation,provider,result,version FROM connections ORDER BY seq DESC')
      .all() as unknown as ConnectionLog[]
  }
  clearEvents(){this.db.exec('DELETE FROM connections')}

  begin(input:Start,secrets:string[]){
    const requestId=randomUUID(),started=Date.now()
    this.db.prepare(`INSERT INTO turns(requestId,world,branch,rev,tick,thread,started,provider,model,effort,intent,directory,context,text,version)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(requestId,input.world,input.branch,input.rev,input.tick,input.thread,
        started,input.provider,redact(input.model,secrets),input.effort,input.intent,input.directory,input.context,redact(input.text,secrets),this.version)
    return (stage:string,answer:string,raw:string|undefined,error:string|null)=>{
      const cleaned=raw===undefined?null:redact(raw,secrets)
      const limit=131072
      this.db.prepare(`UPDATE turns SET elapsed=?,stage=?,answer=?,raw=?,truncated=?,error=? WHERE requestId=?`)
        .run(Math.max(0,Date.now()-started),stage,redact(answer,secrets).slice(0,16384),
          cleaned?.slice(0,limit)??null,Number((cleaned?.length??0)>limit),error,requestId)
    }
  }

  history({world,branch,before=Number.MAX_SAFE_INTEGER,errorsOnly}:HistoryQuery){
    return this.db.prepare(`SELECT ${columns} FROM turns WHERE world=? AND branch=? AND seq<?
      AND (?=0 OR error IS NOT NULL) ORDER BY seq DESC LIMIT 20`).all(world,branch,before,Number(errorsOnly)) as unknown as HistoryItem[]
  }
  detail({world,branch,requestId}:HistoryScope & {requestId:string}){
    const row=this.db.prepare(`SELECT ${columns},raw,truncated FROM turns WHERE world=? AND branch=? AND requestId=?`)
      .get(world,branch,requestId)
    if(!row)throw Error('E_HISTORY')
    return row as unknown as HistoryDetail
  }
  clear({world,branch}:HistoryScope){
    this.db.prepare('DELETE FROM turns WHERE world=? AND branch=?').run(world,branch)
  }
}
