import {
  descriptions,
  sha256,
  type ProjectIndex,
  type PolicyConfig,
  type PolicyReport,
  type RuleId,
  type Violation,
} from '../../contracts/src/index.js'

export function evaluatePolicy(index: ProjectIndex, config: PolicyConfig): PolicyReport {
  if (index.policyDigest !== sha256(JSON.stringify(config)))
    throw Error('索引生成后规则发生变化，请重新扫描后再检查')
  const violations: Violation[] = []

  const add = (
    ruleId: RuleId,
    source: string,
    target?: string,
    line?: number,
    chain?: string[],
  ) => {
    const severity = config.rules[ruleId]
    if (!severity || severity === 'off') return

    violations.push({
      ruleId,
      severity,
      message: descriptions[ruleId],
      source,
      ...(target ? { target } : {}),
      ...(line !== undefined ? { line } : {}),
      ...(chain ? { chain } : {}),
    })
  }

  const files = new Map(index.files.map((f) => [f.path, f]))
  const units = new Map(index.units.map((u) => [u.name, u]))
  const mods = new Map(index.modules.map((m) => [m.id, m]))
  for (const m of index.modules) if (!m.hasPublicEntry) add('ARCH-006', m.path, m.publicEntry)
  for (const e of index.dependencies) {
    if (e.targetKind !== 'local') continue
    const a = files.get(e.from)
    const b = files.get(e.to)
    if (!a || !b) continue
    const ua = units.get(a.workspace)!
    const ub = units.get(b.workspace)!
    if (a.layer === 'shared' && ['features', 'pages', 'app'].includes(b.layer))
      add('ARCH-001', e.from, e.to, e.line)
    if (a.layer === 'features' && ['pages', 'app'].includes(b.layer))
      add('ARCH-002', e.from, e.to, e.line)
    if (b.feature && a.feature !== b.feature && mods.get(b.feature)?.publicEntry !== b.path)
      add('ARCH-003', e.from, e.to, e.line)
    if (
      (ua.kind === 'package' && ub.kind === 'app') ||
      (ua.kind === 'app' && ub.kind === 'app' && ua.id !== ub.id)
    )
      add('ARCH-005', e.from, e.to, e.line)
    if (
      ub.kind === 'package' &&
      ua.id !== ub.id &&
      (e.specifier !== ub.name || e.to !== ub.entry || !ua.dependencies.includes(ub.name))
    )
      add('ARCH-007', e.from, e.to, e.line)
  }
  // 对有向运行时依赖图执行深度优先搜索，报告代表性的回边和真实循环路径。
  const adj = new Map<string, string[]>()
  for (const e of index.dependencies)
    if (e.kind === 'runtime' && e.targetKind === 'local' && files.has(e.from) && files.has(e.to)) {
      const a = adj.get(e.from) ?? []
      if (!a.includes(e.to)) a.push(e.to)
      adj.set(e.from, a)
    }
  const color = new Map<string, number>()

  for (const start of [...files.keys()].sort()) {
    if (color.has(start)) continue
    const stack: { node: string; next: number }[] = [{ node: start, next: 0 }]
    color.set(start, 1)
    while (stack.length) {
      const top = stack[stack.length - 1]!
      const nexts = adj.get(top.node) ?? []
      if (top.next >= nexts.length) {
        color.set(top.node, 2)
        stack.pop()
        continue
      }
      const target = nexts[top.next++]!
      if (color.get(target) === 1) {
        const i = stack.findIndex((s) => s.node === target)
        add('ARCH-004', top.node, target, undefined, [...stack.slice(i).map((s) => s.node), target])
      } else if (!color.has(target)) {
        color.set(target, 1)
        stack.push({ node: target, next: 0 })
      }
    }
  }
  const errors = violations.filter((v) => v.severity === 'error').length
  return {
    schemaVersion: 1,
    status: errors ? 'failed' : index.diagnostics.length ? 'incomplete' : 'passed',
    fingerprint: index.fingerprint,
    violations,
    diagnostics: index.diagnostics,
    summary: {
      files: index.files.length,
      modules: index.modules.length,
      edges: index.dependencies.length,
      errors,
      warnings: violations.length - errors,
    },
  }
}
