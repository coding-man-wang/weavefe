# WeaveFE · V0.1.0

面向开发者与 编程智能体（Coding Agent）的前端工程工具链。**不绑定 FE-Agent，不要求通过生成器编写代码，不内置大语言模型（LLM）。*

## 1. 环境

Node.js >=22.13（pnpm 11.25 要求；建议 Node 24 LTS，验证使用 Node 24），pnpm 11.25.0。包管理器由 packageManager 固定。Windows PowerShell 可在解压目录内执行以下命令。所有命令都是项目本地工具，不需全局安装 WeaveFE。

## 2. 从源码开发

```powershell
cd weavefe
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm test:e2e
```

pnpm build 在 release/ 打包 @weavefe/cli 与 create-weavefe。内部模块不单独发布。pnpm test 会先构建，并执行 Node 测试；pnpm test:e2e 使用真正打包的 npm 文件，在临时目录创建全新工程并验证。首次需要访问 npm 包仓库（Registry）。

## 3. 直接创建用户工程（无需发布 npm）

```powershell
# 在源码仓库根目录，build 后执行；新目录必须不存在
node packages/create-weavefe/dist/index.js my-admin
cd my-admin
pnpm install
pnpm dev
```

也可以使用交付 ZIP 内 release/create-weavefe-0.1.0.tgz（在另一个临时 Node 项目本地安装，然后 pnpm exec create-weavefe my-admin）。生成的项目自带 .weavefe-tooling/weavefe-cli-0.1.0.tgz 并将它声明成开发依赖，完全不依赖尚未发布的私有包。日后正式发布才可以使用 pnpm create weavefe my-admin。

运行后使用 Vite 输出的本地地址。示例提供真实 Vue 订单列表、关键词和状态联合筛选、空状态；所有数据是模拟数据。共享 PageHeader 来自独立工作区（Workspace）包。

## 4. 在生成的业务工程根目录

```powershell
pnpm doctor
pnpm context
pnpm check:arch
pnpm exec weavefe generate feature users --app admin --dry-run --json
pnpm exec weavefe generate feature users --app admin
pnpm verify
```

直接以 Cursor/Codex/人工创建 apps/admin/src/features/products/index.ts 也能被发现；生成器可选。查看 .weavefe/index.json；该目录被 Git 忽略，工程检查重新扫描当前源码，不读取旧索引做准入。JSON 查询：pnpm exec weavefe check architecture --json / pnpm exec weavefe context build --json。退出码：0 通过，1 规则错误或操作失败，2 架构检查不完整。脚手架与生成器不自动安装、不覆盖已有目录、不自动改路由。

## 5. 仓库结构

- packages/create-weavefe: 初始化入口；packages/cli: 项目级工具。
- packages/templates: 真实可运行的 Vue 后台管理模板、生成计划与执行。
- packages/contracts: 配置结构（Schema）、数据契约、安全路径与工程根识别。
- packages/project-indexer: 工作区、模块、文件抽象语法树（AST）和导入依赖。
- packages/policy-engine: 独立消费索引和规则的确定性检查。
- tests: 工具链测试；scripts/e2e.mjs: 真实生成工程验收。
- docs/ARCHITECTURE.md：总设计、决策和范围；docs/ROADMAP.md：后续路线；docs/TEST_REPORT.md：实际报告。



