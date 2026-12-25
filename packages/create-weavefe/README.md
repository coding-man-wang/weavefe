# create-weavefe

创建独立 Vue 3 + TypeScript + Vite + pnpm Monorepo 工程。

```sh
pnpm dlx create-weavefe@0.8.3 my-admin
cd my-admin
pnpm install
pnpm dev
```

默认 bundled 模式携带经过版本锁定的 CLI 与三个 SDK 安装包。仅在相关包已发布到目标 registry 后使用 `--tooling registry`；该模式生成精确版本依赖，无本地 tarball。支持 `--dry-run --json`，不自动安装、不覆盖已有目录。
