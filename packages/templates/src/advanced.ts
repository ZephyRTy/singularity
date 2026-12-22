import type {Ability,Message,Policy,Scalar} from '../../contracts/src'
import type {Template,Model} from './index'

const actor=(id:string,name:string,values:Record<string,Scalar>={},type='person')=>({id,name,type,values})
const field=(label:string,subject='person',type='integer',unit?:string)=>({
  label,subject:[subject],cardinality:'one',value:{type,...(unit?{unit}:{})}
})
const link=(label:string,subject:string,target:string)=>({label,subject:[subject],target:[target],cardinality:'many'})
const act=(actor:string,id:string,label:string,extra:Partial<Ability>={}):Ability=>({actor,id,label,intensity:0.8,...extra})
const note=(to:string,fields:Message['fields'],delay=0,reaction?:Message['reaction']):Message=>({to,fields,delay,reaction})
const person=(goal:string)=>({goal})
function world(key:string,name:string,summary:string,actors:Template['actors'],predicates:Model['predicates'],
  links:Template['links'],policy:Pick<Policy,'minds'|'actions'|'script'>&Partial<Policy>,extra:Partial<Model>={}):Template{
  return {key,name,version:'1.0.0',defaultTickUnit:'日',summary,actors,links,model:{
    wdlVersion:'0.3',actions:{},predicates,eventTypes:{step:{label:'整步推演',roles:{},fields:{}}},
    entityTypes:{person:{label:'人物'},body:{label:'组织'},item:{label:'物品'},place:{label:'地点'}},
    calculus:{version:'0.3',derived:{},modifiers:[],complete:[]},simulation:{channels:{},...policy},...extra
  }}
}
const members=['north','south','west']
const delegates=members.map(id=>id+'Delegate')
const votes=delegates.flatMap(a=>[true,false].map(yes=>act(a,yes?'approve':'oppose',yes?'投赞成票':'投反对票',
  {vote:{body:'union',yes}})))
const union=world('northern-alliance','北方联盟','调整三国票权，比较民意支持度与正式表决。',
  [actor('union','北方联盟',{passed:false},'body'),actor('north','霜国',{opinion:90},'country'),
    actor('south','谷国',{opinion:20},'country'),actor('west','海国',{opinion:70},'country'),
    actor('northDelegate','霜国代表'),actor('southDelegate','谷国代表'),actor('westDelegate','海国代表')],
  {opinion:{...field('支持度','country'),value:{type:'integer',unit:'%',minimum:0,maximum:100}},support:field('联盟支持度','body','number','%'),
    passed:field('议案通过','body','boolean'),member:link('成员','country','body'),appoint:link('委任','country','person')},
  [...members.map((id):Template['links'][number]=>[id,'member','union']),
    ...members.map((id,i):Template['links'][number]=>[id,'appoint',delegates[i]!])],{
    minds:Object.fromEntries(delegates.map(id=>[id,person('代表本国利益表决')])),actions:votes,
    governments:[{body:'union',members,representative:'appoint',membership:'member',power:'votingPower',rule:'majority',
      enact:act('union','resolution','通过议案',{effects:[{subject:'union',key:'passed',value:true}]})}],
    script:[{northDelegate:'approve',southDelegate:'oppose',westDelegate:'approve'}]
  },{entityTypes:{country:{label:'国家'},person:{label:'代表'},body:{label:'联盟'}},
    relationTypes:{member:{parallel:false,attributes:[{key:'votingPower',type:'integer',label:'票权',minimum:0,maximum:100}]}},
    calculus:{version:'0.3',complete:['member'],modifiers:[],derived:{
      support:{op:'weightedAverage',path:[{via:'member',direction:'in'}],distinctBy:'entity',
        select:{read:'opinion',of:'it'},weight:{read:'votingPower',of:'edge'}}
    }}})
union.linkValues=[50,30,20].map(votingPower=>({votingPower}))

const equipment=world('equipment','骑士的佩剑','转交武器，核对攻击力的基础值与修正来源。',
  [actor('knight','骑士',{attack:100,trained:true}),actor('page','侍从',{attack:80,trained:false}),actor('blade','长剑',{bonus:30},'item')],
  {attack:field('攻击力','person','number'),trained:field('战斗状态','person','boolean'),bonus:field('加成','item'),held:link('装备于','item','person')},
  [['blade','held','knight']],{minds:{knight:person('培养侍从'),page:person('侍奉骑士')},
    actions:[act('knight','give','把长剑交给侍从',{requires:[{subject:'knight',key:'attack',is:270}],
      move:{from:'blade',key:'held',holder:'knight',to:'page'}})],script:[{knight:'give'}]},
  {calculus:{version:'0.3',complete:['held'],derived:{},modifiers:[
    {id:'武器',source:'item',target:{via:'held',direction:'out'},property:'attack',operation:'add',value:{read:'bonus',of:'self'}},
    ...([['药剂','add',20],['天赋','addPercent',0.2],['技能','addPercent',0.3],['受伤','multiply',0.8],
      ['祝福','multiply',1.5]] as const).map(([id,operation,value])=>({id,operation,value,source:'person',property:'attack',when:{read:'trained'}}))
  ]}})

const routes:[string,string,string,number][]=[
  ['king','统治','realm',0.95],['realm','管辖','guild',0.8],['realm','军事控制','army',0.7],
  ['guild','雇佣','worker',0.75],['army','效忠','king',0.8],['worker','支持','party',0.65],
  ['party','施压','king',0.6],['guild','供货','depot',0.1],['depot','运输','port',1]]
const kingdomType=(id:string)=>['king','worker'].includes(id)?'person':['port','depot'].includes(id)?'place':'body'
const kingdom=world('golden-kingdom','黄金王国','宣布加税，逐轮查看反馈、弱影响与传播路径。',
  Object.entries({king:'国王',realm:'黄金王国',guild:'商会',army:'军队',worker:'工人',party:'反对派',depot:'外地货栈',port:'港口'})
    .map(([id,name])=>actor(id,name,id==='realm'?{tax:10}:{},kingdomType(id))),
  {tax:field('商业税率','body','integer','%'),...Object.fromEntries(routes.map(([from,label,to],i)=>
    ['r'+i,link(label,kingdomType(from),kingdomType(to))]))},
  routes.map(([from,,to],i)=>[from,'r'+i,to]),{
    channels:Object.fromEntries(routes.map(([,,,strength],i)=>['r'+i,{strength}])),
    minds:{king:person('本轮立即提高商业税以补充国库'),worker:person('维持收入')},
    actions:[act('king','tax','提高商业税',{intensity:0.9,effects:[{subject:'realm',key:'tax',value:1,operation:'add'}],
      messages:[note('worker',{税政:'商业税提高'},0,{emotion:'担心薪资下降',pressure:1})]}),
      act('worker','petition','递交请愿书',{messages:[note('king',{民情:'工人请愿'})]})],
    script:[{king:'tax'},{worker:'petition'}]})

const harbor=world('fog-harbor','雾港','跟随东塔值守者，区分船只动向、送达回执与历史披露。',
  [actor('office','港务官'),actor('east','东塔值守者'),actor('west','西塔签收人'),actor('boat','补给船',{busy:false},'item'),
    actor('tower','西塔',{stock:0},'place')],
  {busy:field('执行任务','item','boolean'),stock:field('备件','place'),supply:link('供应','person','person')},
  [['office','supply','east']],{
    channels:{supply:{strength:0.9}},minds:{office:person('安排航次'),east:person('确保东塔运转'),west:person('清点库存')},
    actions:[
      act('office','dock','停靠港口',{messages:[note('east',{船况:'空闲'})]}),
      act('office','depart','秘密启航',{effects:[{subject:'boat',key:'busy',value:true}]}),
      act('office','publish','公开已完成的航次',{requires:[{subject:'boat',key:'busy',is:true}],
        effects:[{subject:'boat',key:'busy',value:false}],
        messages:[note('east',{历史航次:'T2 至 T4 执行西塔任务',船况:'未知'})]}),
      act('west','receive','签收备件',{requires:[{subject:'boat',key:'busy',is:true}],
        effects:[{subject:'tower',key:'stock',value:10}],messages:[note('west',{库存:'备件充足'})]}),
      act('east','request','申请补给',{requires:[{subject:'boat',key:'busy',is:false}],
        denied:[note('east',{申请:'本次补给延期',船况:'未知'},0,{emotion:'担忧',pressure:1})]})
    ],script:[{office:'dock'},{office:'depart'},{west:'receive'},{east:'request'},{office:'publish'}]})

const oath=world('knight-oath','骑士的誓言','迟到的证据会改变谁的誓言？比较反思、保护项与遗忘。',
  [actor('messenger','信使'),actor('knight','骑士'),actor('guard','近卫')],{},[],{
    minds:{messenger:person('传递消息'),knight:{goal:'效忠国王',threshold:2,memorySteps:1},
      guard:{goal:'坚守誓言',protected:true,threshold:2,memorySteps:1}},
    actions:[act('messenger','report','寄出征粮记录',{messages:['knight','guard'].map(to=>
      note(to,{征粮:'王命导致村民断粮'},1,{emotion:'震惊',pressure:2,goal:'质疑誓言',importance:3}))}),
      act('knight','ask','请求调查',{messages:[note('messenger',{请求:'核实王命'})]})],
    script:[{messenger:'report'},{},{knight:'ask'},{messenger:'report'}]})

const succession=world('succession','王位继承','先赐剑，次日联合裁决册立、袭击和保护。',
  [actor('king','国王'),actor('elder','长子'),actor('queen','王后'),actor('son','次子',{alive:true,heir:false,sword:false})],
  {alive:field('在世','person','boolean'),heir:field('王储','person','boolean'),sword:field('获赐宝剑','person','boolean'),
    kin:link('亲属','person','person')},['king','elder','queen'].map(id=>[id,'kin','son']),{
    minds:{king:person('确定继承人'),elder:person('争取继承权'),queen:person('保护王室'),son:person('维护王室')},
    channels:{kin:{strength:1}},actions:[
      act('king','gift','赐剑',{effects:[{subject:'son',key:'sword',value:true}],
        messages:[note('elder',{赐剑:'次子获赐宝剑'},0,{emotion:'危机感',pressure:1,belief:'父王可能改立王储'}),
          note('queen',{警报:'宫廷有安全风险'})]}),
      act('king','crown','册立次子',{intensity:0.9,requires:[{subject:'son',key:'alive',is:true}],
        effects:[{subject:'son',key:'heir',value:true}],messages:[note('son',{身份:'获封王储'})]}),
      act('elder','strike','派人袭击次子',{intensity:0.95,against:'protect',effects:[{subject:'son',key:'alive',value:false}],
        intercepted:{label:'次子遇袭幸存',messages:[note('son',{遭遇:'遇袭未遂，王后安排近卫相救'})]}}),
      act('queen','protect','派近卫保护次子',{intensity:0.85,resource:'guards'})],
    script:[{king:'gift'},{king:'crown',elder:'strike',queen:'protect'}]})
const council=world('council','王室与议会','同为两成民意支持，比较君主授权和议会表决，再换届核对密令。',
  [actor('court','王室',{support:20,passed:false},'body'),actor('house','议会',{support:20,passed:false},'body'),
    actor('old','前任'),actor('new','继任者'),actor('clerk','书记官'),actor('a','议员甲'),actor('b','议员乙'),actor('c','议员丙')],
  {support:field('民意支持度','body','integer','%'),passed:field('动员令通过','body','boolean'),
    appoint:link('委托','body','person'),seat:link('席位','person','body')},
  [['court','appoint','old'],['a','seat','house'],['b','seat','house'],['c','seat','house']],{
    minds:Object.fromEntries(['old','new','clerk','a','b','c'].map(id=>[id,person('审议动员令')])),
    actions:[
      ...['old','new','a','b','c'].flatMap(id=>[true,false].map(yes=>act(id,yes?'yes':'no',yes?'支持动员':'反对动员',
        {vote:{body:['old','new'].includes(id)?'court':'house',yes}}))),
      act('clerk','secret','送交密令',{messages:[note('old',{密令:'封存密卷'})]}),
      act('clerk','replace','交接王室委托',{move:{from:'court',key:'appoint',holder:'old',to:'new'}})
    ],
    governments:[
      {body:'court',members:['old','new'],rule:'delegate',office:'appoint',
        enact:act('court','order','王室批准动员',{effects:[{subject:'court',key:'passed',value:true}]})},
      {body:'house',members:['a','b','c'],membership:'seat',rule:'majority',
        enact:act('house','order','议会批准动员',{effects:[{subject:'house',key:'passed',value:true}]})}
    ],script:[{clerk:'secret',old:'yes',a:'yes',b:'no',c:'no'},{clerk:'replace'},{old:'yes',new:'no',a:'yes',b:'yes'}]})
export const advanced=[union,equipment,kingdom,harbor,oath,succession,council]
