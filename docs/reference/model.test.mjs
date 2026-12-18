// 设计验证夹具，只覆盖一个 transfer 算子和关键存储约束。
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const template = JSON.parse(read('time-market.json'));
const json = JSON.stringify;

function fixture(pack = template, seed = null) {
  const db = new DatabaseSync(':memory:');
  db.exec(read('schema.sql'));
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const state = (rev, tick) => db.prepare(read('as-of.sql')).all({ $world: 'w', $rev: rev, $tick: tick });
  const head = branch => db.prepare('SELECT head_rev FROM branch WHERE world_id=\'w\' AND id=?').get(branch).head_rev;

  run("INSERT INTO world VALUES ('w',?,?)", pack.name, pack.defaultTickUnit);
  run('INSERT INTO template_release VALUES (?,?,?)', pack.key, pack.version, json(pack));
  run("INSERT INTO world_model VALUES ('w','m1',NULL,?,?,?)", pack.key, pack.version, json(pack.model));
  run("INSERT INTO branch VALUES ('w','main','正史','canon',NULL,NULL)");

  function propose(id, branch, base, commands, origin = 'simulation') {
    run("INSERT INTO proposal VALUES ('w',?,?,?,?,?,?,NULL)",
        id, branch, base, origin, json({ reference: 'fixture' }), json(commands));
  }

  function commit(id, tick, approver, records, modelId = 'm1') {
    db.exec('BEGIN IMMEDIATE');
    try {
      run(`INSERT INTO revision(world_id,id,proposal_id,parent_rev,model_id,tick,approved_by)
           SELECT world_id,id,id,base_rev,?,?,? FROM proposal WHERE world_id='w' AND id=?`, modelId, tick, approver, id);
      for (const r of records) {
        run("INSERT INTO record_version VALUES ('w',?,?,?,?,?,?,?,?,?,?,?)", id,
            r.record_id, r.kind, r.type_key ?? null, r.valid_from ?? null, r.valid_to ?? null,
            r.subject_id ?? null, r.target_id ?? null, r.holder_id ?? null, r.event_id ?? null, r.payload ?? null);
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  const entity = (record_id, type_key, name) =>
    ({ record_id, kind: 'entity', type_key, valid_from: 0, payload: json({ name }) });
  const balance = (record_id, subject_id, days, holder_id = null) =>
    ({ record_id, subject_id, kind: 'fact', type_key: 'timeCredit', valid_from: 0, payload: json(days), holder_id });
  const initial = seed ?? [
    entity('lin','person','林'), entity('guild','guild','钟表行会'),
    balance('b1','lin',40), balance('b2','guild',10), balance('rumor','lin',100,'guild'),
    { record_id:'membership', kind:'fact', type_key:'memberOf', valid_from:0, subject_id:'lin', target_id:'guild' }
  ];
  propose('r0', 'main', null, [{ op:'seed', records:initial }], 'author');
  commit('r0', 0, 'author', initial);
  run("INSERT INTO branch VALUES ('w','alt','试演','sandbox','r0','r0')");

  // 一步试演。示例只处理无预定未来变化、前一日已存在的账户。
  function simulate(amount, intent = { action:'payTime', from:'lin', to:'guild' }) {
    const cmd = { op:'act', ...intent, amount };
    propose('r1','alt','r0',[cmd]);
    const model = JSON.parse(db.prepare(`SELECT spec FROM world_model m JOIN revision r
        ON r.world_id=m.world_id AND r.model_id=m.id WHERE r.world_id='w' AND r.id='r0'`).get().spec);
    const action = model.actions[cmd.action];
    assert.equal(action.operator, 'transfer');
    const eventType = model.eventTypes[action.emit];
    const resource = model.predicates[action.predicate];
    const { minimum, unit } = eventType.fields.amount;
    assert.equal(unit, resource.value.unit);
    if (!Number.isSafeInteger(amount) || amount < minimum || cmd.from === cmd.to) throw Error('invalid transfer');
    const rows = state('r0',0);
    for (const role of ['from', 'to']) {
      const entity = rows.find(r => r.kind === 'entity' && r.record_id === cmd[role]);
      assert.ok(entity && eventType.roles[role].includes(entity.type_key) && resource.subject.includes(entity.type_key));
    }
    const event = { record_id:'e1', kind:'event', type_key:action.emit, valid_from:1,
                    payload:json({ from:cmd.from, to:cmd.to, amount, causes:[] }) };
    const changes = [event];
    for (const [account, delta] of [[cmd.from,-amount],[cmd.to,amount]]) {
      const facts = rows.filter(r => r.kind === 'fact' && r.type_key === action.predicate && r.subject_id === account && r.holder_id === null);
      assert.equal(facts.length, 1);
      const old = facts[0];
      const next = JSON.parse(old.payload) + delta;
      if (!Number.isSafeInteger(next) || next < resource.value.minimum) throw Error('insufficient credit');
      changes.push({ ...old, valid_to:1 },
                   { ...old, record_id:old.record_id + '-next', valid_from:1, payload:json(next), event_id:event.record_id });
    }
    commit('r1',1,'engine',changes);
  }
  return { db, state, head, propose, commit, simulate, run };
}

const credits = rows => Object.fromEntries(rows.filter(r => r.type_key === 'timeCredit' && !r.holder_id)
  .map(r => [r.subject_id, JSON.parse(r.payload)]));

test('分叉后支付 12 日，余额守恒，保留旧日状态、正史与行会的错误认知', () => {
  const { state, head, simulate } = fixture();
  simulate(12);
  assert.equal(head('main'),'r0');
  assert.equal(head('alt'),'r1');
  assert.deepEqual(credits(state('r0',0)),{lin:40,guild:10});
  assert.deepEqual(credits(state('r1',0)),{lin:40,guild:10});
  const rows = state('r1',1);
  assert.equal(rows.filter(r => r.type_key === 'timeCredit').length,3);
  assert.deepEqual(credits(rows),{lin:28,guild:22});
  assert.equal(rows.find(r => r.holder_id === 'guild').payload,'100');
  assert.equal(rows.filter(r => r.event_id === 'e1').length,2);
  assert.equal(rows.find(r => r.record_id === 'e1').type_key,'timePaid');
  assert.equal(rows.find(r => r.type_key === 'memberOf').target_id,'guild');
});

test('行会以为林有 100 日，实际余额不能支付 50 日', () => {
  const { simulate, head } = fixture();
  assert.throws(() => simulate(50), /insufficient credit/);
  assert.equal(head('alt'),'r0');
});

test('模拟器不能自动写正史，作者可以采纳提案', () => {
  const { propose, commit, head } = fixture();
  propose('r2','main','r0',[{op:'advance',tick:1}]);
  assert.throws(() => commit('r2',1,'engine',[]), /invalid base or approval/);
  commit('r2',1,'author',[]);
  assert.equal(head('main'),'r2');
});

test('拒绝基于旧版的写入和时钟倒退', () => {
  const { propose, commit, simulate, head } = fixture();
  propose('stale','alt','r0',[{op:'advance',tick:2}]);
  simulate(12);
  assert.throws(() => commit('stale',2,'engine',[]), /invalid base/);
  propose('back','alt','r1',[{op:'advance',tick:0}]);
  assert.throws(() => commit('back',0,'engine',[]), /clock moved backwards/);
  assert.equal(head('alt'),'r1');
});

test('同日修订可以撤销错误记录，旧稿仍可查看', () => {
  const { state, propose, commit } = fixture();
  propose('edit','main','r0',[{op:'retract',id:'rumor'}],'author');
  commit('edit',0,'author',[{record_id:'rumor',kind:'tombstone'}]);
  const rumor = row => row.record_id === 'rumor';
  assert.ok(state('r0',0).some(rumor));
  assert.ok(!state('edit',0).some(rumor));
});

test('记录校验失败回滚整个提交和分支指针', () => {
  const { head, propose, commit, db } = fixture();
  propose('bad','alt','r0',[{op:'assert'}]);
  assert.throws(() => commit('bad',1,'engine',[{record_id:'bad',kind:'fact'}]), /CHECK/);
  assert.equal(head('alt'),'r0');
  assert.equal(db.prepare("SELECT count(*) n FROM revision WHERE id='bad'").get().n,0);
});

test('禁止分支引用其他世界的版本', () => {
  const { run } = fixture();
  run("INSERT INTO world VALUES ('other','远岸','年')");
  assert.throws(() => run("INSERT INTO branch VALUES ('other','other','异界','sandbox','r0','r0')"), /FOREIGN KEY/);
});

test('世界自行扩展类型后，旧分支仍使用原模型，模板发布包保持不变', () => {
  const { run, db, head, propose, commit, state } = fixture();
  const definition = {label:'记忆',subject:['person'],value:{type:'string'},cardinality:'many'};
  const updated = structuredClone(template.model);
  updated.predicates.memory = definition;
  run("INSERT INTO world_model VALUES ('w','m2','m1',?,?,?)",template.key,template.version,json(updated));
  const memory = {record_id:'first',kind:'fact',type_key:'memory',subject_id:'lin',valid_from:0,payload:json('初见钟楼')};
  propose('edit','main','r0',[{op:'definePredicate',key:'memory',definition},{op:'assert',record:memory}],'author');
  commit('edit',0,'author',[memory],'m2');
  const model = branch => JSON.parse(db.prepare(`SELECT spec FROM world_model m JOIN revision r
       ON m.world_id=r.world_id AND m.id=r.model_id WHERE r.world_id='w' AND r.id=?`).get(head(branch)).spec);
  assert.deepEqual(model('main').predicates.memory,definition);
  assert.equal(model('alt').predicates.memory,undefined);
  assert.equal(state(head('main'),0).find(r => r.type_key==='memory').payload,json('初见钟楼'));
  assert.equal(JSON.parse(db.prepare('SELECT manifest FROM template_release').get().manifest).model.predicates.memory,undefined);
});

test('回声之海复用同一算子与表结构，传递共鸣并保留感应方向', () => {
  const pack = JSON.parse(read('resonance.json'));
  const seed = ['a','b'].flatMap((id,i) => [
    {record_id:id,kind:'entity',type_key:'mind',valid_from:0,payload:json({name:id})},
    {record_id:id+'-power',kind:'fact',type_key:'resonance',subject_id:id,valid_from:0,payload:json(i ? 2 : 8)}
  ]);
  seed.push({record_id:'link',kind:'fact',type_key:'attunesTo',subject_id:'a',target_id:'b',valid_from:0});
  const { simulate, state } = fixture(pack,seed);
  simulate(3,{action:'resonate',from:'a',to:'b'});
  const rows = state('r1',1);
  assert.deepEqual(rows.filter(r => r.type_key === 'resonance').map(r => JSON.parse(r.payload)), [5,5]);
  assert.equal(rows.find(r => r.kind === 'event').type_key, 'echo');
  assert.deepEqual(rows.filter(r => r.type_key === 'attunesTo').map(r => [r.subject_id,r.target_id]), [['a','b']]);
});
