# WeaveFE 项目研发指南

- 技术栈：Vue 3 + TypeScript + Vite，使用 pnpm 工作区（Workspace）。请在工作区根目录执行命令。
- 应用位于 apps/，跨应用共享组件位于 packages/ui。
- 业务模块自动发现范围为 apps/*/src/features/。每个业务模块通过 index.ts 暴露公开能力，模块外部使用公开入口。公共层（shared）不得依赖业务层；共享包（packages）不得依赖应用（apps）。
- 源码与已批准的 engineering/*.json 是事实和规则的权威来源；生成的 .weavefe/index.json 可以重新生成。需要时执行 pnpm context 或 pnpm exec weavefe context build --json 刷新事实索引；修改前检查实际源码。
- 可以直接创建文件，也可以执行 pnpm exec weavefe generate feature <name> --app admin；不强制使用生成器，不得覆盖已有模块。
- 使用 pnpm check:arch、pnpm lint、pnpm typecheck、pnpm test、pnpm build 验证修改。分析不完整时如实报告；不得绕过检查，也不得放宽规则以使修改通过。
- 未经明确评审，不得修改 engineering/policy.json 或 CI 检查规则。

- 新增 UI 之前先执行 pnpm components search "<关键词>" --json 与 pnpm components inspect <id> --json，并检查真实源码。
- 共享组件新增或 API 变更需同步 packages/ui/src/index.ts 和 registry.json；工程配置为 engineering/components.json。执行 pnpm check:components；检查不完整不可视作可复用证明。
- FilterBar 负责输入输出，业务状态与请求由业务模块管理。工作台预览不是测试或上线证明。

- Agent 控制台位于 apps/agent-console；SDK 的运行事实只由服务端事件决定。模拟服务禁止读写真实仓库或调用模型；暂停观察不等于取消后端任务。

- CI 任务必须绑定干净 Git HEAD。执行 pnpm exec weavefe ci plan / run，分析不完整时全量降级；任何必需测试（含浏览器）未通过均不得宣告门禁通过。未经审批不得修改流水线或工程规则。
