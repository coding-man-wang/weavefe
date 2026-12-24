# V0.3 Agent 前端 SDK 设计

## 1. 问题驱动

Agent 应用不同于普通请求响应：任务长运行、LLM 增量输出、工具调用、暂停与人工审批、后端执行与验证跨度大。前端需要的不只是聊天组件，而是建立一个确定性的运行事实模型。核心问题：

1. 网络数据块不是事件边界，断流不代表 Agent 失败。
2. 组件各自维护状态会造成工具、消息、审批、任务状态不一致。
3. 审批必须绑定具体提案和仓库版本；HTTP 202/200 只能代表控制请求被接收。
4. 重连必须观察已有运行并重放缺失事件，不得重新启动可能产生副作用的任务。
5. UI 展示状态与真实后端执行权限分离；前端不能应用补丁或替代 Harness。

## 2. 分层结构

| 模块 | 输入 | 输出 | 职责与权限 |
|---|---|---|---|
| @weavefe/agent-core | AgentTransport、协议事件、用户控制请求 | ClientSnapshot、RunState | 框架无关；验证、归约、重连，不执行 LLM/源码写入 |
| @weavefe/agent-vue | transport 和配置 | useAgentRun、响应式 snapshot | 生命周期订阅和卸载，不复制状态机 |
| @weavefe/agent-ui | ClientSnapshot | RunInspector、decision/pause/resume/cancel 事件 | 纯展示和交互意图，不持有 API 权限，不直接调用后端 |
| apps/agent-console | SDK 包 + 用户输入 | 演示控制台 | 业务集成、只记 run ID；默认连接模拟服务 |
| demo middleware | HTTP 控制请求 | SSE 真实事件日志 | 只执行固定模拟流程、内存历史、不修改仓库 |
| FE-Agent inspect adapter | 真实 Harness inspect JSON | HarnessInspection | 只读结构校验、展示真实声明字段，不创建伪造事件 |

三个 SDK 是独立 npm 包；Core、Vue 适配器为 ESM JS + .d.ts，UI 以 Vue SFC 源码分发给支持 Vue 的 Vite 工程。源码仓库使用 pnpm workspace；生成工程通过真实本地 tarball 安装，未发布 npm。

```mermaid
flowchart LR
  B[Agent Backend / Demo] -->|SSE| T[HttpTransport]
  T --> C[AgentClient]
  C --> P[协议验证]
  P --> R[Run Reducer]
  R --> S[ClientSnapshot]
  S --> V[Vue Adapter]
  V --> U[RunInspector]
  U -->|用户意图| V
  V --> C
  C -->|控制 HTTP / 绑定身份| B
```

## 3. 事件协议 v1

服务端必须提供按 runId 唯一、从 1 连续递增的 seq、UTC timestamp、版本和 payload。SSE id 必须与 seq 一致；允许 UTF-8、LF/CRLF、评论心跳、多行 data；只有空行结束完整帧才提交。

```json
{
  "version": 1,
  "runId": "run-1",
  "seq": 4,
  "timestamp": "2026-01-01T00:00:00.000Z",
  "type": "message.delta",
  "payload": {"messageId":"message-1","text":"找到相关源码。"}
}
```

支持事件：
- run.started：task、source（demo/live）。
- phase.changed：phase（planning/retrieval/investigation/surface/proposal/apply/verify），apply 必带已批准 proposalId。
- message.delta：messageId 与增量 text。
- tool.started / tool.finished：callId、name、summary、status，检查成对生命周期。
- proposal.ready：proposalId、proposalSha256、revision、summary、files（相对路径和 diff 文本）。
- approval.requested / approval.resolved：approvalId、proposalId、proposalSha256、revision；resolved 另带 decision。
- run.completed / run.failed / run.cancelled：服务端终止事实。

Schema 检查通过后由纯 reducer 执行状态约束，事件日志可重复归约。重复事件内容相同不推进游标；同序号冲突、错误 runId、非法状态转换、未知协议版本停止消费；序号缺口有限重连。单帧约 512 KiB（字符限制）、日志 8 MiB/最多 10,000 条；单条消息 500,000 字符。客户端不是后端事务或权限门禁，不保证服务端报告内容真实。

## 4. 运行状态与连接状态

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> running: run.started
    running --> awaiting_approval: approval.requested
    awaiting_approval --> running: matching approval.resolved
    running --> completed: run.completed
    running --> failed: run.failed
    awaiting_approval --> failed: run.failed
    running --> cancelled: run.cancelled
    awaiting_approval --> cancelled: run.cancelled
```

RunState 属于业务事实；connection 属于客户端观察状态（connecting / connected / reconnecting / disconnected / closed / error）。连接异常不意味着真正运行失败。客户端保留最后成功接受的 cursor，自动重连时请求 after=cursor；遇到相同重复事件忽略，缺失事件拒绝推进。新运行或重新 attach 使用 generation 与 AbortController 隔离旧流，避免迟到事件污染。终态后拒绝新的非重复事件。所有控制请求由服务端事件确认，前端不进行乐观修改。

- pause：仅停止观察；后端继续运行。
- resume：从当前 cursor 恢复观察，同一 runId。
- attach(runId)：重新从 0 构建运行；刷新页面仅存 runId，须手动重放。
- cancel：请求服务器取消，等待 run.cancelled，非 AbortController 等价操作。
- dispose：离开 Vue 作用域，中止连接和请求、释放订阅。不是取消后端任务。
- 重试默认 3 次，指数退避，上限 5 秒；协议非缺口错误和不可重试 HTTP 4xx 不自动重连。控制 POST 不自动重试；未知启动结果使用相同 requestId 由使用者重试；未确认的审批重试复用原请求 ID 和游标，不允许发送相反决策。显式拒绝请求后可重新提交。

## 5. HTTP 合约（新增，非 FE-Agent 现有原生 API）

| 方法 | 路径 | 请求/响应 |
|---|---|---|
| POST | /api/agent/runs | task/requestId/optional metadata → runId |
| GET | /api/agent/runs/{runId}/events?after=0 | SSE（id/data，历史重放 + 实时事件） |
| POST | /api/agent/runs/{runId}/decisions | approvalId/proposalId/proposalSha256/revision/decision/expectedSeq/requestId → accepted |
| POST | /api/agent/runs/{runId}/cancel | requestId → accepted |

服务端保证事件持久化、访问授权、幂等、控制请求时对提案及版本的确定性校验。前端只提交准确身份，不应把 Diff 内容作为可执行补丁。Demo 使用内存、最多 50 个运行，支持相同请求 ID 幂等、不同参数冲突、错误摘要/版本/游标拒绝。正式服务必须具有认证、服务端授权隔离、持久化日志、并发控制、超时及审计；UI 不内置 API Key。HttpTransport 可由调用者注入 fetch，SDK 不绑定认证方式。

## 6. 与现有 FE-Agent 的已验证集成边界

检查 GitHub FE-Agent 固定提交 b009898f985f3a6b5764a8ad81d0a12bf36ea85b 的 README、apps/agent_cli/harness_v1_7.py、agent_core/harness/run_control.py。实际 inspect_session() 返回 session_id、full_run_id、event_count、checkpoint_matches_native_record、native_status、classification、summary、last_event、apply_started、commit_observed、automatic_workflow_resume=false。CLI 审批绑定 proposal_id、proposal_sha256、revision 等身份；proposal-level recover 显式执行，不自动恢复整个工作流。远程检索未发现与 V0.3 合约相同的流式 HTTP 服务；不假设用户本地新增服务接口。

只读工件体验：

```powershell
uv run python -m apps.agent_cli.harness_v1_7 inspect --session-id <SESSION_ID> | Out-File -Encoding utf8 inspection.json
```

在 Agent 控制台选择 FE-Agent 工件检查，导入 JSON。V0.3 根据实际 inspect 字段实现结构与 session/full_run 一致性判断；本地文件没有独立来源认证，不复核原始审计哈希链或 native record。不会触发真实 FE-Agent 执行、审批或 recover，不宣称真实 API 联调。将来在 FE-Agent 后端新增安全桥接：真实运行事件 → 规范事件映射；HTTP decision → Harness 精确审批；持久化 event log → 接续游标；将 cancel 作为真实受控运行状态，而非前端伪造。需要对照用户本地 evaluation API 的真实契约评审。

## 7. 使用方式

```ts
import { HttpTransport } from '@weavefe/agent-core'
import { useAgentRun } from '@weavefe/agent-vue'
import { RunInspector } from '@weavefe/agent-ui'
const agent = useAgentRun(new HttpTransport('/api/agent'))
// 将 agent.snapshot 绑定至 RunInspector，处理 decision/pause/resume/cancel
```

生成工程运行 pnpm dev:agent；选择模拟正常、断线重连、验证失败三种场景，审批、拒绝、暂停/接续、取消和 trace。pnpm build 后 pnpm preview:agent 由 Vite preview 提供同一模拟协议。静态 dist 本身无模拟后端；正式部署须配备真实 API/BFF。工作台和业务后台不依赖 Agent SDK，V0.1/0.2 命令仍可用。

## 8. 验证与范围

继承前两阶段的 32 项确定性测试；新增协议/状态、拆包/重连、控制请求、工件适配测试；示例中的 HTTP/SSE 服务用真实 Node HTTP socket 测试断连、审批、拒绝、取消和重放，UI 使用 Vue 与 Happy DOM 交互。不是模型质量评测，没有远程 CI 或真实 LLM 调用。真实浏览器需人工验收。下一阶段才进入质量引擎；后端自动工作流恢复、认证/多租户、分布式日志、长期离线快照、消息窗口化、复杂差异编辑、真实服务部署待后续。
