import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {compile,inspect,preview,unknown} from './reference.mjs';

const read = file => JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
const memory = () => read('last-memory.json').model;
const legacy = name => ({wdlVersion:'0.1',...read('../reference/'+name+'.json').model});
const start = () => ({
  types:{lin:'person',yu:'person',moon:'deity',river:'deity',sun:'deity'},
  values:{lin:{alive:true},yu:{alive:true},moon:{present:true},river:{present:true},sun:{present:true}},
  edges:{remembers:[['lin','moon'],['yu','moon'],['lin','river']]}
});
const death = person => ({action:'die',args:{person}});
const require = createRequire(import.meta.url);
let Ajv;
try { Ajv = require('ajv'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }

test('Schema 接受三个模型，拒绝多重表达式、错误值域、未知算子和版本', {skip:!Ajv && '需要 Ajv'}, () => {
  const valid = new Ajv().compile(read('model.schema.json'));
  for (const m of [memory(),legacy('time-market'),legacy('resonance')]) assert.ok(valid(m), JSON.stringify(valid.errors));
  for (const edit of [
    m => {m.rules.lastWitness.when.not = true;},
    m => {m.predicates.remembers.value = {type:'boolean'};},
    m => {m.actions.fade.operator = 'javascript';},
    m => {m.wdlVersion = '1.1';},
    m => {m.predicates.present.value.unit = '日';}
  ]) {
    const m = memory();
    edit(m);
    assert.equal(valid(m),false);
  }
});

test('林死亡只带走河神，余死亡再带走月神，未被记得的日神不变', () => {
  const m = memory(), input = start();
  const first = preview(m,input,death('lin'));
  assert.deepEqual(first.events.map(e => e.type),['died','faded']);
  assert.deepEqual(first.events[1],{id:2,type:'faded',args:{god:'river'},cause:1,rule:'lastWitness'});
  assert.equal(first.get('moon','power'),1);
  assert.equal(first.get('moon','present'),true);
  assert.equal(first.get('river','power'),0);
  assert.equal(first.get('river','present'),false);
  assert.equal(first.get('sun','power'),0);
  assert.equal(first.get('sun','present'),true);
  assert.equal(Object.hasOwn(first.state.values.moon,'power'),false);
  const second = preview(m,first.state,death('yu'));
  assert.equal(second.get('moon','present'),false);
  assert.equal(second.events[1].args.god,'moon');
  assert.deepEqual(input,start());
  assert.throws(() => preview(m,second.state,death('lin')),{code:'E_GUARD'});
});

test('一人记得多位神，重复边去重，结果与原始枚举顺序无关', () => {
  const s = start();
  s.values.yu.alive = false;
  s.edges.remembers.push(['lin','moon']);
  const run = () => preview(memory(),s,death('lin')).events;
  const events = run();
  assert.deepEqual(events.slice(1).map(e => e.args.god),['moon','river']);
  s.edges.remembers.reverse();
  assert.deepEqual(run(),events);
});

test('名单不完整或他人生死未知时整次预览失败，保留原世界', () => {
  const m = memory(), s = start();
  delete m.predicates.remembers.coverage;
  assert.throws(() => preview(m,s,death('lin')),{code:'E_UNKNOWN'});
  delete s.values.yu.alive;
  assert.throws(() => preview(memory(),s,death('lin')),{code:'E_UNKNOWN'});
  assert.equal(s.values.lin.alive,true);
  const noRule = memory();
  delete noRule.rules;
  assert.equal(preview(noRule,s,death('lin')).get('moon','power'),unknown);
});

test('不能直接调用规则专用动作，因果链超出预算时原状态不变', () => {
  const m = memory(), s = start();
  assert.throws(() => preview(m,s,{action:'fade',args:{god:'moon'}}),{code:'E_ACCESS'});
  assert.throws(() => preview(m,s,death('lin'),1),{code:'E_LIMIT'});
  assert.deepEqual(s,start());
});

test('派生循环与事件循环即使有条件也在编译阶段拒绝', () => {
  const m = memory();
  m.predicates.power.derive = {read:'power',of:'self'};
  assert.throws(() => compile(m),{code:'E_CYCLE'});
  const other = memory();
  other.actions.die.access = 'rule';
  other.rules.chain = {
    label:'反向触发',on:'faded',forEach:{from:'god',via:'remembers',direction:'in'},
    when:false,then:{action:'die',bind:{person:'self'}}
  };
  assert.throws(() => compile(other),{code:'E_CYCLE'});
});

test('拒绝未声明引用、非法写入派生属性、错用作用域和错误的关系方向', () => {
  for (const [code,edit] of [
    ['E_REF',m => {m.rules.lastWitness.on = 'undefinedEvent';}],
    ['E_WRITE',m => {m.actions.fade.predicate = 'power';}],
    ['E_SCOPE',m => {m.actions.die.requires = {before:true};}],
    ['E_TYPE',m => {m.predicates.power.derive.count.direction = 'out';}],
    ['E_TYPE',m => {m.rules.lastWitness.when = {read:'power',of:'self'};}]
  ]) {
    const m = memory();
    edit(m);
    assert.throws(() => compile(m),{code});
  }
});

test('旧模板保留 transfer 语义，失败时不留下半笔交易', () => {
  const m = legacy('time-market');
  const s = {types:{lin:'person',guild:'guild'},values:{lin:{timeCredit:40},guild:{timeCredit:10}},edges:{}};
  const command = {action:'payTime',args:{from:'lin',to:'guild',amount:12}};
  const result = preview(m,s,command);
  assert.equal(result.get('lin','timeCredit'),28);
  assert.equal(result.get('guild','timeCredit'),22);
  command.args.amount = 50;
  assert.throws(() => preview(m,s,command),{code:'E_VALUE'});
  assert.equal(s.values.lin.timeCredit,40);
  const other = legacy('resonance');
  const input = {types:{a:'mind',b:'mind'},values:{a:{resonance:8},b:{resonance:2}},edges:{}};
  const echo = preview(other,input,{action:'resonate',args:{from:'a',to:'b',amount:3}});
  assert.equal(echo.get('a','resonance'),5);
  assert.equal(echo.get('b','resonance'),5);
  other.eventTypes.echo.fields.amount.unit = '日';
  assert.throws(() => compile(other),{code:'E_SIGNATURE'});
});

// WDL 0.2
const sword = () => read('divine-sword.json').model;
const heaven = () => ({
  types:{moon:'deity',sun:'deity'}, edges:{},
  values:{
    moon:{alive:true, divine:false, regeneration:false, mourned:false},
    sun:{alive:true, divine:false, regeneration:false, mourned:false}
  }
});
const slay = (weapon = 'godSlayerSword') => ({action:'death',args:{god:'moon'},context:{weapon}});

test('0.2 Schema 区分两种效果，拒绝缺少条件、拼错 forever、混用版本和多个效果', {skip:!Ajv && '需要 Ajv'}, () => {
  const valid = new Ajv().compile(read('model.schema.json'));
  assert.ok(valid(sword()), JSON.stringify(valid.errors));
  for (const edit of [
    m => { delete m.rules.healing.condition; },
    m => { m.rules.healing.condition = 'always'; },
    m => { m.rules.healing.effect.value = true; },
    m => { m.rules.healing.effect = m.rules.lament.effect; },
    m => { m.rules.lament.effect = m.rules.healing.effect; },
    m => { m.rules.healing.forEach = memory().rules.lastWitness.forEach; },
    m => { m.rules.healing.priority = 99; },
    m => { m.rules.healing.condition = {any:[]}; },
    m => { m.wdlVersion = '0.1'; }
  ]) {
    const m = sword();
    edit(m);
    assert.equal(valid(m),false);
  }
});

test('永生规则区分普通武器、明确无武器、未知和弑神之剑，不主动造成死亡', () => {
  const m = sword(), s = heaven();
  for (const weapon of ['spear','none','forever']) {
    assert.throws(() => preview(m,s,slay(weapon)),{code:'E_PREVENTED',at:'divineImmortality'});
  }
  assert.throws(() => preview(m,s,{...slay(),context:{}}),{code:'E_UNKNOWN'});
  assert.throws(() => preview(m,s,slay(1)),{code:'E_VALUE'});
  assert.throws(() => preview(m,s,{...slay(),context:{weaponTypo:'none'}}),{code:'E_REF'});
  assert.equal(inspect(m,s).active('moon','divineImmortality'),unknown);
  const view = inspect(m,s,slay().context);
  assert.equal(view.active('moon','divineImmortality'),false);
  assert.equal(view.get('moon','alive'),true);
  m.actions.death.requires = false;
  assert.throws(() => preview(m,s,slay()),{code:'E_GUARD'});
  assert.deepEqual(s,heaven());
});

test('持续效果按实体重算，forever 属性不污染存储，事件规则只在匹配时执行', () => {
  const m = sword(), s = heaven();
  const view = inspect(m,s);
  assert.equal(view.get('moon','mourned'),false);
  assert.equal(view.get('moon','regeneration'),true);
  assert.equal(view.get('moon','divine'),true);
  const result = preview(m,s,slay());
  assert.deepEqual(result.events.map(e => [e.type,e.cause]),[['died',null],['mourned',1]]);
  assert.equal(result.get('moon','alive'),false);
  assert.equal(result.get('moon','regeneration'),false);
  assert.equal(result.get('sun','regeneration'),true);
  assert.equal(result.get('moon','mourned'),true);
  assert.equal(result.get('sun','mourned'),false);
  assert.equal(result.get('moon','divine'),true);
  assert.equal(result.state.values.moon.divine,false);
  assert.equal(result.state.values.sun.regeneration,false);
  assert.deepEqual(s,heaven());
  assert.equal(inspect(m,result.state).active('sun','divineImmortality'),unknown);
});

test('规则依赖读取同一对象的有效状态，before 保留触发行动之前的值', () => {
  const m = sword();
  m.rules.lament.condition = {all:[
    {before:{active:'healing'}},
    {not:{active:'healing'}},
    {before:{read:'regeneration',of:'self'}},
    {not:{read:'regeneration',of:'self'}}
  ]};
  assert.equal(preview(m,heaven(),slay()).events.length,2);
  m.rules.lament.condition = false;
  assert.equal(preview(m,heaven(),slay()).events.length,1);
});

test('夜间且不在圣光范围内才自愈，any 和 all 遵循三值逻辑', () => {
  const m = sword(), s = heaven();
  m.rules.healing.condition = {all:[
    {any:[{during:'night'},{lt:[3,1]}]}, {not:{within:'holyLight'}}
  ]};
  const active = () => inspect(m,s).active('moon','healing');
  assert.equal(active(),unknown);
  s.periods = [];
  assert.equal(active(),false);
  s.periods = ['night'];
  s.zones = {moon:[]};
  assert.equal(active(),true);
  s.zones.moon.push('holyLight');
  assert.equal(active(),false);
  m.rules.healing.condition = {any:[{active:'divineImmortality'},{active:'divinity'}]};
  assert.equal(active(),true);
});

test('exists 在不完整名单中看到已知目标即可成立，无已知目标时返回未知', () => {
  const m = sword(), s = heaven();
  m.predicates.link = {label:'联系',subject:['deity'],target:['deity'],cardinality:'many'};
  m.rules.healing.condition = {exists:{via:'link',direction:'out'}};
  s.edges.link = [['sun','moon']];
  assert.equal(inspect(m,s).get('moon','regeneration'),unknown);
  assert.equal(inspect(m,s).get('sun','regeneration'),true);
  m.predicates.link.coverage = 'complete';
  assert.equal(inspect(m,s).get('moon','regeneration'),false);
});

test('同值效果共存，不同值冲突指明双方，行动中发生冲突则整体回滚', () => {
  const m = sword(), s = heaven();
  m.rules.other = structuredClone(m.rules.divinity);
  assert.equal(inspect(m,s).get('moon','divine'),true);
  m.rules.other.effect.value = false;
  assert.throws(() => inspect(m,s),{code:'E_CONFLICT',at:'moon/divine/divinity/other'});
  m.rules.other.condition = {not:{read:'alive',of:'self'}};
  assert.throws(() => preview(m,s,slay()),{code:'E_CONFLICT'});
  assert.deepEqual(s,heaven());
});

test('同一事件的相反写入不以规则名决定胜负，持续规则也能阻止后续行动', () => {
  const m = sword(), s = heaven();
  m.actions.cancel = {...m.actions.mourn,value:false};
  m.rules.opposite = {...m.rules.lament,effect:{action:'cancel',bind:{god:'self'}}};
  assert.throws(() => preview(m,s,slay()),{code:'E_CONFLICT'});
  delete m.rules.opposite;
  m.rules.silence = {label:'静默',subject:'deity',condition:'forever',effect:{prevent:'mourn'}};
  assert.throws(() => preview(m,s,slay()),{code:'E_PREVENTED',at:'silence'});
  assert.deepEqual(s,heaven());
});

test('行动不能直接覆盖受保护的属性，条件解除后允许写入', () => {
  const m = sword();
  m.rules.protection = {label:'守护',subject:'deity',condition:'forever',effect:{property:'alive',value:true}};
  assert.throws(() => preview(m,heaven(),slay()),{code:'E_PROTECTED'});
  m.rules.protection.condition = false;
  assert.equal(preview(m,heaven(),slay()).get('moon','alive'),false);
});

test('拒绝规则循环、属性间接自引用、错误作用域和签名', () => {
  for (const [code,edit] of [
    ['E_CYCLE',m => {m.rules.healing.condition = {active:'divinity'}; m.rules.divinity.condition = {active:'healing'};}],
    ['E_CYCLE',m => {m.rules.healing.condition = {read:'regeneration',of:'self'};}],
    ['E_SCOPE',m => {m.rules.healing.condition = {before:true};}],
    ['E_SCOPE',m => {m.rules.healing.condition = {active:'lament'};}],
    ['E_REF',m => {m.rules.healing.condition = {context:'missing'};}],
    ['E_REF',m => {m.rules.healing.effect = {prevent:'missing'};}],
    ['E_TYPE',m => {m.rules.healing.condition = {context:'weapon'};}],
    ['E_VALUE',m => {m.rules.divinity.effect.value = 1;}],
    ['E_VERSION',m => {m.wdlVersion = '0.3';}]
  ]) {
    const m = sword();
    edit(m);
    assert.throws(() => compile(m),{code});
  }
});

test('0.1 的 when/then 迁到 0.2 后，关系遍历与因果结果一致', () => {
  const old = memory(), m = memory();
  const {when,then,...rest} = m.rules.lastWitness;
  m.wdlVersion = '0.2';
  m.rules.lastWitness = {...rest,subject:'deity',condition:when,effect:then};
  const run = model => preview(model,start(),death('lin'));
  const a = run(old), b = run(m);
  assert.deepEqual(a.events,b.events);
  assert.deepEqual(a.state,b.state);
  assert.deepEqual(old,memory());
});

test('forever 身份唯一性使用世界内身份，拒绝重名身份及未知身份', () => {
  const m = sword(), s = heaven();
  m.predicates.identity = {label:'神名',subject:['deity'],cardinality:'one',value:{type:'string'}};
  m.rules.distinct = {label:'神名唯一',subject:'deity',condition:'forever',effect:{constraint:'uniqueIdentity'}};
  if (Ajv) assert.equal(new Ajv().compile(read('model.schema.json'))(m),true);
  assert.throws(() => inspect(m,s),{code:'E_UNKNOWN'});
  s.values.moon.identity = s.values.sun.identity = '光';
  assert.throws(() => inspect(m,s),{code:'E_CONFLICT',at:'distinct/moon/sun'});
  s.values.sun.identity = '日';
  assert.equal(inspect(m,s).active('sun','distinct'),true);
});
