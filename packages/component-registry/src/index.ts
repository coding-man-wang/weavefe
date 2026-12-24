import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { compileScript, parse } from '@vue/compiler-sfc'
import { buildIndex } from '../../project-indexer/src/index.js'
import { safePath, sha256, slash } from '../../contracts/src/index.js'
import {
  catalogSchema,
  registryConfigSchema,
  type ComponentContract,
  type PropType,
  type RegisteredComponent,
  type RegistryIssue,
  type RegistryReport,
} from './contracts.js'

const configFile = 'engineering/components.json'

const syntax = (file: string, content: string) =>
  ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const memberName = (n: ts.PropertyName) =>
  ts.isIdentifier(n) || ts.isStringLiteral(n) ? n.text : null

function propertyType(n: ts.TypeNode): PropType | null {
  if (n.kind === ts.SyntaxKind.StringKeyword) return 'string'
  if (n.kind === ts.SyntaxKind.NumberKeyword) return 'number'
  if (n.kind === ts.SyntaxKind.BooleanKeyword) return 'boolean'
  if (ts.isArrayTypeNode(n) && n.elementType.kind === ts.SyntaxKind.StringKeyword) return 'string[]'
  return null
}
function exact(a: string[], b: string[]) {
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
}

// 仅支持直接命名重导出。不能解析的入口不能被当成真实组件 API。
function directExports(file: string, source: string) {
  const map = new Map<string, string>()
  let catalog: string | null = null
  const exports = syntax(file, source).statements
  for (const n of exports) {
    if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) continue
    if (!ts.isExportDeclaration(n)) {
      if (
        ts.canHaveModifiers(n) &&
        ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      )
        throw Error('暂不支持此公开入口导出形式')
      if (ts.isExportAssignment(n)) throw Error('暂不支持默认入口导出')
      continue
    }
    if (n.isTypeOnly) continue
    if (
      !n.moduleSpecifier ||
      !ts.isStringLiteral(n.moduleSpecifier) ||
      !n.exportClause ||
      !ts.isNamedExports(n.exportClause)
    )
      throw Error('暂不支持间接/通配符公开导出')
    const spec = n.moduleSpecifier.text
    const target = slash(path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)))

    for (const e of n.exportClause.elements) {
      if (e.isTypeOnly) continue
      if (e.propertyName?.text !== 'default' || !spec.startsWith('./'))
        throw Error('暂不支持此公开入口导出形式')
      if (e.name.text === 'componentCatalog' && spec.endsWith('/registry.json')) {
        if (catalog) throw Error('重复组件清单导出')
        catalog = target
      } else if (spec.endsWith('.vue')) {
        if (map.has(e.name.text)) throw Error('公开入口存在重复导出：' + e.name.text)
        map.set(e.name.text, target)
      } else throw Error('暂不支持此公开入口导出形式')
    }
  }
  return { components: map, catalog }
}

function inspectApi(file: string, source: string) {
  const parsed = parse(source, { filename: file })
  const setup = parsed.descriptor.scriptSetup
  if (
    parsed.errors.length ||
    !setup ||
    setup.lang !== 'ts' ||
    setup.src ||
    parsed.descriptor.script
  ) {
    throw Error('仅支持内联 TypeScript script setup 组件')
  }
  compileScript(parsed.descriptor, { id: 'weavefe-contract-check' })
  const sf = syntax(file, setup.content)
  const macros = new Map<string, ts.CallExpression>()
  const supported = new Set(['defineProps', 'defineEmits'])
  const unsupported = new Set(['withDefaults', 'defineModel', 'defineSlots', 'defineExpose'])
  function walk(n: ts.Node) {
    // V0.2 的契约只描述 props 与 emits；未知宏不静默通过。
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const name = n.expression.text
      if (unsupported.has(name)) throw Error('暂不支持宏：' + name)
      if (supported.has(name)) {
        const parent = n.parent
        const topExpression = ts.isExpressionStatement(parent) && ts.isSourceFile(parent.parent)
        const topVariable =
          ts.isVariableDeclaration(parent) &&
          parent.initializer === n &&
          ts.isIdentifier(parent.name) &&
          ts.isVariableDeclarationList(parent.parent) &&
          ts.isVariableStatement(parent.parent.parent) &&
          ts.isSourceFile(parent.parent.parent.parent)
        if (!topExpression && !topVariable) throw Error('宏必须位于顶层且不使用解构默认值：' + name)
        if (macros.has(name)) throw Error('重复宏：' + name)
        macros.set(name, n)
      }
    }
    ts.forEachChild(n, walk)
  }
  walk(sf)
  if (parsed.descriptor.template?.content.match(/<slot(?:\s|>|\/)/i))
    throw Error('暂不支持 slot 契约')
  const props: { name: string; type: PropType; required: boolean }[] = []
  const events: { name: string; payload: 'string' | 'none' }[] = []
  for (const [name, call] of macros) {
    const type = call.typeArguments?.[0]
    if (!type || !ts.isTypeLiteralNode(type) || call.arguments.length)
      throw Error('宏需要内联字面量类型：' + name)
    for (const m of type.members) {
      if (!ts.isPropertySignature(m) || !m.type) throw Error('不支持的属性/事件声明')
      const key = memberName(m.name)
      if (!key) throw Error('无法解析属性/事件名称')
      if (name === 'defineProps') {
        const type = propertyType(m.type)
        if (!type) throw Error('不支持的属性类型：' + key)
        props.push({ name: key, type, required: !m.questionToken })
      } else {
        if (m.questionToken || !ts.isTupleTypeNode(m.type) || m.type.elements.length > 1)
          throw Error('事件需要无参数或单字符串参数元组')
        const el = m.type.elements[0]
        const arg = el && ts.isNamedTupleMember(el) ? el.type : el
        if (
          el &&
          ((ts.isNamedTupleMember(el) && (el.questionToken || el.dotDotDotToken)) ||
            arg?.kind !== ts.SyntaxKind.StringKeyword)
        )
          throw Error('不支持的事件参数：' + key)
        events.push({ name: key, payload: el ? 'string' : 'none' })
      }
    }
  }
  return { props, events }
}

const propKey = (p: { name: string; type: string; required: boolean }) =>
  JSON.stringify([p.name, p.type, p.required])
const eventKey = (p: { name: string; payload: string }) => JSON.stringify([p.name, p.payload])
function matchesValue(type: PropType, value: unknown) {
  return type === 'string[]'
    ? Array.isArray(value) && value.every((v) => typeof v === 'string')
    : typeof value === type
}
function checkMetadata(c: ComponentContract): string[] {
  const errors: string[] = []
  if (new Set(c.props.map((p) => p.name)).size !== c.props.length) errors.push('props 重复')
  if (new Set(c.events.map((e) => e.name)).size !== c.events.length) errors.push('events 重复')
  for (const p of c.props) {
    if (!Object.hasOwn(c.preview, p.name)) {
      if (p.required) errors.push('预览缺少必填属性：' + p.name)
    } else if (!matchesValue(p.type, c.preview[p.name])) errors.push('预览属性类型错误：' + p.name)
  }
  for (const p of Object.keys(c.preview))
    if (!c.props.some((x) => x.name === p)) errors.push('未知预览属性：' + p)
  return errors
}

export function buildRegistry(root: string): RegistryReport {
  const violations: RegistryIssue[] = [],
    diagnostics: RegistryIssue[] = []
  const components: RegisteredComponent[] = []
  const issue = (code: string, message: string, file?: string, componentId?: string) =>
    violations.push({ code, message, file, componentId })
  let configDigest = '',
    projectFingerprint = ''
  const finish = (): RegistryReport => ({
    schemaVersion: 1,
    status: violations.length ? 'failed' : diagnostics.length ? 'incomplete' : 'passed',
    fingerprint: sha256(projectFingerprint + ':' + configDigest),
    projectFingerprint,
    components: components.sort((a, b) => a.id.localeCompare(b.id)),
    violations,
    diagnostics,
  })
  try {
    const cfgText = fs.readFileSync(safePath(root, configFile), 'utf8')
    configDigest = sha256(cfgText)
    const cfg = registryConfigSchema.safeParse(JSON.parse(cfgText))
    if (!cfg.success) {
      issue('CMP-001', '组件配置无效：' + cfg.error.message, configFile)
      return finish()
    }
    const index = buildIndex(root)
    projectFingerprint = index.fingerprint
    if (index.diagnostics.length)
      diagnostics.push(
        ...index.diagnostics.map((d) => ({ code: d.code, message: d.message, file: d.file })),
      )
    const facts = new Map(index.files.map((f) => [f.path, f]))
    const read = (file: string) => {
      const fact = facts.get(file)
      if (!fact) throw Error('文件未纳入源码事实索引：' + file)
      const bytes = fs.readFileSync(safePath(root, file))
      if (sha256(bytes) !== fact.sha256) throw Error('扫描后文件发生变化：' + file)
      return bytes.toString('utf8')
    }
    const seen = new Set<string>()
    for (const pkg of cfg.data.packages) {
      const unit = index.units.find((u) => u.kind === 'package' && u.name === pkg)
      if (!unit || !unit.entry) {
        issue('CMP-002', '未找到共享组件包或公开入口：' + pkg, configFile)
        continue
      }
      const manifest = unit.path + '/src/registry.json'
      let raw: unknown
      try {
        raw = JSON.parse(read(manifest))
      } catch (e) {
        if (!facts.has(manifest) || e instanceof SyntaxError)
          issue('CMP-001', '组件清单缺失或不是有效 JSON', manifest)
        else diagnostics.push({ code: 'CMP-READ', message: String(e), file: manifest })
        continue
      }
      const parsed = catalogSchema.safeParse(raw)
      if (!parsed.success) {
        issue('CMP-001', '组件清单无效：' + parsed.error.message, manifest)
        continue
      }
      if (!facts.has(unit.entry)) {
        issue('CMP-002', '组件包公开入口不在源码目录内', unit.entry)
        continue
      }
      const entry = directExports(unit.entry, read(unit.entry))
      if (entry.catalog !== manifest) {
        issue('CMP-002', '公开入口必须导出相同组件清单 componentCatalog', unit.entry)
        continue
      }
      const exports = entry.components
      const registered = new Set<string>()
      for (const c of parsed.data.components) {
        const before = violations.length
        const source = unit.path + '/' + c.source
        if (seen.has(c.id)) issue('CMP-003', '组件 ID 重复', manifest, c.id)
        seen.add(c.id)
        if (registered.has(c.exportName)) issue('CMP-003', '组件导出名称重复', manifest, c.id)
        registered.add(c.exportName)
        if (exports.get(c.exportName) !== source || !facts.has(source)) {
          issue('CMP-002', '组件必须通过包的公开入口直接导出真实 Vue 源码', source, c.id)
          continue
        }
        for (const m of checkMetadata(c)) issue('CMP-005', m, manifest, c.id)
        try {
          const api = inspectApi(source, read(source))
          if (
            !exact(api.props.map(propKey), c.props.map(propKey)) ||
            !exact(api.events.map(eventKey), c.events.map(eventKey))
          ) {
            issue('CMP-004', '清单 props/emits 与源码声明不一致', source, c.id)
          }
        } catch (e) {
          diagnostics.push({
            code: 'CMP-UNSUPPORTED',
            message: String(e),
            file: source,
            componentId: c.id,
          })
          continue
        }
        if (before === violations.length) components.push({ ...c, packageName: pkg, manifest })
      }
      for (const [name, file] of exports)
        if (!registered.has(name)) issue('CMP-006', '公开 Vue 组件未登记契约：' + name, file)
    }
    if (
      sha256(fs.readFileSync(safePath(root, configFile), 'utf8')) !== configDigest ||
      buildIndex(root).fingerprint !== projectFingerprint
    ) {
      diagnostics.push({ code: 'CMP-STALE', message: '扫描期间工程事实发生变化，请重新运行' })
    }
  } catch (e) {
    diagnostics.push({
      code: 'CMP-READ',
      message: '组件检查不完整：' + String(e),
      file: configFile,
    })
  }
  return finish()
}

// 确定性的文本检索，不使用模型、向量或假装理解需求；查询词全部命中才返回。
export function searchComponents(components: RegisteredComponent[], query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return components
    .map((c) => {
      const title = (c.id + ' ' + c.exportName).toLowerCase()
      const tags = c.tags.join(' ').toLowerCase()
      const text = [c.description, ...c.scenarios, c.category].join(' ').toLowerCase()
      const scores = terms.map((t) =>
        title === t || c.id === t || c.exportName.toLowerCase() === t
          ? 10
          : title.includes(t)
            ? 6
            : tags.includes(t)
              ? 4
              : text.includes(t)
                ? 2
                : 0,
      )
      return {
        component: c,
        score: scores.reduce<number>((a, b) => a + b, 0),
        matched: scores.every((s) => s > 0),
      }
    })
    .filter((r) => r.matched)
    .sort((a, b) => b.score - a.score || a.component.id.localeCompare(b.component.id))
    .map(({ component, score }) => ({ component, score }))
}
