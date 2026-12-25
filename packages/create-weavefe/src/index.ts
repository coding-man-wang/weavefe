import { Command } from 'commander'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION } from '../../contracts/src/index.js'
import { planTemplate, describePlan, executePlan } from '../../templates/src/index.js'

const program = new Command()
  .name('create-weavefe')
  .description('创建 AI 友好型 WeaveFE 前端工程')
  .version(VERSION)

program
  .argument('<name>', '小写短横线格式的项目名称')
  .option('--template <id>', '模板标识', 'vue-admin')
  .option('--tooling <mode>', '工具包来源：bundled（本地安装包）或 registry（精确版本）', 'bundled')
  .option('--dry-run', '仅预览，不写入文件')
  .option('--json', '以 JSON 格式输出')
  .action((name: string, opts: { template: string; tooling: 'bundled' | 'registry'; dryRun?: boolean; json?: boolean }) => {
    if (opts.template !== 'vue-admin') throw Error('当前仅支持 vue-admin 模板')
    const parent = fs.realpathSync(process.cwd())
    const template = path.join(path.dirname(fileURLToPath(import.meta.url)), 'template')
    const plan = planTemplate(template, parent, name, opts.tooling)
    const result = opts.dryRun ? { status: 'preview', ...describePlan(plan) } : executePlan(plan)
    if (opts.json) console.log(JSON.stringify(result, null, 2))
    else {
      console.log(
        (result.status === 'preview' ? '预览：' : '已创建：') +
          result.target +
          '（' +
          result.operations.length +
          ' 个文件）',
      )
      if (!opts.dryRun) console.log('下一步：cd ' + name + ' && pnpm install && pnpm dev')
    }
    if (result.conflict) process.exitCode = 1
  })
try {
  program.parse()
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
}
