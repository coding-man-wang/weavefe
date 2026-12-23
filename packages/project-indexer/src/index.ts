import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { parse } from '@vue/compiler-sfc'
import fg from 'fast-glob'
import { parse as yamlParse } from 'yaml'
import { isBuiltin } from 'node:module'
import {
  VERSION,
  projectSchema,
  architectureSchema,
  policySchema,
  safePath,
  slash,
  sha256,
  inside,
  type WorkspaceUnit,
  type Feature,
  type FileFact,
  type Edge,
  type Diagnostic,
  type ProjectIndex,
} from '../../contracts/src/index.js'

type Occurrence = { specifier: string; kind: 'runtime' | 'type'; line: number }

type Manifest = {
  name?: string
  exports?: unknown
  main?: string
  module?: string
  types?: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}

const codeRE = /\.(?:[cm]?[jt]s|[jt]sx|vue)$/

const ignored = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/coverage/**',
  '**/.weavefe/**',
]

function packageRootEntry(m: Manifest): string | null {
  let ex = m.exports
  if (typeof ex === 'object' && ex !== null && '.' in ex) ex = (ex as Record<string, unknown>)['.']
  if (typeof ex === 'object' && ex !== null) {
    const r = ex as Record<string, unknown>
    ex = r.import ?? r.default ?? r.types
  }
  return typeof ex === 'string' ? ex : (m.module ?? m.main ?? m.types ?? null)
}

function extract(
  source: string,
  file: string,
  offset: number,
  diagnostics: Diagnostic[],
): Occurrence[] {
  const kind = file.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : file.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : file.endsWith('.js')
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS

  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind)
  const out: Occurrence[] = []
  const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1 + offset

  const add = (n: ts.Node | undefined, k: 'runtime' | 'type', at: ts.Node) => {
    if (n && ts.isStringLiteralLike(n)) out.push({ specifier: n.text, kind: k, line: line(at) })
    else
      diagnostics.push({
        code: 'DYNAMIC_IMPORT',
        file,
        line: line(at),
        message: '非字面量 import/require 无法进行静态解析',
      })
  }

  for (const d of (
    sf as ts.SourceFile & {
      parseDiagnostics?: readonly ts.DiagnosticWithLocation[]
    }
  ).parseDiagnostics ?? [])
    diagnostics.push({
      code: 'PARSE_ERROR',
      file,
      line: sf.getLineAndCharacterOfPosition(d.start).line + 1 + offset,
      message: ts.flattenDiagnosticMessageText(d.messageText, ' '),
    })

  function walk(n: ts.Node) {
    if (ts.isImportDeclaration(n))
      add(n.moduleSpecifier, n.importClause?.isTypeOnly ? 'type' : 'runtime', n)
    else if (ts.isExportDeclaration(n) && n.moduleSpecifier)
      add(n.moduleSpecifier, n.isTypeOnly ? 'type' : 'runtime', n)
    else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference))
      add(n.moduleReference.expression, n.isTypeOnly ? 'type' : 'runtime', n)
    else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument))
      add(n.argument.literal, 'type', n)
    else if (ts.isCallExpression(n)) {
      if (
        n.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(n.expression) && n.expression.text === 'require')
      )
        add(n.arguments[0], 'runtime', n)
      else if (
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === 'glob' &&
        ts.isMetaProperty(n.expression.expression)
      )
        diagnostics.push({
          code: 'UNSUPPORTED_GLOB_IMPORT',
          file,
          line: line(n),
          message: 'V0.1 暂不展开 import.meta.glob',
        })
    }
    ts.forEachChild(n, walk)
  }

  walk(sf)
  return out
}

export function buildIndex(root: string): ProjectIndex {
  const diagnostics: Diagnostic[] = []
  const units: WorkspaceUnit[] = []
  const modules: Feature[] = []
  const files: FileFact[] = []
  const dependencies: Edge[] = []
  const fingerprintParts: string[] = []

  const record = (rel: string) => {
    const b = fs.readFileSync(safePath(root, rel))
    fingerprintParts.push(rel + ':' + sha256(b))
    return b
  }

  const project = projectSchema.parse(JSON.parse(record('engineering/project.json').toString()))

  const architecture = architectureSchema.parse(
    JSON.parse(record('engineering/architecture.json').toString()),
  )

  const policy = policySchema.parse(JSON.parse(record('engineering/policy.json').toString()))
  const policyDigest = sha256(JSON.stringify(policy))

  const ws = yamlParse(record('pnpm-workspace.yaml').toString()) as {
    packages?: unknown
  }

  record('package.json')
  if (fs.existsSync(safePath(root, 'pnpm-lock.yaml'))) record('pnpm-lock.yaml')
  const sourceTexts = new Map<string, string>()
  const sourceLists = new Map<string, string[]>()

  function sourcePaths(source: string, collectDiagnostics: boolean): string[] {
    const result: string[] = []
    const stack = [source]
    while (stack.length) {
      const dir = stack.pop()!
      for (const d of fs.readdirSync(safePath(root, dir), {
        withFileTypes: true,
      })) {
        if (['node_modules', '.git', 'dist', 'coverage', '.weavefe'].includes(d.name)) continue
        const rel = dir + '/' + d.name
        if (d.isSymbolicLink()) {
          if (collectDiagnostics)
            diagnostics.push({
              code: 'SYMLINK_SOURCE',
              file: rel,
              message: '符号链接源码不在静态分析范围内',
            })
        } else if (d.isDirectory()) stack.push(rel)
        else if (d.isFile()) result.push(rel)
      }
    }
    return result.sort()
  }

  if (!Array.isArray(ws.packages) || !ws.packages.every((x) => typeof x === 'string'))
    throw Error('pnpm-workspace.yaml 的 packages 配置无效')

  const globDirs = (patterns: string[]) => {
    for (const p of patterns)
      if (path.isAbsolute(p) || p.split('/').includes('..') || p.includes('\\'))
        throw Error('不安全的工作区匹配表达式：' + p)
    return fg
      .sync(patterns, {
        cwd: root,
        onlyDirectories: true,
        followSymbolicLinks: false,
        ignore: ignored,
      })
      .sort()
  }

  // pnpm 匹配工作区目录；以真实 package.json 为事实依据。
  const listed = new Set(
    globDirs(ws.packages as string[]).filter((p) =>
      fs.existsSync(path.join(root, p, 'package.json')),
    ),
  )

  const names = new Set<string>()
  const paths = new Set<string>()
  for (const [kind, patterns] of [
    ['app', architecture.appPatterns],
    ['package', architecture.packagePatterns],
  ] as const) {
    for (const p of globDirs(patterns)) {
      if (!listed.has(p)) {
        diagnostics.push({
          code: 'UNREGISTERED_WORKSPACE',
          file: p,
          message: '目录不在工作区内或缺少 package.json',
        })

        continue
      }
      if (paths.has(p)) throw Error('应用与共享包的匹配规则重叠：' + p)
      paths.add(p)
      const m = JSON.parse(record(p + '/package.json').toString()) as Manifest
      if (!m.name || names.has(m.name)) throw Error('包名称缺失或重复：' + p)
      names.add(m.name)
      const rawEntry = packageRootEntry(m)
      let entry: string | null = null
      if (rawEntry) {
        const abs = path.resolve(root, p, rawEntry)
        if (!inside(path.join(root, p), abs)) throw Error('包入口超出包目录范围：' + p)
        entry = slash(path.relative(root, abs))
      }

      units.push({
        id: m.name,
        name: m.name,
        path: p,
        kind,
        entry,
        dependencies: [
          ...new Set(
            Object.keys({
              ...m.dependencies,
              ...m.devDependencies,
              ...m.peerDependencies,
              ...m.optionalDependencies,
            }),
          ),
        ].sort(),
      })

      const source = p + '/' + project.sourceDir
      if (!fs.existsSync(safePath(root, source))) {
        diagnostics.push({
          code: 'MISSING_SOURCE_ROOT',
          file: source,
          message: '已声明的工作区缺少源码目录',
        })

        continue
      }
      if (kind === 'app') {
        const froot = source + '/' + project.featureDir
        if (fs.existsSync(safePath(root, froot))) {
          for (const d of fs
            .readdirSync(safePath(root, froot), { withFileTypes: true })
            .sort((a, b) => a.name.localeCompare(b.name))) {
            if (d.isSymbolicLink()) {
              diagnostics.push({
                code: 'SYMLINK_FEATURE',
                file: froot + '/' + d.name,
                message: '不支持符号链接业务模块',
              })

              continue
            }
            if (!d.isDirectory()) continue
            const mp = froot + '/' + d.name
            const pe = mp + '/' + project.publicEntry
            const rd = mp + '/README.md'

            const desc = fs.existsSync(safePath(root, rd))
              ? (fs
                  .readFileSync(safePath(root, rd), 'utf8')
                  .split(/\r?\n/)
                  .filter((s) => s.trim() && !s.startsWith('#'))[0]
                  ?.trim() ?? null)
              : null

            modules.push({
              id: m.name + ':' + d.name,
              name: d.name,
              app: m.name,
              path: mp,
              publicEntry: pe,
              hasPublicEntry:
                fs.existsSync(safePath(root, pe)) && fs.statSync(safePath(root, pe)).isFile(),
              description: desc,
            })
          }
        }
      }
      const pathsInSource = sourcePaths(source, true)
      sourceLists.set(source, pathsInSource)
      for (const full of pathsInSource) {
        const rel = full.slice(source.length + 1)
        const buf = record(full)
        if (codeRE.test(full)) sourceTexts.set(full, buf.toString('utf8'))
        const feature = modules.find((x) => full.startsWith(x.path + '/'))

        const layer =
          kind === 'package' ? 'package' : feature ? 'features' : (rel.split('/')[0] ?? 'unknown')

        files.push({
          path: full,
          workspace: m.name,
          layer,
          feature: feature?.id ?? null,
          sha256: sha256(buf),
          code: codeRE.test(full),
        })
      }
      for (const f of ['tsconfig.json', 'vite.config.ts', 'vite.config.js'])
        if (fs.existsSync(safePath(root, p + '/' + f))) record(p + '/' + f)
    }
  }
  if (!units.some((u) => u.kind === 'app'))
    diagnostics.push({
      code: 'NO_APPLICATION',
      message: '未发现应用，请检查架构匹配规则',
    })
  for (const p of listed)
    if (!paths.has(p))
      diagnostics.push({
        code: 'UNCLASSIFIED_WORKSPACE',
        file: p,
        message: '工作区未被架构匹配规则分类',
      })
  const byFile = new Map(files.map((f) => [f.path, f]))
  const unitByName = new Map(units.map((u) => [u.name, u]))

  function existing(base: string): string | null {
    const candidates = [
      base,
      ...['.ts', '.tsx', '.vue', '.js', '.jsx', '.mts', '.mjs', '.json'].map((e) => base + e),
      ...['index.ts', 'index.tsx', 'index.vue', 'index.js'].map((e) => base + '/' + e),
    ]

    if (/\.m?js$/.test(base)) candidates.push(base.replace(/\.m?js$/, '.ts'))
    for (const c of candidates) {
      if (!inside(root, c)) continue
      const rel = slash(path.relative(root, c))
      try {
        const p = safePath(root, rel)
        if (fs.statSync(p).isFile()) return rel
      } catch (e) {
        if (
          (e as NodeJS.ErrnoException).code !== 'ENOENT' &&
          (e as NodeJS.ErrnoException).code !== 'ENOTDIR'
        )
          throw e
      }
    }
    return null
  }

  function resolve(
    f: FileFact,
    o: Occurrence,
  ): { to: string; targetKind: 'local' | 'external' } | null {
    const unit = unitByName.get(f.workspace)!
    const spec = o.specifier.split(/[?#]/)[0] ?? ''
    let base: string | null = null
    if (spec.startsWith('.')) base = path.resolve(root, path.dirname(f.path), spec)
    else if (spec.startsWith(architecture.aliasPrefix))
      base = path.resolve(
        root,
        unit.path,
        project.sourceDir,
        spec.slice(architecture.aliasPrefix.length),
      )
    else {
      const packageName = spec.startsWith('@')
        ? spec.split('/').slice(0, 2).join('/')
        : (spec.split('/')[0] ?? '')

      const pkg = unitByName.get(packageName)
      if (pkg) {
        const sub = spec.slice(packageName.length).replace(/^\//, '')
        if (!sub && pkg.entry) base = path.resolve(root, pkg.entry)
        else if (sub) base = path.resolve(root, pkg.path, sub)
      } else if (isBuiltin(spec) || unit.dependencies.includes(packageName))
        return { to: spec, targetKind: 'external' }
    }
    const to = base ? existing(base) : null
    if (to) {
      if (codeRE.test(to) && !byFile.has(to))
        diagnostics.push({
          code: 'UNINDEXED_TARGET',
          file: f.path,
          line: o.line,
          message: '本地源码超出索引范围：' + to,
        })
      return { to, targetKind: 'local' }
    }

    diagnostics.push({
      code: 'UNRESOLVED_IMPORT',
      file: f.path,
      line: o.line,
      message: '无法解析依赖：' + o.specifier,
    })

    return null
  }

  for (const f of files.filter((f) => f.code)) {
    const content = sourceTexts.get(f.path)!
    let occ: Occurrence[] = []
    if (f.path.endsWith('.vue')) {
      const parsed = parse(content, { filename: f.path })
      for (const e of parsed.errors)
        diagnostics.push({
          code: 'SFC_PARSE_ERROR',
          file: f.path,
          message: typeof e === 'string' ? e : e.message,
        })
      for (const script of [parsed.descriptor.script, parsed.descriptor.scriptSetup])
        if (script) {
          if (script.src)
            diagnostics.push({
              code: 'EXTERNAL_SCRIPT',
              file: f.path,
              message: '暂不支持外部 Vue 单文件组件脚本',
            })
          else occ.push(...extract(script.content, f.path, script.loc.start.line - 1, diagnostics))
        }
    } else occ = extract(content, f.path, 0, diagnostics)
    for (const o of occ) {
      const r = resolve(f, o)
      if (r)
        dependencies.push({
          from: f.path,
          ...r,
          kind: o.kind,
          specifier: o.specifier,
          line: o.line,
        })
    }
  }
  // 再次核对源码事实，避免输出已知过期的索引。
  for (const item of fingerprintParts) {
    const i = item.lastIndexOf(':')
    const rel = item.slice(0, i)
    const expected = item.slice(i + 1)
    if (sha256(fs.readFileSync(safePath(root, rel))) !== expected)
      throw Error('扫描期间源码发生变化：' + rel)
  }
  for (const [source, expected] of sourceLists)
    if (JSON.stringify(sourcePaths(source, false)) !== JSON.stringify(expected))
      throw Error('扫描期间源码文件列表发生变化：' + source)
    
  return {
    schemaVersion: 1,
    analyzerVersion: VERSION,
    project: project.name,
    fingerprint: sha256(fingerprintParts.sort().join('\n') + '\n' + VERSION),
    policyDigest,
    units,
    modules,
    files,
    dependencies,
    diagnostics,
  }
}
