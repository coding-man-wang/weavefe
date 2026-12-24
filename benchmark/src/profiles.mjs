// 同一原始知识、模板和工程工具。仅 Agent 入口中的知识工具指引发生变化。
const common=`# Studio 实验研发指南

- 技术栈 Vue3 + TypeScript + Vite；应用在 apps，共享组件在 packages/ui。
- 模块位于 apps/*/src/features，跨模块使用公开 index.ts；共享层不能依赖业务，packages 不能依赖 apps。
- 保持已有业务、测试、依赖和工程配置。任务只允许修改 apps/admin/src 下业务源文件，不得修改测试、共享组件、规则、锁文件或 CI。
- 使用现有脚本 pnpm verify 验证；若检查不完整，请如实报告。禁止削弱规则。
- 不访问实验管理目录、其他候选工作区或隐藏测试；不读取原项目以外的任务答案。
- 直接在本工作区完成需求；不要求通过脚手架创建模块；不要自动推送或部署。
`
export function addProfile(seed,arm){
  const m=new Map(seed)
  const extra=arm==='B'?`
## WeaveFE 知识查询指引
- 新增 UI 前，使用 pnpm components search "<业务关键词>" --json 查找可复用候选；pnpm components inspect <id> --json 获得已校验组件契约，并核实实际源码。
- 使用 pnpm exec weavefe context build --json 查询当前模块和依赖图（只在需要时使用）；生成索引不是权威事实。源码和 engineering 配置为准。
- 可以按需执行 pnpm check:arch 和 pnpm check:components。不适合时无需强行复用。保持原生 Vue 与 TypeScript。
`:''
  m.set('AGENTS.md',Buffer.from(common+extra))
  // 共用适配入口，确保两组唯一差异为追加的工程查询指引。
  m.set('.cursor/rules/engineering.mdc',Buffer.from('---\ndescription: 实验研发规则\nalwaysApply: true\n---\n请阅读项目根 AGENTS.md 并遵守其中约定。\n'))
  m.set('CLAUDE.md',Buffer.from('@AGENTS.md\n'))
  m.set('.github/copilot-instructions.md',Buffer.from('请阅读项目根 AGENTS.md。\n'))
  return m
}
