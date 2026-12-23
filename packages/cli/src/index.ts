import { Command } from 'commander'
import fs from 'node:fs'
import path from 'node:path'
import { VERSION, findRoot, loadConfig, safePath } from '../../contracts/src/index.js'
import { buildIndex } from '../../project-indexer/src/index.js'
import { evaluatePolicy } from '../../policy-engine/src/index.js'
import { planFeature, describePlan, executePlan } from '../../templates/src/index.js'

const cli = new Command()
  .name('weavefe')
  .description('WeaveFE 项目本地前端工程工具链')
  .version(VERSION)
  .option('--root <path>', '项目位置（默认从当前目录向上查找）')

const root = () => findRoot(cli.opts().root ?? process.cwd())
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

function writeIndex(r: string, index: ReturnType<typeof buildIndex>) {
  const dir = safePath(r, '.weavefe')
  fs.mkdirSync(dir, { recursive: true })
  const dest = safePath(r, '.weavefe/index.json')
  const tmp = path.join(dir, 'index-' + process.pid + '-' + Date.now() + '.tmp')
  try {
    fs.writeFileSync(tmp, JSON.stringify(index, null, 2) + '\n', {
      flag: 'wx',
    })

    fs.renameSync(tmp, dest)
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
  }
}

cli
  .command('doctor')
  .description('诊断项目与工作区')
  .option('--json', '以 JSON 格式输出')
  .action((opts: { json?: boolean }) => {
    const r = root()
    const index = buildIndex(r)

    const out = {
      status: index.diagnostics.length ? 'incomplete' : 'passed',
      root: r,
      version: VERSION,
      workspaces: index.units.map((u) => ({
        name: u.name,
        kind: u.kind,
        path: u.path,
      })),
      diagnostics: index.diagnostics,
    }

    if (opts.json) print(out)
    else {
      console.log(
        'WeaveFE ' + VERSION + ' ' + (out.status === 'passed' ? '通过' : '检查不完整') + ' - ' + r,
      )

      out.workspaces.forEach((u) =>
        console.log((u.kind === 'app' ? '应用' : '共享包') + ' ' + u.path),
      )

      out.diagnostics.forEach((d) => console.log(d.code + ' ' + d.message))
    }
    if (index.diagnostics.length) process.exitCode = 2
  })

cli
  .command('context')
  .description('项目上下文与源码索引')
  .command('build')
  .description('构建源码事实索引与依赖图')
  .option('--json', '以 JSON 格式输出')
  .action((opts: { json?: boolean }) => {
    const r = root()
    const index = buildIndex(r)
    writeIndex(r, index)
    if (opts.json) print(index)
    else
      console.log(
        '源码索引：' +
          index.files.length +
          ' 个文件，' +
          index.modules.length +
          ' 个模块，' +
          index.dependencies.length +
          ' 条依赖；' +
          index.diagnostics.length +
          ' 条诊断 -> .weavefe/index.json',
      )
    if (index.diagnostics.length) process.exitCode = 2
  })

cli
  .command('check')
  .description('执行工程检查')
  .command('architecture')
  .description('检查架构规则与依赖边界')
  .option('--json', '以 JSON 格式输出')
  .action((opts: { json?: boolean }) => {
    const r = root()
    const index = buildIndex(r)
    const report = evaluatePolicy(index, loadConfig(r).policy)
    if (opts.json) print(report)
    else {
      console.log(
        '架构检查：' +
          { passed: '通过', failed: '失败', incomplete: '检查不完整' }[report.status] +
          '（' +
          report.summary.errors +
          ' 个错误，' +
          report.summary.warnings +
          ' 个警告，' +
          report.diagnostics.length +
          ' 条诊断）',
      )

      for (const v of report.violations)
        console.log(
          (v.severity === 'error' ? '错误' : '警告') +
            ' ' +
            v.ruleId +
            ' ' +
            v.source +
            (v.line ? ':' + v.line : '') +
            ' -> ' +
            (v.target ?? '') +
            ' ' +
            v.message,
        )
      for (const d of report.diagnostics)
        console.log(d.code + ' ' + (d.file ?? '') + ' ' + d.message)
    }
    process.exitCode = report.status === 'failed' ? 1 : report.status === 'incomplete' ? 2 : 0
  })

cli
  .command('generate')
  .description('生成标准工程模块')
  .command('feature <name>')
  .description('创建业务模块（不覆盖已有代码）')
  .option('--app <app>', '应用目录名称或包名')
  .option('--dry-run', '仅预览，不写入文件')
  .option('--json', '以 JSON 格式输出')
  .action((name: string, opts: { app?: string; dryRun?: boolean; json?: boolean }) => {
    const r = root()
    const cfg = loadConfig(r)
    const idx = buildIndex(r)

    const apps = idx.units.filter(
      (u) =>
        u.kind === 'app' &&
        (!opts.app || u.name === opts.app || path.basename(u.path) === opts.app),
    )

    if (apps.length !== 1) throw Error('请使用 --app 唯一指定目标应用')

    const plan = planFeature(
      r,
      apps[0]!.path,
      cfg.project.sourceDir,
      cfg.project.featureDir,
      cfg.project.publicEntry,
      name,
    )

    const result = opts.dryRun ? { status: 'preview', ...describePlan(plan) } : executePlan(plan)
    if (opts.json) print(result)
    else
      console.log(
        (result.status === 'preview' ? '预览：' : '已创建：') +
          result.target +
          '（' +
          result.operations.length +
          ' 个文件）',
      )
    if (result.conflict) process.exitCode = 1
  })

try {
  cli.parse()
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
}
