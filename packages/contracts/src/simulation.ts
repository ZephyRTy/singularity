import type {Cursor,Scalar} from './index'

export type Path={via:string,direction:'in'|'out'}
export type Expression=Scalar | {read:string,of?:'self'|'it'|'edge',mode?:'raw'|'effective'}
  | {op:'add'|'subtract'|'multiply'|'divide'|'equal'|'greater',args:[Expression,Expression]}
  | {op:'case',branches:{when:Expression,then:Expression}[],otherwise:Expression}
  | {op:'lookup'|'count'|'sum'|'average'|'weightedAverage'|'min'|'max'|'ratio'|'variance'|'exists'|'every',
    path:Path[],distinctBy:'entity'|'edge',where?:Expression,select?:Expression,weight?:Expression}
export type Modifier={
  id:string,source:string,target?:Path,property:string,when?:Expression,operation:
    'add'|'addPercent'|'multiply'|'floor'|'cap'|'override'|'grant',value:Expression,
  group?:string,stack?:'all'|'highest'|'lowest'|'unique'|'exclusive'
}
export type Calculus={version:'0.3',derived:Record<string,Expression>,complete:string[],modifiers:Modifier[]}
export type Explanation={raw:Scalar|null,effective:Scalar|null,lines:string[]}
export type NetworkEdge={id:string,from:string,to:string,strength:number,reverse?:number}
export type Propagation={seed:string,threshold:number,epsilon:number,volatility:number}
export type Influence={id:string,from:string,to:string,round:number,input:number,output:number,
  strength:number,draw:[number,number],via:string[]}
export type ImpactGraph={root:string,edges:Influence[],trace:Influence[],rounds:number}
export type Reaction={emotion:string,pressure:number,goal?:string,belief?:string,importance?:number}
export type Message={to:string,delay:number,evidence?:string,fields:Record<string,string>,reaction?:Reaction}
export type Effect={subject:string,key:string,value:Scalar,operation?:'set'|'add'}
export type Ability={
  id:string,label:string,actor:string,intensity:number,resource?:string,priority?:number,
  requires?:{subject:string,key:string,is:Scalar}[],effects?:Effect[],messages?:Message[],
  denied?:Message[],against?:string,intercepted?:{label:string,messages:Message[]},move?:{key:string,from:string,to:string,holder?:string},
  vote?:{body:string,yes:boolean}
}
export type Governance={body:string,rule:'delegate'|'majority'|'unanimous',members:string[],delegate?:string,
  office?:string,representative?:string,membership?:string,power?:string,enact:Ability}
export type MindSpec={goal:string,protected?:boolean,threshold?:number,memorySteps?:number}
export type Policy={
  minds:Record<string,MindSpec>,actions:Ability[],governments?:Governance[],
  channels:Record<string,{strength:number,reverse?:number}>,influence?:Record<string,number>,
  consequences?:{subject:string,threshold:number,effect:Effect}[],
  script:Record<string,string>[]
}
export type Intent={actor:string,choice:string,proposal?:string}
// A receipt records past authority. It is never a reusable authorization.
export type RunReceipt={mode:'script'|'model',model:string,step:number,limit:number,requests:number,budget:number}
export type Step={receipt?:RunReceipt,kind:'step',seal?:{draws:[number,number][][],digest:string},intents:Intent[],strategy:Propagation}
export type Observation=Message & {id:string,at:number,delivered:number}
export type Experience={id:string,at:number,evidence:string[],reflection:string,importance:number,
  pressure:number,before:string,after:string}
export type Mind={goal:string,emotion:string,pressure:number,beliefs:Record<string,{value:string,source:string,at:number}>,
  experiences:Experience[],memories:{id:string,until:number,text:string}[]}
export type StepLog={
  tick:number,version:1,receipt?:RunReceipt,intents:Intent[],strategy:Propagation,decisions:string[],graphs:ImpactGraph[],
  observations:Observation[],pending:Observation[],minds:Record<string,Mind>,consequences:string[]
}
export type RunRequest=Cursor & {actors:string[],steps:number,budget:number,connection:string,model:string,
  strategy:Propagation,mode:'script'|'model',authorized:boolean}
export type RunResult={cursor:Cursor,completed:number,requests:number,reason:string,proposal?:string}
