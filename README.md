# Singularity

面向 macOS 和 Windows 的本地世界观创作工作台。[产品定位](docs/PRODUCT.md) · [界面规范](docs/DESIGN.md) · [整体架构](docs/architecture.md) · [技术规划](docs/tech-roadmap.md)

## M0 桌面预览

打开后进入“时间集市”。按 1–5 切换关系图谱、规则依赖、因果时间轴、百科与视角、分支对照。可以拖动节点、切换到行会视角、查看原文和试演差异。左上角可切换到“最后的记忆”“弑神之剑”或空白世界。右上角可查看离线状态和估算角色规划请求上界。

**演示数据只在当前窗口内存中生效，重载或退出即重置。** 提案、试演和反例结果由原型示例驱动，视角切换仅演示显示效果。尚未接入 SQLite 持久化、真实规则结算、归档、AI 或账号授权。请勿用这个版本保存正式创作。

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
- [预加载脚本](apps/desktop/preload/index.ts) 仅暴露 `window.singularity.describe()`。主进程核对窗口、主框架、来源 URL 和参数。返回版本、平台、打包状态与预览模式，契约见 [contracts](packages/contracts/src/index.ts)。
- [React 工作台](apps/desktop/renderer/index.tsx) 管理窗口布局、世界库和设置。五个视图及提案交互暂时共用 [原型控制器](prototype/app.js)、[内置示例](prototype/data.js)和[样式](prototype/styles.css)。控制器在界面挂载后绑定一次，原型 HTTP 启动脚本不进入桌面包。
- [测试替身](tests/fixtures) 提供固定模型回复及逐行 JSON 子进程示例，供离线验证契约和失败处理。真实供应商协议及权限验证属于 M2。
- M1 将接通 [WDL](docs/wdl/README.md) 与 [SQLite](docs/reference/schema.sql)，把示例操作逐步替换成应用层校验和提交。
