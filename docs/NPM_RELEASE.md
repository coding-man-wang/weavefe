# V0.8.3 · npm 产品化与存量接入

## 1. 发布边界

核心仓库 `weavefe` 构建五个公开候选 npm 包。内部索引、契约、策略、模板、CI 与质量引擎仍随 CLI/creator 打包，不独立发布。Studio V0.8.2 保持已锁定的 V0.7 工具包，不会因 npm 发布而自动升级。

| 顺序 | npm 包 | 使用边界 |
|---|---|---|
| 1 | @weavefe/agent-core | 框架无关协议、流式客户端 |
| 2 | @weavefe/agent-vue | Vue 3 适配器 |
| 3 | @weavefe/agent-ui | Vue 3 SFC 源码组件（需要 Vue/Vite 编译） |
| 4 | @weavefe/cli | 工程索引、检查、模块生成、增量 CI、质量治理 |
| 5 | create-weavefe | 新项目创建器，默认内嵌上述四个版本的包 |

包的版本统一为 0.8.3。SDK peer dependency 保持同一 0.8 系列。包名是否存在可查询，但能否创建 scope/包、是否持有组织成员或发布权限，必须由拥有 npm 账户的人实际核验。未获授权不执行发布。

## 2. 本地构建与制品验收

```powershell
pnpm install --frozen-lockfile
pnpm preflight
pnpm typecheck
pnpm test
pnpm release:check
pnpm test:distribution
pnpm exec playwright install chromium
$env:WEAVEFE_E2E_BROWSER = "1"
pnpm test:e2e
```

构建使用 npm pack；发布检查读取真实 .tgz、核对文件白名单、包内 ID、入口、运行依赖、嵌入包与独立包的字节一致性，并检查 release/release-manifest.json 的大小、SHA-256、SHA-512 SRI。依赖系统 tar（Linux tar / Windows 10+ tar.exe）。篡改、缺包、不一致即拒绝。检查不会调用 npm publish。

test:distribution 在临时目录启动只读 loopback registry，真实 pnpm 根据包名下载四个候选工具包；第三方依赖使用普通 registry。测试目录的发布年龄设置与隔离 store 仅服务测试，不要改全局生产策略。默认 bundled 模式另外通过真实生成工程 E2E。临时 registry 不是公共 npm 发布、也不是生产 registry。

GitHub Actions 验证成功后上传候选制品与测试报告，不配置任何 npm 发布权限、token 或自动发布步骤。

## 3. 新项目使用

### bundled（默认）

无需先发布四个工具包。从已获得的 candidate ZIP 中将五个 tarball 解压到某个目录。从另一独立目录安装 creator：

```powershell
pnpm dlx "file:D:/path/to/create-weavefe-0.8.3.tgz" my-admin
cd my-admin
pnpm install
pnpm verify
```

如当前 pnpm 对 dlx 本地文件支持有差异，可在独立工具目录执行 pnpm add <creator 本地 tgz> 后 pnpm exec create-weavefe my-admin。生成工程使用四个本地 tarball，正常提交 lockfile 和 .weavefe-tooling。

### registry（公共包发布成功后才能使用）

```powershell
pnpm dlx create-weavefe@0.8.3 my-admin --tooling registry --dry-run --json
pnpm dlx create-weavefe@0.8.3 my-admin --tooling registry
cd my-admin
pnpm install
pnpm verify
```

四个依赖使用精确版本 0.8.3，不复制 .weavefe-tooling。提交 lockfile，后续使用 frozen-lockfile。如果企业/本机启用了最小发布年龄策略，请等待合规窗口或由管理员评审，不要全局关闭。使用企业内网 registry 时由调用方设置相应 scope registry；不内置地址或凭据。

## 4. 既有工程接入（不强制重建）

支持已存在 pnpm workspace，apps/* 为 Vue 3 应用，packages/* 为可选共享包；约定 src/features 与 src/features/<name>/index.ts、@/ 指向 src，其他布局须手动评审配置。仅在需要接入的根目录执行：

```powershell
pnpm add -Dw @weavefe/cli@0.8.3
pnpm exec weavefe init --dry-run --json
pnpm exec weavefe init
pnpm exec weavefe context build --json
pnpm exec weavefe check architecture --json
```

如果公共包未发布，可先使用候选 CLI tarball 替换 add 参数。init 只独占创建 engineering/project.json、architecture.json、policy.json；不覆盖已有 engineering，不改源码、AGENTS.md、package.json 或 CI。接入不证明架构通过，必须再次检查。现有复杂项目、非标准布局不自动迁移，组件清单、CI necessary scripts 与浏览器质量预算按实际需要人工接入；未注册组件不默认报告通过。

AI Coding 使用与项目开发方式无关，Cursor/Codex/FE-Agent 可消费 CLI JSON 与项目约定；真实模型 A/B 结果不属于此次测试。

## 5. 正式发布：待用户确认和操作

先确认 npm 登录、scope 及五个包的发布权；检查实际 registry（明确公有还是私有）、包名与版本是否已占用。不要在共享终端或文档中保存 token。

```powershell
npm whoami --registry=https://registry.npmjs.org
npm view create-weavefe --registry=https://registry.npmjs.org
npm view @weavefe/cli --registry=https://registry.npmjs.org
```

在用户明确拥有权限且决定发布后，使用同一份经验证的 release/ tarball，按依赖顺序逐包发布（示例选 next 标签以避免替换 latest；首次发布后不要假设 latest 存在）。严禁直接 npm publish --workspaces 或以通配符上传所有 release/ 文件。

```powershell
pnpm release:check
npm publish ./release/weavefe-agent-core-0.8.3.tgz --access public --tag next --registry=https://registry.npmjs.org
npm publish ./release/weavefe-agent-vue-0.8.3.tgz --access public --tag next --registry=https://registry.npmjs.org
npm publish ./release/weavefe-agent-ui-0.8.3.tgz --access public --tag next --registry=https://registry.npmjs.org
npm publish ./release/weavefe-cli-0.8.3.tgz --access public --tag next --registry=https://registry.npmjs.org
npm publish ./release/create-weavefe-0.8.3.tgz --access public --tag next --registry=https://registry.npmjs.org
```

逐个确认 npm view <name>@0.8.3 dist.integrity 与候选清单相同，并从另一台机器或独立工作区以精确版本重做 registry 安装与校验；五包全量验证后再决定 latest 标签和 Trusted Publishing（OIDC）。发布失败停止，不重写或覆盖已有版本。npm 发布无法用本地测试替代。
