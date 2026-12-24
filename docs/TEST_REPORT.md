# WeaveFE V0.2.0 · 实际验证报告

## 结论与环境

V0.2 在中文版 V0.1 的工程治理基线之上实现组件契约、组件注册中心、组件搜索及独立工作台。测试使用 Linux、Node v24.24.0、pnpm 11.25.0，真实 npm tarball 与生成工程。组件运行验证采用 Vue SSR、Vitest 与 Happy DOM（DOM 模拟环境）。未执行真实浏览器视觉/E2E、Windows 本机、真实外部 Agent、远程 GitHub Actions 或生产发布。

## 验收结果

| 检查 | 结果 |
|---|---|
| 工具链锁文件安装、类型检查 | 通过 |
| 工具链测试 | 32 项通过，其中 21 项继承自 V0.1、11 项组件相关新增 |
| 两个 npm 安装包真实打包与独立安装 | 通过 |
| 新项目初始化、重复目录拒绝、预览 | 通过 |
| 真实生成工程锁定依赖、Lint、类型检查与架构检查 | 通过 |
| 注册中心检查 | 5 个组件通过，0 个违规、0 个诊断 |
| 生成应用测试 | admin 6 项、workbench 2 项，共 8 项通过 |
| 两个独立 Vue 应用生产构建 | 通过 |
| 端到端命令检查 | 24 项实际退出码与预期一致 |
| 真实直接创建与生成器创建的模块发现 | orders、products、users |
| 最终示例项目 | 27 个源码树文件、37 条导入边、3 个业务模块，架构 0 错误、0 警告 |
| 组件真实发现 | 搜索「订单 筛选」命中 filter-bar（确定性匹配分数 6，不是模型准确率） |

## 验证用例与设计证据

- 清单字段与实际 API 匹配，五个组件均通过；作者手动新增第六个组件并补充契约可自动发现。
- 虚构公开导出、路径穿越、属性/事件漂移、无效 preview 值、组件编号冲突、未登记公开组件均阻断；不支持的宏和间接公开出口必须标记不完整。
- 组件清单变化更新指纹；未配置组件能力的 V0.1 工程仍可以使用旧架构检查。发现命令在契约不一致时失败且不返回有效组件候选。
- 通过真实 Vue SSR 渲染共享组件；通过 Happy DOM 验证 FilterBar 的输入、筛选与重置事件顺序。
- 工作台实际挂载：按搜索词定位 FilterBar、控制属性、读取真实触发事件、重置属性、无结果提示；业务组合演示按数据筛选并重置。两项测试不是仅验证静态 HTML。
- 生成工程中实际执行 lint/typecheck/check:arch/check:components/test/build，另执行组件 list/search/inspect 与违规后的检查/搜索失败，再恢复清单通过；V0.1 架构错误、无法解析导入和模块生成冲突的退出码保持一致。
- npm 打包传输使用 _gitignore，初始化器还原 .gitignore；端到端测试确认真实生成工程存在忽略文件，不残留传输名。

## 本轮问题闭环

1. 工作台 JSON 的不同组件预览字段产生 TypeScript 联合类型，初次类型检查失败；明确契约包含 source 且可选预览字段允许缺失，复测通过。
2. 用 Node 的 SSR 方式直接挂载客户端组件会因渲染环境差异缺少 SSR 上下文；保留 SSR 静态渲染测试，将交互测试切换到 Happy DOM，验证真实事件与工作台功能。
3. npm pack 默认不包含模板原名 .gitignore；检查压缩包后采用传输名并在生成时恢复，补充单元与 E2E 检查。

## 局限和风险

1. 组件检查是受限静态分析；仅验证所支持的 inline TS Vue API、基本类型及公开入口。描述、标签、业务适用性由研发人员声明，未验证任意 Vue 属性类型、slots、v-model 宏、引用类型、自定义渲染或所有导入形式。工作台也并非 CI 检查器。
2. 组件发现为确定性词项匹配，不是语义检索；没有真实 Agent 复用率、准确率、成本或研发提效数据。
3. 已验证真实 Vue SSR、DOM 模拟交互和生产构建。环境 Chromium 启动包装器存在但实际浏览器二进制缺失，Playwright 浏览器未安装；没有做真实浏览器截图、视觉回归、完整无障碍评测和线上监控。
4. Linux 下通过，Windows 尚未复测。生成工程沿用 ESLint 9；包仓库已将其标为 deprecated，后续安排兼容性升级。示例订单数据为模拟数据。
5. 未访问或改动用户本地 Git 项目、远程分支、现有格式化设置，不自动发布 npm 或部署。
6. Agent SDK、质量引擎、增量 CI/CD、完整作品集属于后续阶段。

## 复现与证据

源码：pnpm install --frozen-lockfile → pnpm verify。示例：pnpm install --frozen-lockfile → pnpm verify；分别在两个终端执行 pnpm dev 和 pnpm dev:workbench。CLI 示例：pnpm components search "订单 筛选" --json、pnpm components inspect filter-bar --json、pnpm check:components。

证据位于 release/typecheck.log、release/unit.log、release/e2e.log、release/e2e-summary.json（临时路径脱敏）、release/example-index.json、release/example-policy-report.json、release/example-component-report.json、release/example-component-search.json、release/example-component-inspect.json。旧版本验证报告保存在 docs/TEST_REPORT_V0.1.md；V0.1 的旧交付包独立保留。
