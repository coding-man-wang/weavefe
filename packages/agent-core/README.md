# @weavefe/agent-core

框架无关 Agent 客户端：协议、运行状态、事件归约、HTTP/SSE 传输与 FE-Agent 工件只读解析。

```ts
import { AgentClient } from '@weavefe/agent-core'
```

不内置模型、后端或真实补丁执行；服务必须实现项目文档中的 Agent 协议、认证与授权。
