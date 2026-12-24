# WeaveFE V0.5 · 智能 CI/CD 工程治理

## 1. 决策与问题
D01 GitHub Actions，核心 CLI 无平台依赖；D02 文件依赖反向传播 + Workspace 粒度验证；D03 无法确定影响时全量降级；D04 本地子进程与有界 DAG，不自建分布式 Runner；D05 全量制品校验与本地环境提升、回滚；D06 真实证据生成离线 HTML；D07 不内置 LLM，机器可读 JSON；D08 分层实现、逐层验证。V0.4 暂缓，现有架构、组件规则与测试复用。

## 2. 架构、输入输出和边界
| 模块 | 输入 | 输出 | 权限 / 证据 |
|---|---|---|---|
| planner.ts / Git | Git HEAD、基线 ref | changes、baseSha/headSha | 只读 Git；拒绝脏工作区，临时目录重建旧快照 |
| analyzeImpact | 新旧 ProjectIndex、Diff | impact | 反向文件边与声明包边取并集，影响不明则全量 |
| createTasks | impact、真实 manifest、engineering/ci.json | plan、Task DAG | 仅生成固定任务类别，不能从证据运行任意命令 |
| schedule / taskRunner | 重新生成的 plan | execution、logs | 真实 pnpm 子进程；依赖失败阻断；有界并发和超时 |
| collectArtifacts | 成功 build 的 dist | artifact-manifest、artifacts | 清理旧的未被 Git 跟踪的 dist，复制并核验文件集合与 SHA256 |
| verifyEvidence | 当前提交、运行证据 | gate | 重算计划、精确任务/退出码、日志摘要、文件摘要，不信任旧 gate.json |
| delivery.ts | passed gate + 完整制品 | 环境目录、current.json | test 后 staging，同一 runId+摘要；本地切换和回滚；无生产权限 |
| report.ts | 上述产物 | report.html | 完全离线，无网络、无假数据，文本转义 |
| CLI / GitHub | 用户命令 / CI event | 命令退出码、CI 工件 | 本地运行、GitHub jobs 调用，CI 平台负责 Runner、缓存及审批 |

```mermaid
flowchart TD
  G[Git clean HEAD + merge-base] --> D[Diff]
  G --> B[Base Index + Head Index]
  D --> I[Impact]
  B --> I
  I --> P[Plan & DAG]
  P --> X[Local Scheduler / Runner]
  X --> E[Execution + Logs]
  X --> A[Artifact Manifest]
  E --> V[Gate revalidate]
  A --> V
  P --> V
  V --> R[HTML & JSON]
  V --> T[Full artifact only: test → staging]
```

## 3. 分析与调度
- 基线由 git merge-base 计算；rename/copy 用 NUL 安全解析，旧/新路径均传播。旧快照在临时目录由 git ls-tree + cat-file 读取，不切换工作区。基线无效、超预算、旧索引失败、未解析依赖、根配置、包清单、锁文件、安装包及未知路径触发全量。
- 影响范围是声明依赖与静态文件边的保守并集。文件闭包为可解释事实，应用与共享包闭包决定验证粒度，不把文件级关联当作测试精确映射。构建型依赖需要产物时强制全量，任务依赖使用当前 HEAD 关系而不是历史并集。
- lint / architecture / components 每次全量；对受影响工作区执行其 typecheck / test / build / browser。typecheck 必须存在；应用必须有 test、build；配置的 browserWorkspaces 必须有 test:browser。不支持的项目约定拒绝规划，而非被静默跳过。未来 V0.4 可为 Planner 增加任务类别。
- DAG 拒绝循环与缺失依赖，默认 2 并发，上限 8。全局检查先行，构建依赖本工作区类型和测试；浏览器依赖本应用构建。任务失败后不运行其后继，无关任务仍可结束。
- 验证与发布分离：增量 gate 通过表示当前验证策略的所需任务通过，不表示全量可发布；完整 release 必须全量且所有应用 dist/index.html 存在。一次构建后复制同一文件集合，不重新构建以提升。回滚是本地指针切换。
- 退出码 0：命令成功 / 门禁通过；1：阻断、执行失败、参数或数据无效。V0.1 架构 CLI 的 incomplete 退出 2 由运行器记录为 failed，不能发布。

## 4. 使用方式
新生成工作区先 pnpm install，提交所有文件（含 lockfile、本地 npm 安装包），再提交业务变更。无需生成器创建模块。V0.5 不自动初始化或提交用户 Git 仓库；执行必须有干净 HEAD（不支持任意未提交快照）。

```powershell
pnpm exec weavefe ci changes --base HEAD^
pnpm exec weavefe ci impact --base HEAD^
pnpm exec weavefe ci plan --base HEAD^
pnpm exec weavefe ci run --base HEAD^ --concurrency 2
pnpm exec weavefe ci gate --run-id <RUN_ID>
pnpm exec weavefe ci report --run-id <RUN_ID>
# 完整交付
pnpm --dir apps/agent-console exec playwright install chromium
pnpm exec weavefe ci run --full
pnpm exec weavefe ci promote --run-id <FULL_RUN_ID> --environment test
pnpm exec weavefe ci promote --run-id <FULL_RUN_ID> --environment staging
pnpm exec weavefe ci rollback --environment staging
```

浏览器检查真实启动 Vite preview，用 Playwright 操作 Chromium，覆盖 SSE 启动、审批、断线恢复和拒绝。无浏览器时任务失败；不会把 DOM 模拟作为浏览器通过。根源码仓库完整回归可设置 WEAVEFE_E2E_BROWSER=1 及 WEAVEFE_E2E_INSTALL_BROWSER=1；本机已有兼容 Chromium 时可设 WEAVEFE_CHROMIUM_PATH 绝对路径（仅测试）。

## 5. 验证、产物与 CI 策略
每次 run 在 .weavefe/ci/runs/<runId> 下独占新建 changes.json / impact.json / plan.json / execution.json / logs / artifacts / artifact-manifest.json / gate.json / report.html。用浏览器打开 HTML，点击日志。环境指针在 .weavefe/ci/environments/{test,staging}/current.json。所有均为生成产物，不提交。
模板 CI 默认 PR 使用 GitHub checkout 的合并提交相对基线作增量，push/手动执行全量。浏览器任务存在才安装 Chromium。失败也上传已有工件。手动触发 full 后 staging job 下载前一 job 的工件、重新校验、提升；GitHub environment 的 required reviewers 与 branch protection 必须由仓库管理员配置，不在 YAML 中伪造人工审批。无生产 deploy、无 secret、无云账号。模板本地校验 YAML，不等同于远程 GitHub Actions 已运行；真实部署可通过独立企业 provider 接入。

## 6. 可信模型、边界
- 以受信 runner、受保护 CI 配置、正确安装的锁定依赖为前提；哈希和一致性校验是防误用、篡改检测，不是独立签名/远程证明；恶意操作者若可同时修改全部证据/工具仍需分支保护、受信工件存储、签名和隔离处理。
- Git status 拒绝未提交/未跟踪（非忽略）文件，限制 Git 根目录、禁止符号链接制品；不解析任意自定义构建插件、 ignored 本地配置与外部网络依赖。CI 建议干净独立 runner。基线快照 5000 文件、96MiB，有界失败降级。构建前删除 Git 未跟踪的约定 dist（再生文件），不删除源码。无跨进程锁 / 分布式事务；禁止多个 run 同时在同一业务工作区构建。Windows 子进程超时不保证终止所有后代。
- 任务计划基于支持的 pnpm Workspace/Vue 架构，不是完整 JS 运行时依赖分析，不能宣称所有任意项目的理论 100% 召回。
- Benchmark 是固定真实生成工程的局部变更，对照同 base/head、真实任务耗时；全量与增量包含不同检查数量，冷/热缓存与机器负载会影响时间，不外推企业收益。
