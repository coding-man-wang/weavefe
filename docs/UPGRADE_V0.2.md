# V0.1 → V0.2 升级说明

本次以已交付的中文版 V0.1 源码为基线，没有访问或改写你的 Windows 本地 Git 仓库、GitHub 远端、私人格式化配置或现有业务数据。V0.2 是完整源码，不是覆盖式业务迁移器。

## 工具链开发仓库（WeaveFE 本身）

建议先在原仓库保存全部修改并建立新分支，以新目录解压 V0.2 源码并通过 Git diff 或 VS Code 比较合并。如果本地 V0.1 已运行 Prettier/ESLint 批量格式化，不能直接用整包覆盖源码，否则会丢失你自己的格式化配置或未提交改动。

主要变更：
- 新增 packages/component-registry（组件契约和注册中心）。
- packages/cli/src/index.ts 增加组件命令；contracts VERSION 和相关 npm 包版本升为 0.2.0。
- packages/templates/vue-admin 新增工程组件配置、共享组件及工作台，业务订单页真实复用组件；npm 安装包文件名和开发依赖更新。
- scripts/build.mjs、scripts/e2e.mjs、tests/engineering.test.ts、pnpm-lock.yaml 更新。源仓库测试、生成仓库 verify 均纳入组件能力。
- README、AGENTS、组件生态设计、升级说明、路线图和测试报告更新。

合并后执行：

```powershell
pnpm install --frozen-lockfile
pnpm verify
```

建议 Commit：
```text
feat(registry): 新增组件契约校验与确定性组件发现
feat(ui): 新增共享组件及业务筛选复合组件
feat(workbench): 实现组件预览、属性控制与组合示例
test: 增加组件双向契约、交互及生成工程验证
docs: 完善 V0.2 组件体系与版本迁移说明
```

根据实际合并结果分组；版本、模板、CLI 打包存在依赖，如希望每个 Commit 均可独立构建，建议将前三组一起提交，而不要人为制造失败的历史。

## 已生成的独立 V0.1 业务工程

旧项目继续使用 V0.1 已有命令与工具；不会自动升级。若接入 V0.2，先使用单独生成的 V0.2 示例验证，再手动合并：
1. 把新版本本地 npm 安装包 weavefe-cli-0.2.0.tgz 放入 .weavefe-tooling，修改 devDependencies 中 @weavefe/cli 指向新文件，保留旧工程自己的名称。
2. 按真实已有 UI 包补充 engineering/components.json、公开入口和 src/registry.json；适配受支持的 Vue API 构造，检查失败时不要削弱规则。
3. 选择是否增加独立 workbench 应用，根据本项目真实包名、工作区配置和实际公开导出调整。现有业务应用无须重建。
4. 合并 scripts、CI 与 AGENTS.md，执行 pnpm install 更新 lockfile，再执行 pnpm verify。
5. 认真评审并提交锁文件、CLI tarball 和代码；不要把 node_modules、dist、.weavefe 缓存或测试临时文件提交到 Git。

完整存量工程迁移未自动实现。真实第三方项目的兼容性、浏览器视觉验收、外部 Agent 效果评测与远程 CI 执行均待后续验证。
