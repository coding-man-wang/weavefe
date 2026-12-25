# @weavefe/cli

WeaveFE 项目本地工程治理 CLI，包含源码索引、架构规则、组件契约、Git 变更影响分析、CI 与浏览器质量检查。不调用 LLM。

```sh
pnpm add -Dw @weavefe/cli@0.8.3
pnpm exec weavefe --help
pnpm exec weavefe init --dry-run --json
pnpm exec weavefe init
pnpm exec weavefe context build --json
pnpm exec weavefe check architecture
```

init 仅适用于约定布局的既有 pnpm Vue 3 Monorepo；不会修改现有源码、package.json、CI 配置或已有 engineering 目录。组件、CI、质量规则需按实际工程显式接入。质量/浏览器测试还需要安装 Chromium。详见仓库文档。
