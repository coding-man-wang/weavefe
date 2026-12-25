# V0.7.0 增量升级（原 V0.4）

以 V0.5.0 源码和 V0.6.1 benchmark 附加目录为基础，保留 V0.3 fetch 热修复及 V0.6.1 Windows pnpm 11 安装修正。增量 ZIP 只含相对 V0.5 的变化文件；请先备份、检查 git status 与 git diff，不要覆盖本地自主新增或修改。已合并 V0.6.1 benchmark 时只需核对 install 参数，不必覆盖你的 Benchmark 记录。Studio 与脚手架仓库独立维护。

1. 将增量文件按相对路径合并到 weavefe 仓库。
2. 执行 pnpm install --frozen-lockfile、pnpm typecheck、pnpm test。
3. pnpm build 生成 release/create-weavefe-0.7.0.tgz 与四个工具包。
4. 已有 Studio 项目先备份再升级 .weavefe-tooling 本地 tarballs、package.json file 依赖、engineering/quality.json、engineering/ci.json、admin/vite.config.ts 和 scripts；更新锁文件后 frozen install。不要全量覆盖业务源码。
5. 安装 Chromium，build 后执行 pnpm exec weavefe quality run --app admin。CI 全量运行需要干净 Git 历史，验证前提交配置变更。

建议提交：
    feat(quality): 新增浏览器质量采集、证据分析和预算门禁
    feat(ci): 集成质量验证与制品证据校验
    docs(quality): 更新质量工作台、升级指南和可复现实验

未发布 npm、未修改远程仓库、未自动部署。可单独使用 quality run，也可在 CI 中启用 qualityWorkspaces。
