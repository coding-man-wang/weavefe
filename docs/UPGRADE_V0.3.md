# V0.2 → V0.3 增量升级

基线：GitHub coding-man-wang/weavefe 固定提交 ac401f983013dc40786442908f02838ecbdd70a8，读取最近合并及 V0.2 提交的文件集合，86 个文件均通过 Git blob SHA 校验。保留用户自己的 ESLint、Prettier、.vscode 配置，不直接修改 GitHub 或本地 Windows 仓库。未推送的新修改不包含在基线。

## 主要变更
- packages/agent-core、packages/agent-vue、packages/agent-ui：新增三个独立 SDK 包。
- packages/templates/vue-admin/apps/agent-console：新增真实 Vue 控制台、SSE 演示服务和交互/HTTP 测试。
- scripts/build.mjs：编译两个 TS SDK、打包三个 SDK 与 CLI、注入生成模板。
- scripts/e2e.mjs、tests/engineering.test.ts、tests/agent-sdk.test.ts：保留原回归、新增验证。
- 根 package.json、tsconfig.json、pnpm-lock.yaml：版本、测试入口、编译路径与 workspace 依赖；模板 package.json 新增启动命令，所有包升级 0.3.0。
- 文档中文更新；未改变架构策略或组件规则。

## 合并
先保存本地修改并创建新分支。增量包 added/ 按路径新增，modified/ 比较后合并，reference/ 为根配置参考。根 package.json 保留自行加入的工具链/脚本，同步版本、test 命令，并补齐 typescript-eslint 开发依赖（原 ESLint 配置引用但未声明）；tsconfig 合入 lib 与 paths；锁文件用 pnpm install --no-frozen-lockfile 更新，不覆盖本地差异。根 eslint/prettier 配置保留。注意版本一致性与新依赖安装。

```powershell
git switch -c feature/v0.3-agent-sdk
pnpm install --no-frozen-lockfile
pnpm verify
node packages/create-weavefe/dist/index.js my-agent-demo
cd my-agent-demo
pnpm install
pnpm dev:agent
```

如果本地未修改远程基线文件，可直接采用修改内容；不要将 release、dist、node_modules、生成的演示工程或密钥提交进源码仓库。已有 V0.2 业务项目仍独立运行；接入 SDK 时使用新生成示例作为对照，复制三个安装包、更新应用依赖与脚本，不强制迁移后台。
