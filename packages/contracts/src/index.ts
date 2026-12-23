import { z } from 'zod'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, lstatSync, existsSync } from 'node:fs'
import path from 'node:path'

export const VERSION = '0.1.0'

export const ruleIds = [
  'ARCH-001',
  'ARCH-002',
  'ARCH-003',
  'ARCH-004',
  'ARCH-005',
  'ARCH-006',
  'ARCH-007',
] as const

export type RuleId = (typeof ruleIds)[number]

export const descriptions: Record<RuleId, string> = {
  'ARCH-001': '公共能力层 shared 不得依赖业务层、页面层或应用层',
  'ARCH-002': '业务层 features 不得反向依赖页面层 pages 或应用层 app',
  'ARCH-003': '外部访问业务模块必须通过其公开入口',
  'ARCH-004': '存在运行时循环依赖',
  'ARCH-005': '共享包不得依赖应用源码；不同应用不得直接依赖彼此源码',
  'ARCH-006': '业务模块必须具有公开入口',
  'ARCH-007': '跨工作区包导入必须使用已声明的公开包名和依赖',
}

const relSegment = z
  .string()
  .regex(/^[a-zA-Z0-9._-]+$/)
  .refine((s) => s !== '.' && s !== '..')

export const projectSchema = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1),
    sourceDir: relSegment,
    featureDir: relSegment,
    publicEntry: z.string().regex(/^[a-zA-Z0-9_-]+\.ts$/),
  })
  .strict()

export const architectureSchema = z
  .object({
    schemaVersion: z.literal(1),
    appPatterns: z.array(z.string().min(1)).min(1),
    packagePatterns: z.array(z.string().min(1)),
    aliasPrefix: z.literal('@/'),
  })
  .strict()

export const policySchema = z
  .object({
    schemaVersion: z.literal(1),
    rules: z.record(z.enum(ruleIds), z.enum(['error', 'warn', 'off'])),
  })
  .strict()
  .refine((p) => ruleIds.every((k) => p.rules[k] !== undefined), '必须显式配置所有规则编号')

export type ProjectConfig = z.infer<typeof projectSchema>

export type ArchitectureConfig = z.infer<typeof architectureSchema>

export type PolicyConfig = z.infer<typeof policySchema>

export interface Diagnostic {
  code: string
  message: string
  file?: string
  line?: number
}

export interface WorkspaceUnit {
  id: string
  path: string
  kind: 'app' | 'package'
  name: string
  entry: string | null
  dependencies: string[]
}

export interface Feature {
  id: string
  name: string
  app: string
  path: string
  publicEntry: string
  hasPublicEntry: boolean
  description: string | null
}

export interface FileFact {
  path: string
  workspace: string
  layer: string
  feature: string | null
  sha256: string
  code: boolean
}

export interface Edge {
  from: string
  to: string
  kind: 'runtime' | 'type'
  targetKind: 'local' | 'external'
  specifier: string
  line: number
}

export interface ProjectIndex {
  schemaVersion: 1
  analyzerVersion: string
  project: string
  fingerprint: string
  policyDigest: string
  units: WorkspaceUnit[]
  modules: Feature[]
  files: FileFact[]
  dependencies: Edge[]
  diagnostics: Diagnostic[]
}

export interface Violation {
  ruleId: RuleId
  severity: 'error' | 'warn'
  message: string
  source: string
  target?: string
  line?: number
  chain?: string[]
}

export interface PolicyReport {
  schemaVersion: 1
  status: 'passed' | 'failed' | 'incomplete'
  fingerprint: string
  violations: Violation[]
  diagnostics: Diagnostic[]
  summary: {
    files: number
    modules: number
    edges: number
    errors: number
    warnings: number
  }
}

export const slash = (p: string) => p.split(path.sep).join('/')

export const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

export function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'))
}

export function inside(root: string, target: string): boolean {
  const r = path.relative(root, target)
  return r === '' || (!r.startsWith('..' + path.sep) && r !== '..' && !path.isAbsolute(r))
}

export function safePath(root: string, relative: string): string {
  if (path.isAbsolute(relative) || relative.split(/[\\/]/).some((x) => x === '..'))
    throw Error('不安全的相对路径：' + relative)
  const target = path.resolve(root, relative)
  if (!inside(root, target)) throw Error('路径超出工作区范围：' + relative)
  // 工程工具读写路径时禁止穿越符号链接。
  for (let p = target; p !== root; p = path.dirname(p)) {
    try {
      if (lstatSync(p).isSymbolicLink())
        throw Error('不支持符号链接路径：' + slash(path.relative(root, p)))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }
  return target
}

export function findRoot(start = process.cwd()): string {
  let p = realpathSync(start)
  while (true) {
    if (existsSync(path.join(p, 'engineering/project.json'))) return p
    const parent = path.dirname(p)
    if (parent === p) throw Error('未找到 WeaveFE 项目（缺少 engineering/project.json）')
    p = parent
  }
}

export function loadConfig(root: string) {
  return {
    project: projectSchema.parse(readJson(safePath(root, 'engineering/project.json'))),
    architecture: architectureSchema.parse(
      readJson(safePath(root, 'engineering/architecture.json')),
    ),
    policy: policySchema.parse(readJson(safePath(root, 'engineering/policy.json'))),
  }
}

export function validName(name: string) {
  if (
    !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name) ||
    name.length > 64 ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(name)
  )
    throw Error(
      '名称必须使用小写短横线命名（kebab-case），最多 64 个字符，并且不能是 Windows 保留名称',
    )
  return name
}
