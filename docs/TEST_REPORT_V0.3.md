# WeaveFE V0.3.0 · 实际验证报告

## 1. 基线与环境

- 基于 GitHub `coding-man-wang/weavefe` 提交 `ac401f983013dc40786442908f02838ecbdd70a8`，复核 86 个文件的 Git blob 摘要，继承 V0.2 的 32 项测试。用户的 VS Code、Prettier、ESLint 规则未修改。
- FE-Agent 源码核对固定提交 `b009898f985f3a6b5764a8ad81d0a12bf36ea85b`，仅实现 Harness inspect 工件的结构化只读适配，不宣称已连接真实 HTTP 后端。
- Linux、Node.js 24.24.0、pnpm 11.25.0。使用实际 npm tarball、独立生成工程、真实 Node HTTP socket、Vue 组件和 Happy DOM（模拟 DOM）。未执行 Windows 本机验证。

## 2. 实际验收

| 验收项 | 结果 |
|---|---|
| 远程 V0.2 基线冻结安装、类型检查、测试 | 32 项通过 |
| V0.3 源码锁文件安装 / TypeScript | 通过 |
| 工具链测试 | 48 项通过（继承 32，新增 16） |
| Agent Core / Vue / UI npm 打包、CLI / create-weavefe 等 | 5 个包实际打包 |
| 生成工程安装（首次和冻结锁文件）与 verify | 通过 |
| 业务后台 / 组件工作台 / Agent 控制台 | Vitest 6 + 2 + 6 = 14 项通过 |
| 架构、组件检查及 lint/typecheck | 生成工程通过；5 个组件 |
| 三个独立应用生产构建 | 通过 |
| 端到端 CLI 命令（含预期失败） | 24 项预期和实际退出码一致 |
| Vite preview + 真实 HTTP/SSE | 读取生产构建 HTML；启动幂等；读取 12 条事件到待审批；提交准确审批；连续重放到第 20 条终态 |
| 根 ESLint 配置加载 | 补齐缺失的 typescript-eslint 后 --print-config 成功；未对历史仓库全量重排或宣称根 Lint 通过 |

## 3. 新增验证证据

- SSE 字节切分、中文 UTF-8、CRLF、多行 data、心跳及不完整帧；事件协议版本、类型、归属、顺序、重复、冲突、缺口均明确处理。
- reducer 纯函数重放，约束审批绑定提案 ID、摘要、仓库 revision。审批 HTTP ACK 不等于批准；未确认时只能重试原决策并复用请求 ID。拒绝审批不可宣告完成，终态不可回退。
- 断流后从最后成功接受的 cursor 重连、有限退避；旧连接迟到事件不得污染新运行；断流时不能审批；订阅快照与内部状态隔离；启动请求结果未知时用同一 requestId 重试。
- 生成工程使用真实 HTTP 服务验证 SSE 重放、审批拒绝、取消、验证失败；DOM 验证审批、断线按钮禁用和作用域销毁。
- FE-Agent inspect 工件按已核对的实际字段进行结构校验；测试使用契约 fixture，并非实际运行的真实用户工件。
- 回归组件契约漂移、发现候选拒绝、重复目录保护、直接/生成器创建模块、架构错误和不可解析依赖（退出码 1/2）。

## 4. 问题与边界

- 真实浏览器环境不可用：Chromium 启动包装器存在但实际浏览器二进制缺失，Playwright 浏览器未安装。已验证真实 Vue DOM 模拟交互、Vite 构建与真实 HTTP/SSE，不宣称完成视觉回归或浏览器 E2E。
- 演示服务只使用内存日志与固定流程（最多 50 次运行），服务重启丢失运行记录；未调用 LLM，未修改真实 Git 文件、执行真实测试或部署。真实后端转换、身份认证、权限与租户隔离、持久日志和生产恢复待实现。
- 前端只能验证协议和展示后端事实，不独立验证提案哈希或执行结果。FE-Agent inspect 不自动恢复工作流，工件没有独立来源证明。
- 生成工程沿用 ESLint 9（Registry 已标 deprecated）；Rollup 对 Zod 部分 PURE 注释给出非阻断警告，构建成功。根目录只补齐原有格式化配置所需依赖，完整代码格式化由研发人员另行执行。
- 未进行真实 LLM 质量 A/B、性能或效率收益评测，未发 npm、未改 GitHub、未执行远程 Actions。新增第三方依赖需结合企业的供应链管理策略。
- V0.4 质量引擎、V0.5 变更影响/增量 CI/CD、V1.0 作品集后续研发。

## 5. 复现

源码：`pnpm install --frozen-lockfile` → `pnpm verify`。示例：`pnpm install --frozen-lockfile` → `pnpm verify`，另开三终端分别执行 `pnpm dev`、`pnpm dev:workbench`、`pnpm dev:agent`，或构建后 `pnpm preview:agent`。

建议体验：正常审批 → 验证失败 → 拒绝 → 断流自动重连 → 等待审批时暂停和手动恢复 → 取消 → 工件导入。

日志：`release/typecheck.log`、`release/unit.log`、`release/e2e.log`、`release/e2e-summary.json`、`release/preview-smoke.log`。本报告及中文文档保存在 docs/；V0.2 历史报告保留。示例 ZIP 去掉 E2E 临时生成的 products/users 空模块以及本机编译缓存，使用安装包及锁文件重新安装即可。
