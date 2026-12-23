import fs from 'node:fs'
import path from 'node:path'
import { validName, safePath, slash } from '../../contracts/src/index.js'

export interface PlanEntry {
  path: string
  content: Buffer
}

export interface GenerationPlan {
  operation: 'create_project' | 'create_feature'
  target: string
  entries: PlanEntry[]
  template?: { id: string; version: string }
}

const binary = (p: string) => p.endsWith('.tgz')

export function planTemplate(template: string, parent: string, name: string): GenerationPlan {
  validName(name)

  const metadata = JSON.parse(fs.readFileSync(safePath(template, '_template.json'), 'utf8')) as {
    id?: string
    version?: string
    variables?: { projectName?: { type?: string; required?: boolean } }
  }

  if (
    metadata.id !== 'vue-admin' ||
    typeof metadata.version !== 'string' ||
    metadata.variables?.projectName?.type !== 'string' ||
    metadata.variables.projectName.required !== true
  )
    throw Error('模板清单无效')
  const entries: PlanEntry[] = []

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
          path: rel,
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
  return {
    operation: 'create_project',
    target: safePath(parent, name),
    entries,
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
      {
        path: entry,
        content: Buffer.from('// 业务模块公开 API：在此导出对外能力。\nexport {}\n'),
      },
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
  return {
    status: 'created',
    ...describePlan(plan),
    conflict: false,
    createdCount: written.length,
  }
}
