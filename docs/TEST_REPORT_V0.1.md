# WeaveFE V0.1.0 — 实际验证报告

**验证结论：V0.1 的确定性工具链与生成工程验收通过。** 未进行外部 Agent 实际调用、真实 GitHub Actions 云端执行、生产发布、Windows 本机或浏览器级 UI E2E；不宣称这些部分已验证。

## 环境
Linux 执行环境，Node v24.24.0、pnpm 11.25.0。真实 npm Registry 本地依赖安装，真实打包的 npm tarball。pnpm 11.25 至少要求 Node 22.13；推荐 Node 24。源码包包含 pnpm-lock.yaml、独立本地 tarball、报告与脚本。

## 结果
| 能力 | 实测结果 |
|---|---|
| 工具链 pnpm typecheck | 通过 |
| 工具链确定性测试 | 21 项通过 / 0 项失败 / 0 项跳过 |
| npm 压缩安装包打包 | create-weavefe 与 @weavefe/cli 各 1 个 |
| 独立安装项目初始化工具、真实创建新工程 | 通过（包含拒绝重复目录、仅预览（dry-run）） |
| 生成工程安装 / frozen-lockfile | 通过 |
| 生成工程代码规范检查（Lint） | 通过 |
| 生成应用及共享 UI 类型检查 | 通过 |
| 生成工程架构检查 | 通过（passed），0 个错误、0 个警告、0 条诊断 |
| 生成应用 Vitest | 3 项通过 / 0 项失败 |
| 生成应用生产构建 | 通过，Vite 7.3.8 |
| 真实交付包端到端测试（E2E） | 17 个命令检查，所有实际退出码等于预期 |
| AI/人工直接创建与生成器等价 | 相同源码得到相同 ProjectIndex 和 PolicyReport；直接新增、生成新增均可发现 |
| 违规及不完整诊断 | ARCH-001 退出 1；无法解析内部导入退出 2；移除违规文件后退出 0 |
| 指纹/新鲜度 | 源码变化、规则变化触发指纹变化；规则快照过期拒绝；符号链接产生 incomplete |

初始生成项目：1 个业务模块、13 个源码树文件（包括说明/样式等）、15 条提取的导入边（含外部/类型关系）。独立 E2E 中追加 users（生成器）与 products（手动），两者均被识别，最终 3 模块。以上为实际测试结果，不是模型能力或性能提升数据。

## 需求验收映射
- AC01 初始化与构建：E2E 创建、安装、verify。
- AC02 模块生成：E2E users。
- AC03 非法跨层：真实 ARCH-001 失败；单测覆盖 ARCH-002/003/005/007。
- AC04 循环依赖：真实运行时环路径；纯类型依赖环不阻断。
- AC05 索引：源码变化、规则变化、刷新结果。
- AC06 Agent 规范：生成四种指令入口文件与命令行 JSON 输出；**没有运行真实 Cursor/Codex/Claude/Copilot，待人工验证**。
- AC07 CI 检查：本地执行与 workflow 相同命令，错误退出码为 1 或 2；**未执行远程 Actions，也未配置 GitHub 分支保护**。
- AC08 正常构建测试：已通过。
- AC09/10/11 生成、直接创建、违规：通过真实脚本与对照测试；模拟直接写入，不等同于真实 AI 效果测评。
- AC12 存量工程：手工构造、未通过初始化器生成的多包仓库 测试实际通过，能够读取项目描述、发现模块并检查依赖；完整迁移与真实第三方企业仓库验证留后续。

## 已知限制及风险
1. 约定式静态分析不是完整的打包工具或 IDE 依赖解析器，支持 TS/JS/Vue SFC 脚本、配置 @/ alias 与 workspace 根入口。计算型动态导入（computed import）、import.meta.glob、外部单文件组件（SFC）脚本、未知内部依赖等输出诊断；CSS、运行时、任意自定义解析器（resolver） 未覆盖。非原子全量扫描，不能替代 Git 快照/并发锁。工程检查不等于安全沙箱。
2. 浏览器启动测试尝试失败：运行环境 Chromium 启动包装器存在但底层浏览器二进制缺失，Playwright 缓存也没有可执行文件。构建与订单筛选逻辑单测全部通过，但未做视觉回归、真实浏览器交互或截图。
3. 示例是最小业务后台：单页订单列表、本地模拟数据、共享 PageHeader，不包含登录、真实 API、完整路由/权限体系或完整组件库。
4. 未注册 npm 名称或命名空间、未向 GitHub 提交、未执行真正发布。交付使用本地真实 npm tarball，后续发布前确认名称。
5. 当前验证为 Linux。Windows 操作提供 PowerShell 命令但尚未实际测试；ESLint 9 被包仓库标识为已弃用（deprecated），后续选定兼容性验证后升级，非本版本功能失败。
6. CI、前端 SDK、组件 Registry 后续增强方向详见 ROADMAP，只有基础本地验证流程与 workflow 文件已实现。

## 复现
源码工程：pnpm install --frozen-lockfile、pnpm typecheck、pnpm test、pnpm test:e2e。示例工程：pnpm install --frozen-lockfile、pnpm verify、pnpm dev、pnpm context。证据：release/unit.log、release/typecheck.log、release/e2e-summary.json、release/e2e.log（临时目录已脱敏）。额外保留真实示例索引与规则报告 release/example-index.json、release/example-policy-report.json。模板 manifest 进入生成计划并不被复制进业务工程的测试也通过。

## 中文化回归验证

本次仅调整面向开发者的文档、模板内容、Agent 指令、CLI 自定义说明与规则诊断文本，并保持原有版本号、命令、配置字段、规则编号、退出码与 JSON 状态值。使用更新后的 npm 安装包重新生成示例，工具链类型检查通过，21 项测试全部通过，17 项端到端命令检查全部符合预期，生成应用的 3 项单测、生产构建均通过；最终示例含 3 个业务模块、16 个源码树文件、15 条导入边，架构检查无错误或警告。第三方工具原始输出、开源许可证与协议标识保留原文。真实浏览器、外部 Agent、远程 CI 仍未验证。
