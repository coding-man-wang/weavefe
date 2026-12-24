# WeaveFE V0.1 基线 · 架构与开发规格

V0.2 在此基线上新增组件生态，详见 COMPONENT_SYSTEM.md；原有工程契约继续使用。

## 1. 产品目标与边界
WeaveFE 是前端工程工具链（Frontend Engineering Toolkit）：面向人类和 AI 的工程初始化、机器可理解事实、确定性质量治理；FE-Agent 是独立的 Python 编程智能体运行时（Coding Agent Runtime）。工具链不调用大语言模型（LLM）、不强制使用生成器，不取代现有企业需求协作、IDE 与 CI。采用生成路径开放、结果治理统一。新工程采用标准 Vue 后台多包仓库（Monorepo），存量工程可手动接入符合支持约定的能力，不要求重建；完整迁移工具后置。

## 2. 决策记录
| ID | 决策 | 理由 |
|---|---|---|
| D01 | Vue 3 + TS + Vite | 首选框架 |
| D02 | pnpm 多包仓库（Monorepo） | 统一开发与复用 |
| D03 | 默认业务多包仓库 | 一个真实后台应用（admin）、一个真实共享 UI 包 |
| D04 | 业务模块化 + 公开边界 | 减少跨层耦合 |
| D05 | 知识、事实索引、约束，不内置 LLM | 确定性优先、Agent 无关 |
| D06 | 标准 Vue admin 模板 | 先打通垂直切片 |
| D07 | create-weavefe 与 weavefe 分离 | 初始化与持续研发分离 |
| D08 | 本地真实模板 + 受控参数 | 可检查，无远程脚本 |
| D09 | ESLint + TS/Vue AST + 自研规则 | 复用成熟解析器；规则报告独立 |
| D10 | 全量扫描 | 新鲜事实优先，增量后置 |
| D11 | 新建文件不覆盖、支持预览 | 避免覆盖人类修改 |
| D12 | 基础 CI + 真实新工程测试 | 可信交付基础 |
| D13 | WeaveFE，create-weavefe，weavefe | 品牌与工具产品明确 |
| D14 | 生成器可选、自动发现为主 | 兼容人工/AI/既有企业研发 |
| D15 | AGENTS.md + Cursor/Claude/Copilot 入口、CLI JSON | 智能体无关（Agent agnostic），无专用运行时 |
| D16 | 本地 npm 压缩安装包交付 | 未发布也能独立安装，锁定业务项目版本 |

D07–D12 是在最后一次整体授权下采用此前推荐方案；具体依赖版本、规则编号、模板内容、产物路径由实现阶段确定。D13–D15 基于后续答疑。没有执行 npm 发布或创建远程仓库。

## 3. 研发与使用层级

```mermaid
flowchart TD
  A[create-weavefe] --> B[静态 Vue 模板 + 本地 CLI 安装包]
  B --> C[独立业务多包仓库]
  H[人工开发者 / 任意编程智能体] --> C
  G[weavefe generate 可选] --> C
  C --> I[项目索引器]
  I --> J[项目索引 + 依赖图]
  K[engineering 规则] --> P[规则引擎]
  J --> P
  J --> L[智能体按需读取事实]
  P --> R[架构检查报告]
  R --> CI[企业 CI / CLI]
```

CLI Node 进程运行于开发环境/CI；生成的 Vue 应用运行于浏览器；智能体 SDK、运行时不参与 V0.1。工具链开发仓库与业务仓库独立。create-weavefe 的发布文件内含模板和已打包的 @weavefe/cli；生成工程依赖本地压缩安装包。内部 contracts/indexer/policy/templates 随 CLI 一并打包构建，不要求独立发布。

## 4. 模块六类边界
| 组件 | 输入 | 输出 | 证据边界 | 权限边界 | 失败处理 |
|---|---|---|---|---|---|
| 项目初始化器（Creator） | 项目名称、模板 | GenerationPlan、项目 | 可读模板和包版本 | 只创建不存在的新目录 | 冲突拒绝、写失败清理已创建文件 |
| 模块生成器（Module Generator） | 模块名、目标应用 | 新模块公开入口和 README | 真实工作区及应用信息 | 不更新已有路由/业务文件 | 歧义或冲突拒绝 |
| 项目索引器（Indexer） | engineering 配置、源码、workspace manifest | ProjectIndex | 真实文件、包、导入关系（import）；业务语义来自说明 | 扫描只读 | 未解析、非字面量依赖等诊断 |
| 上下文命令（Context CLI） | ProjectIndex | .weavefe/index.json | 生成索引非权威；指纹用于关联快照 | 仅写生成式索引 | 非完整索引退出 2 |
| 规则引擎（Policy Engine） | ProjectIndex + Policy | PolicyReport | 来源与具体文件/依赖边 | 无文件写权限 | failed/incomplete/passed |
| CI | 对应代码版本（revision） 与项目依赖 | 代码规范、类型、测试、构建、架构检查结果 | 重新执行，不依赖 Agent 宣称 | 只读源码、无生产部署权限 | 强制检查失败阻断（需 CI 分支保护配置） |

## 5. 契约与数据流
项目配置（ProjectConfig）：schemaVersion/name/sourceDir/featureDir/publicEntry。架构配置（ArchitectureConfig）：appPatterns/packagePatterns/aliasPrefix；规则配置（PolicyConfig）：7 个规则的 error/warn/off。结构契约（Schema）使用 Zod 校验。模块不需要手动注册：features 下一级目录自动识别，index.ts 公开入口，README 人工/AI 声明业务职责。项目事实由源码扫描，不将 LLM 输出作为证据。

模板清单（Template Manifest）{ id, version, framework, variables, features } 由本地模板提供，不复制到用户工程。生成计划（GenerationPlan）{ operation, target, template?, entries[] }；对外预览只输出文件路径，实际写入使用 wx、目标目录独占创建。不覆盖、不修改现有路由；失败仅尽力清理已写文件，非完整事务/跨进程安全沙箱。

项目索引（ProjectIndex）{ schemaVersion, analyzerVersion, project, fingerprint, units, modules, files, dependencies, diagnostics }；所有路径 workspace 相对，fingerprint 包含有关配置、源码及版本。检查重新扫描；扫描末尾复核已读文件哈希与源目录文件列表，并记录独立 policyDigest 检查策略快照；不承诺在并发新增/删除文件情况下取得原子快照。CI 应在固定提交的工作区快照中检查。事实输入与规则配置分离；依赖图的边区分运行时依赖（runtime）和类型依赖（type），含导入行号及导入标识（specifier）。规则报告（PolicyReport）{ status, fingerprint, violations, diagnostics, summary }；存在 error -> failed，存在未覆盖诊断（且无 error）-> incomplete，否则 passed；warn 非阻断。

## 6. 工程规则
- ARCH-001 shared 禁止依赖业务/页面/app。
- ARCH-002 feature 禁止反向依赖 pages/app。
- ARCH-003 模块外部访问 feature 必须使用公开入口。
- ARCH-004 运行时循环依赖；全类型导入非运行时环。
- ARCH-005 packages 不得访问 apps；不同 app 不得直接访问彼此源码。
- ARCH-006 feature 需要真实 publicEntry。
- ARCH-007 跨 workspace package 通过公开包名导入，并声明依赖。

规则可配置；改变规则或测试应独立评审。工具没有权限替代企业分支保护（branch protection）。检查不完整不得伪装通过。没有实现复杂的自定义规则插件、任意 tsconfig/Vite resolver、动态匹配（glob）依赖、业务语义违规推断。

## 7. Agent 兼容与评测
以 AGENTS.md 为入口，生成 Claude/Cursor/Copilot 轻量适配文件；每个产品版本和权限不同，不能保证自动调用。MCP 与真实 Agent 对照测试留后续。项目索引不承担语义检索或上下文选择；FE-Agent/其他 Agent 自行消费。验证生成模块与直接创建模块均可自动被识别；这不等同于验证真实 LLM 的研发收益。

## 8. 性能与安全取舍
V0.1 全量扫描，路径受约束、禁止直接符号链接路径，无法覆盖的语法/解析范围诊断，不追求完整 IDE 解析器。绝对路径只用于 CLI 操作报告；索引使用相对路径。不内置 API key、登录、生产凭据。不自动安装依赖、部署、提交、发布。npm tarball 与依赖仅用于本地分发。后续可用 Git 代码版本、文件哈希、CI 制品摘要 形成完整证据链。
