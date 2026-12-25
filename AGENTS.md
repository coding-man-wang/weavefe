# WeaveFE 研发协作指南

WeaveFE V0.7 是基于 TypeScript 与 pnpm 的多包仓库（Monorepo），用于项目初始化和确定性工程治理。不内置大语言模型（LLM），也不强制通过生成器编写代码。修改数据契约前，请阅读 docs/ARCHITECTURE.md 与 docs/ROADMAP.md；新增组件需阅读 docs/COMPONENT_SYSTEM.md。

- 执行 pnpm typecheck、pnpm test 与 pnpm test:e2e。测试包含使用真实 npm 安装包创建全新业务项目的流程。
- 模板源码位于 packages/templates/vue-admin；不要直接修改生成的 dist 或 release 文件。
- 源码事实与规则判断应保持独立；检查不完整时不得报告为通过。
- 命令行生成器只能创建新目录或文件；不得削弱检查规则，也不得覆盖已有的用户源码。
- 不自动发布 npm 包或部署；对外发布需获得明确授权。

- 组件清单与真实 Vue API 必须一致；不要修改组件契约以掩盖源码不一致。验证失败或检查不完整时不得输出已验证组件候选。

- Agent SDK 设计见 docs/AGENT_SDK.md。运行事实只从已验证的协议事件推进，断连不等于任务失败，控制 HTTP ACK 不等于后端终态。模拟服务不调用模型或执行真实补丁。

- CI/CD 见 docs/CI_CD.md。验证必须绑定干净 Git HEAD，无法证明影响覆盖时全量降级，禁止将失败或未执行的检查标为通过。仅全量制品允许本地环境提升，不自动部署生产。

- 质量引擎见 docs/QUALITY_ENGINE.md。测量缺失不得填零；不得从实验室工具结果推断线上指标或未经验证的源码根因。
