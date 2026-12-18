/* Authentic World Datasets & AI Connection Models from Singularity docs */

export const INITIAL_CONNECTIONS = [
  {
    id: 'conn-agy',
    kind: 'antigravity',
    label: 'Google Antigravity 官方订阅',
    transport: 'acp', // acp | headless
    status: 'verified', // verified | unverified | missing
    billingSource: 'Google AI Pro 个人订阅（官方 CLI 托管）',
    executable: '/usr/local/bin/agy',
    supportsAuthor: true,
    supportsPlanner: false,
    plannerBlockedReason: 'agy 仅用于完整创作委托，不充当逐轮角色规划推理接口',
    usageSummary: '本次会话委托 2 次 · 累计耗时 14.2s（不推算剩余套餐额度）'
  },
  {
    id: 'conn-chatgpt',
    kind: 'chatgpt-plan',
    label: 'ChatGPT 官方订阅',
    modelId: 'gpt-5.4',
    status: 'authorized', // authorized | login-only | limited
    billingSource: 'ChatGPT Plus 套餐额度（合格请求消耗可用额度，非无限）',
    supportsAuthor: true,
    supportsPlanner: true,
    usageSummary: '本次会话请求 4 次 · 可在 ChatGPT 管理使用限制'
  },
  {
    id: 'conn-openai-api',
    kind: 'openai-api',
    label: 'OpenAI API · 项目密钥',
    endpoint: 'https://api.openai.com/v1/responses',
    modelId: 'gpt-5.4-mini',
    keyRef: 'Keychain: singularity.openai.proj-01',
    status: 'ready',
    billingSource: 'API 项目账单（独立于 ChatGPT 套餐）',
    supportsAuthor: true,
    supportsPlanner: true,
    usageSummary: '本次会话 0 次调用 · 估算费用 ¥0.00'
  }
];

export const TEMPLATES = [
  {
    key: 'time-market',
    name: '时间集市',
    enName: 'Time Market',
    version: '1.0.0',
    wdlVersion: '0.2',
    tickUnit: '日',
    summary: '以可交易寿命为货币的城邦经济体，验证资源转移守恒、客观余额与行会信念隔离。',
    entities: ['人物 person', '行会 guild'],
    actions: ['支付时间 payTime (transfer)']
  },
  {
    key: 'last-memory',
    name: '最后的记忆',
    enName: 'Last Memory',
    version: '1.0.0',
    wdlVersion: '0.2',
    tickUnit: '纪日',
    summary: '神力派生自存活记忆者人数，最后一位记忆者死亡时触发神明消散，含零神力日神反例。',
    entities: ['凡人 person', '神明 deity'],
    actions: ['死亡 die (set)', '消散 fade (rule)']
  },
  {
    key: 'divine-sword',
    name: '弑神之剑',
    enName: 'Divine Sword',
    version: '1.0.0',
    wdlVersion: '0.2',
    tickUnit: '回',
    summary: '持续规则保护神明免于死亡，仅在上下文核实为弑神之剑时解除限制并引发哀悼因果链。',
    entities: ['神明 deity'],
    actions: ['死亡 death (set)', '哀悼 mourn (rule)']
  },
  {
    key: 'empty-world',
    name: '空白世界',
    enName: 'Blank Canvas',
    version: '0.2.0',
    wdlVersion: '0.2',
    tickUnit: '日',
    summary: '从最小合法空模型出发，通过自然语言对话或画布渐进定义实体、谓词与世界规律。',
    entities: ['渐进定义'],
    actions: ['按需声明']
  }
];

export function createInitialWorlds() {
  return {
    'time-market': {
      id: 'time-market',
      name: '时间集市',
      subtitle: 'Time Market · 模板 v1.0.0',
      modelVersion: 'm1',
      tickUnit: '日',
      activeBranch: 'trial-r1',
      activeTick: 1,
      perspective: 'author', // author | lin | guild
      perspectives: [
        { id: 'author', label: '作者客观' },
        { id: 'lin', label: '林' },
        { id: 'guild', label: '钟表行会' }
      ],
      branches: [
        { id: 'canon', name: '正史 Canon', headRev: 'r0', tick: 0, mode: 'canon' },
        { id: 'trial-r1', name: '试演 Trial', headRev: 'r1', forkRev: 'r0', tick: 1, mode: 'trial' }
      ],
      quickPrompts: [
        '如果林明天再支付 30 日会怎样？',
        '林向钟表行会公开自己的真实寿命余额',
        '新增设定：雾港时间当铺（行会），初始拥有 60 日寿命'
      ],
      nodes: [
        {
          id: 'lin',
          name: '林',
          type: '人物 · person',
          kind: 'entity',
          x: 38,
          y: 96,
          canonFacts: { timeCredit: '40 日', status: '自由民' },
          trialFacts: { timeCredit: '28 日', status: '自由民' },
          changedKeys: ['timeCredit'],
          derived: { solvency: '正常（高于下限 0 日）' },
          privateTo: ['author', 'lin'],
          beliefs: [
            {
              holderId: 'guild',
              holderName: '钟表行会',
              predicate: '可交易寿命',
              value: '100 日',
              discrepancy: '高估 72 日（正史偏差 60 日）',
              reason: '收到支付不自动揭示付款方余额，需独立观察或告知事件更新信念'
            }
          ],
          provenance: [
            { id: 'turn-01 → prop-01 → r0', desc: '作者建档确认：林初始拥有 40 日可交易寿命' },
            { id: 'run-01 → e1 → trial r1', desc: '第 1 日结算 payTime(12 日)：40 日 → 28 日' }
          ]
        },
        {
          id: 'guild',
          name: '钟表行会',
          type: '行会 · guild',
          kind: 'entity',
          x: 364,
          y: 96,
          canonFacts: { timeCredit: '10 日', registry: '钟楼账房' },
          trialFacts: { timeCredit: '22 日', registry: '钟楼账房' },
          changedKeys: ['timeCredit'],
          derived: { totalInWorld: '池内守恒 50 日' },
          privateTo: ['author', 'guild', 'lin'],
          beliefs: [],
          provenance: [
            { id: 'turn-01 → prop-01 → r0', desc: '作者建档确认：钟表行会库藏 10 日，且相信林有 100 日' },
            { id: 'run-01 → e1 → trial r1', desc: '第 1 日收款 payTime(12 日)：10 日 → 22 日' }
          ]
        },
        {
          id: 'e1',
          name: '支付寿命 · e1',
          type: '事件 · timePaid (第 1 日)',
          kind: 'event',
          onlyInBranch: 'trial-r1',
          x: 196,
          y: 312,
          canonFacts: {},
          trialFacts: { amount: '12 日', operator: 'transfer (守恒)', from: '林', to: '钟表行会' },
          changedKeys: ['amount'],
          derived: { ruleCheck: '余额充足 · 单位一致 · 总额不变' },
          privateTo: ['author', 'lin', 'guild'],
          beliefs: [],
          provenance: [
            { id: 'turn-02 → run-01', desc: '作者指令：试演明天林向行会支付 12 日，保留此世界线' },
            { id: 'engine · transfer', desc: '扣款 12 日且收款 12 日，未修改行会信念' }
          ]
        }
      ],
      edges: [
        { id: 'edge-member', from: 'lin', to: 'guild', label: '隶属于 · memberOf', style: 'canon' },
        { id: 'edge-pay-out', from: 'lin', to: 'e1', label: '支付 12 日', style: 'trial', onlyInBranch: 'trial-r1' },
        { id: 'edge-pay-in', from: 'e1', to: 'guild', label: '入账 +12 日', style: 'trial', onlyInBranch: 'trial-r1' }
      ],
      turns: [
        {
          id: 'turn-01',
          title: '回合 1 · 时间集市初始设定',
          meta: '正史 r0 · 第 0 日 · 已提交',
          narrative: '林是钟表行会的成员。他有 40 日可交易寿命，行会有 10 日，却相信林还有 100 日。试演一下明天林向行会支付 12 日的结果，保留这条世界线。',
          quoteRef: '消息 u1 · 原文溯源',
          quote: '「他有 40 日可交易寿命，行会有 10 日，却相信林还有 100 日。」',
          proposal: {
            id: 'prop-01',
            title: '提案 prop-01 · 初始档案与信念拆分',
            status: 'committed', // pending | committed | rejected | stale
            targetBranch: '正史 r0',
            edits: [
              { id: 'ed1', label: '林 · 可交易寿命（客观）', delta: '40 日', basis: 'stated', checked: true, evidence: '原文：他有 40 日可交易寿命' },
              { id: 'ed2', label: '钟表行会 · 可交易寿命（客观）', delta: '10 日', basis: 'stated', checked: true, evidence: '原文：行会有 10 日' },
              { id: 'ed3', label: '林 隶属于 钟表行会', delta: 'memberOf', basis: 'stated', checked: true, evidence: '原文：林是钟表行会的成员' },
              { id: 'ed4', label: '行会信念：林 · 可交易寿命', delta: '100 日（隔离存储）', basis: 'stated', checked: true, evidence: '原文：却相信林还有 100 日' }
            ]
          }
        },
        {
          id: 'turn-02',
          title: '回合 2 · 第 1 日支付试演与后续采纳提案',
          meta: '试演 r1 · 第 1 日 · 待审提案',
          narrative: '引擎已在独立试演分支 r1 完成第 1 日结算：林向钟表行会转移 12 日可交易寿命。正史仍冻结在 r0；同时检测到行会信念与客观余额已扩大至 72 日偏差。',
          quoteRef: '引擎裁决 · WDL transfer 守恒校验通过',
          quote: '林 40 日 → 28 日；钟表行会 10 日 → 22 日；总额 50 日守恒。行会信念仍为 100 日。',
          proposal: {
            id: 'prop-02',
            title: '待审提案 prop-02 · 采纳第 1 日支付并补充推断',
            status: 'pending',
            targetBranch: '正史 r0 → r1',
            edits: [
              { id: 'ed5', label: '执行根行动：payTime(林 → 钟表行会, 12 日)', delta: '40日 → 28日', basis: 'stated', checked: true, evidence: '来自试演分支 trial-r1 · 事件 e1' },
              { id: 'ed6', label: '钟表行会库藏同步入账', delta: '10日 → 22日', basis: 'stated', checked: true, evidence: '由 transfer 算子原子结算' },
              { id: 'ed7', label: '推断：行会因收到会费将林标记为「按期履约」', delta: 'inferred · 待勾选', basis: 'inferred', checked: false, evidence: 'Agent 推测，需作者显式勾选才可写入正史' }
            ]
          }
        }
      ],
      rules: {
        authorSummary: '可交易寿命为受下限（0 日）约束的可转移资源。任何支付行动必须通过 transfer 算子原子结算，角色信念不参与扣款校验。',
        flowNodes: [
          { id: 'r1', title: '客观余额 timeCredit', sub: '林 40日 · 行会 10日', x: 20, y: 58, tone: 'canon' },
          { id: 'r2', title: '转移算子 transfer', sub: '同单位 · ≥0 · 守恒', x: 302, y: 58, tone: 'trial' },
          { id: 'r3', title: '产出事件 timePaid', sub: '写入 e1 · 时间片 [1,∞)', x: 584, y: 58, tone: 'canon' },
          { id: 'r4', title: '角色信念 holder=guild', sub: '独立认知层 · 保持 100日', x: 302, y: 192, tone: 'belief' }
        ],
        flowEdges: [
          { from: 'r1', to: 'r2', label: '客观读取' },
          { from: 'r2', to: 'r3', label: '通过并写入' }
        ],
        sandboxTitle: '支付守恒与边界试算沙箱',
        sandboxOptions: [
          {
            id: 'pay-12',
            label: '支付 12 日（试演实况）',
            status: 'ok',
            code: 'OK · 守恒通过',
            detail: '林 40日 → 28日，钟表行会 10日 → 22日，产出事件 timePaid(e1)。行会信念不受影响仍为 100日。'
          },
          {
            id: 'pay-50',
            label: '支付 50 日（超额透支）',
            status: 'error',
            code: 'E_VALUE · 余额不足',
            detail: '客观余额 40 日低于请求支付 50 日（扣款后 < minimum 0）。即使行会相信林有 100 日，引擎严格按客观事实拒绝执行，且不向行会泄露真实余额。'
          },
          {
            id: 'pay-unknown',
            label: '付款方余额缺失（未录入）',
            status: 'unknown',
            code: 'E_UNKNOWN · 缺失客观余额',
            detail: '系统拒绝把未知余额假定为 0 日，暂停结算并提示作者补录林的客观 timeCredit。'
          }
        ]
      },
      timelineEvents: [
        {
          id: 'rev-r0',
          tick: '第 0 日',
          rev: 'r0',
          branch: '正史 Canon',
          kind: 'revision',
          title: '作者档案初始化（不触发事件）',
          summary: '创建实体 林、钟表行会；设定客观余额 40 日 / 10 日；记录行会信念 100 日。',
          cause: '作者确认提案 prop-01',
          diff: 'lin.timeCredit = 40日 · guild.timeCredit = 10日 · belief(guild, lin) = 100日'
        },
        {
          id: 'ev-e1',
          tick: '第 1 日',
          rev: 'trial r1',
          branch: '试演 Trial',
          kind: 'action',
          title: '事件 e1 · 支付寿命（payTime）',
          summary: '林向钟表行会支付 12 日可交易寿命，通过 transfer 守恒校验。',
          cause: '根行动 act:payTime · 来源 run-01',
          diff: 'lin.timeCredit: 40日 → 28日 · guild.timeCredit: 10日 → 22日（信念不变）'
        }
      ],
      wikiCoverage: [
        { predicate: 'timeCredit（可交易寿命）', cardinality: '单值 one', coverage: '客观唯一', note: '按认知主体隔离，支持 transfer 守恒转移' },
        { predicate: 'memberOf（隶属于）', cardinality: '多值 many', coverage: 'partial（局部）', note: '允许同时隶属多个行会，按目标去重' }
      ],
      compare: {
        ancestor: 'r0 · 第 0 日（正史基线）',
        rootActions: [
          {
            id: 'act-pay-12',
            label: 'payTime(林 → 钟表行会, 12 日)',
            tick: '第 1 日',
            checked: true,
            consequences: '产出事件 e1；林 40日 → 28日；钟表行会 10日 → 22日；行会信念保持 100日'
          }
        ]
      }
    },

    'last-memory': {
      id: 'last-memory',
      name: '最后的记忆',
      subtitle: 'Last Memory · WDL 0.2',
      modelVersion: 'm1',
      tickUnit: '纪日',
      activeBranch: 'trial-r1',
      activeTick: 1,
      perspective: 'author',
      perspectives: [
        { id: 'author', label: '作者客观' },
        { id: 'yu', label: '余（凡人）' }
      ],
      branches: [
        { id: 'canon', name: '正史 Canon', headRev: 'r0', tick: 0, mode: 'canon' },
        { id: 'trial-r1', name: '试演 Trial（林死亡）', headRev: 'r1', forkRev: 'r0', tick: 1, mode: 'trial' }
      ],
      quickPrompts: [
        '试演：下一步让余也死亡，验证月神消散而日神不变',
        '把余的生死状态设为未知，检查 E_UNKNOWN 诊断'
      ],
      nodes: [
        {
          id: 'lin-m',
          name: '林',
          type: '凡人 · person',
          kind: 'entity',
          x: 68,
          y: 95,
          canonFacts: { alive: '在世 true' },
          trialFacts: { alive: '死亡 false' },
          changedKeys: ['alive'],
          derived: { remembersCount: '记得 2 位神明' },
          privateTo: ['author', 'yu'],
          beliefs: [],
          provenance: [{ id: 'die(lin) → died', desc: '根行动 die 将 alive 设为 false，触发 lastWitness 规则求值' }]
        },
        {
          id: 'yu-m',
          name: '余',
          type: '凡人 · person',
          kind: 'entity',
          x: 68,
          y: 265,
          canonFacts: { alive: '在世 true' },
          trialFacts: { alive: '在世 true' },
          changedKeys: [],
          derived: { remembersCount: '仅记得月神' },
          privateTo: ['author', 'yu'],
          beliefs: [],
          provenance: [{ id: 'r0 初始设定', desc: '余仍在世，维持月神 1 点神力' }]
        },
        {
          id: 'river-god',
          name: '河神',
          type: '神明 · deity',
          kind: 'entity',
          fadedInTrial: true,
          x: 380,
          y: 64,
          canonFacts: { present: '存在 true', power: '1（派生）' },
          trialFacts: { present: '消散 false', power: '0（派生）' },
          changedKeys: ['present', 'power'],
          derived: { trigger: 'lastWitness 触发 fade' },
          privateTo: ['author'],
          beliefs: [
            {
              holderId: 'yu',
              holderName: '余',
              predicate: '存在状态',
              value: '未知（未记得河神）',
              discrepancy: '信息盲区',
              reason: '余从未记得河神，无从得知河神已消散'
            }
          ],
          provenance: [
            { id: 'e1: died(林)', desc: '唯一在世记忆者林死亡，神力 1 → 0' },
            { id: 'e2: faded(河神)', desc: '规则 lastWitness 跨阈值触发 fade，present 设为 false' }
          ]
        },
        {
          id: 'moon-god',
          name: '月神',
          type: '神明 · deity',
          kind: 'entity',
          x: 380,
          y: 215,
          canonFacts: { present: '存在 true', power: '2（派生）' },
          trialFacts: { present: '存在 true', power: '1（派生）' },
          changedKeys: ['power'],
          derived: { trigger: '条件不成立（余仍在世）' },
          privateTo: ['author', 'yu'],
          beliefs: [],
          provenance: [{ id: 'derive: power', desc: '沿 remembers 反向筛选 alive 去重计数：2 → 1' }]
        },
        {
          id: 'sun-god',
          name: '日神（反例）',
          type: '神明 · deity',
          kind: 'entity',
          x: 380,
          y: 356,
          canonFacts: { present: '存在 true', power: '0（派生）' },
          trialFacts: { present: '存在 true', power: '0（派生）' },
          changedKeys: [],
          derived: { counterexample: '未被林记得，不进入本次死亡候选范围' },
          privateTo: ['author'],
          beliefs: [],
          provenance: [{ id: 'WDL 反例校验', desc: '仅当事件导致神力从 >0 跌至 0 时触发消散，初始 0 神力不自动消散' }]
        }
      ],
      edges: [
        { id: 'lm-e1', from: 'lin-m', to: 'river-god', label: '记得 · remembers', style: 'trial' },
        { id: 'lm-e2', from: 'lin-m', to: 'moon-god', label: '记得 · remembers', style: 'canon' },
        { id: 'lm-e3', from: 'yu-m', to: 'moon-god', label: '记得 · remembers', style: 'canon' }
      ],
      turns: [
        {
          id: 'lm-turn-1',
          title: '回合 1 · 神力派生与最后记忆者规则',
          meta: '试演 r1 · 第 1 纪日',
          narrative: '神明的力量来自信徒的记忆。当最后一个记得它的人死亡时，神明也会消失。试演「林死亡」后，河神神力由 1 跌至 0 并连锁消散，月神降至 1 仍存在，初始无记忆者的日神作为反例保持存在。',
          quoteRef: 'WDL 0.2 · 规则解释与完整性承诺',
          quote: '「remembers.coverage = complete；仅当 died 事件使 power 从正数跨阈值归零时，排入 fade 后续行动。」',
          proposal: {
            id: 'prop-lm-1',
            title: '试演预览 · 林死亡的连锁因果差异',
            status: 'pending',
            targetBranch: '正史 r0 → r1',
            edits: [
              { id: 'lme1', label: '基础事实：林 · 在世 alive', delta: 'true → false', basis: 'stated', checked: true, evidence: '根行动 die(林)' },
              { id: 'lme2', label: '派生变化：河神 · 神力 power', delta: '1 → 0', basis: 'stated', checked: true, evidence: '反向记忆者筛选 alive 计数重算' },
              { id: 'lme3', label: '连锁触发：河神 · 存在 present', delta: 'true → false', basis: 'stated', checked: true, evidence: '规则 lastWitness 触发行动 fade' },
              { id: 'lme4', label: '派生变化：月神 · 神力 power', delta: '2 → 1（仍存在）', basis: 'stated', checked: true, evidence: '余仍在世，不满足归零条件' }
            ]
          }
        }
      ],
      rules: {
        authorSummary: '每个记得神明且在世的凡人贡献 1 点派生神力（remembers.coverage = complete）。监听 died 事件，仅当 before(power) > 0 且 after(power) == 0 时触发 fade。',
        flowNodes: [
          { id: 'n1', title: '关系 remembers', sub: 'coverage: complete', x: 20, y: 58, tone: 'canon' },
          { id: 'n2', title: '派生属性 power', sub: 'count(in, where: alive)', x: 302, y: 58, tone: 'canon' },
          { id: 'n3', title: '事件 died', sub: 'die 将 alive 设为 false', x: 20, y: 192, tone: 'trial' },
          { id: 'n4', title: '规则 lastWitness', sub: 'before(power)>0 ∧ ==0', x: 302, y: 192, tone: 'trial' },
          { id: 'n5', title: '行动 fade → faded', sub: 'present=false 保留历史', x: 584, y: 192, tone: 'danger' }
        ],
        flowEdges: [
          { from: 'n1', to: 'n2', label: '反向计数' },
          { from: 'n2', to: 'n4', label: '事件前后比较' },
          { from: 'n3', to: 'n4', label: 'on: died' },
          { from: 'n4', to: 'n5', label: '触发后续行动' }
        ],
        sandboxTitle: '名单完整性与未知状态反例验证',
        sandboxOptions: [
          {
            id: 'lm-complete',
            label: '名单完整（complete）· 林死亡',
            status: 'ok',
            code: 'OK · 连锁触发 fade(河神)',
            detail: '确认无其他隐藏记忆者，河神 power 1 → 0 成立，排入 fade；日神原本 0 不触发。'
          },
          {
            id: 'lm-partial',
            label: '名单不完整（partial）',
            status: 'unknown',
            code: 'E_UNKNOWN · 无法证明最后一人',
            detail: 'remembers 声明为 partial 时，精确计数未知，引擎暂停并撤销整次连锁，拒绝误杀河神。'
          },
          {
            id: 'lm-yu-unknown',
            label: '余的在世状态缺失（未知）',
            status: 'unknown',
            code: 'E_UNKNOWN · 缺口：余是否仍在世',
            detail: '月神记忆者列表中「余」的 alive 未知，power 无法确定，返回缺口等待作者补录。'
          }
        ]
      },
      timelineEvents: [
        {
          id: 'lm-e1',
          tick: '第 1 纪日',
          rev: 'trial r1',
          branch: '试演 Trial',
          kind: 'action',
          title: '事件 e1 · 林死亡（died）',
          summary: '执行根行动 die(林)，基础事实 alive 变为 false。',
          cause: '根行动 die',
          diff: 'lin.alive: true → false · moon.power: 2 → 1 · river.power: 1 → 0'
        },
        {
          id: 'lm-e2',
          tick: '第 1 纪日',
          rev: 'trial r1',
          branch: '试演 Trial',
          kind: 'triggered',
          title: '事件 e2 · 河神消散（faded）',
          summary: '由规则 lastWitness 在同一步内排队触发，河神 present 设为 false，实体历史保留。',
          cause: '直接原因：e1 (died) · 规则 lastWitness',
          diff: 'river.present: true → false'
        }
      ],
      wikiCoverage: [
        { predicate: 'remembers（记得）', cardinality: '多值 many', coverage: 'complete（完整承诺）', note: '影响神力精确计数与最后记忆者判定' },
        { predicate: 'power（神力）', cardinality: '派生只读', coverage: '实时重算', note: '禁止通过行动或断言直接覆盖' }
      ],
      compare: {
        ancestor: 'r0 · 第 0 纪日',
        rootActions: [
          { id: 'act-die-lin', label: 'die(林)', tick: '第 1 纪日', checked: true, consequences: '引发 died → faded 因果链；河神消散，月神神力 2 → 1' }
        ]
      }
    },

    'divine-sword': {
      id: 'divine-sword',
      name: '弑神之剑',
      subtitle: 'Divine Sword · WDL 0.2',
      modelVersion: 'm1',
      tickUnit: '回',
      activeBranch: 'canon',
      activeTick: 0,
      perspective: 'author',
      perspectives: [{ id: 'author', label: '作者客观' }],
      branches: [
        { id: 'canon', name: '正史 Canon', headRev: 'r0', tick: 0, mode: 'canon' },
        { id: 'trial-r1', name: '试演 Trial（弑神剑）', headRev: 'r1', forkRev: 'r0', tick: 1, mode: 'trial' }
      ],
      quickPrompts: [
        '用普通武器尝试执行 death(月神)',
        '在上下文核实为 godSlayerSword 后试演月神陨落'
      ],
      nodes: [
        {
          id: 'moon-ds',
          name: '月神',
          type: '神明 · deity',
          kind: 'entity',
          x: 220,
          y: 135,
          canonFacts: { alive: '在世 true', divine: 'true（恒真持续规则）', regeneration: 'true（在世授予）' },
          trialFacts: { alive: '陨落 false', divine: 'true（神性永存）', regeneration: 'false（自愈解除）' },
          changedKeys: ['alive', 'regeneration'],
          derived: { protection: 'divineImmortality（仅弑神剑可破）' },
          privateTo: ['author'],
          beliefs: [],
          provenance: [
            { id: 'rule · divineImmortality', desc: '持续规则：武器 ≠ godSlayerSword 时 prevent death' },
            { id: 'rule · divinity (forever)', desc: '神性永存：即使陨落，divine 仍为 true' }
          ]
        },
        {
          id: 'mourn-ev',
          name: '哀悼 · mourned',
          type: '触发事件 · lament',
          kind: 'event',
          onlyInBranch: 'trial-r1',
          x: 470,
          y: 230,
          canonFacts: {},
          trialFacts: { trigger: 'on: died (forever)', target: '月神' },
          changedKeys: ['trigger'],
          derived: { cause: '由 death → died 连锁引发' },
          privateTo: ['author'],
          beliefs: [],
          provenance: [{ id: 'rule · lament', desc: '每次神明陨落均引发一次哀悼事件' }]
        }
      ],
      edges: [
        { id: 'ds-e1', from: 'moon-ds', to: 'mourn-ev', label: 'died 触发 mourn', style: 'trial', onlyInBranch: 'trial-r1' }
      ],
      turns: [
        {
          id: 'ds-turn-1',
          title: '回合 1 · 唯弑神之剑能破永生',
          meta: '正史 r0 · 第 0 回',
          narrative: '只有弑神之剑能杀死神明。持续规则 divineImmortality 读取宿主核实的 context.weapon，切至「规则依赖」视图可即时测试普通武器、缺失武器与弑神之剑三种反例。',
          quoteRef: 'WDL 0.2 · 持续保护规则',
          quote: '「condition: not(eq(context.weapon, "godSlayerSword")) → effect: prevent("death")」',
          proposal: {
            id: 'prop-ds-1',
            title: '提案 prop-ds-1 · WDL 规则编译与三例验证',
            status: 'committed',
            targetBranch: '正史 r0',
            edits: [
              { id: 'dse1', label: '持续规则 divineImmortality', delta: 'prevent: death', basis: 'stated', checked: true, evidence: '普通武器报 E_PREVENTED，武器缺失报 E_UNKNOWN' },
              { id: 'dse2', label: '持续规则 divinity（forever）', delta: 'divine = true', basis: 'stated', checked: true, evidence: '神明陨落后神性不灭' },
              { id: 'dse3', label: '触发规则 lament（on: died）', delta: 'action: mourn', basis: 'stated', checked: true, evidence: '陨落自动排入哀悼事件' }
            ]
          }
        }
      ],
      rules: {
        authorSummary: '持续规则检查本次攻击上下文中的武器。Agent 不可自行声明持有弑神之剑，须由应用层从已确认事实中解析可信上下文。',
        flowNodes: [
          { id: 'd1', title: '可信上下文 weapon', sub: '宿主核实 · 缺值即未知', x: 20, y: 58, tone: 'belief' },
          { id: 'd2', title: 'divineImmortality', sub: 'weapon ≠ godSlayerSword', x: 302, y: 58, tone: 'danger' },
          { id: 'd3', title: '行动 death → died', sub: 'alive: false · 自愈解除', x: 584, y: 58, tone: 'trial' },
          { id: 'd4', title: '触发规则 lament', sub: 'on: died → 排入 mourn', x: 584, y: 192, tone: 'canon' }
        ],
        flowEdges: [
          { from: 'd1', to: 'd2', label: '上下文注入' },
          { from: 'd2', to: 'd3', label: '解除 prevent' },
          { from: 'd3', to: 'd4', label: '触发因果链' }
        ],
        sandboxTitle: '弑神之剑上下文反例试算器（实时 WDL 求值）',
        sandboxOptions: [
          {
            id: 'iron',
            label: '普通武器（ironBlade / none）',
            status: 'error',
            code: 'E_PREVENTED · 被 divineImmortality 阻断',
            detail: '永生保护成立，整次 death 行动被拒绝，无事件产生。月神保持在世与自愈能力。'
          },
          {
            id: 'missing',
            label: '缺少武器上下文（未提供）',
            status: 'unknown',
            code: 'E_UNKNOWN · 无法判定武器来源',
            detail: 'context.weapon 缺失时条件求值为未知，引擎中止行动并提示补录可信武器事实，绝不误判通过。'
          },
          {
            id: 'slayer',
            label: '弑神之剑（godSlayerSword）',
            status: 'ok',
            code: 'OK · 解除永生并产出 died → mourned',
            detail: 'divineImmortality 解除；alive: true → false，自愈 regeneration 失效，divine 保持 true，并触发哀悼事件 mourned。'
          }
        ]
      },
      timelineEvents: [
        {
          id: 'ds-ev1',
          tick: '第 1 回',
          rev: 'trial r1',
          branch: '试演 Trial',
          kind: 'action',
          title: '事件 e1 · 月神陨落（died）',
          summary: '可信上下文 weapon = godSlayerSword 解除永生限制，执行 death。',
          cause: '根行动 death · context.weapon = godSlayerSword',
          diff: 'moon.alive: true → false · regeneration(有效): true → false · divine: true'
        },
        {
          id: 'ds-ev2',
          tick: '第 1 回',
          rev: 'trial r1',
          branch: '试演 Trial',
          kind: 'triggered',
          title: '事件 e2 · 众生哀悼（mourned）',
          summary: '触发规则 lament (forever) 监听 died 自动排入并结算。',
          cause: '直接原因：e1 (died) · 规则 lament',
          diff: '新增事件 mourned(god: moon)'
        }
      ],
      wikiCoverage: [
        { predicate: 'alive（在世）', cardinality: '单值 one', coverage: '客观基础事实', note: '受 prevent(death) 规则间接保护' },
        { predicate: 'divine / regeneration', cardinality: '持续效果', coverage: '规则派生', note: '不持久化至基础事实，重载后由规则重算' }
      ],
      compare: {
        ancestor: 'r0 · 第 0 回',
        rootActions: [
          { id: 'act-death-moon', label: 'death(月神) [weapon=godSlayerSword]', tick: '第 1 回', checked: true, consequences: '月神陨落并触发 mourned；正史采纳时将重新核实武器上下文' }
        ]
      }
    },

    'empty-world': {
      id: 'empty-world',
      name: '未命名新世界',
      subtitle: '空白最小模型 · WDL 0.2',
      modelVersion: 'm0',
      tickUnit: '日',
      activeBranch: 'canon',
      activeTick: 0,
      perspective: 'author',
      perspectives: [{ id: 'author', label: '作者客观' }],
      branches: [{ id: 'canon', name: '正史 Canon', headRev: 'r0', tick: 0, mode: 'canon' }],
      quickPrompts: [
        '创建角色「阿岚」与「雾港议会」，阿岚拥有 100 枚记忆结晶',
        '载入「时间集市」模板快速体验'
      ],
      nodes: [],
      edges: [],
      turns: [],
      rules: {
        authorSummary: '当前世界采用最小合法空模型（wdlVersion 0.2），尚未声明实体类型、谓词与规则。',
        flowNodes: [],
        flowEdges: [],
        sandboxTitle: '规则沙箱',
        sandboxOptions: []
      },
      timelineEvents: [],
      wikiCoverage: [],
      compare: { ancestor: 'r0 · 第 0 日', rootActions: [] }
    }
  };
}
