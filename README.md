# Singularity

面向 macOS 和 Windows 的本地世界观创作工作台。[产品定位](docs/PRODUCT.md) · [界面规范](docs/DESIGN.md) · [整体架构](docs/architecture.md) · [技术规划](docs/tech-roadmap.md)

## M1 本地世界

首次启动进入演示工作台。点击左侧 **本地世界**，在 **新建本地世界** 中选择模板，填写名称和初始档案，点击 **创建本地世界**。重开应用会恢复上次所在世界和分支的最新版本。

| 模板 | 用默认档案试一次 | 预期结果 |
|---|---|---|
| 时间集市 | 林向钟表行会支付 12 日 | 双方余额从 40、10 变为 28、22。行会仍相信林有 100 日 |
| 最后的记忆 | 先让林离世，再让余离世 | 河神先消散，月神的神力先降至 1，再降至 0 并消散。日神未受影响 |
| 弑神之剑 | 选择月神，分别尝试普通铁剑、武器未知、弑神之剑 | 前两次分别阻止行动和提示信息不足。第三次触发陨落和天地同悲，神性永存，自愈消失 |
| 回声之海 | 从潮声向远音传递 3 弦 | 共鸣从 8、2 变为 5、5。可以反向转移，感应关系方向保持不变 |
| 空白世界 | 依次新增两个实体，再选择“建立关联” | 图谱出现有向边。可添加反向边，重复边和自环会被拒绝 |

1. 选择目标分支，点击 **预览变更**。图谱和左侧差异会显示待审结果，右侧列出行动触发的事件和规则。首次默认新建试演，拒绝不会创建分支。
2. 确认后可在正史与试演之间切换。**修订档案** 可改名和编辑已有信念。手动建档和修订保留世界时刻，每次行动推进一个模板时间单位。点击底部修订历史回看，返回最新版本后可继续编辑。
3. 点击左上角世界名打开 **世界库与归档**，可切换世界、创建新世界、导出或导入归档，也可返回演示工作台。

**当前边界**　每个世界有一条正史和至多一条试演分支。预置模板的角色和关系固定，空白世界使用通用实体和关联。弑神之剑的武器由作者为本次行动指定，尚无装备系统。待审预览保留在内存中，关闭后不恢复。AI、自动推演、分支采纳和自定义 WDL 编辑尚未接入。

**数据与归档**　SQLite 数据库位于 Electron 用户数据目录下的 `worlds.sqlite`。单世界 `.singularity` v2 明文归档包含模板标识与版本、模型、初始档案、角色信念、来源世界 ID、修订及分支头。可继续使用 0.0.2 的时间集市数据库并导入 v1 归档。导入会校验 SHA-256、模型和版本，使用内置模板顺序重放，创建独立副本。校验和只能检测内容变化。单份归档上限为 2 MiB 和 1000 个修订（含建档），未实现自动同步和合并。

## M0 演示工作台

按 1–5 切换关系图谱、规则依赖、因果时间轴、百科与视角、分支对照。可切换至“最后的记忆”“弑神之剑”或空白世界。右上角可估算角色规划请求上界。**标记为“演示数据”的工作台只使用原型示例，退出、重载或进入本地世界会重置示例。**

## 开发与验证

开发环境使用 Node.js 24.14.1 和 pnpm 10.32.0。首次安装和获取 Electron 运行时需要网络。macOS 打包需要 Xcode 命令行工具与 Python 3 编译 DMG 工具依赖。Windows 使用原生 Node.js 环境。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

开发命令先构建本地资源再打开桌面窗口。修改源码后重新运行。无需浏览器、HTTP 服务、模型凭据或 agy。

| 命令 | 作用 |
|---|---|
| `pnpm check` | 严格类型检查、三组参考测试、Vitest 和桌面构建 |
| `pnpm test:reference` | 运行 SQLite、WDL 和 Agent 协议参考测试，跳过用例会使检查失败 |
| `pnpm package` | 在当前平台生成可执行应用目录 |
| `pnpm make` | 构建应用及当前平台的 DMG 或 Squirrel.Windows EXE，输出到 `apps/desktop/out/make/` |
| `pnpm smoke` | 在 package 或 make 后运行，使用临时配置目录启动打包程序，检查隔离策略、离线重载、布局与关键交互 |
| `pnpm --filter singularity smoke --dev` | 在 build 后用开发运行时执行相同的界面检查 |

[CI](.github/workflows/desktop.yml) 在 macOS 和 Windows 分别安装、检查、打包和运行桌面测试。生成的安装包仅供开发验证，尚未接入发行签名和公证。

## 工程边界

- [主进程](apps/desktop/main/index.ts) 只通过 `singularity://workbench/` 提供打包后的入口与允许的资源。默认拒绝外部导航、新窗口和网络请求。
- [预加载脚本](apps/desktop/preload/index.ts) 提供版本查询及限定的 `worlds` 方法。主进程核对窗口、主框架、来源 URL 和参数，由原生对话框选择归档路径。契约见 [contracts](packages/contracts/src/index.ts)。
- [React 工作台](apps/desktop/renderer/index.tsx) 管理窗口布局、世界库和设置。演示模式下的五个视图及提案交互共用 [原型控制器](prototype/app.js)、[内置示例](prototype/data.js)和[样式](prototype/styles.css)。控制器在界面挂载后绑定一次，原型 HTTP 启动脚本不进入桌面包。
- [测试替身](tests/fixtures) 提供固定模型回复及逐行 JSON 子进程示例，供离线验证契约和失败处理。真实供应商协议及权限验证属于 M2。
- [本地工作台](apps/desktop/renderer/worlds.tsx) 从[模板注册表](packages/templates/src/index.ts)读取建档和行动配置，调用[应用层](packages/application/src/worlds.ts)，通过[结算适配器](packages/world-engine/src/settle.mjs)复用 WDL 内核。确认时复核基线并重算，使用 [SQLite 存储](packages/storage/src/database.ts) 在同一事务内写入提案、修订、事件和事实。
