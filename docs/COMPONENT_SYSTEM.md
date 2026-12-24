# WeaveFE V0.2 · 组件生态设计

## 1. 问题驱动

AI 能快速生成页面，但如果已有组件没有清晰的入口、能力说明和可验证契约，Agent 容易重复造组件、调用不存在的属性，或绕过模块边界。V0.2 将组件从「一段 Vue 代码」升级为「真实实现 + 明确输入输出 + 可发现知识 + 可运行验证」。不是再创建一个通用 UI 大全；以后台查询场景验证复用闭环。

| 工程问题 | 设计 | 实际产物 |
|---|---|---|
| 组件知识分散 | 在共享包内维护结构化清单 | src/registry.json |
| 生成代码可能编造 API | 从源码抽取 props/emits 并与清单比对 | ComponentRegistry + CMP 诊断 |
| 组件能力难搜索 | 确定性中文、英文关键词检索 | components search / inspect JSON |
| 无法快速理解真实效果 | 独立工作台动态加载同一个包 | apps/workbench |
| 组件可能只存在于展示层 | 实际业务后台及组合示例复用 | apps/admin |
| CI 不能只相信 Agent 或文档 | 配置、源码、公开入口、预览数据校验 + 原有测试 | pnpm check:components / verify |

## 2. 分层

```mermaid
flowchart TD
  A[共享 Vue 源码及公开入口] --> I[ProjectIndex 事实]
  M[组件清单与工程配置] --> I
  I --> V[Component Registry 验证]
  M --> V
  V --> R[ComponentReport / JSON]
  R --> G[Agent 发现与检查]
  R --> CI[CI 质量门禁]
  A --> B[真实业务后台]
  A --> W[组件工作台]
  M --> W
```

工作台（Workbench）是另一个 Vue 应用，与 admin 没有互相导入。两个应用只依赖公开的共享 UI 包。注册中心（Registry）属于 Node 工程工具，而不是运行在业务浏览器中的 AI Runtime。工作台直接消费同一份清单与真实公开组件，动态按 exportName 获取组件；没有维护第二套组件映射。其预览数据为示例，不代表线上业务数据。

## 3. 组件契约

| 组件 | 输入（Props） | 输出（Emits） | 边界 |
|---|---|---|---|
| PageHeader | title、description | 无 | 标题与说明 |
| StatusBadge | label、tone | 无 | 显示状态，文本是主语义 |
| MetricCard | label、value、note | 无 | 展示已计算指标，不承担业务求和 |
| FilterBar（复合） | query、selected、options、placeholder | update:query、update:selected、reset | 组合输入框、筛选、重置；不访问业务数据或网络 |
| EmptyState | title、description | 无 | 查询无结果或暂无数据提示 |

所有数据状态、过滤条件、订单状态到色调的映射由业务代码负责。FilterBar 采用受控输入（Controlled Input）：父组件传值，子组件发事件，父组件更新；重置时先发两个更新事件再发 reset。可选字段无需提供；空字符串选项代表全部。options 应当非空且不重复，这是业务使用语义约定，不是静态类型检查范围。

组件清单例子（实际文件包含完整描述和场景）：

```json
{
  "id": "filter-bar",
  "exportName": "FilterBar",
  "source": "src/FilterBar.vue",
  "category": "复合",
  "description": "组合搜索、筛选和重置。",
  "tags": ["筛选", "搜索"],
  "scenarios": ["订单列表筛选"],
  "props": [
    {"name": "query", "type": "string", "required": true, "description": "搜索词"},
    {"name": "selected", "type": "string", "required": true, "description": "选中值"},
    {"name": "options", "type": "string[]", "required": true, "description": "选项"},
    {"name": "placeholder", "type": "string", "required": false, "description": "提示"}
  ],
  "events": [
    {"name": "update:query", "payload": "string", "description": "搜索变化"},
    {"name": "update:selected", "payload": "string", "description": "筛选变化"},
    {"name": "reset", "payload": "none", "description": "主动重置"}
  ],
  "preview": {"query": "", "selected": "", "options": ["已完成", "处理中"]}
}
```

## 4. 组件六类边界

| 模块 | 输入 | 输出 | 证据 | 权限 | 失败 |
|---|---|---|---|---|---|
| 契约解析 | engineering/components.json、registry.json | Schema 校验对象 | 真实清单 | 只读 | 明确无效数据为失败 |
| API 提取 | ProjectIndex、Vue SFC、包公开入口 | props、events、公开导出 | TypeScript AST、Vue 编译器 | 只读，不执行组件 | 未支持语法不完整 |
| Registry 检查 | 上述事实和元数据 | Report（fingerprint、status、issues、components） | 索引文件哈希、配置哈希 | 只读 | failed/incomplete/passed |
| 搜索 | 已通过验证的组件、查询词 | 组件和分数 | 文本字段匹配 | 只读 | 未命中返回空，不伪造 |
| 工作台 | 包实际导出、同一份 JSON | 运行预览、属性值、事件历史 | 组件本身的 Vue 运行逻辑 | 仅更新浏览器本地状态 | 不替代 CI 门禁 |
| 业务应用 | 组件公开 API、业务数据 | 业务页面、筛选状态 | 模拟订单与筛选测试 | 业务拥有状态 | 无结果显示 EmptyState |

## 5. 数据流与门禁

1. engineering/components.json 显式声明需要治理的共享包名；旧项目没有该配置时，旧的架构命令不受影响，显式执行组件检查返回 incomplete。
2. 读取 ProjectIndex 与文件哈希，定位真实公开入口、registry.json、Vue 源文件。只接受声明过的 workspace 包。再次扫描检查指纹是否发生变化；不是原子快照或安全沙箱。
3. Zod 校验清单结构；Vue SFC 解析、编译与 TS AST 提取受支持的 props/emits；比较属性名称、基本类型、必填性、事件名称/参数类型，校验公开导出和预览值。
4. 生成组件报告。CMP-001 清单配置/结构，CMP-002 源码或导出不一致，CMP-003 ID/导出重复，CMP-004 API 漂移，CMP-005 预览值/重复属性事件，CMP-006 未登记直接公开 SFC 导出。CMP-READ、CMP-UNSUPPORTED、CMP-STALE 表示不完整。存在明确违规时退出 1，无违规但诊断存在退出 2，通过退出 0。
5. CLI 发现接口只返回通过本次全量检查的组件；失败/不完整时不提供组件候选。检索使用空格拆词、全部词命中、名称/标签/场景加权排序（10/6/4/2），同分按 ID；词不包含时返回空。没有 LLM、向量或语义准确率承诺。
6. CI 在旧 verify 链路中新增组件检查，再执行测试与构建。V0.2 不自动写业务代码，不强制用生成器。

## 6. 使用场景

```powershell
pnpm components list --json
pnpm components search "订单 筛选" --json
pnpm components inspect filter-bar --json
pnpm check:components
pnpm dev:workbench
pnpm verify
```

Agent 获取候选后读取实际业务模块与组件源码，使用包公开入口；新增共享组件时编写 SFC、更新公开入口、添加契约及 preview，再执行组件检查和业务测试。工作台可从组件检查通过的公开入口自动加载，无需单独注册 UI 映射。浏览器工作台直接读清单，不运行 Node 静态检查；在运行/发布工作台前应先执行 pnpm check:components。

## 7. 明确限制和决策

- 仅支持具备 src/registry.json 的共享包、直接 default-as Vue 重导出、同一清单的 componentCatalog 导出、内联 TS script setup 字面量 defineProps/defineEmits。支持 string、number、boolean、string[]；事件支持无参数或单 string 参数。复杂引用类型、运行时 props、默认宏/解构默认、slot、defineModel、通配/间接公开入口标记检查不完整。未来逐步扩展，不能把通过称作任意 Vue API 的完整验证。
- 文本说明、标签和业务适用性是人工/AI 声明，并未由 AST 证明；选型正确性仍需业务验收。本地搜索不是语义 RAG；没有真实外部 Agent 评测。
- 不做通用 UI 全量重写、远程组件市场、Schema 自动组装任意页面、Agent SDK 或部署发布。工作台仅为当前组件生态验证，不是 V1.0 完整作品集。
- 保留 V0.1 指令、配置 schemaVersion 与退出码。CLI 包与模板版本升至 0.2.0；旧业务仓库不会被自动迁移。组件包、独立工作台、静态检查模式和五个示例组件是本版本根据路线图确定的实现取舍。
