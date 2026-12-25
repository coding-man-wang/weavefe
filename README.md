# WeaveFE · V0.8.3

面向人类开发者与 编程智能体（Coding Agent）的前端工程工具链。**不绑定 FE-Agent，不要求通过生成器编写代码，不内置大语言模型（LLM）。** V0.3 在工程治理及组件生态基础上增加框架无关 Agent Core、Vue 适配器、Agent UI 和可运行 Agent 控制台；V0.5 增加 Git 变更影响、增量验证、任务调度、发布门禁与可追溯制品；V0.7（原 V0.4）增加浏览器质量引擎、证据化规则分析与质量门禁；V0.6.1 提供外部 Agent Benchmark。

## 1. 环境

Node.js >=22.13（pnpm 11.25 要求；建议 Node 24 LTS，验证使用 Node 24），pnpm 11.25.0。包管理器由 packageManager 固定。Windows PowerShell 可在解压目录内执行以下命令。所有命令都是项目本地工具，不需全局安装 WeaveFE。

## 2. 从源码开发

```powershell
cd weavefe
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm test:e2e
```

pnpm build 在 release/ 打包 @weavefe/cli、create-weavefe，以及三个独立 Agent SDK。其他内部工具链模块不单独发布。pnpm test 会先构建，并执行 Node 测试；pnpm test:e2e 使用真正打包的 npm 文件，在临时目录创建全新工程并验证。首次需要访问 npm 包仓库（Registry）。

## 3. 直接创建用户工程（无需发布 npm）

```powershell
# 在源码仓库根目录，build 后执行；新目录必须不存在
node packages/create-weavefe/dist/index.js my-admin
cd my-admin
pnpm install
pnpm dev
```

也可以使用交付 ZIP 内 release/create-weavefe-0.8.3.tgz（在另一个临时 Node 项目本地安装，然后 pnpm exec create-weavefe my-admin）。生成的项目自带 .weavefe-tooling/weavefe-cli-0.8.3.tgz 并将它声明成开发依赖，完全不依赖尚未发布的私有包。日后正式发布才可以使用 pnpm create weavefe my-admin。

运行后使用 Vite 输出的本地地址。示例提供真实 Vue 订单列表、关键词和状态联合筛选、空状态；所有数据是模拟数据。五个真实组件来自独立共享 UI 包：PageHeader、MetricCard、StatusBadge、FilterBar、EmptyState。

## 4. 在生成的业务工程根目录

```powershell
pnpm doctor
pnpm context
pnpm check:arch
pnpm check:components
pnpm components search "订单 筛选" --json
pnpm components inspect filter-bar --json
pnpm dev:workbench
pnpm exec weavefe generate feature users --app admin --dry-run --json
pnpm exec weavefe generate feature users --app admin
pnpm verify
```

直接以 Cursor/Codex/人工创建 apps/admin/src/features/products/index.ts 也能被发现；生成器可选。查看 .weavefe/index.json；该目录被 Git 忽略，工程检查重新扫描当前源码，不读取旧索引做准入。JSON 查询：pnpm exec weavefe check architecture --json / pnpm exec weavefe context build --json。退出码：0 通过，1 规则错误或操作失败，2 架构检查不完整。脚手架与生成器不自动安装、不覆盖已有目录、不自动改路由。

## 5. 仓库结构

- packages/create-weavefe: 初始化入口；packages/cli: 项目级工具。
- packages/templates: 真实可运行的 Vue 后台管理模板、生成计划与执行。
- packages/contracts: 配置结构（Schema）、数据契约、安全路径与工程根识别。
- packages/project-indexer: 工作区、模块、文件抽象语法树（AST）和导入依赖。
- packages/policy-engine: 独立消费索引和规则的确定性检查。
- packages/component-registry: 组件契约、Vue API 提取、公开入口校验和确定性检索。
- 模板 apps/workbench: 真实组件可交互预览、属性控制、事件记录和组合示例。
- packages/agent-core：事件协议、状态机、流式传输、运行客户端。
- packages/agent-vue：Vue Composable 适配。
- packages/agent-ui：可复用运行检查、审批、Diff 和 Trace UI。
- 模板 apps/agent-console：Agent 协议演示控制台及模拟 SSE 服务。
- tests: 工具链测试；scripts/e2e.mjs: 真实生成工程验收。
- docs/ARCHITECTURE.md：总设计、决策和范围；docs/ROADMAP.md：后续路线；docs/TEST_REPORT.md：实际报告。

## 6. 组件工作台与 Agent 发现

生成项目执行 pnpm dev:workbench（另一个终端可运行 pnpm dev）。工作台从同一共享包读清单与真实组件，支持按名称/标签/场景筛选、属性编辑、事件查看和组合示例。CLI 通过源码核验组件契约，失败时不返回发现候选。详情见 docs/COMPONENT_SYSTEM.md。V0.1 旧项目原有命令仍可用，首次显式使用组件能力需要手动添加工程配置与清单；不要覆盖现有业务代码。

## 7. CI 与存量项目

工具链 CI 独立执行类型检查、测试、真实工程端到端测试（E2E）。生成项目 CI 执行 锁定依赖安装与完整工程验证。使用脚手架后需提交生成的 pnpm-lock.yaml（首次安装产生）和 .weavefe-tooling/ 中工具压缩安装包（tarball）。现有企业工程可以在符合受支持目录和别名约定时手动增加 engineering/*.json、项目级 CLI 依赖及 CI 命令；不需要重建。完整存量项目迁移、基线治理及自定义依赖解析器（resolver）插件留待后续。

## 8. 边界

静态分析支持约定的工作区源码目录（src）、@/ 路径别名、相对路径、已声明包的公开入口、TS/JS/Vue SFC 脚本中的静态 import/export/require 和字面量动态 import。不是通用打包工具的依赖解析器（bundler resolver）：任意 Vite 插件、计算动态 import、import.meta.glob、外部 SFC 脚本、样式依赖、宏生成依赖和运行时网络关系不在 V0.1 完整识别范围。未解析的受检代码依赖会产生检查不完整（incomplete）的结果，不能宣称全部通过。架构规则是工程约束，不是安全沙箱；需结合 CI 保护和人工评审。智能体适配指令（AGENTS.md 等）已生成，但没有用真实外部 Agent 执行质量 A/B 实验；不宣称 Agent 效率提升。npm 名称/命名空间未注册，包未发布。

## 9. 中文化约定

面向研发人员的说明、Agent 指令、模块说明、源码注释、CLI 自有提示、规则诊断消息和测试名称以简体中文为主。英文技术术语可保留中文解释；命令名、包名、文件路径、代码标识符、JSON 字段、规则编号、状态枚举和退出码保持英文原样，以保障自动化集成。依赖工具生成的原生帮助信息及错误、真实日志、MIT 许可证原文保持原样。

## Agent 前端 SDK（V0.3）

生成工程执行 `pnpm dev:agent`（Vite 输出的本地地址），通过真实 HTTP/SSE 演示协议体验断线重连、审批、Diff、Trace、取消和失败场景。Core、Vue、UI 三个 SDK 以独立本地 npm tarball 安装；不调用 LLM，不修改真实仓库。可导入 FE-Agent Harness inspect 工件只读展示。直接对接真实后端需要实现新协议与认证/授权桥接，尚未执行真实 FE-Agent API 联调。详见 docs/AGENT_SDK.md、docs/UPGRADE_V0.3.md。


## CI/CD 工程交付（V0.5）

在生成工程的干净 Git 提交上（先安装并提交 lockfile 与全部 .weavefe-tooling 安装包）：

```powershell
pnpm exec weavefe ci changes --base HEAD^
pnpm exec weavefe ci impact --base HEAD^
pnpm exec weavefe ci plan --base HEAD^
pnpm exec weavefe ci run --base HEAD^
pnpm exec weavefe ci gate --run-id <RUN_ID>
pnpm exec weavefe ci report --run-id <RUN_ID>
```

全量发布验证前执行 pnpm --dir apps/agent-console exec playwright install chromium，再执行 pnpm exec weavefe ci run --full。浏览器验证是 Agent 控制台受影响时的必要任务，不可用时失败阻断。第一版不接生产，test / staging 为验证同一制品与回滚指针的本地演示。GitHub Actions PR 使用 merge checkout 增量验证，push / 手动触发全量，手动触发可演示 staging。详见 docs/CI_CD.md、docs/UPGRADE_V0.5.md、docs/TEST_REPORT.md。

## 质量引擎（V0.7）

构建后执行 pnpm exec weavefe quality run --app admin；支持本地浏览器采集、Vite 资源分析、axe 自动检查、报告和 CI 门禁。先安装 Chromium。详见 [质量引擎](docs/QUALITY_ENGINE.md) 与 [升级指南](docs/UPGRADE_V0.7.md)。

## V0.8.3 npm 候选包与存量项目接入

新增五个统一版本的 npm 候选包、制品白名单与摘要校验、独立消费工程测试以及 `weavefe init`（只新增标准布局的架构配置）。新建工程保持 bundled 默认，可在实际 Registry 可用时选择 `--tooling registry`。发布及接入操作详见 [npm 产品化](docs/NPM_RELEASE.md)。当前不自动发布。
