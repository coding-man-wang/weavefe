import fs from 'node:fs'
import path from 'node:path'
import { VERSION, validName, safePath, slash } from '../../contracts/src/index.js'

export interface PlanEntry {
  path: string
  content: Buffer
}
export interface GenerationPlan {
  operation: 'create_project' | 'create_feature' | 'adopt_project'
  target: string
  entries: PlanEntry[]
  template?: { id: string; version: string }
  tooling?: 'bundled' | 'registry'
}
const binary = (p: string) => p.endsWith('.tgz')
export function planTemplate(template: string, parent: string, name: string, tooling: 'bundled' | 'registry' = 'bundled'): GenerationPlan {
  if (tooling !== 'bundled' && tooling !== 'registry') throw Error('tooling 必须为 bundled 或 registry')
  validName(name)
  const metadata = JSON.parse(fs.readFileSync(safePath(template, '_template.json'), 'utf8')) as {
    id?: string
    version?: string
    variables?: { projectName?: { type?: string; required?: boolean } }
  }
  if (
    metadata.id !== 'vue-admin' ||
    metadata.version !== VERSION ||
    metadata.variables?.projectName?.type !== 'string' ||
    metadata.variables.projectName.required !== true
  )
    throw Error('模板清单无效')
  const entries: PlanEntry[] = []
  const tools = ['cli', 'agent-core', 'agent-vue', 'agent-ui']
  const expectedTarballs = tools.map(p => '.weavefe-tooling/weavefe-' + p + '-' + VERSION + '.tgz')
  function walk(dir: string) {
    for (const d of fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, d.name)
      if (d.isSymbolicLink()) throw Error('模板包含符号链接')
      if (d.isDirectory()) walk(p)
      else if (d.isFile()) {
        const rel = slash(path.relative(template, p))
        if (rel === '_template.json') continue
        const b = fs.readFileSync(p)
        entries.push({
          path: rel === '_gitignore' ? '.gitignore' : rel,
          content: binary(rel)
            ? b
            : Buffer.from(b.toString('utf8').replaceAll('__PROJECT_NAME__', name)),
        })
      }
    }
  }
  walk(template)
  if (
    !entries.some((e) => e.path === 'package.json') ||
    !entries.some((e) => e.path.startsWith('.weavefe-tooling/') && binary(e.path))
  )
    throw Error('缺少模板或 CLI 安装包，请先执行 pnpm build')
  const tarballs = entries.filter(e => e.path.startsWith('.weavefe-tooling/')).map(e => e.path).sort()
  if (JSON.stringify(tarballs) !== JSON.stringify([...expectedTarballs].sort())) throw Error('模板工具包集合或版本不一致')
  // 校验标准本地依赖，仅允许四个明确的工具包切换为 registry 精确版本。
  for (const [file, section, names, prefix] of [
    ['package.json', 'devDependencies', ['cli'], 'file:./'],
    ['apps/agent-console/package.json', 'dependencies', tools.slice(1), 'file:../../'],
  ] as const) {
    const entry = entries.find(e => e.path === file)
    if (!entry) throw Error('缺少模板包清单：' + file)
    const manifest = JSON.parse(entry.content.toString('utf8'))
    for (const p of names) {
      const key = '@weavefe/' + p, expected = prefix + '.weavefe-tooling/weavefe-' + p + '-' + VERSION + '.tgz'
      if (manifest[section]?.[key] !== expected) throw Error('模板工具依赖版本不一致：' + key)
      if (tooling === 'registry') manifest[section][key] = VERSION
    }
    if (tooling === 'registry') entry.content = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')
  }
  return {
    operation: 'create_project',
    target: safePath(parent, name),
    entries: tooling === 'registry' ? entries.filter(e => !e.path.startsWith('.weavefe-tooling/')) : entries,
    tooling,
    template: { id: metadata.id, version: metadata.version },
  }
}
export function planFeature(
  root: string,
  appPath: string,
  sourceDir: string,
  featureDir: string,
  entry: string,
  name: string,
): GenerationPlan {
  validName(name)
  const parent = safePath(root, [appPath, sourceDir, featureDir].join('/'))
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory())
    throw Error('业务模块根目录不存在，请先显式创建：' + parent)
  return {
    operation: 'create_feature',
    target: safePath(parent, name),
    entries: [
      { path: entry, content: Buffer.from('// 业务模块公开 API：在此导出对外能力。\nexport {}\n') },
      {
        path: 'README.md',
        content: Buffer.from('# ' + name + '\n\n扩展本模块前，请描述业务职责与约束。\n'),
      },
    ],
  }
}
export function describePlan(plan: GenerationPlan) {
  return {
    operation: plan.operation,
    target: plan.target,
    ...(plan.template ? { template: plan.template } : {}),
    ...(plan.tooling ? { tooling: plan.tooling } : {}),
    operations: plan.entries.map((e) => ({ type: 'create', path: e.path })),
    conflict: fs.existsSync(plan.target),
  }
}
export function executePlan(plan: GenerationPlan) {
  // 独占创建目录，避免覆盖已有项目或模块。
  // 只回滚本次操作创建的文件和目录。
  const dirs: string[] = []
  const written: string[] = []
  function mkdir(p: string) {
    if (fs.existsSync(p)) {
      if (!fs.statSync(p).isDirectory()) throw Error('目标不是目录：' + p)
      return
    }
    mkdir(path.dirname(p))
    fs.mkdirSync(p)
    dirs.push(p)
  }
  fs.mkdirSync(plan.target)
  dirs.push(plan.target)
  try {
    for (const e of plan.entries) {
      const p = safePath(plan.target, e.path)
      mkdir(path.dirname(p))
      fs.writeFileSync(p, e.content, { flag: 'wx' })
      written.push(p)
    }
  } catch (error) {
    for (const p of written.reverse())
      try {
        fs.unlinkSync(p)
      } catch {}
    for (const p of dirs.reverse())
      try {
        fs.rmdirSync(p)
      } catch {}
    throw error
  }
  return { status: 'created', ...describePlan(plan), conflict: false, createdCount: written.length }
}
