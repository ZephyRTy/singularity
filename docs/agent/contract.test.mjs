// 固定输入的契约测试。这里不模拟用户授权或真实的模型请求。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {preview} from '../wdl/reference.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const schema = JSON.parse(read('response.schema.json'));
const examples = [...read('runtime.md').matchAll(/```json\n([\s\S]+?)\n```/g)].map(m => JSON.parse(m[1]));
const [plan, mixed] = examples;
const require = createRequire(import.meta.url);
let Ajv;
try { Ajv = require('ajv'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
const validator = Ajv && new Ajv();
const author = validator?.compile(schema);
const planner = validator?.compile({...schema, $ref:'#/definitions/plan'});
const needsSchema = {skip: !Ajv && '结构校验需要 Ajv'};

test('创作和规划使用不同协议入口，角色不能提交草案、检索或启动推演', needsSchema, () => {
  const tool = {kind:'tool',name:'facts',key:'lin'};
  for (const reply of [tool,mixed,mixed.draft,mixed.afterApproval,
    {kind:'answer',text:'40 日',recordIds:['b1']},
    {kind:'clarify',question:'你指的是哪位林？',candidates:['lin','lin2']}]) {
    assert.ok(author(reply), JSON.stringify(author.errors));
    assert.equal(planner(reply),false);
  }
  for (const reply of [plan,{kind:'wait'}]) {
    assert.ok(planner(reply),JSON.stringify(planner.errors));
    assert.equal(author(reply),false);
  }
});

test('工具不能覆盖分支或访问提交接口，行动不能自带审批或可信上下文', needsSchema, () => {
  assert.equal(author({kind:'tool',name:'facts',key:'lin',branchId:'main'}),false);
  assert.equal(author({kind:'tool',name:'commit',key:'p1'}),false);
  assert.equal(author({...mixed,approvedBy:'author'}),false);
  assert.equal(planner({...plan,context:{weapon:'godSlayerSword'}}),false);
  for (const field of ['approvedBy','context','branchId','origin','op','action']) {
    const bad = structuredClone(plan);
    bad.intent.args[field] = 'spoof';
    assert.equal(planner(bad),false);
  }
});

test('草案要求来源和认知主体，标量值与关系目标互斥', needsSchema, () => {
  const draft = structuredClone(mixed.draft);
  draft.edits[0].command = {op:'create',ref:'@lin',type:'person',name:'林'};
  draft.edits[1].command = {op:'assert',subject:'@lin',predicate:'memberOf',target:'guild',holder:null};
  assert.ok(author(draft));
  for (const edit of [
    e => { e.evidence = []; },
    e => { delete e.command.holder; },
    e => { e.command.target = 'guild'; },
    e => { delete e.command.value; },
    e => { e.command.op = 'act'; }
  ]) {
    const bad = structuredClone(mixed);
    edit(bad.draft.edits[0]);
    assert.equal(author(bad),false);
  }
});

test('试演要么指定行动，要么选择自主角色。后续请求不能自行绑定提案', needsSchema, () => {
  const autonomous = {kind:'simulate',mode:'branch',ticks:1,actors:['lin']};
  assert.ok(author(autonomous));
  assert.equal(author({...autonomous,mode:'preview'}),false);
  assert.equal(author({...autonomous,actors:[]}),false);
  assert.equal(author({...autonomous,intent:plan.intent}),false);
  assert.equal(author({...mixed,proposalId:'p1'}),false);
  assert.equal(author({...mixed,afterApproval:{...mixed.afterApproval,afterDraft:'p1'}}),false);
});

test('示例的角色计划与指定行动一致。WDL 使用客观余额，不把行会信念当成支付能力', () => {
  const template = JSON.parse(read('../reference/time-market.json'));
  const model = {wdlVersion:'0.1',...template.model};
  const snapshot = {types:{lin:'person',guild:'guild'},values:{lin:{},guild:{timeCredit:10}},edges:{}};
  const {edits} = mixed.draft;
  for (const {command:c} of edits) {
    if (c.holder === null) snapshot.values[c.subject][c.predicate] = c.value;
  }
  assert.equal(edits.find(e => e.command.holder === 'guild').command.value,100);
  assert.deepEqual(plan.intent,mixed.afterApproval.intent);
  const result = preview(model,snapshot,plan.intent);
  assert.deepEqual(result.events.map(e => e.type),['timePaid']);
  assert.equal(result.get('lin','timeCredit'),28);
  assert.equal(result.get('guild','timeCredit'),22);
  const overdrawn = structuredClone(plan);
  overdrawn.intent.args.amount = 50;
  if (planner) assert.ok(planner(overdrawn));
  assert.throws(() => preview(model,snapshot,overdrawn.intent),{code:'E_VALUE'});
  assert.equal(snapshot.values.lin.timeCredit,40);
});
