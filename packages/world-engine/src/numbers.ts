// Decimal intermediates are fixed at six places. Ties round away from zero.
export function requireValue(ok:unknown,code='E_TYPE'):asserts ok {if(!ok)throw Error(code)}
const scale=1000000n
function fixed(value:number){
  const integer=Math.round(value*1e6)
  requireValue(Number.isSafeInteger(integer) && integer/1e6===value,'E_PRECISION')
  return BigInt(integer)
}
function rounded(n:bigint,d:bigint){
  requireValue(d!==0n,'E_DIV_ZERO')
  const a=n<0n?-n:n,b=d<0n?-d:d
  const v=(a+b/2n)/b
  return (n<0n)!==(d<0n)?-v:v
}
export function decimal(a:number,op:'add'|'subtract'|'multiply'|'divide',b:number){
  const x=fixed(a),y=fixed(b)
  const result=op==='add'?x+y:op==='subtract'?x-y:op==='multiply'?rounded(x*y,scale):rounded(x*scale,y)
  requireValue(Number.isSafeInteger(Number(result)),'E_OVERFLOW')
  const value=Number(result)/1e6
  requireValue(fixed(value)===result,'E_OVERFLOW')
  return value
}
