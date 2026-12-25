# V0.7 · 前端质量引擎（原 V0.4）

## 设计目的

将质量治理从人工检查变为可执行、可回归、可审计的能力。WeaveFE 不替代 Chromium、Vite、axe-core 或 Coding Agent，而是组织证据、解释门禁、提供修复方向和复测机制。

源码 → Vite 构建 → 静态依赖及资源清单 + 本地 HTTP / Chromium → Performance API / CDP / axe → 质量报告与规则分析 → 质量门禁 → CI 证据及交付制品校验。

## 快速使用（生成的业务工程）

    pnpm install --frozen-lockfile
    pnpm --dir apps/agent-console exec playwright install chromium
    pnpm --dir apps/admin build
    pnpm exec weavefe quality run --app admin
    pnpm exec weavefe quality report --run-id <runId>

打开命令输出的 report.html。可通过 WEAVEFE_CHROMIUM_PATH 指定本机 Chromium 可执行文件；Linux Runner 可使用 playwright install --with-deps chromium。默认只启动临时 localhost HTTP 服务测试 dist。外部请求被阻断并计为网络错误；需要联网的业务应提供真实可控的测试替身。不可在测量中使用真实账号、敏感数据或生产服务。

## 配置

engineering/quality.json 配置应用完整包名、路由、视口、3–7 个独立浏览器上下文、等待时间、预算及可选 click/fill 步骤（CSS 或 Playwright 选择器；不得写入凭据）。Vite 应开启 build.manifest。模板默认测量后台应用，不强制其他应用接入。默认可访问性报告为观察项，团队可按明确基线启用 maxA11yViolations。

| 指标 | 计算依据 | 门禁规则 |
|---|---|---|
| initialJsGzipKb | Vite manifest 唯一入口与递归静态 imports，文件独立 gzip level 9，单位 KiB | 固定制品 |
| totalJsGzipKb | dist 所有 JS 文件独立 gzip | 固定制品 |
| maxRuntimeErrors | 未捕获 pageerror 事件 | 样本最大值 |
| maxNetworkErrors | 请求失败及 HTTP 400+，含被阻断外部资源 | 样本最大值 |
| maxA11yViolations | axe WCAG A/AA 自动检测的规则数，不是坏节点数 | 样本最大值 |
| lcpMs | PerformanceObserver，首屏交互前 | 全样本同侧才能通过/失败，跨阈值不完整 |
| cls | 无近期输入的 layout shifts，1 秒间隔/5 秒窗口最大会话值 | 同上 |
| maxLongTaskMs | PerformanceObserver 最长任务 | 同上 |

FCP、load event、Resource Timing、CDP Performance 数值、Playwright trace（无截图/源码/DOM 快照）和 CDP trace 均保留。axe 在性能指标冻结后运行；不把 axe 自身开销计入性能度量。不是生产监控，不提供标准 INP、真实用户 LCP/CLS、完整人工 WCAG 认证，不声称自动定位源码行。gzip 是制品估算，不是 HTTP 压缩传输结果。未测得的数据为 null。

## 回归

先保留通过的 baseline run，再在相同场景、环境、浏览器版本下配置 regression.maxBundleGrowthPercent 或 maxLcpGrowthPercent；执行：

    pnpm exec weavefe quality run --app admin --baseline <runId>

预算可调整而不改变场景身份。体积比较固定制品；LCP 比较样本区间，证据不足或交叉时不完整。配置回归门禁却未提供基线时阻断。CI 可通过 WEAVEFE_QUALITY_BASELINE 指定同一项目历史 runId（单应用演示），须提前受控恢复到 .weavefe/quality/runs。跨机器仅版本相同不能证明 CPU、系统负载等条件一致。清单是内容完整性核验，不是签名。

## 证据与 CI

每次运行产生 .weavefe/quality/runs/<runId>：
- report.json / report.html：结构化测量、门禁、问题与建议、离线工作台。
- bundle.json：制品 SHA-256、字节、gzip、静态入口。
- samples/sample-N.json：浏览器测量、错误、资源、axe、CDP。
- traces/sample-N.zip、traces/performance-N.json：Playwright / CDP 原始证据。
- integrity.json：内容摘要。

退出码 0/1/2（通过/失败/不完整）；无证据不判定通过。CI 在 engineering/ci.json 的 qualityWorkspaces 中启用，以受影响工作区为单位；质量任务依赖其他非质量任务并串行执行。CI 使用内置引擎、复制质量证据到 CI run 的 quality/，门禁重新校验证据摘要、Git HEAD 与交付制品文件清单；失败、缺失和不完整阻断，不允许 promote。现有 CI 要求干净 Git 工作区。GitHub Actions 安装匹配的 Chromium，将质量证据随 CI 目录上传。

## Agent 消费方式

Coding Agent 可直接读取报告 JSON、sample JSON、bundle JSON 后根据 evidence 路径进一步调查，无需内置 LLM、Schema 页面或强制执行脚手架。问题结构区分已观测事实、归因状态、候选假设、建议。没有足够证据不能宣称根因已确认。人工/Agent 调整代码后重新 build/run；回归对照用于验证变化。

## 限制

V0.7 使用离线报告；不实现历史趋势服务、在线 RUM、自动修复、源码 sourcemap/模块级体积归因、真实部署或全站自动爬行。默认测量静态资源与一条可配置路由；短窗口无法代表全生命周期。Playwright/CDP 追踪有开销，数值是同条件实验室观察；受控缺陷不构成普遍优化收益。
