# WeaveFE V0.5.0 · 智能 CI/CD 实际验收报告

## 基线和环境
- GitHub coding-man-wang/weavefe 固定提交 2f4221da1b2ccc281ada1a3443b29c21b8d74d8d（115 个基线文件，55 个 V0.3 变更/关键配置 blob SHA 逐个核验；其余来自此前已核验 V0.2 基线）。远程已有 fetch.bind(globalThis) 热修复；补充其回归测试，以及遗漏的根 package.json、tsconfig 配置。
- Linux、Node.js v24.24.0、pnpm 11.25.0、Git 2.56.1。临时本地 Chromium 158.0.8127.0 实际执行 Playwright；通过环境变量指定独立浏览器二进制，不加入业务依赖。未执行 Windows 本机、GitHub 远程 Actions 或生产部署。
- V0.4 暂缓；保留所有已实现组件、Agent SDK、架构规则。新增 CI Engine，生成模板的四个本地工具安装包以及初始化器升级为 0.5.0。

## 结果

| 验收项 | 实际结果 |
|---|---|
| 源码冻结安装、类型检查 | 通过 |
| 工具链测试 | 56/56（V0.3 49 项含 fetch 热修复 + V0.5 7 项） |
| 生成项目真实打包和安装、原 verify | 通过；三个应用构建、14 项应用测试 |
| E2E 命令退出码 | 39/39（含预期违规/失败命令） |
| 增量运行 | 6/6 任务通过 |
| 全量运行 | 14/14 任务通过 |
| Chromium 浏览器 | 2/2 Playwright 真实交互场景通过 |
| 制品提升 | 本地 test → staging，同一摘要 |
| 制品回滚 | 两个不同 Git 版本的合成 Git fixture，真实子进程和文件制品验证 |
| 门禁负例 | 真实失败、任务缺失、日志与制品篡改、源码 HEAD 变更、增量禁止发布均阻断 |
| GitHub Actions | 模板 YAML 本地语法解析通过，未运行远程 Actions |

## Benchmark：同一 Git 变更
基线 SHA：56eee308bd2899f0e6d8b7b607925ac12b98df8c

HEAD SHA：63059da9ac12363a8f39192184279d228ee36a4d

生成的独立 sample-admin 工程，真实 Git commit，只给 Admin 订单模块公开入口添加注释。两种计划相同并发 2；全局检查保留不变，全量还运行其他应用及浏览器门禁。实际计时仅执行任务阶段，不含安装、分析和报告生成。

| 指标 | 全量 | 增量 |
|---|---:|---:|
| 执行任务数 | 14 | 6 |
| 通过任务数 | 14 | 6 |
| 任务执行阶段耗时 | 41.49s | 14.33s |
| 构建应用 | 3 | 1 |
| 浏览器任务 | 有，2 项通过 | Agent Console 未受影响，未选择 |
| 发布范围 | 完整可提升 | 增量验证通过，不可完整发布 |

实测少执行 8 项任务（57.1%）；本次耗时差 27.16s。仅一次局部变更实验，缓存、机器负载、任务类型不同，不代表所有企业研发提效数值。

## 影响分析场景（以下仅验证实际 Git 上的计划，不执行每个场景的完整流水线）
| 场景 | 计划 | 任务数 | 影响工作区 |
|---|---|---:|---|
| 共享组件变更 | incremental | 10 | @sample-admin/admin, @sample-admin/ui, @sample-admin/workbench |
| 根锁文件变更 | full | 14 | @sample-admin/admin, @sample-admin/agent-console, @sample-admin/ui, @sample-admin/workbench |
| Git 基线不可用 | full | 14 | @sample-admin/admin, @sample-admin/agent-console, @sample-admin/ui, @sample-admin/workbench |
| 依赖解析不完整 | full | 14 | @sample-admin/admin, @sample-admin/agent-console, @sample-admin/ui, @sample-admin/workbench |


## 实际问题闭环
- 测试 fixture 无 lockfile 时新 pnpm 自动创建锁文件，正确造成脏工作区阻断。fixture 增加离线锁定安装并提交锁文件后复测通过。
- 首次制品复制预建目标目录与禁止覆盖冲突，改为仅创建父目录，再独占复制，补充制品采集失败原因；重新验证制品摘要、提升与回滚。
- V0.3 浏览器缺失导致无法实际验证 fetch。本次临时获得独立 Chromium，真实 Vite preview + HTTP/SSE + 人工审批及拒绝通过。
- 模板 CI YAML 由标准 YAML parser 验证语法；远程 GitHub 未推送，无远程执行证据。

## 局限及安全边界
1. 工作区依赖分析保守、全局 lint / architecture / components 始终执行，类型/测试/构建按工作区选择；不承诺任意项目或任意运行时依赖 100% 覆盖。无法解析的情况全量降级，但静态检查未完整仍阻断。
2. 真实 Git 提交为权威，拒绝非干净工作区；执行命令必须在可信 runner 和受信 CI 配置下。日志及制品摘要检测一致性，不等价于签名或不可伪造来源证明；不能抵御控制整套工作区、证据及工具的恶意操作者。
3. CD 仅复制本地完整制品并切换环境 pointer；不接云端环境，无生产发布、无分布式 Runner 和跨进程事务。GitHub staging required reviewers / branch protection 需要管理员配置。浏览器不可用时必要任务失败，不伪造通过。
4. 根配置和本地 SDK tarball 变更均全量降级。工作区存在构建型依赖需准备制品时保守全量。V0.4 性能/可访问性质量引擎未研发，Agent SDK 未连真实 FE-Agent。
5. 交付保持用户代码格式配置，不自动推送远程、不发布 npm、不部署生产。用户本机 Windows 待复测。

## 复现
源代码：pnpm install --frozen-lockfile → pnpm typecheck → pnpm test → 设置 WEAVEFE_E2E_BROWSER=1、WEAVEFE_E2E_INSTALL_BROWSER=1 后 pnpm test:e2e。已有兼容真实 Chromium 的环境可设置 WEAVEFE_CHROMIUM_PATH，避免重复下载。
业务工程：安装后自行初始化 Git、提交锁文件与安装包、再提交变更。执行 pnpm exec weavefe ci plan --base HEAD^、pnpm exec weavefe ci run --base HEAD^；全量前安装 Chromium，执行 pnpm exec weavefe ci run --full。通过报告路径打开 HTML；使用 --run-id 核验、提升和回滚。完整交付样例和各条日志均保留真实执行值。
