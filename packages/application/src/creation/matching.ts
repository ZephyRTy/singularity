import type {WorldView} from '../../../contracts/src'

type Node=WorldView['nodes'][number]
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s·.-]/g,'')
function aliases(view:WorldView,n:Node){
  const keys=new Set(view.timeline?.definitions.filter(d=>d.kind==='string' && /^(别名|别称|简称|曾用名|alias|abbreviation)$/i.test(d.label)).map(d=>d.key))
  return Object.entries(n.values).flatMap(([key,value])=>typeof value==='string' && (keys.has(key)||/^(alias|aliases|shortName)$/i.test(key))?
    value.split(/[，、,;；/]/).map(normalize).filter(Boolean):[])
}
function near(a:string,b:string){
  if(Math.min(a.length,b.length)<3 || Math.abs(a.length-b.length)>1)return false
  let i=0
  while(i<a.length && a[i]===b[i])i++
  return a.slice(i+Number(a.length>=b.length))===b.slice(i+Number(b.length>=a.length))
}

// Similarity only ranks local choices. It grants neither identity nor transmission permission.
export function matchName(view:WorldView,n:Node,input:string){
  const text=normalize(input),name=normalize(n.name)
  if(!text || !name)return
  if(name===text)return '同名'
  if(aliases(view,n).includes(text))return '别名'
  const short=name.replace(/(?:公国|王国|帝国|共和国|行会|协会|联盟|公司|组织)$/,'')
  if(short.length>=2 && short===text)return '简称'
  if(near(name,text))return '近似名'
}
export function suggestedEntities(view:WorldView,text:string){
  const query=normalize(text)
  const pronoun=/(它|他们|她们|它们|该国|该组织|这家|上次|昨天|之前|这个国家)/.test(text)
  const recent=new Set(view.timeline?.entries.filter(e=>e.tick!==null && e.tick<=view.tick && e.subjects.length).at(-1)?.subjects)
  return view.nodes.flatMap(n=>{
    const name=normalize(n.name)
    const short=name.replace(/(?:公国|王国|帝国|共和国|行会|协会|联盟|公司|组织)$/,'')
    const reason=query.includes(name)?'名称':aliases(view,n).some(a=>query.includes(a))?'别名':
      short.length>=2 && query.includes(short)?'简称':matchName(view,n,text)??(pronoun && recent.has(n.id)?'近期提及':undefined)
    return reason?[{node:n,reason}]:[]
  })
}
