# WeaveFE V0.7.0 · 验收报告

测试环境：Linux x64、Node 24.24.0、pnpm 11.25.0、Playwright 1.56.1、Chromium 141.0.7390.0、axe-core 4.11.1。使用独立 Chromium 二进制，未修改系统 Chromium。真实浏览器与真实 Vite 构建；非模型评估。

## 验证结果

| 验证 | 结果 |
|---|---|
| TypeScript typecheck | 通过 |
| 源码测试 | 61/61 |
| 真实生成项目 E2E | 39/39 条命令；含增量/全量 CI、2 条 Agent 控制台浏览器用例 |
| CI 增量计划 | 7/7 任务通过 |
| CI 全量计划 | 15/15 任务通过；本地 test/staging 制品提升通过 |
| 制品篡改 | 门禁阻断；恢复后通过 |
| 质量报告篡改（另行真实执行 2 条 gate 命令） | 门禁阻断；恢复后通过 |
| 独立 Studio | 安装、冻结安装、后台构建、3 次浏览器采样通过 |
| 受控质量缺陷 | 4 组 × 3 次真实采样；通过/阻断/修复通过/不完整 |

## 受控实验

测试专用生成工程 quality-fixture。在同一初始源码上注入确定性大字符串、运行错误、404 请求、无可访问名称按钮和 1300 ms 长任务；移除所有注入代码后重建。最后仅删除 Vite manifest 模拟证据缺失。各组不是生产负载。可访问性原有 color-contrast 规则，因此本实验固定预算允许 1 条规则，注入缺陷出现第 2 条时阻断；不是“完全无 a11y 问题”。

| 指标 | 基线 | 缺陷 | 移除缺陷 | 缺 manifest |
|---|---:|---:|---:|---:|
| 初始 JS gzip (KiB) | 27.73 | 157.56 | 27.73 | 未知 |
| LCP 中位数 (ms) | 164 | 1412 | 140 | 116 |
| 最长任务中位数 (ms) | 99 | 1359 | 75 | 61 |
| 最大运行错误数 | 0 | 1 | 0 | 0 |
| 最大网络错误数 | 0 | 2 | 0 | 0 |
| 最大 axe 规则数 | 1 | 2 | 1 | 1 |
| CLS 中位数 | 0 | 0 | 0 | 0 |
| 门禁 | passed | failed | passed | incomplete |

缺陷组体积增幅 468.29%，六项门禁失败；修复组体积与基线 SHA-256 清单完全相同，体积回归 0%。LCP 未超本实验 2500 ms 预算；不将 LCP 变化作为确定的因果或通用优化收益。无 manifest 时入口体积与回归检查不完整。网络错误包括受控请求及浏览器产生的其他失败事件，计数依据原始样本。

Studio 首屏 JS 28392 B gzip (27.73 KiB)，3 次 LCP 为 432/124/108 ms，中位数 124 ms，CLS 均为 0，运行及网络错误 0；自动 axe 发现 color-contrast 观察项。性能指标包含测量工具开销与机器负载，不能等同真实用户体验。

## 复现

源仓执行 pnpm typecheck / pnpm test / pnpm build，安装匹配 Chromium 或配置 WEAVEFE_CHROMIUM_PATH 后执行 pnpm test:quality-demo。真实生成工程端到端需设置 WEAVEFE_E2E_BROWSER=1，且无现成 Chromium 时设置 WEAVEFE_E2E_INSTALL_BROWSER=1；CI 在增量任务前也需安装浏览器。

原始证据：quality-evidence ZIP，含 Studio、受控 4 组的 report.json/html、样本、bundle、CDP/Playwright trace、校验清单、两组 CI 质量报告和篡改/恢复记录。源包中含构建 tarballs；Windows 本机与 GitHub Actions 远程未实跑。V0.7 不提供 LLM、自动源码修复、生产 RUM、标准 INP 或完整模块级归因。
