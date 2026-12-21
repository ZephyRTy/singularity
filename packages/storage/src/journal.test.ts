import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Journal } from './journal'

const scope={world:'one',branch:'canon'} as const
const input={...scope,rev:'rev',tick:42,thread:'thread',provider:'api',model:'m',effort:'high',
  intent:'auto',context:0,directory:1,text:'港口 fixture-secret'}

it('persists redacted turns and interrupted requests independently of the world database',()=>{
  const dir=mkdtempSync(join(tmpdir(),'sg-history-'))
  const file=join(dir,'history.sqlite')
  let db=new Journal(file,'19')
  try {
    db.begin(input,['fixture-secret'])('done','Bearer ab+c/d=','fixture-secret sk-abc '+ '港'.repeat(140000),null)
    db.begin({...input,text:'未完成'},[])
    db.close()
    db=new Journal(file,'20')
    const rows=db.history({...scope,errorsOnly:false})
    expect(rows).toMatchObject([{version:'19',error:'E_INTERRUPTED',elapsed:null},{text:'港口 [已隐藏]',answer:'[已隐藏]'}])
    expect(rows[1]).not.toHaveProperty('raw')
    const requestId=rows[1]!.requestId
    const detail=db.detail({...scope,requestId})
    expect(detail.truncated).toBe(1)
    expect(detail.raw).toHaveLength(131072)
    expect(detail.raw).toMatch(/^\[已隐藏\] \[已隐藏\]/)
    expect(()=>db.detail({...scope,branch:'trial',requestId})).toThrow('E_HISTORY')
    expect(()=>db.detail({...scope,world:'two',requestId})).toThrow('E_HISTORY')
    expect(db.history({...scope,errorsOnly:true})).toHaveLength(1)
  }finally{
    db.close()
    rmSync(dir,{recursive:true,force:true})
  }
})

it('pages newest first and clears only the requested world and branch',()=>{
  const db=new Journal(':memory:','19')
  try{
    for(let i=0;i<21;i++)db.begin({...input,text:String(i)},[])('done','ok',undefined,null)
    db.begin({...input,branch:'trial'},[])('request','',undefined,'E_TIMEOUT')
    db.begin({...input,world:'two'},[])('request','',undefined,'E_CANCELLED')
    const query={...scope,errorsOnly:false}
    const page=db.history(query)
    expect(page).toHaveLength(20)
    expect(db.history({...query,before:page.at(-1)!.seq})).toMatchObject([{text:'0'}])
    db.clear(scope)
    expect(db.history(query)).toEqual([])
    expect(db.history({...query,branch:'trial'})).toHaveLength(1)
    expect(db.history({...query,world:'two'})).toHaveLength(1)
  }finally{db.close()}
})
