// Suggestions are literal, local excerpts. They never enter the executable command set.
import type {CreationIdea as Idea,IdeaHint} from '../../../contracts/src'
export type {Idea}
export const ruleHeading='【规则草案 · 未启用】'
const uncertain=/最近|近期|近来|近日|不久前|近[一二三四五六七八九十几数\d]+[个年月周日天]|过去[一几数\d]+[年月周日天]|曾经|多年前|不知何时|前些|去年|前阵|往年|某[年月日]/
const fee=/摆差费|手续费|费率|收取.{0,20}[费税]|征收|扣除.{0,16}费|每(?:当|逢|次).{0,32}(?:应当|必须|须|缴纳|需支付|扣减|收取)/
export const uncertainTime=(text:string)=>uncertain.test(text)
export function ideasFor(text:string,origin:Idea['origin']):Idea[]{
  const ideas:Idea[]=[]
  for(const clause of text.split(/[。！？；;\n]+|[，,](?=\s*(?:每次|每当|最近|近期|近来|近日))/)){
    const quote=clause.trim()
    if(!quote || quote.length>7900)continue
    if(uncertainTime(quote))ideas.push({kind:'note',quote,origin})
    if(fee.test(quote))ideas.push({kind:'rule',quote,origin})
  }
  return ideas
}
export function suggestIdeas(source:string,prose:string,hints:IdeaHint[]=[]){
  function collect(text:string,messageId:IdeaHint['messageId'],origin:Idea['origin']){
    const items=ideasFor(text,origin)
    for(const h of hints){
      const quote=h.quote.trim()
      if(h.messageId!==messageId || quote.length<2 || !text.includes(quote))continue
      if(!items.some(i=>i.kind===h.kind && (i.quote.includes(quote)||quote.includes(i.quote))))
        items.push({kind:h.kind,quote,origin})
    }
    return items
  }
  const author=collect(source,'source','作者原文')
  const generated=collect(prose,'manuscript','模型手稿').filter(i=>!author.some(a=>a.kind===i.kind) &&
    // Never turn a generated rate or an invented calendar anchor into a suggested default.
    !/[%％]|百分之|千分之|[零一二三四五六七八九十百千\d]+(?:年\d+月|月\d+日|成|分之)|第[零一二三四五六七八九十百千\d]+[年月日天刻]/.test(i.quote) &&
    !(i.kind==='rule' && /[\d一二三四五六七八九十百千半]/.test(i.quote)))
  return [...author,...generated]
}

export function ruleDraft(idea:Idea){
  return [ruleHeading,idea.origin+'摘录：'+idea.quote,
    '触发条件：待确认','计费基数与费率或定额：待确认','支付方与接收方：待确认','例外与生效时间：待确认'].join('\n')
}
