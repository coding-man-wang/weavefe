# **PROJECT_NAME**

WeaveFE Vue 后台管理工程模板。示例使用本地模拟订单数据，无需启动后端。

## 本地运行

1. 使用 Node.js 22.13 或以上版本、与 packageManager 字段一致的 pnpm 版本；在根目录执行 `pnpm install`。
2. 执行 `pnpm dev`，打开终端显示的本地地址。
3. 执行 `pnpm verify`，依次完成代码规范、类型、架构、单元测试和构建检查。
4. 执行 `pnpm context`，生成可重新构建的源码索引。
5. 使用 `pnpm exec weavefe generate feature users --app admin --dry-run --json` 预览新模块，或根据 AGENTS.md 的约定直接创建源码。
6. 启用持续集成（CI）之前，请提交首次安装生成的 pnpm-lock.yaml 与 .weavefe-tooling/weavefe-cli-0.1.0.tgz（本地构建的 npm 安装包，尚未发布到仓库）。

不要直接编辑生成的 .weavefe/index.json。模块会自动发现，使用模块生成器是可选的。
