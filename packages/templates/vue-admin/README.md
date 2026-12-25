# __PROJECT_NAME__

WeaveFE Vue 后台管理工程模板。示例使用本地模拟订单数据，无需启动后端。

## 本地运行

1. 使用 Node.js 22.13 或以上版本、与 packageManager 字段一致的 pnpm 版本；在根目录执行 `pnpm install`。
2. 执行 `pnpm dev`，打开业务后台；另一个终端运行 `pnpm dev:workbench` 打开组件工作台。
3. 执行 `pnpm verify`，依次完成代码规范、类型、架构、组件契约、单元测试和构建检查。
4. 执行 `pnpm context`，生成可重新构建的源码索引。
5. 使用 `pnpm exec weavefe generate feature users --app admin --dry-run --json` 预览新模块，或根据 AGENTS.md 的约定直接创建源码。
6. 启用持续集成（CI）之前，请提交首次安装生成的 pnpm-lock.yaml。默认 bundled 模式还需提交 .weavefe-tooling/ 中四个安装包；registry 模式使用精确 npm 版本，不携带本地安装包。

不要直接编辑生成的 .weavefe/index.json。模块会自动发现，使用模块生成器是可选的。

## 组件复用

- `pnpm check:components`：验证清单、公开入口和 Vue 源码。
- `pnpm components search "订单 筛选" --json`：发现候选组件。
- `pnpm components inspect filter-bar --json`：检查组件属性和事件。
- 从公开包 `@__PROJECT_NAME__/ui` 导入组件，不直接访问其他应用源码。
- 新增组件需在 packages/ui/src 中添加内联 TS SFC、公开导出并同步 registry.json。工作台消费同一份清单；组件契约检查通过后再使用。

## Agent 控制台（本地演示）

- `pnpm dev:agent` 启动 Vite + 本地 HTTP/SSE 模拟服务；不需要 API Key、不操作真实仓库。
- 选择正常审批、断流自动重连或验证失败场景；可暂停观察、恢复、拒绝和取消。
- 使用 FE-Agent 工件检查导入 harness_v1_7 inspect JSON，只有只读结构校验与事实展示。
- 三个独立 SDK 在 bundled 模式随本地安装包交付，registry 模式从指定 npm registry 安装，均应提交锁文件；正式部署需实现真实后端协议及认证和授权。


## 增量 CI/CD

先安装依赖，初始化 Git 仓库并提交全部源码、pnpm-lock.yaml（bundled 模式还需提交四个 .weavefe-tooling 安装包）。后续提交变更再分析（不自动提交用户代码）。

- pnpm exec weavefe ci changes / impact / plan --base HEAD^：只读分析。
- pnpm exec weavefe ci run --base HEAD^：执行实际验证，输出运行 ID 和 report.html。
- pnpm exec weavefe ci gate --run-id <RUN_ID>：重新核验版本、任务、日志和制品。
- 首次需全量验证时执行 pnpm --dir apps/agent-console exec playwright install chromium，Linux CI 使用 --with-deps；然后 pnpm exec weavefe ci run --full。未安装浏览器时，必要浏览器任务失败阻断。
- 完整制品可以执行 pnpm exec weavefe ci promote --run-id <RUN_ID> --environment test，再提升 staging；只操作 .weavefe/ci/environments/，不会部署真实服务器。
- .github/workflows/ci.yml 默认 PR 增量、push / 手动触发全量；staging 环境需要仓库管理员自行配置审批。报告和制品由 CI 上传。分支保护需自行配置。

## 前端质量工作台（V0.7）

先执行 pnpm --dir apps/agent-console exec playwright install chromium 和 pnpm --dir apps/admin build，再运行 pnpm quality。打开命令输出的 report.html 查看真实实验室指标与质量检查。配置位于 engineering/quality.json，CI 的 qualityWorkspaces 可选接入。缺少测量证据会阻断。
