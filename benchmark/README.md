# WeaveFE V0.6.1 · Coding Agent Benchmark

独立的本地研发测评工具。使用 **WeaveFE Studio V0.5.0** 作为业务基线，比较同一 Coding Agent 在原生研发及 WeaveFE 知识查询指引辅助下的行为和产物。
不要求 MCP、向量数据库或 LLM API；不调用 Codex/Cursor 账户、不自动配置 IDE、不修改原仓库、不推送远程。工具采用 Node.js 标准库，无需额外 npm 包。

## 1. 此版本的实验

| 任务 | 目标 | 业务断言 | 复用断言 | 不适用断言 |
| --- | --- | ---: | ---: | ---: |
| CASE-001 | 客户列表、搜索、筛选、重置、空状态及导航回归 | 4 | 3 | 0 |
| CASE-002 | 全局订单统计与筛选解耦；隐藏数据扰动排除硬编码 | 3 | 1 | 0 |
| CASE-003 | 多选状态、金额区间、重置、避免单选契约误用 | 4 | 2 | 1 |

A/B 使用相同的业务源码、组件代码、registry、文档、工程规则、CLI 安装包、测试、依赖。两组仅替换公共研发入口 `AGENTS.md`，B 额外加入已有组件查询 / 组件契约 / 索引命令的指引；其他 Agent 适配文件保持同样内容。A 可以自行发现并使用现有工具，并不限制 Agent 普通搜索能力；因此这个实验测量的是**主动知识查询指引的增量效果**，不是“完全无 WeaveFE 的传统工程 vs WeaveFE”，也不是 MCP 和 CLI 对照。若原生 Agent 已主动使用工具，记录其行为作为污染/重叠解释。

一次实验固定 Agent、模型、模式，任务名称与任务原文完全一致；同一组的工作区从同一 Git 提交取原始文件，初始化新的独立 Git 仓库（非共享 Git Worktree）。每次试验交替安排 A/B 顺序。没有模型强制配置或透传凭据；模型及模式标签由操作者如实记录。

## 2. 安装与实验路径（Windows PowerShell）

解压交付包，将其中 `benchmark/` 目录直接添加到 `D:\project\weavefe\benchmark`。不替换任何已有文件，也不改变 WeaveFE、Studio 包版本。
需要 Node.js >=22、Git、Studio 锁定的 pnpm 11.25.0 和可访问依赖的可信执行环境。Studio 必须为原交付 `weavefe-studio@0.5.0`，已初始化 Git 且工作区干净；建议使用未加入额外业务修改的 V0.5 版本。若用户已更改 Studio，请另取 V0.5 基线，在独立目录提交。

```powershell
cd D:\project\weavefe
node benchmark/cli.mjs cases

# 若 Studio 还没有 Git 历史，在其目录执行：
# git init
# git add .
# git commit -m "chore: 固定 Studio V0.5 测评基线"
```

首次只执行 Codex 或 Cursor 之一的 CASE-001 两组。模型、模式必须填写自己实际选择的值，例如界面所展示的模型名称、推理档位及 Agent 模式，不要用 Auto 模式作稳定对照。

```powershell
$Tool = "D:\project\weavefe\benchmark\cli.mjs"
$Studio = "D:\project\weavefe-studio"
$Run = "D:\project\weavefe-benchmark-runs\codex-pilot"

node $Tool prepare --studio $Studio --out $Run --agent codex --model "填写实际固定模型" --mode "填写实际运行模式" --case CASE-001 --repeat 1
node $Tool status --out $Run
node $Tool report --out $Run
```

`--out` 是尚未存在、与 Studio 互不嵌套的实验目录。工具会生成：

```text
codex-pilot/
├── suite.json                      # 基线 SHA、数据集/测试摘要、实验配置、计划顺序
├── seed/                           # 原始 Git 文件快照（测评者保管）
├── workspaces/
│   ├── case-001-t1-a/               # 只打开这一个候选工程
│   └── case-001-t1-b/
├── runs/
│   ├── case-001-t1-a/
│   │   ├── requirement.md          # 可复制的原始需求
│   │   └── run.json
│   └── case-001-t1-b/
├── report.json
└── report.html
```

每一组操作顺序（先跑 A 或按 prepare 列出的顺序）：

```powershell
$Id = "case-001-t1-a"
cd "$Run\workspaces\$Id"
pnpm install --frozen-lockfile    # 启动计时前安装，A/B 都做
node $Tool start --out $Run --run $Id
Get-Content -Raw "$Run\runs\$Id\requirement.md" | Set-Clipboard
```

现在在 **Codex 或 Cursor 中只打开当前候选目录**，新建会话、选择固定模型/模式，粘贴任务。不要打开 Benchmark 管理仓库、父目录、seed、其他工作区或参考答案；不要追加差异化提示、人工修复或展示隐藏测试。Agent 可以自主运行项目命令；如果需要审批，A/B 使用同样的权限和审批策略。工具不会代替你启动本机 IDE。

Agent 宣告完成后，立即在单独终端冻结其源码：
```powershell
node $Tool finish --out $Run --run $Id --interventions 0
node $Tool evaluate --out $Run --run $Id
node $Tool report --out $Run
```
另一个组将 `$Id` 改为 `case-001-t1-b`，重复安装、start、复制需求、新会话、finish、evaluate。不要在首轮结果后再指导 Agent 修改原有工作区；若需要另测修复轮次，下一版本使用独立实验。

如有人工修正或追问则用 `--interventions N` 记录，非零不会参加主对照汇总；正常界面授权点击按统一权限策略执行，不计额外业务提示。不可以凭猜测填写 Token 或调用次数，可选 `--input-tokens N --output-tokens N --tool-calls N` 为操作者观测记录，缺失为 null。两组完成后：
```powershell
node $Tool report --out $Run
Invoke-Item "$Run\report.html"
```
报告显示实际已完成配对、任务通过、功能断言、复用断言、阻断原因与工程日志。没有配对就不生成推测指标。仅基础设施未完成（incomplete）可显式重试，之前的记录进入 attempts/：
```powershell
node $Tool retry --out $Run --run $Id
node $Tool evaluate --out $Run --run $Id
```

## 3. Codex 与 Cursor 都测

完成单任务操作检查后，建立两个各自独立的完整批次。省略 --case 则准备全部三个任务，每个 Agent 各 6 个候选；--repeat 2 则每个 Agent 各 12 个候选。实验目录必须新建。

```powershell
node $Tool prepare --studio $Studio --out "D:\project\weavefe-benchmark-runs\codex-full" --agent codex --model "实际Codex模型" --mode "实际模式" --repeat 1
node $Tool prepare --studio $Studio --out "D:\project\weavefe-benchmark-runs\cursor-full" --agent cursor --model "实际Cursor模型" --mode "实际模式" --repeat 1
```

每个 Agent 内部分析 A vs B，不要把 Codex 当 A、Cursor 当 B。如果不同平台模型无法一致，跨平台绝对数值不能直接归因于工具效果。目前只接受手工运行反馈，不需要任何平台 API Key 或 headless CLI，避免自动消耗用户模型额度。真实 Agent 身份和配置由人工声明，并非平台签名或自动遥测。

## 4. 测评器机制

- Prepare：读干净 Git HEAD 的树及 blob；独立物化 66 个基线文件，替换轻量 profile，创建无远程的本地 Git 仓库。始终以传入的实际 Studio 文件数量为准。
- Start：重新校验候选文件、原始需求、配置摘要；只有计划状态和未修改工作区可以开始。
- Finish：收集 Git tracked/untracked 且未被忽略的文件，冻结快照 SHA-256、变更前后摘要、操作者记录和耗时。
- Evaluate：校验原始快照及隐藏测试摘要，只允许 `apps/admin/src` 下业务源文件，拒绝配置、依赖、共享组件、已存在或新增测试、特殊路径；从可信 profile 独立复制评估环境，只应用允许的文件增删改；重新冻结安装，实际运行 lint、typecheck、check:arch、check:components、原测试和 build。最后才注入隐藏测试（Vue + Vitest + happy-dom），通过实际 DOM 交互、数据扰动及运行时组件身份断言功能和复用。候选区无隐藏测试。
- Report：通过业务断言和必需工程检查才算任务完成，复用单独记录，不能凭 import 字符串计数。已有组件仍然活跃时可能通过复用断言，即使任务功能失败；该指标是指定场景的观测，不代表通用正确复用率。保护文件阻断记为未完成任务，无缺失功能数值；基础设施不完整及人为干预不进入配对统计。仅完整的同 CASE、trial、Agent、模型、模式 A/B 配对进入汇总。日志与 oracle 输出做 SHA-256 一致性校验，不是签名。

状态：planned → running → captured → evaluated（passed / failed / blocked / incomplete）。真实工程失败记失败；隐藏测试未运行或未完整测量不虚构断言数。已完成结果不允许覆盖。未完整结果可显式归档并重试同一冻结快照；不允许通过重试隐藏业务失败。

`tests/reference-fixtures.mjs` 是手工参考实现，只有评估者自验才使用；不是实际 AI 任务结果。不要把它、数据集 oracle、suite 目录交给被测 Agent。当前没有真实 Chromium Playwright 测评，只有真实 Vue DOM 挂载及项目原有 Vitest、构建和静态检查；Vue 组件身份检测使用固定版本内部 VNode 结构，是本阶段取舍。测试仅覆盖公开要求中的有限场景，例如 CASE-003 未涵盖无效金额输入的 UX。

## 5. 回归测试与自验

```powershell
node --test benchmark/tests/benchmark.test.mjs
# 以下是测评者专用，不是 Codex/Cursor 对照结果
node benchmark/tests/fixture-run.mjs prepare $Studio "D:\project\weavefe-benchmark-runs\fixture"
node benchmark/tests/fixture-run.mjs evaluate "D:\project\weavefe-benchmark-runs\fixture" case-001-t1-a
node benchmark/tests/fixture-run.mjs evaluate "D:\project\weavefe-benchmark-runs\fixture" case-001-t1-b
node benchmark/tests/fixture-run.mjs report "D:\project\weavefe-benchmark-runs\fixture"
```
fixture A 为未实现需求的原始源码，B 为人工参考实现，目的仅证明 oracle 能接受正确实现、拒绝漏实现。报告使用醒目 fixture 标识；模型标签不是实际模型。

## 6. 安全、成本及后续

测评环境会执行生成的业务源码和依赖脚本；独立目录不是 OS 安全沙箱。仅在可信本地/容器、无敏感凭据、无生产权限的环境下执行，避免允许 Agent 读取实验管理目录。评测者能掌控所有文件，因此哈希不构成对抗恶意评测者的真实性证明。终端日志可能包含路径等信息，对外分享前审查。

小规模试验不承诺统计显著性或普遍提升。下一步收集真实 Codex/Cursor 记录，分析 A/B 实际工具调用、人工审批、错误类型；根据证据决定是否补充组件知识、CI 失败上下文或 MCP。暂不建设完整 RAG 和 Schema 渲染引擎。
