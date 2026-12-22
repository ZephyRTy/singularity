# Singularity 世界定义语言 WDL 0.2

本文保留原版语言和参考解释器。WDL 0.3 的扩展使用[独立属性 Schema](attributes.schema.json)。详见[引擎实现和表达式示例](../m3-runtime.md)。

设计草案 · [系统架构](../architecture.md) · [模型 JSON Schema](model.schema.json) · [弑神之剑](divine-sword.json) · [最后的记忆](last-memory.json) · [语义参考](reference.mjs) · [测试](wdl.test.mjs)

WDL 描述一类世界可以有哪些事物，哪些结论能从事实算出，哪些行为会改变事实，以及变化会引发什么后果。作者可以只用自然语言创作。Agent 把原话翻译为候选定义，编辑器把定义还原为可读规则和反例，世界内核负责执行。

## 1. 一条规则何时生效

一条规则由 **作用对象 subject、成立条件 condition、效果 effect** 组成。规则键是稳定 ID，label 是展示名。写了 on 就监听指定事件，省略 on 就按当前状态持续求值。没有层级、优先级或覆盖顺序。

| 规则 | 条件为真 | 条件为假 | condition 为 forever |
|---|---|---|---|
| 持续规则 | 立即提供效果 | 恢复底层值或解除限制 | 对每个匹配对象一直成立 |
| 触发规则 | 对本次事件的目标排入后续行动 | 仅跳过本次目标 | 每次匹配事件都排入行动，仍需通过行动校验 |

`"condition": "forever"` 在编译时等价于布尔常量 true。只有条件字段的整个值才有这一含义。比较式里的字符串 "forever" 仍是普通文本。forever 不授权修改历史，不会锁死模型版本，也不会让事件不停重放。

### 1.1 弑神之剑

> 只有弑神之剑能杀死神明。

[完整模板](divine-sword.json)把死亡定义为必须通过的行动 death。永生规则检查本次攻击使用的武器。用攻击前能知道的事实作条件，避免通过死亡结果判断是否允许死亡。

```json
{
  "label": "唯弑神之剑能破永生",
  "subject": "deity",
  "condition": { "not": { "eq": [{ "context": "weapon" }, "godSlayerSword"] } },
  "effect": { "prevent": "death" }
}
```

| 本次上下文 | 永生是否成立 | 预览死亡行动 |
|---|---|---|
| 普通武器或明确无武器（示例约定 none） | 是 | E_PREVENTED，无事件 |
| 缺少武器信息 | 未知 | E_UNKNOWN，等待补充 |
| godSlayerSword | 否 | 解除这条限制，再检查其余限制和行动前提 |

即使手持弑神之剑，单纯查询也不会使神明死亡。成功执行 death 后，神明失去由在世条件授予的自愈能力，神性仍然存在。陨落事件 died 引发一次哀悼。下面两条规则共用 forever。

```json
{
  "divinity": {
    "label": "神性永存", "subject": "deity",
    "condition": "forever", "effect": { "property": "divine", "value": true }
  },
  "lament": {
    "label": "每次陨落均引发哀悼", "subject": "deity", "on": "died",
    "condition": "forever", "effect": { "action": "mourn", "bind": { "god": "self" } }
  }
}
```

### 1.2 最后的记忆

> 神明的力量来自信徒的记忆。当最后一个记得它的人死亡时，神明也会消失。

这句话没有指定力量曲线、谁算信徒、遗忘是否等同于死亡。示例采用下列解释。实际创作中，Agent 应当把这些解释和原句一起提交给作者确认。

| 作者能读到的规则 | WDL 中的表达 |
|---|---|
| 每个记得神明且在世的人贡献 1 点神力，不另设信徒身份 | 沿 remembers 反向找人，筛选 alive，按实体 ID 去重计数 |
| 此世界的记忆关系列表完整 | remembers.coverage 为 complete。该承诺影响推演结果 |
| 只有死亡导致神力从正数变为零时，神明才消散 | 监听 died，比较该事件之前与之后的 power |
| 消散后仍可查神明的历史，不会因有人重新记起就自动复活 | 将 present 设为 false，保留实体 ID 和事件历史 |

#### 试演结果

林记得月神和河神，余只记得月神。日神从一开始就没有记忆者。初始三位神均存在。

| 步骤 | 月神 | 河神 | 日神 | 新增事件 |
|---|---|---|---|---|
| 初始 | 2，存在 | 1，存在 | 0，存在 | 无 |
| 林死亡 | 1，存在 | 0，消散 | 0，存在 | 林死亡 → 河神消散 |
| 余死亡 | 0，消散 | 0，消散 | 0，存在 | 余死亡 → 月神消散 |

日神这个反例很关键。“神力等于零”描述当前状态。“最后一位记忆者死亡”要求特定事件造成状态跨过阈值。若作者希望一切零神力的神明都消失，就需要覆盖初始化、遗忘、改写记忆等其他原因。这个版本只实现表中的解释。

#### 同一份定义的三种展示

- **作者视图**展示原句、解释、影响范围和反例。选中神力可以看到参与计算的人。
- **编辑器视图**展示依赖图和事件因果链。选中“河神消散”可以看到触发事件、神力 1 → 0 和规则 ID。
- **交换格式**采用带版本号的 JSON 表达式树，字段可以校验、比较和局部修改。展示文本从树生成。首版无需维护另一套脚本解析器。

```mermaid
flowchart LR
  R["记得 remembers"] --> P["神力 power"]
  A["在世 alive"] --> P
  D["死亡行动 die"] -->|设为 false| A
  D --> E["死亡事件 died"]
  E --> L{"最后一位记忆者？"}
  P -->|事件前后比较| L
  L -->|是| F["消散行动 fade"]
  F -->|设为 false| S["仍存于世 present"]
  F --> G["消散事件 faded"]
```

## 2. 定义与实例的边界

模板包的 `model` 即 WDL 文档，完整内容保存到 `world_model.spec`。包名、模板版本、默认时间单位留在外层。人物实例、角色信念、对话原文、世界时间、审批权限和运行预算分别属于事实、提案和运行环境。切换语言显示、移动图节点都不会改变规则。

| 标识 | 示例 | 用途 |
|---|---|---|
| wdlVersion | 0.2 | 选择语法和求值语义 |
| 模板 key + version | last-memory 1.0.0 | 确定模板发布内容 |
| world_model.id | m2 | 确定某世界实际采用的定义 |
| revision + tick | r8，第 17 日 | 确定故事版本和世界时刻 |
| 引擎构建版本 | 随运行记录 | 重放时定位算子实现 |

**最小合法模型**允许空世界。定义可以渐进增加。

```json
{
  "wdlVersion": "0.2",
  "entityTypes": {},
  "predicates": {},
  "eventTypes": {},
  "actions": {}
}
```

| 区域 | 语义 | 限制 |
|---|---|---|
| entityTypes | 定义可以独立引用的事物 | 实体属于一个类型，首版无继承 |
| predicates | 存储属性、实体关系、派生属性 | value 和 target 二选一 |
| eventTypes | 已发生事件的参与角色 roles 与标量参数 fields | 两个名字空间不能重叠 |
| actions | 产生变化的入口 | 每次成功执行产生一个指定类型的事件 |
| contextTypes | 声明一次预览可接收的上下文标量，可省略 | 未声明的字段报错，声明了但缺少值时为未知 |
| rules | 条件、持续效果与事件触发，可省略 | 每条规则绑定一个实体类型和一个效果 |
| views | 图谱或时间轴展示建议，可省略 | 不授予可见性或写入权限 |

定义键在各自区域内唯一，区分大小写。以英文字母开头，后续允许英文字母、数字、下划线，共 1 至 64 字符。`self`、`it`、`constructor` 和 `prototype` 为保留名。显示名可以用任意语言。导入层应在解析原始 JSON 时拒绝重复键。已有键改显示名保留身份，改键须迁移引用。

[时间集市](../reference/time-market.json)和[回声之海](../reference/resonance.json)是两个已知的早期包。兼容层只为这两个旧模型的内存副本补入 wdlVersion。其他缺失版本或使用未来版本的模型需要显式迁移。迁移时分别比较旧版和候选版的派生值、行动签名与受影响实体，在新模型版本上审批，不追溯触发历史事件。

### 0.1 兼容性

0.1 的 [最后的记忆](last-memory.json) 保留原始内容。编译器在内存中将 when 和 then 映射为 condition 和 effect，沿用 forEach 推导的目标类型。发布 0.2 版本时，显式添加 subject 并改名这两个字段。若原遍历目标包含多个类型，按目标类型拆成多条规则。0.2 的 Schema 不允许混用旧字段。模板包的版本号独立于语言版本。

## 3. 数据与表达式

### 3.1 存储值和派生值

- `integer` 使用安全整数范围 ±9,007,199,254,740,991，可指定 minimum、maximum 和 unit。单位按字符串精确匹配。首版不隐式换算，不处理浮点数。
- `boolean` 和 `string` 无单位。不把 1、空串或缺值自动转为布尔值。
- `subject` 与 `target` 是允许的实体类型集合。关系方向固定为主体 → 目标。基数 one 表示同一时刻最多一个值，many 表示可有多个不同的值。基数按认知主体隔离。
- `derive` 定义只读的单值属性。按指定版本、时刻和快照计算，可缓存。禁止通过行动或事实断言覆盖派生值。模型编译后建立反向依赖索引，事实变化只使受影响的缓存失效。
- 规则结算使用客观事实。某人相信林活着与林实际活着分别存储。图谱若展示角色认知，必须先裁剪输入再计算，并重新评估名单完整性，不能把隐藏实体的客观计数泄露给角色。

神力定义直接取自[示例模板](last-memory.json)。

```json
{
  "label": "神力",
  "subject": ["deity"],
  "value": { "type": "integer", "minimum": 0 },
  "cardinality": "one",
  "derive": {
    "count": {
      "via": "remembers", "direction": "in",
      "where": { "read": "alive", "of": "it" }
    }
  }
}
```

### 3.2 作用域与求值

| 表达式 | 返回值 | 语义 |
|---|---|---|
| 布尔、字符串、安全整数 | 对应标量 | 整数字面量无单位。除 condition 字段整体为 forever 外，字符串是文本 |
| `{"read":"alive","of":"it"}` | 标量或未知 | 从绑定的实体取单值属性。派生属性在自己的 self 下求值 |
| `{"count":{"via":"remembers","direction":"in"}}` | 无单位整数或未知 | 从 self 沿指定关系找邻居，按 ID 去重。可加布尔 where |
| `{"eq":[a,b]}` | 布尔或未知 | 类型和单位相同，严格相等 |
| `{"gt":[a,b]}`、`{"lt":[a,b]}` | 布尔或未知 | 同单位整数的大于、小于比较 |
| `{"context":"weapon"}` | 标量或未知 | 读取 contextTypes 声明的本次上下文 |
| `{"during":"night"}` | 布尔或未知 | 当前时段列表 periods 是否包含 night |
| `{"within":"holyLight"}` | 布尔或未知 | 当前对象 zones[self] 是否包含 holyLight |
| `{"exists":{"via":"remembers","direction":"in"}}` | 布尔或未知 | 沿关系发现一个目标即为真，完整集合为空才为假 |
| `{"active":"healing"}` | 布尔或未知 | 在同一 self 上判断另一条持续规则的条件，禁止引用触发规则 |
| `{"any":[a,b]}` | 布尔或未知 | 至少一项，任一为真则真，全假才假，其他情况未知 |
| `{"all":[a,b]}` | 布尔或未知 | 至少一项，任一为假则假，全真才真，其他情况未知 |
| `{"not":a}` | 布尔或未知 | 未知取反仍为未知 |
| `{"before":a}` | 与 a 同型 | 在触发事件的行动写入前求值。仅用于触发规则条件，禁止嵌套 before |

表中的 a、b 代表子表达式。一个节点只做一种运算。读取必须显式写明目标，字符串不会被当成路径或代码执行。数值比较要求同单位，因此首版不能直接用无单位的 12 与带单位的寿命比较。转移数量的单位由事件字段提供。

| 所在位置 | 可用的实体变量 |
|---|---|
| 派生属性 | self 是正在计算的实体 |
| 行动 requires | 该行动事件声明的各个角色 |
| 持续规则 condition | self 是当前匹配 subject 的实体 |
| 触发规则 condition、effect.bind | 触发事件的角色，以及直接匹配或沿关系选中的 self |
| count.where | 外层绑定及当前邻居 it。嵌套计数仍从 self 出发，内层 it 遮蔽外层 it |

context、active、during、within 只能出现在规则条件中。宿主根据世界事实解析武器、历法和区域，再将结果传给内核。Agent 不能自行声明拥有弑神之剑。参考实现把 context 作为单次查询或整条预览因果链的固定输入，重新查询须重新提供。periods 和 zones[id] 是快照里的完整标签数组。空数组表示确认不匹配，未提供表示未知。引擎只核对标签，暂不计算星历或地理边界。

例如“夜间且不在圣光范围内时拥有自愈能力”可以写为以下持续规则。模板需声明 vampire 类型和单值布尔属性 regeneration。

```json
{
  "label": "吸血鬼自愈", "subject": "vampire",
  "condition": { "all": [{ "during": "night" }, { "not": { "within": "holyLight" } }] },
  "effect": { "grant": "regeneration" }
}
```

### 3.3 未知和空集合

缺失标量产生运行期的 Unknown，不写作 JSON null。缺失必需参数、引用无效、值类型不符属于错误。关系的 coverage 由作者按关系类型声明，默认 partial。

| 情况 | 结果 |
|---|---|
| complete，确认关系集合为空 | count 为 0，forEach 无目标 |
| partial，即使已有部分记录 | 精确计数未知，要求穷举的 forEach 暂停 |
| complete，任一邻居的筛选结果未知 | 精确计数未知 |
| 条件或候选范围最终未知 | 查询返回 unknown。若行动、触发或约束验证需要明确结果，E_UNKNOWN 撤销整次因果链 |
| 条件为假 | requires 拒绝该行动。触发条件跳过该目标，持续效果解除 |

例如余的生死尚未录入，不能据此认定林是最后一位记忆者。预览应返回“余是否仍在世”这个缺口。作者可以补录事实，也可以仅保留文字设定。完整性声明只保证当前模拟范围内的记录，检索到的若干片段不能当成完整名单。

## 4. 行动、事件与规则

### 4.1 行动契约

行动由事件签名定义输入。一个角色允许的每种实体类型都必须满足对应谓词的主体要求。`access` 默认 intent，表示可作为根行动提议。rule 表示只能由规则触发。世界写权限仍由应用层检查。可选的 requires 在写入前求值。

| 算子 | 输入和约束 | 原子效果 |
|---|---|---|
| set | 事件恰有一个角色，无额外字段。role 指定角色，value 是定义中的合法常量 | 写一个单值存储属性。相同值拒绝重复触发 |
| transfer | 事件角色恰为 from、to，字段恰为正整数 amount。双方不同且余额已知，单位相同 | 同时扣减与增加，验证两端上下限和安全整数，保持总量。首版仅供根行动 |

例如“林死亡”使用 die 将 alive 设为 false，要求此前在世，成功后产生 died。记忆边保留用于追溯，神力计算只取在世者。写入 false 与结束一条事实不同，后者会让 alive 变成未知。

### 4.2 持续效果

| effect | 生效语义 |
|---|---|
| `{"prevent":"death"}` | 按行动键检查所有参与者，只要有一个匹配对象受到保护就阻止整次行动。根行动和后续行动均检查 |
| `{"property":"divine","value":true}` | 在有效视图中提供类型匹配的单值属性。禁止作用于派生属性 |
| `{"grant":"regeneration"}` | 对单值布尔能力提供 true，与同名 property 共享冲突检查。具体治疗行为由行动定义 |
| `{"constraint":"uniqueIdentity"}` | 模板须声明单值字符串属性 identity。匹配同一规则且条件成立的实体之间身份必须唯一。缺失报 E_UNKNOWN，重复报 E_CONFLICT |

底层存储只记录基础事实。有效值用于查询、派生计算、行动前提和规则判断。条件失效时重新读取原值，原值缺失则回到未知。受保护时禁止行动直接覆写该值。不同规则可以提供相同的值，提供不同值则报 E_CONFLICT，给出实体、属性和规则键。预览前和每次事件后检查冲突及身份唯一性。

prevent 只针对指定行动。模板作者应让所有死亡原因通过同一死亡行动结算，或为其他致死行动分别声明限制。身份约束针对故事内的身份，存储层仍独立检查实体 ID。

### 4.3 事件触发

```json
{
  "label": "最后一位记忆者死亡", "subject": "deity",
  "on": "died",
  "forEach": { "from": "person", "via": "remembers", "direction": "out" },
  "condition": {
    "all": [
      { "read": "present", "of": "self" },
      { "gt": [{ "before": { "read": "power", "of": "self" } }, 0] },
      { "eq": [{ "read": "power", "of": "self" }, 0] }
    ]
  },
  "effect": { "action": "fade", "bind": { "god": "self" } }
}
```

1. on 监听成功行动产生的事件。初始化、查询、作者修订、迁移和重放已落库事件都不主动触发。
2. 省略 forEach 时，事件中必须恰有一个角色允许 subject 类型。否则 E_BIND。指定 forEach 时，从事件前的 from 角色出发，沿指定方向取一跳邻居。out 从主体到目标，in 反向。结果按实体 ID 去重。两种情况都只处理实际类型匹配 subject 的实体。
3. condition 默认读取本次写入后、任何后续行动执行前的快照。before 读取同一行动写入前的快照，时间粒度小于一个 tick。
4. effect.bind 把变量绑定到下一个行动的事件角色。规则只能调用 access 为 rule 的 set，必须绑定全部角色。触发条件与行动前置条件分别检查。
5. 后续事件记录直接原因和规则键。正式存储使用稳定事件 ID 和 causes 数组。预览用局部序号和单个 cause 表示这一条直接因果边。

### 4.4 确定性和失败策略

一次根行动及后续行动构成一个原子操作。每次从先进先出队列取出一个行动，验证并执行，再按规则键、候选实体 ID 升序入队。排序使用 UTF-16 码元顺序，不依赖界面语言。相同时间的多个根行动由[模拟器](../architecture.md)排序，每次处理完完整因果链再进入下一个根行动。

触发条件在入队时冻结，持续限制和行动的 requires 在出队时重验。同一事件的后续行动试图对同一对象的同一属性写入不同值时返回 E_CONFLICT。重复的相同行动仍受 E_NO_CHANGE 检查。不会只留下部分事件。对同一 tick 的持久化仍合并最终事实片段，保留全部中间事件与顺序。

编译器在同一张图中检查派生属性、持续效果、active 和 read 的依赖，再独立检查事件触发图。即使某个条件恒假，也拒绝静态环路并报告路径。无环仍可能产生大量分支。参考预览默认最多处理 128 个行动，超限时失败。生产环境还需限制输入深度、候选数和查询工作量。首版不提供随机数、系统时间、外部调用、循环脚本和延迟行动。

## 5. Agent、编译器与存储的协作

```mermaid
flowchart LR
  U["原话"] --> P["候选定义与待确认解释"]
  P --> V["结构校验"]
  V --> T["名称解析、类型和依赖检查"]
  T --> X["试演与反例"]
  X --> C["作者审阅差异"]
  C --> M["新模型版本"]
  M --> K["执行已注册行动"]
```

**定义提案**包含稳定键、操作、作者原句、解释和测试场景。原句与待确认问题放在 proposal.source，定义变更放在 commands。应用层以现有世界模型为基础，先合成完整候选模型再验证。Agent 无法表达的规则保留为待实现文字说明，不能生成一个永远返回真的占位条件。

**行动提案**沿用已有扁平命令。适配器从命令移除 op 和 action，将剩余参数作为 args 传给语义参考。未通过校验的命令不能推进版本。

```json
{ "op": "act", "action": "die", "person": "lin" }
```

**预览**应同时显示事实变化、派生值变化、直接原因和审批位置。下面是示例的作者视图，面向角色的视图另行过滤。

| 对象 | 变化 | 解释 |
|---|---|---|
| 林 | 在世 → 死亡 | 根行动 die |
| 月神 | 神力 2 → 1 | 余还活着，条件不成立 |
| 河神 | 神力 1 → 0 | 原有唯一记忆者林死亡 |
| 河神 | 存在 → 消散 | lastWitness 触发 fade |
| 日神 | 无变化 | 不在本次死亡事件的候选范围 |

**诊断**建议输出 code、定义路径、关联实体 ID、消息和修复建议。结构错误先由 Schema 给出路径。语义参考抛出 code 和 at，遇到首个错误停止。

| 诊断 | 作者可以采取的修复 |
|---|---|
| E_PREVENTED / E_PROTECTED | 查看哪条持续规则阻止了行动或保护了属性 |
| E_CONFLICT | 核对冲突规则的条件、目标值或重复身份，不能靠调整顺序解决 |
| E_VERSION | 选择受支持的语言版本或先迁移模型 |
| E_REF / E_BIND | 补充类型、事件、角色或绑定 |
| E_TYPE / E_SIGNATURE / E_SCOPE | 核对关系方向、单位、事件参数和变量作用域 |
| E_CYCLE / E_WRITE | 拆开循环依赖，改写基础事实或派生公式 |
| E_UNKNOWN | 补录缺失事实或确认名单范围 |
| E_GUARD / E_ACCESS / E_NO_CHANGE | 检查行动前提、触发来源及重复写入 |
| E_VALUE / E_TRANSFER / E_LIMIT | 核对取值范围、转移双方或因果链规模 |

## 6. 验证与边界

在仓库根目录执行以下命令。Node.js 24 可直接运行语义与 SQLite 用例。结构测试还需能加载 Ajv，验证使用 6.12.6。缺少 Ajv 时测试会明确显示跳过该项。

```sh
node --test docs/reference/model.test.mjs docs/wdl/wdl.test.mjs
```

[参考实现](reference.mjs)演示已校验模型的类型检查与单次根行动预览。调用者先用 [Draft 7 Schema](model.schema.json) 校验模板的 model，再传入由客观事实构成的快照。types 存实体类型，values 存按实体分组的单值属性，edges 存按谓词分组的有向 ID 对。返回新快照、事件序列和读取派生值的 get。示例快照见[测试](wdl.test.mjs)。

### 示例调用

从仓库根目录用 Node.js 的 ES 模块模式运行下列代码。模型来自随附的已验证模板。inspect 只读查询，preview 返回独立快照、有序事件 events 和基础属性写入列表 writes。每条写入包含 event（本次预览内的事件序号）、subject、predicate 和 value。派生值与持续效果仅在查询时计算。两者均可用 active 查看持续规则是否成立。下面的 context 模拟宿主已核实武器的结果，保存在命令的独立字段中，不能混入 args。

```js
import pack from './docs/wdl/divine-sword.json' with {type:'json'};
import {inspect, preview} from './docs/wdl/reference.mjs';

const snapshot = {
  types: {moon:'deity'}, edges: {},
  values: {moon:{alive:true, divine:false, regeneration:false, mourned:false}}
};
const context = {weapon:'godSlayerSword'};
const view = inspect(pack.model, snapshot, context);
console.log(view.active('moon','divineImmortality')); // false
console.log(view.get('moon','alive')); // true
const result = preview(pack.model, snapshot, {action:'death', args:{god:'moon'}, context});
console.log(result.events.map(e => e.type)); // ['died', 'mourned']
console.log(result.get('moon','regeneration')); // false
console.log(result.get('moon','divine')); // true
```

这是语言设计的可运行样例，尚未接入从对话生成定义、版本化存储、授权和历史重放。它假定输入快照已完成引用、有效期及基数校验。关系在一次预览中固定。下一个扩展优先验证“遗忘”这种关系终止行动，再考虑按历法触发、延时事件、带单位的算术和更复杂的规则组合。
