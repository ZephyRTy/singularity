# Singularity 模型与 Agent 接入设计 v0.3

[Agent Runtime](runtime.md) · [整体架构](../architecture.md) · [技术路线](../tech-roadmap.md)

**首版 P0 支持 OpenAI API / 兼容网关、ChatGPT 官方订阅和 Google Antigravity 官方订阅。** 使用 Google AI Pro / Ultra 的个人用户可以仅连接本机官方 `agy` 完成创作任务，无需再配置 API Key。角色自主规划另选具备该能力的模型连接。已知行动的结算始终可以在本地进行。

**桌面应用可离线使用。** 启动、编辑、图谱查询、已知行动结算和归档无需登录，也不触发模型请求。只有使用联网 AI 时，桌面宿主才将任务所需的授权材料发送给所选服务或交给官方 agy。无需 Singularity 云账号或中转服务。

工作台分开显示执行方式与额度来源。每次任务固定使用用户选择的连接，遇到额度或授权问题先暂停。世界文件不绑定某一厂商、模型或账号。

以下为本地单人版设计。官方接口和资格依据本次核对的官方文档，接入和发布前复核。当前尚未完成真实账户授权与推理联调。

## 0.0.19 模型和思考强度

模型菜单绑定当前连接，选择模型或思考强度会更换话题。主进程验证发送参数，默认不覆盖服务设置。修改不会改写已保存的凭据或默认模型。服务拒绝时显示错误，用户决定是否改回默认值后重新发送。模型切换和连接错误见[本机诊断](runtime.md)。

- API 可手动输入模型 ID 或主动查询已配置地址的 `GET /models`。ChatGPT 仅使用官方授权返回的可见模型。按模型列表中的 `supported_reasoning_levels` 或 `supported_reasoning_efforts` 限制可选强度。缺少元数据时显示可尝试的级别，实际支持情况由服务确认。显式指定后发送 [Responses 推理参数](https://developers.openai.com/api/docs/guides/reasoning) `reasoning.effort`。
- agy 读取 `models`，只合并 ID 后缀与名称中的强度相符的版本。跟随默认时不传覆盖参数。Headless 传实际版本 ID，ACP 先依据 [agy ACP](https://antigravity.google/docs/ide/extensions/acp/) 的会话选项校验，通过 [session/set_config_option](https://agentclientprotocol.com/protocol/session-config-options) 设置模型，必要时设置 `thought_level`，确认生效后才提交任务。无法匹配选项时中止，不改用默认模型。

## 0.0.18 实现范围

[主进程](../../apps/desktop/main/agent.ts)维护一个活动连接，窗口只能经固定 IPC 入口配置、查询、取消和发起任务。启动时按本机设置尝试自动恢复一次。本机仅保留一个持久绑定，通过 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 加密后原子替换用户数据目录中的 `connections.bin`。加密失败时拒绝保存。状态只返回展示所需的账号、模型、地址或 CLI 路径等信息。凭据不进入世界数据库和归档。

`agent.startup` 在同一主进程中合并并发恢复，重载窗口只读取当前连接。恢复失败保留原配置，允许手动重试或清除。`agent.status` 仅读取状态，启动和恢复均不会调用创作模型或重发任务。

- 记住的 API 配置只在本机解密，首次发送或主动获取模型列表时才请求接口。未勾选保存时不会替换已有绑定。
- ChatGPT 仅在开启自动恢复后联网刷新必要的授权并读取可用模型。旧版绑定保留手动恢复，可在连接后切换设置。禁止在启动时自动拉起浏览器重新授权。
- agy 只保存委托方式和经加密存储的账号校验值。校验值取自登录状态中可唯一识别的邮箱，不向界面传递邮箱或校验值。自动恢复重新探测 CLI 路径、版本、能力和 Google 登录。发送前再次核对账号。状态不明或账号变化时阻止继续委托，不自动换号或切换服务。清除只影响本应用，不修改 CLI 登录。

三个入口共用本机组装的[短期上下文](runtime.md)。延续话题会向当前服务重发最近最多 6 轮的作者文字和回复正文或摘要。连接或模型变化后不复用。实体目录只对单次发送生效，对话正文可能包含已提及的实体。移除上下文标签只影响后续发送，无法撤回服务或 CLI 已收到的内容。

- [Responses API](../../packages/agent/src/responses.ts) 只接受 HTTPS 或本机回环 HTTP，禁止重定向，设置 `store: false`。网关需支持非流式 Responses 完整响应。用户输入的基址是密钥接收方，保存配置时不探测接口。
- [ChatGPT](../../packages/agent/src/chatgpt.ts) 使用[官方登录流程](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)及[套餐推理接口](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)。系统浏览器授权，本机临时回环端口接收回调，校验 state、PKCE、ID Token 与 nonce。回调通过校验后先加密保存签发的客户端 ID，令牌交换失败时保留注册信息，下一次登录用新的授权码和 PKCE 参数。只有身份、签名和授权范围校验通过才保存会话。模型列表读取失败时可恢复已保存连接。刷新令牌后按可见模型列表请求流式推理。只接受完整的完成事件。断开时尝试撤销授权，保留注册标识供同账号重新授权。
- [agy](../../packages/agent/src/agy.ts) 可选 [ACP 独立会话](https://antigravity.google/docs/cli/acp/) 或按[Headless 协议](https://antigravity.google/docs/cli/headless/)单次委托，探测 1.5.32 及以上版本、所需参数和登录状态。默认查找用户目录下的 `.local/bin`，macOS 另查 Homebrew 及 `/usr/local/bin`，Windows 另查本机 Programs 下的 Antigravity/bin。[Gemini API 模式](https://antigravity.google/docs/gemini-api/)也可能通过登录状态检查。自 0.0.8 起，登录探测与委托通过同一项进程级设置 `modelProvider: ""` 选择默认账号模式，不继承 API 密钥和网关环境变量，不写 CLI 配置。只有状态命令成功且报告 Google OAuth 才继续。用户自行核对当前个人套餐，应用无法据登录状态判断实际扣费来源。使用独立临时工作目录、受限环境、[会话权限规则](https://antigravity.google/docs/permissions/?tab=cli)和沙箱，监测工具事件。CLI 管理自己的登录、配置及历史。断开不执行全局登出。

「Continue with ChatGPT」沿用原注册的工作区。「切换账号或工作区」按[账号切换流程](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions#switching-chatgpt-accounts)在同一主机上发起新注册。已有保存的连接时拒绝覆盖。若已断开且保留了验证过的注册，切换成功前仍保留原注册。收到 `3p_login_workspace_scope_denied` 时返回 `E_GPT_WORKSPACE`，不自动重试。错误只显示在浏览器时，用户可取消等待并重新选择账号。切换仍需工作区允许授权。

本轮测试使用本机模拟 HTTP、模拟 CLI、模拟系统加密接口和本机 OAuth 回调，尚未验证真实账号完整流程、系统密钥库读写、远端撤销或 Windows 打包。以下章节描述首版目标，多账号并存和完整运行时仍待交付。ACP 使用独立临时目录，按 initialize、session/new、session/prompt 顺序提交一次委托。只拼接当前会话公开文本，拒绝客户端工具与权限请求，收到 end_turn 并正常退出后才解析草案。失败和取消均不切换通道或自动重发。

## 1. 设置界面

| 设置项 | 行为 |
|---|---|
| 添加连接 → 使用 ChatGPT 套餐 | 打开官方授权页。返回后区分“已登录”“已授权套餐”“需要重新授权”“用量受限” |
| 添加连接 → 使用 API Key | 选择 OpenAI 或兼容网关，显式指定协议与网关地址，保存专用凭据引用。显示费用承担方 |
| 添加连接 → Google Antigravity 官方订阅 | 检查本机 agy、ACP 支持与登录状态，由用户在官方 CLI 内选择个人套餐。展示当前执行方式及 CLI 已确认的账号信息 |
| 任务选择 | 先按任务类型过滤连接。不支持角色循环的连接标明原因。用户可以仅连接 agy，继续使用创作、手工编辑和本地结算 |
| 模型选择 | 先选连接，再从可用模型中选择。输入框旁显示连接名、模型和计费来源，提供管理用量入口 |
| 创作默认值 | 用户选择的连接，用于对话、设定提取和规则草案。可临时覆盖本轮 |
| 推演默认值 | 首次开始前明确选择连接、步数、角色数和总调用上限。只有连接支持角色规划时才可沿用创作连接 |
| 额度到限 | 默认暂停。显示已完成步骤、限制原因、管理用量和手动更换连接入口。未授权时不得切换计费来源 |

首次启用 ChatGPT 套餐时说明合格请求会消耗该账户的可用额度，用户可在 ChatGPT 管理使用限制。用户授权后也可能使用其可用积分，不能标成免费或无限。参见 [OpenAI 界面要求](https://developers.openai.com/siwc/ui-ux-guidelines)和[套餐与积分说明](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)。

### 建议用法

| 任务 | 初始建议 | 原因 |
|---|---|---|
| 完整创作任务，如设计魔法体系、审查设定矛盾 | Antigravity 官方 Agent，或内置创作 Agent 搭配 ChatGPT 套餐或 API | 选 agy 时由官方运行时完成任务，只导入最终候选结果 |
| 内置 Agent 的逐轮检索、提取和格式修复 | ChatGPT 套餐、OpenAI API 或已验证的兼容网关 | 由 Singularity 负责模型调用循环 |
| 少数角色的单步试演 | 已获授权的 Model Provider | 不要求用户为试用再配置 API Key |
| 多角色连续推演 | 推荐单独配置 API 预算，也允许在能力、授权和限额内选择 ChatGPT 套餐 | 多次模型调用可能占用日常创作额度 |
| 指定行动的结算、图谱查询、规则检查、历史重放 | 世界引擎在本地执行 | 已有结构化输入时无需模型调用 |

例如 10 个角色连续规划 20 步，每个角色每步至多一次决策，最多 200 次规划。若每次规划允许两次模型请求，预留上界为 400 次，仍受更小的全局调用预算约束。展示的是请求上界，不能将其换算成保证可用的套餐次数。重试和格式修复均计入上限。

## 2. 接入范围

| 连接类型 | 接入方式 | 使用边界 |
|---|---|---|
| OpenAI API | 用户提供项目 API Key，Node.js 侧调用 Responses API | 使用 API 项目账单及额度，独立于 ChatGPT 套餐授权。[官方快速入门](https://developers.openai.com/api/docs/quickstart) |
| ChatGPT 套餐 | Sign in with ChatGPT，用户单独授权合格的 Responses API 请求 | 按本地运行方式、账户、工作区和授权结果判断。商业收费或远程托管版本需另核对合作条件。[官方接入说明](https://developers.openai.com/siwc/token-sharing-open-source) |
| 兼容 API 网关 | 使用独立地址和专用 Key，首版以 Responses 协议为兼容目标 | 上线前验证模型可用性、输出完整性、取消和错误格式。未通过时关闭对应能力 |
| Antigravity 官方订阅 | Agent Provider 连接本机原版 agy。ACP 优先，Headless 用于显式单次委托 | 通过官方运行时使用个人套餐。不提取 OAuth 凭据、不共享个人额度、不用作通用模型代理。[Google 官方 FAQ](https://antigravity.google/docs/faq/) |
| Gemini API、Claude API（P1） | 首先评估各自官方 API | Anthropic 不允许第三方应用自行提供 Claude.ai 登录并代用户路由个人订阅请求。用户在原版 Claude Code 中自行登录属于另一种集成方式。[官方说明](https://code.claude.com/docs/en/legal-and-compliance) |

前四条为 P0，Gemini API 与 Claude API 为 P1，本地模型为 P2。ChatGPT 套餐凭据只发送至官方授权及推理端点，不跟随可配置的 API Base URL。兼容网关更换地址后重新绑定凭据，不转发其他连接的认证信息。Antigravity 登录凭据始终留在官方运行时。

## 3. 连接与任务绑定

```mermaid
flowchart TD
  UI["工作台选择任务、连接、预算"] -->|受限 IPC| Router["应用层 AI Router"]
  Router -->|内置创作或规划| Runner["Singularity Runner"]
  Runner <--> MP["Model Provider"]
  MP <--> API["OpenAI API / 兼容网关"]
  MP <--> GPT["ChatGPT 套餐"]
  Router -->|委托完整创作任务| AP["Agent Provider"]
  AP --> AGY["官方 agy · ACP 或 Headless"]
  AGY --> Import["接收最终答复或草案"]
  Import --> Check["本地协议、证据与权限校验"]
  Runner --> Check
  Check --> Review["作者审阅或引擎预览"]
```

**先选任务，再绑定执行器。** Model Provider 提供单次推理，由内置 Runner 控制后续调用。Agent Provider 接受一个边界清楚的任务，由官方 Agent 自己组织执行。Router 位于应用层，绑定完成后才构造输入。两条路径不能互相伪装，也不在失败时自动切换。

```ts
type ModelConnection =
  | { id: string; kind: 'openai-api'; label: string; keyRef: string }
  | { id: string; kind: 'compatible-api'; label: string; endpoint: string; keyRef: string }
  | { id: string; kind: 'chatgpt-plan'; label: string; registrationRef: string }

type AgentConnection = {
  id: string
  kind: 'antigravity'
  label: string
  executableRef: string
}

type TaskBinding = { deadlineMs: number; onLimit: 'pause' } & (
  | { provider: 'model'; connection: ModelConnection; task: 'author' | 'planner'
      modelId: string; maxCalls: number }
  | { provider: 'agent'; connection: AgentConnection; task: 'author'
      transport: 'acp' | 'headless'; maxDelegations: 1 }
)
```

这些类型仅用于宿主内部。工作台传连接 ID，桌面主进程解析已登记连接。Agent 输出不能指定可执行路径、启动参数、账号、计费来源或预算。若某次创作还要求自主推演，须为规划步骤独立绑定 Model Provider 并核验运行授权。无合适连接时保存创作成果，推演等待选择。

- **凭据隔离**。本机系统凭据库保存应用自管的 API Key 或 ChatGPT OAuth 凭据。Antigravity 连接只保存已验证的本机程序引用和显示配置。渲染进程不持久化密钥，日志、WDL、世界导出和 Git 不保存密钥。
- **绑定与恢复**。每个任务保存连接 ID、任务类型、传输方式、可获得的模型标识、用量和结束状态。更改默认值只影响新任务。换连接需重新确认数据范围，已封存的行动不重新生成。
- **用量显示**。API 估算费用标注定价版本，缺少费率时显示未知。ChatGPT 按连接统计请求。agy 按委托次数和时长统计，仅展示 CLI 实际报告的可用信息。一次委托可能包含多次内部调用，不能据此推算剩余订阅额度。

## 4. ChatGPT 套餐适配细节

1. 桌面主进程生成稳定且不含身份信息的 host ID。由系统浏览器完成 OAuth 授权码流程，使用 PKCE、state、nonce 和本地回调，校验返回身份与授权。本地回调仅在本次登录期间监听回环地址，只处理授权响应。完成、取消或超时后关闭监听，工作台不通过该端口提供任何功能。仅登录而未取得 `chatgpt.tokens.use.direct` 时不发推理请求。[授权流程](https://developers.openai.com/siwc/token-sharing-open-source) · [权限检查](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)
2. 按账号和工作区保存注册关系。刷新按注册串行，退出时先停止新请求，按官方流程撤销并清除本机令牌。不要导入浏览器 Cookie 或读取其他工具的登录文件。[会话管理](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)
3. 用当前授权读取 `GET /v1/models`。推理走官方 `POST /v1/responses`，使用 `store: false`、`stream: true`，按请求发送所需 input 和 instructions。收到 `response.completed` 后再解析完整 JSON。首个文本片段不能视为成功。[模型与推理](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
4. HTTP 套餐通道当前不传 `previous_response_id`、`background`、`max_output_tokens`、`temperature` 等未支持字段。历史由本地 ContextBuilder 组装，连续任务由本机调度器分步执行。Agent Runtime 的 maxOutputTokens 在此通道是本地目标，取消流不能保证精确封顶。若任务要求服务端强制单次输出上限，发出前提示该连接能力不足。[预览限制](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
5. 流开始前后都可能出现额度或权限错误。到限时暂停相关连接，提供官方管理用量入口。临时不可用可在原预算内退避，撤销授权需要重新登录，能力不支持时不得重复原始请求。[错误恢复](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)

## 5. Antigravity 官方订阅适配

### 5.1 接入边界

Google 允许第三方界面通过支持的协议运行未修改的 Antigravity，或把完整任务交给它作为子 Agent。禁止在官方运行时外复用其订阅凭据或把它包装成原始推理后端。参见 [Antigravity FAQ](https://antigravity.google/docs/faq/)。这里的授权和计量都归官方 CLI 管理。[Google AI Ultra 第三方应用计划](https://aistudio.google.com/docs/google-ai-plan-in-other-apps)属于另一条准入路径，首版不依赖该计划。

| 操作 | 首版路径 |
|---|---|
| “设计一套以记忆为代价的魔法体系，指出三个可能的漏洞” | 委托 agy 完成一次创作与分析，作者审阅结果 |
| “设计一个国家” | 委托 agy 返回 answer 手稿，待作者编辑、预览和落墨。整理图谱需另行发送 |
| “把这段设定整理成实体和关系草案” | 委托 agy 完成整项整理，返回候选 draft，走本地校验 |
| “让十个角色连续自主决策二十轮” | 调度器使用专门授权的 Model Provider，禁止逐次调用 agy 充当推理接口 |
| “按已经确认的计划支付 12 日寿命” | 世界引擎本地执行，无需重新请求 agy |

### 5.2 连接与执行

1. **探测与登录**。用户选择本机原版 CLI。桌面主进程检查可执行程序，使用 `agy acp --help` 探测能力，使用 `agy login --status` 检查登录。缺少 CLI 或登录时展示[官方登录指引](https://antigravity.google/docs/install/?tab=cli)，由用户通过 `agy login` 完成。登录成功只证明存在会话。需要用户在官方 CLI 核对当前账号与个人套餐，无法确认计费来源时显示“待核实”并暂停委托，不能把 API Key 或 Cloud 计费会话标成订阅。
2. **ACP 主路径**。桌面主进程使用固定参数启动 `agy acp`，经标准输入输出进行 JSON-RPC 通信。初始化并协商能力，创建隔离会话，提交任务，接收进度、权限请求和最终结果。每个任务创建新会话，切换世界、分支、视角或账号时不续用原会话。只使用协商成功的能力。[ACP 启动方式](https://antigravity.google/docs/cli/acp/) · [会话和权限](https://antigravity.google/docs/ide/extensions/acp/)
3. **Headless 单次路径**。使用官方 Headless 模式执行一项完整任务。公开样例可用 `agy -p` 与 `--output-format json`。私有正文使用 `agy --input-format stream-json --output-format stream-json`，经标准输入提交一个任务并读取最终 result。禁止把私有内容放进命令行或拼接 shell 命令。检查进程退出、结果状态、权限拒绝和最终 response。退出码 0 仍可能伴随工具未获授权，外层 JSON 也不证明内层符合创作协议。[Headless 输出和权限](https://antigravity.google/docs/cli/headless/)
4. **结果导入**。仅向 agy 提供用户选中的任务和经过视角过滤的必要材料。普通创作入口接受 answer、clarify、draft、form、chronicle 或 creation。修改提案时仅接受 amend、answer 或 clarify，逐项核对证据与实体。拒绝 tool、simulate、draftThenSimulate 和角色意图。结构化校验失败时保留可独立解析的正文，不能自动发起另一轮模型修复。
5. **权限与隔离**。使用独立临时工作目录、受控环境和最小能力，不传应用密钥、真实项目路径、世界库或写入工具。官方 CLI 自有权限规则可能自动允许操作，工作目录不能代替进程隔离。首版要求运行前验证可限制文件、命令及外部工具访问，禁止自动批准或全局放权。隔离不成立时阻止发送材料，提示用户检查配置。向用户说明委托内容可能进入官方 CLI 的会话历史。
6. **中断与恢复**。取消时停止接收结果并按协商能力取消会话，必要时结束本任务子进程。额度不足、授权失效、断流或超时都不提交草案，不自动改用 API 或改走另一种传输。若结果状态未知，保留任务记录并让用户决定是否再次委托。应用内断开连接不删除 CLI 共享登录状态。

## 6. P0 验收清单

- [ ] 固定响应与模拟子进程分别覆盖正常结果、登录缺失、权限拒绝、断流、超时、取消和额度到限。任何失败不得静默更换账号、传输或计费来源。
- [ ] OpenAI API 和兼容网关分别完成创作与规划校验。更换网关地址时不带出旧凭据。
- [ ] 在 macOS 与 Windows 安装包中验证授权完成、取消和超时后回调端口均已释放。主进程不向工作台回传令牌。
- [ ] ChatGPT 套餐完成仅登录、授权、撤权、工作区切换与模型目录验证。无 API Key 时能独立完成合格创作。
- [ ] 仅连接个人套餐下的官方 agy，在未配置任何 API Key 的情况下，分别通过 ACP 和 Headless 完成一次设定整理。作者确认前图谱与分支头均不改变，确认后只提交一次。
- [ ] 验证 CLI 已登录但计费来源无法确认、缺少 ACP、权限不足、Headless 退出成功但工具被拒绝、进程异常退出及迟到结果。均不得误报成功或重复委托。
- [ ] agy 创作后请求自主推演，未绑定规划连接时暂停。用户单独选择 API 或 ChatGPT 套餐后再启动。已封存的行动重放时两个执行器的调用数都为零。
