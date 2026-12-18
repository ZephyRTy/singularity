// WDL 0.2 语义参考。输入为通过 Schema 校验的模型和已裁剪的客观快照。
// 不承担持久化、命令鉴权、快照完整性校验或版本迁移。
function check(ok, code, at) {
  if (!ok) throw Object.assign(new Error(code + ' ' + at), {code, at});
}
function lookup(map, key, at) {
  check(Object.hasOwn(map,key), 'E_REF', at + '/' + key);
  return map[key];
}
function scalar(value, spec, at) {
  const valid = spec.type === 'integer'
    ? Number.isSafeInteger(value) && value >= (spec.minimum ?? -Infinity) && value <= (spec.maximum ?? Infinity)
    : typeof value === spec.type;
  check(valid, 'E_VALUE', at);
}
const signature = spec => spec.type + (spec.unit ? ':' + spec.unit : '');
const bool = signature({type:'boolean'});
const int = signature({type:'integer'});
const entries = Object.entries;
const fits = (given, allowed, at) => check(given.every(t => allowed.includes(t)), 'E_TYPE', at);

function acyclic(graph) {
  const active = new Set(), done = new Set();
  function visit(node) {
    if (done.has(node)) return;
    check(!active.has(node), 'E_CYCLE', [...active,node].join(' -> '));
    active.add(node);
    for (const next of graph.get(node) ?? []) visit(next);
    active.delete(node);
    done.add(node);
  }
  for (const key of graph.keys()) visit(key);
}

export function compile(model) {
  const {entityTypes, predicates, eventTypes, actions, contextTypes = {}, views = []} = model;
  check(['0.1','0.2'].includes(model.wdlVersion),'E_VERSION','wdlVersion');
  const rules = {}, overlays = new Map(), guards = new Map(), triggers = new Map(), identities = [];
  const add = (index,key,name) => {
    if (!index.has(key)) index.set(key,[]);
    index.get(key).push(name);
  };
  for (const name of Object.keys(model.rules ?? {}).sort()) {
    const r = model.rules[name];
    if (model.wdlVersion === '0.1') {
      check('when' in r && 'then' in r && 'on' in r,'E_SIGNATURE',name);
      rules[name] = {...r,condition:r.when,effect:r.then};
    } else {
      check('condition' in r && 'effect' in r && 'subject' in r,'E_SIGNATURE',name);
      lookup(entityTypes,r.subject,name);
      rules[name] = {...r,condition:r.condition === 'forever' ? true : r.condition};
    }
  }
  for (const [name,spec] of entries(contextTypes)) check(!(spec.minimum > spec.maximum),'E_VALUE',name);
  const reads = new Map(), emits = new Map();
  const types = list => list.forEach(t => lookup(entityTypes,t,'entityTypes'));
  function walk(types, {via,direction}, at) {
    const p = lookup(predicates,via,at);
    check(p.target,'E_TYPE',at);
    fits(types,direction === 'out' ? p.subject : p.target,at);
    return direction === 'out' ? p.target : p.subject;
  }
  function infer(expr, env, at, deps, scope = 'base') {
    if (typeof expr !== 'object') return signature({type:typeof expr === 'number' ? 'integer' : typeof expr});
    const [op,arg] = entries(expr).find(([k]) => k !== 'of');
    const loc = at + '/' + op;
    const next = (e, suffix = '') => infer(e,env,loc + suffix,deps,scope);
    const expect = (a,b) => check(a === b,'E_TYPE',loc);
    switch (op) {
      case 'read': {
        const p = lookup(predicates,arg,loc);
        check(p.value && p.cardinality === 'one','E_TYPE',loc);
        fits(lookup(env,expr.of,loc),p.subject,loc);
        deps?.add(arg);
        return signature(p.value);
      }
      case 'active': {
        check(scope !== 'base','E_SCOPE',loc);
        const rule = lookup(rules,arg,loc);
        check(!rule.on,'E_SCOPE',loc);
        fits(env.self,[rule.subject],loc);
        deps?.add('@'+arg);
        return bool;
      }
      case 'context':
        check(scope !== 'base','E_SCOPE',loc);
        return signature(lookup(contextTypes,arg,loc));
      case 'during': case 'within':
        check(scope !== 'base','E_SCOPE',loc);
        return bool;
      case 'exists':
        walk(lookup(env,'self',loc),arg,loc);
        return bool;
      case 'before':
        check(scope === 'event','E_SCOPE',loc);
        return infer(arg,env,loc,deps,'before');
      case 'count': {
        const it = walk(lookup(env,'self',loc),arg,loc);
        if ('where' in arg) expect(infer(arg.where,{...env,it},loc+'/where',deps,scope),bool);
        return int;
      }
      case 'any': case 'all': arg.forEach((e,i) => expect(next(e,'/'+i),bool)); return bool;
      case 'not': expect(next(arg),bool); return bool;
      case 'lt': case 'gt': case 'eq': {
        const left = next(arg[0],'/0');
        expect(left,next(arg[1],'/1'));
        if (op !== 'eq') expect(left.split(':')[0],'integer');
        return bool;
      }
      default: check(false,'E_OPERATOR',loc);
    }
  }

  for (const [key,p] of entries(predicates)) {
    types(p.subject);
    if (p.target) types(p.target);
    if (p.value) check(!(p.value.minimum > p.value.maximum),'E_VALUE',key);
    if ('derive' in p) {
      const deps = new Set(), at = '/predicates/'+key+'/derive';
      check(infer(p.derive,{self:p.subject},at,deps) === signature(p.value),'E_TYPE',at);
      reads.set(key,deps);
    }
  }

  for (const [key,event] of entries(eventTypes)) {
    Object.values(event.roles).forEach(types);
    for (const [name,spec] of entries(event.fields)) {
      check(!Object.hasOwn(event.roles,name),'E_SIGNATURE',key);
      check(!(spec.minimum > spec.maximum),'E_VALUE',key);
    }
    emits.set(key,new Set());
  }
  for (const [key,a] of entries(actions)) {
    const at = '/actions/'+key;
    const p = lookup(predicates,a.predicate,at);
    const {roles,fields} = lookup(eventTypes,a.emit,at);
    check(p.value && p.cardinality === 'one' && !('derive' in p),'E_WRITE',at);
    if ('requires' in a) check(infer(a.requires,roles,at+'/requires') === bool,'E_TYPE',at);
    if (a.operator === 'set') {
      check(Object.keys(roles).length === 1 && !Object.keys(fields).length,'E_SIGNATURE',at);
      fits(lookup(roles,a.role,at),p.subject,at);
      scalar(a.value,p.value,at);
    } else {
      check(a.operator === 'transfer' && a.access !== 'rule' && Object.keys(roles).length === 2 &&
            Object.keys(fields).length === 1 && p.value.type === 'integer' && fields.amount?.minimum >= 1 &&
            signature(fields.amount) === signature(p.value),'E_SIGNATURE',at);
      for (const name of ['from','to']) fits(lookup(roles,name,at),p.subject,at);
    }
  }
  for (const [key,r] of entries(rules)) {
    const at = '/rules/'+key;
    if (!r.on) {
      const deps = new Set(), {effect,subject} = r;
      check(infer(r.condition,{self:[subject]},at+'/condition',deps,'persistent') === bool,'E_TYPE',at);
      reads.set('@'+key,deps);
      if (effect.constraint === 'uniqueIdentity') {
        const identity = lookup(predicates,'identity',at);
        check(identity.value?.type === 'string' && identity.cardinality === 'one','E_TYPE',at);
        fits([subject],identity.subject,at);
        identities.push(key);
      } else if (effect.prevent) {
        const a = lookup(actions,effect.prevent,at);
        const roles = eventTypes[a.emit].roles;
        check(Object.values(roles).some(list => list.includes(subject)),'E_TYPE',at);
        add(guards,effect.prevent,key);
      } else {
        const prop = effect.grant ?? effect.property;
        const p = lookup(predicates,prop,at);
        check(p.value && p.cardinality === 'one' && !('derive' in p),'E_WRITE',at);
        fits([subject],p.subject,at);
        scalar(effect.grant ? true : effect.value,p.value,at);
        add(overlays,prop,key);
        if (!reads.has(prop)) reads.set(prop,new Set());
        reads.get(prop).add('@'+key);
      }
      continue;
    }
    const {roles} = lookup(eventTypes,r.on,at);
    let self;
    if (r.forEach) {
      self = walk(lookup(roles,r.forEach.from,at),r.forEach,at);
    } else {
      const matches = entries(roles).filter(([,types]) => types.includes(r.subject));
      check(matches.length === 1,'E_BIND',at);
      r.source = matches[0][0];
      self = matches[0][1];
    }
    if (r.subject) {
      check(self.includes(r.subject),'E_TYPE',at);
      self = [r.subject];
    }
    const env = {...roles,self}, {action,bind} = r.effect;
    check(infer(r.condition,env,at+'/condition',null,'event') === bool,'E_TYPE',at);
    const a = lookup(actions,action,at);
    check(a.access === 'rule' && Object.keys(bind).length === 1,'E_BIND',at);
    const name = lookup(bind,a.role,at);
    fits(lookup(env,name,at),eventTypes[a.emit].roles[a.role],at);
    emits.get(r.on).add(a.emit);
    add(triggers,r.on,key);
  }
  acyclic(reads);
  acyclic(emits);
  for (const v of views) {
    for (const key of v.edges ?? []) check(lookup(predicates,key,'views').target,'E_TYPE',key);
    for (const key of v.nodeFields ?? []) check(lookup(predicates,key,'views').value,'E_TYPE',key);
    for (const key of v.events ?? []) lookup(eventTypes,key,'views');
  }
  return {reads, emits, rules, overlays, guards, triggers, identities};
}

export const unknown = Symbol('unknown');

// 查询和预览共用同一组有效值。context 由宿主解析，作用域仅限本次调用。
function runtime(model, snapshot, input = {}) {
  const context = {...input};
  const {rules, overlays, guards, triggers, identities} = compile(model);
  const {predicates,contextTypes = {}} = model;
  for (const [name,value] of entries(context)) scalar(value,lookup(contextTypes,name,'context'),name);
  const state = structuredClone(snapshot);
  function active(values,id,name) {
    const rule = lookup(rules,name,'rules');
    check(!rule.on,'E_SCOPE',name);
    return lookup(state.types,id,'types') === rule.subject && evaluate(rule.condition,{self:id},values);
  }
  function overlay(values,id,key) {
    let value, owner, missing;
    for (const name of overlays.get(key) ?? []) {
      const enabled = active(values,id,name);
      if (enabled === unknown) { missing = name; continue; }
      if (!enabled) continue;
      const {effect} = rules[name];
      const next = effect.grant ? true : effect.value;
      check(!owner || value === next,'E_CONFLICT',[id,key,owner,name].join('/'));
      value = next;
      owner = name;
    }
    return missing ? unknown : value;
  }
  function checkConflicts() {
    for (const [key,names] of overlays) {
      if (names.length < 2) continue;
      for (const id of Object.keys(state.types)) overlay(state.values,id,key);
    }
    for (const name of identities) {
      const seen = new Map();
      for (const id of Object.keys(state.types).sort()) {
        if (!known(active(state.values,id,name),name)) continue;
        const value = known(read(state.values,id,'identity'),id+'/identity');
        check(!seen.has(value),'E_CONFLICT',[name,seen.get(value),id].join('/'));
        seen.set(value,id);
      }
    }
  }
  function authorize(action,id) {
    for (const name of guards.get(action) ?? []) {
      check(!known(active(state.values,id,name),name),'E_PREVENTED',name);
    }
  }
  function neighbors(id, {via,direction}) {

    const ids = new Set();
    for (const [a,b] of state.edges[via] ?? []) {
      if (direction === 'out' && a === id) ids.add(b);
      if (direction === 'in' && b === id) ids.add(a);
    }
    return {ids:[...ids].sort(), complete:predicates[via].coverage === 'complete'};
  }
  function completeNeighbors(id,path) {
    const {ids,complete} = neighbors(id,path);
    return complete ? ids : unknown;
  }
  function read(values,id,key) {
    const p = lookup(predicates,key,'predicates');
    fits([lookup(state.types,id,'types')],p.subject,key);
    const effective = overlay(values,id,key);
    if (effective !== undefined) return effective;
    const row = Object.hasOwn(values,id) ? values[id] : {};
    const value = 'derive' in p ? evaluate(p.derive,{self:id},values) : Object.hasOwn(row,key) ? row[key] : unknown;
    if (value !== unknown) scalar(value,p.value,key);
    return value;
  }
  function evaluate(expr,env,values,prior) {
    if (typeof expr !== 'object') return expr;
    const evaluateHere = e => evaluate(e,env,values,prior);
    if ('active' in expr) return active(values,env.self,expr.active);
    if ('context' in expr) return Object.hasOwn(context,expr.context) ? context[expr.context] : unknown;
    if ('during' in expr) return state.periods?.includes(expr.during) ?? unknown;
    if ('within' in expr) return state.zones?.[env.self]?.includes(expr.within) ?? unknown;
    if ('exists' in expr) {
      const {ids,complete} = neighbors(env.self,expr.exists);
      return ids.length > 0 || (complete ? false : unknown);
    }
    if ('read' in expr) return read(values,env[expr.of],expr.read);
    if ('before' in expr) return evaluate(expr.before,env,prior);
    if ('count' in expr) {
      const {where = true} = expr.count;
      const ids = completeNeighbors(env.self,expr.count);
      if (ids === unknown) return unknown;
      let sum = 0;
      for (const it of ids) {
        const keep = evaluate(where,{...env,it},values,prior);
        if (keep === unknown) return unknown;
        if (keep) sum++;
      }
      return sum;
    }
    if ('all' in expr || 'any' in expr) {
      const decisive = 'any' in expr;
      const list = (expr.any ?? expr.all).map(evaluateHere);
      return list.includes(decisive) ? decisive : list.includes(unknown) ? unknown : !decisive;
    }
    if ('not' in expr) {
      const x = evaluateHere(expr.not);
      return x === unknown ? unknown : !x;
    }
    const [x,y] = (expr.eq ?? expr.gt ?? expr.lt).map(evaluateHere);
    if (x === unknown || y === unknown) return unknown;
    return 'eq' in expr ? x === y : 'lt' in expr ? x < y : x > y;
  }
  checkConflicts();
  const view = {
    get:(id,key) => read(state.values,id,key),
    active:(id,name) => active(state.values,id,name)
  };
  return {view,state,rules,triggers,evaluate,checkConflicts,authorize,overlay,completeNeighbors};
}

function known(value,at) {
  check(value !== unknown,'E_UNKNOWN',at);
  return value;
}

export function inspect(model,snapshot,context) {
  return runtime(model,snapshot,context).view;
}

export function preview(model,snapshot,command,limit = 128) {
  const {actions,eventTypes,predicates} = model;
  const {view,state,rules,triggers,evaluate,checkConflicts,authorize,overlay,completeNeighbors}
    = runtime(model,snapshot,command.context);
  const events = [], writes = [];
  const pending = [{action:command.action, args:command.args, cause:null}];
  while (pending.length) {
    const {action,args,cause,rule} = pending.shift();
    const a = lookup(actions,action,'action');
    check((a.access === 'rule') === (cause !== null),'E_ACCESS',action);
    check(events.length < limit,'E_LIMIT',action);
    const {roles,fields} = eventTypes[a.emit];
    check(Object.keys(args).length === Object.keys(roles).length + Object.keys(fields).length,'E_SIGNATURE',action);
    for (const [name,types] of entries(roles)) fits([lookup(state.types,lookup(args,name,action),action)],types,action);
    for (const role of Object.keys(roles)) authorize(action,args[role]);
    const prior = structuredClone(state.values);
    check(known(evaluate(a.requires ?? true,args,prior),action),'E_GUARD',action);
    const write = (id,value) => {
      check(known(overlay(prior,id,a.predicate),a.predicate) === undefined,'E_PROTECTED',a.predicate);
      scalar(value,predicates[a.predicate].value,a.predicate);
      if (!Object.hasOwn(state.values,id)) Object.defineProperty(state.values,id,{value:{},enumerable:true});
      writes.push({event:events.length+1, subject:id, predicate:a.predicate, value});
      state.values[id][a.predicate] = value;
    };
    if (a.operator === 'set') {
      const id = args[a.role];
      check(view.get(id,a.predicate) !== a.value,'E_NO_CHANGE',action);
      write(id,a.value);
    } else {
      const {from,to,amount} = args;
      scalar(amount,fields.amount,action);
      check(from !== to,'E_TRANSFER',action);
      const debit = known(view.get(from,a.predicate),from) - amount;
      const credit = known(view.get(to,a.predicate),to) + amount;
      write(from,debit);
      write(to,credit);
    }
    const event = {id:events.length+1, type:a.emit, args, cause, rule};
    events.push(event);
    checkConflicts();
    const scheduled = new Map();
    for (const name of triggers.get(a.emit) ?? []) {
      const r = rules[name];
      const ids = r.forEach ? known(completeNeighbors(args[r.forEach.from],r.forEach),name) : [args[r.source]];
      for (const self of ids) {
        if (r.subject && state.types[self] !== r.subject) continue;
        const env = {...args,self};
        if (!known(evaluate(r.condition,env,state.values,prior),name)) continue;
        const bound = Object.fromEntries(entries(r.effect.bind).map(([role,v]) => [role,env[v]]));
        const target = actions[r.effect.action];
        const slot = JSON.stringify([bound[target.role],target.predicate]);
        const previous = scheduled.get(slot);
        check(!previous || previous.value === target.value,'E_CONFLICT',[slot,previous?.name,name].join('/'));
        scheduled.set(slot,{name,value:target.value});
        pending.push({action:r.effect.action,args:bound,cause:event.id,rule:name});
      }
    }
  }
  return {state,events,writes,...view};
}
