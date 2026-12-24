# WeaveFE V0.6.1 Benchmark · 实际验收报告

## 范围
独立 benchmark/ 增量目录，未修改现有 WeaveFE V0.5 工具链、Studio 源码、依赖和线上仓库。基线来自前次实际交付 WeaveFE Studio V0.5.0 压缩包（SHA-256 2758cdd5286c5311680b35fbc52e6e5d45c6bcc14ede35e0b5e4cfdc207d11a5），在临时目录初始化 Git：
- Git HEAD: 872bdeaab2b9d477a9f78c3fcb34b03dee66c05c
- 文件内容集合 SHA-256: 1365f99219ec43af7b7a68e748e00193ab76d0899cb2fd5cafd13b010da2acf4
- 运行环境：Linux，Node.js 24.24.0，pnpm 11.25.0；未在用户 Windows 本机复测。
- 未启动或调用真实 Codex、Cursor 会话。操作者通过 CLI 在本机手动接入两种 Agent，标签/耗时/Token 数据不由工具独立认证。

## 工具链回归
7/7 单元/集成测试通过：受保护文件、profile 单一变量、快照内容及集合校验、状态迁移/隔离、失败阻断、待配对汇总、脏基线与候选预修改拒绝。真实 UI 验收通过 Vitest + happy-dom 与固定 Vue 版本的实际组件树执行，并运行每份候选的项目冻结安装、Lint、类型、架构、组件、原测试、生产构建。

## Oracle 自验（手工参考、非 AI 对照结果）
同一 Git 源码，A 为未实现需求的原始业务，B 为人工参考实现。真实执行最终版本 6 份候选；两轮自验均覆盖 3 个任务。以下不代表任何模型效果，报告不展示 fixture 研发耗时。
|运行|任务状态|业务断言|复用断言|不适用约束|
|---|---|---:|---:|---:|
|case-001-t1-a|failed|0/4|0/3|—|
|case-001-t1-b|passed|4/4|3/3|—|
|case-002-t1-b|passed|3/3|1/1|—|
|case-002-t1-a|failed|0/3|0/1|—|
|case-003-t1-a|failed|0/4|2/2|0/1|
|case-003-t1-b|passed|4/4|2/2|1/1|


6 份候选的冻结依赖安装、Lint、TypeCheck、架构、组件、原有测试、构建全部通过；未修改基线的 oracle 拒绝所有新增业务（0/11），人工参考通过 11/11 功能、6/6 复用、1/1 不适用约束。CASE-003 基线原已挂载 StatusBadge 和 EmptyState，因此未完成新增功能仍通过这两个复用断言，指标必须分读。

第一轮 CASE-001-B 遇到一次 npm registry 依赖元数据请求失败；明确标记 incomplete、保留原始失败日志，使用同一冻结快照重试后通过。最终完整复测所有候选。报告链接逐一验证存在，最终 6 个 oracle JSON 与每条执行日志摘要均逐个核对。没有以参考实现数据冒充主流 Agent 研发结果，也没有给出不存在的性能提升结论。

## 测评边界
- A/B 保留相同组件数据、文档、CLI、代码和工程规则，仅差异化 WeaveFE 查询指引；A 可以自己发现工具。这是指引辅助的增量实验，不是无工具项目与有工具项目的对比。
- 隐藏测试在独立评估副本里运行，候选区没有 oracle；独立目录并非 OS 沙箱，操作者需避免让被测 Agent 读取 benchmark、seed 和相邻候选。哈希是证据一致性校验而非防篡改签名。
- 不强制使用某组件；复用断言采用 Vue VNode 组件身份和有限业务验证，是任务特定代理指标。隐藏测试约定公开 UI 标记、固定数据和指定场景；没有实现通用 UI 语义测评或 Chromium 级真实浏览器 E2E。
- 无真实 Cursor/Codex 运行，未收集模型实际 Token、工具调用 Trace；首次执行由用户配置相同模型、相同模式并手动运行。只有完成配对进入主汇总，incomplete 或有人为干预不冒充成功率。
- 现阶段 3 个 pilot 任务，不宣称具有广泛代表性。MCP、Schema 渲染、完整 RAG 均未建设。评估后以真实失败案例驱动优化。

## 复现
参见 benchmark/README.md；单元测试：`node --test benchmark/tests/benchmark.test.mjs`。自验脚本是人工参考实现，不得被测 Agent 读取。证据包中的 report.html 离线打开，可进入实际 result.json、run.json 和逐项日志。
