# 从 V0.3 → V0.5

以 GitHub 固定提交 2f4221da1b2ccc281ada1a3443b29c21b8d74d8d 为增量基线。已核对该提交存在 fetch.bind(globalThis) 修复；补充遗漏的调用上下文回归测试。远程根 package.json / tsconfig.json 保留 V0.2 配置，已补齐 V0.3 所需配置以及 V0.5 测试入口、typescript-eslint，不重排旧的业务源码或个性化 VS Code、Prettier、ESLint 设置。

1. 保存本地工作后，新增 added/ 文件，比较合并 modified/ 文件；reference/ 根配置按本地差异合并。以 CHANGES.md 为准。
2. 源码仓库执行 pnpm install --no-frozen-lockfile（或完全等同于交付配置时 frozen-lockfile），pnpm typecheck、pnpm test、pnpm test:e2e。
3. 现有 V0.3 业务项目不被自动迁移。建议创建新的 V0.5 示例作对照。实际升级至少需要复制新的 CLI 及三个 SDK tarball、更新包依赖和 pnpm-lock.yaml、同步 engineering/ci.json、CI workflow 与浏览器脚本；不要覆盖现有业务源码。
4. 环境：Node 24 推荐，pnpm 11.25.0，Git；必要浏览器通过 Playwright install chromium。安装后提交锁文件、四个 tarball 与配置。
5. 本地验证不等同真实远程 GitHub CI；需要用户推送后检查 Actions 并配置分支保护、staging 审批。

本次没有推送远程、发布 npm、调用模型、部署生产或自动提交用户分支。
