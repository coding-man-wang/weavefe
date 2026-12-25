import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { buildIndex } from '../packages/project-indexer/src/index.js'
import { buildRegistry, searchComponents } from '../packages/component-registry/src/index.js'
import { evaluatePolicy } from '../packages/policy-engine/src/index.js'
import { loadConfig, validName, VERSION } from '../packages/contracts/src/index.js'
import {
  planTemplate,
  planFeature,
  executePlan,
  describePlan,
} from '../packages/templates/src/index.js'
const template = fileURLToPath(new URL('../packages/create-weavefe/dist/template', import.meta.url))
function fixture(t: TestContext) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'weavefe-unit-'))
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }))
  const plan = planTemplate(template, parent, 'test-admin')
  executePlan(plan)
  return plan.target
}
const f = (r: string, p: string, c: string) => {
  const target = path.join(r, p)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, c)
}
const src = 'apps/admin/src/'
const report = (r: string) => evaluatePolicy(buildIndex(r), loadConfig(r).policy)
test('模板计划只读、独占创建与本地安装包', (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'weavefe-plan-'))
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }))
  const p = planTemplate(template, parent, 'test-admin')
  assert(!fs.existsSync(p.target))
  assert(p.entries.some((e) => e.path.endsWith('.tgz')))
  executePlan(p)
  assert(fs.existsSync(path.join(p.target, 'AGENTS.md')))
  assert(fs.existsSync(path.join(p.target, '.gitignore')))
  assert(!fs.existsSync(path.join(p.target, '_gitignore')))
  assert(describePlan(p).conflict)
  assert.throws(() => executePlan(p))
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(p.target, 'package.json'), 'utf8')).name,
    'test-admin',
  )
})
test('拒绝不安全名称及 Windows 保留名称', () => {
  for (const n of ['../escape', 'a/b', 'UPPER', 'con', 'nul', 'COM1', 'a b'])
    assert.throws(() => validName(n))
  assert.equal(validName('my-admin'), 'my-admin')
})
test('真实生成源码通过检查并发现 Vue 与工作区导入', (t) => {
  const r = fixture(t)
  const idx = buildIndex(r)
  assert.equal(report(r).status, 'passed')
  assert.equal(idx.units.length, 4)
  assert.equal(idx.modules[0]?.name, 'orders')
  assert(idx.dependencies.some((e) => e.specifier === '@test-admin/ui' && e.targetKind === 'local'))
  assert(
    idx.dependencies.some(
      (e) => e.from.endsWith('OrdersPage.vue') && e.to.endsWith('features/orders/index.ts'),
    ),
  )
  assert(idx.dependencies.some((e) => e.kind === 'type'))
})
test('自动生成与手动创建的模块均可被发现', (t) => {
  const r = fixture(t)
  const plan = planFeature(r, 'apps/admin', 'src', 'features', 'index.ts', 'users')
  assert(!fs.existsSync(plan.target))
  executePlan(plan)
  f(r, src + 'features/products/index.ts', 'export {}\n')
  f(r, src + 'features/products/README.md', '# 产品模块\n\n产品业务领域。\n')
  const idx = buildIndex(r)
  assert.deepEqual(
    idx.modules.map((m) => m.name),
    ['orders', 'products', 'users'],
  )
  assert.equal(report(r).status, 'passed')
  assert.throws(() => executePlan(plan))
})
test('公共层即使通过公开入口也不得依赖业务层', (t) => {
  const r = fixture(t)
  f(r, src + 'shared/invalid.ts', "import '@/features/orders'")
  assert(report(r).violations.some((v) => v.ruleId === 'ARCH-001'))
})
test('页面不得导入业务模块内部实现', (t) => {
  const r = fixture(t)
  f(r, src + 'pages/invalid.ts', "import '@/features/orders/services/orders'")
  assert(report(r).violations.some((v) => v.ruleId === 'ARCH-003'))
})
test('业务模块不得依赖页面层', (t) => {
  const r = fixture(t)
  f(r, src + 'features/orders/bad.ts', "import '@/pages/OrdersPage.vue'")
  assert(report(r).violations.some((v) => v.ruleId === 'ARCH-002'))
})
test('运行时循环依赖报告具体路径', (t) => {
  const r = fixture(t)
  f(r, src + 'shared/a.ts', "import './b'")
  f(r, src + 'shared/b.ts', "import './a'")
  const cycle = report(r).violations.find((v) => v.ruleId === 'ARCH-004')
  assert(cycle?.chain && cycle.chain.length === 3)
  assert.equal(cycle.chain[0], cycle.chain.at(-1))
})
test('纯类型循环不计为运行时循环', (t) => {
  const r = fixture(t)
  f(r, src + 'shared/a.ts', "import type { B } from './b'; export type A={b:B}")
  f(r, src + 'shared/b.ts', "import type { A } from './a'; export type B={a:A}")
  assert.equal(report(r).status, 'passed')
})
test('无法解析的内部导入应判定为检查不完整而非通过', (t) => {
  const r = fixture(t)
  f(r, src + 'shared/missing.ts', "import './missing-other'")
  const x = report(r)
  assert.equal(x.status, 'incomplete')
  assert(x.diagnostics.some((d) => d.code === 'UNRESOLVED_IMPORT'))
})
test('非字面量导入导致检查不完整', (t) => {
  const r = fixture(t)
  f(r, src + 'shared/dynamic.ts', 'export const load=(s:string)=>import(s)')
  assert(report(r).diagnostics.some((d) => d.code === 'DYNAMIC_IMPORT'))
})
test('缺少公开入口的业务模块被阻断', (t) => {
  const r = fixture(t)
  f(r, src + 'features/users/types.ts', 'export type User = {id:string}')
  assert(report(r).violations.some((v) => v.ruleId === 'ARCH-006'))
})
test('工作区包须通过公开入口导入并声明依赖', (t) => {
  const r = fixture(t)
  f(r, src + 'pages/bad.ts', "import '@test-admin/ui/src/PageHeader.vue'")
  assert(report(r).violations.some((v) => v.ruleId === 'ARCH-007'))
})
test('共享包不得导入应用源码', (t) => {
  const r = fixture(t)
  f(r, 'packages/ui/src/bad.ts', "import '../../../apps/admin/src/features/orders/index.ts'")
  assert(report(r).violations.some((v) => v.ruleId === 'ARCH-005'))
})
test('手动变更源码和配置会使指纹失效', (t) => {
  const r = fixture(t)
  const a = buildIndex(r).fingerprint
  assert.equal(a, buildIndex(r).fingerprint)
  f(r, src + 'shared/new.ts', 'export const n=1')
  const b = buildIndex(r).fingerprint
  assert.notEqual(a, b)
  f(r, src + 'shared/new.ts', 'export const n=2')
  assert.notEqual(b, buildIndex(r).fingerprint)
})
test('警告规则不阻断但会报告，配置变化会更新指纹', (t) => {
  const r = fixture(t)
  f(r, src + 'shared/invalid.ts', "import '@/features/orders'")
  const first = report(r)
  assert.equal(first.status, 'failed')
  const target = path.join(r, 'engineering/policy.json')
  const conf = JSON.parse(fs.readFileSync(target, 'utf8'))
  conf.rules['ARCH-001'] = 'warn'
  fs.writeFileSync(target, JSON.stringify(conf))
  const second = report(r)
  assert.equal(second.status, 'passed')
  assert.equal(second.summary.warnings, 1)
  assert.notEqual(first.fingerprint, second.fingerprint)
})
test('规则报告拒绝过期的规则快照', (t) => {
  const r = fixture(t)
  const index = buildIndex(r)
  const conf = loadConfig(r).policy
  conf.rules['ARCH-001'] = 'off'
  assert.throws(() => evaluatePolicy(index, conf), /规则发生变化/)
})
test('平台允许创建符号链接时，源码中的符号链接导致检查不完整', (t) => {
  const r = fixture(t)
  const link = path.join(r, src, 'shared/link.ts')
  try {
    fs.symlinkSync(path.join(r, src, 'features/orders/index.ts'), link, 'file')
  } catch (e) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes((e as NodeJS.ErrnoException).code ?? '')) {
      t.skip('symlink unavailable')
      return
    }
    throw e
  }
  assert(report(r).diagnostics.some((d) => d.code === 'SYMLINK_SOURCE'))
})
test('生成或手写相同模块得到相同索引与规则报告', (t) => {
  const r = fixture(t)
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'weavefe-equivalence-'))
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }))
  const other = planTemplate(template, parent, 'test-admin')
  executePlan(other)
  const p = planFeature(r, 'apps/admin', 'src', 'features', 'index.ts', 'users')
  executePlan(p)
  for (const e of p.entries) f(other.target, src + 'features/users/' + e.path, e.content.toString())
  const a = buildIndex(r)
  const b = buildIndex(other.target)
  assert.deepEqual(a, b)
  assert.deepEqual(report(r), report(other.target))
})
test('手动搭建的存量工作区无需生成器即可建立索引', (t) => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'weavefe-existing-'))
  t.after(() => fs.rmSync(r, { recursive: true, force: true }))
  f(r, 'package.json', '{"name":"existing","private":true}')
  f(r, 'pnpm-workspace.yaml', 'packages:\n  - apps/*\n')
  f(
    r,
    'engineering/project.json',
    '{"schemaVersion":1,"name":"existing","sourceDir":"src","featureDir":"features","publicEntry":"index.ts"}',
  )
  f(
    r,
    'engineering/architecture.json',
    '{"schemaVersion":1,"appPatterns":["apps/*"],"packagePatterns":[],"aliasPrefix":"@/"}',
  )
  f(
    r,
    'engineering/policy.json',
    JSON.stringify({
      schemaVersion: 1,
      rules: Object.fromEntries(
        ['ARCH-001', 'ARCH-002', 'ARCH-003', 'ARCH-004', 'ARCH-005', 'ARCH-006', 'ARCH-007'].map(
          (k) => [k, 'error'],
        ),
      ),
    }),
  )
  f(r, 'apps/portal/package.json', '{"name":"portal","private":true}')
  f(r, 'apps/portal/src/features/orders/index.ts', 'export const order = 1')
  f(
    r,
    'apps/portal/src/pages/page.ts',
    "import { order } from '@/features/orders'; export const page=order",
  )
  assert.equal(buildIndex(r).modules[0]?.name, 'orders')
  assert.equal(report(r).status, 'passed')
})
test('模板清单描述生成计划且不复制至业务项目', (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'weavefe-manifest-'))
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }))
  const p = planTemplate(template, parent, 'test-admin')
  assert.deepEqual(describePlan(p).template, { id: 'vue-admin', version: VERSION })
  assert(!p.entries.some((x) => x.path === '_template.json'))
  executePlan(p)
  assert(!fs.existsSync(path.join(p.target, '_template.json')))
})

function registryFixture(t: TestContext) {
  const r = fixture(t)
  const manifest = 'packages/ui/src/registry.json'
  const get = () =>
    JSON.parse(fs.readFileSync(path.join(r, manifest), 'utf8')) as {
      schemaVersion: number
      components: {
        id: string
        exportName: string
        source: string
        props: { name: string; type: string; required: boolean }[]
        events: { name: string; payload: string }[]
        preview: Record<string, unknown>
      }[]
    }
  const change = (fn: (m: ReturnType<typeof get>) => void) => {
    const m = get()
    fn(m)
    f(r, manifest, JSON.stringify(m))
  }
  return { r, manifest, get, change }
}

test('组件注册中心验证五个真实组件并通过关键词发现复合组件', (t) => {
  const { r } = registryFixture(t)
  const result = buildRegistry(r)
  assert.equal(result.status, 'passed', JSON.stringify(result))
  assert.equal(result.components.length, 5)
  const results = searchComponents(result.components, '订单 筛选')
  assert(results.some((x) => x.component.id === 'filter-bar'))
  assert.equal(searchComponents(result.components, 'filter-bar')[0]?.component.id, 'filter-bar')
  assert.deepEqual(searchComponents(result.components, '不可能命中的词'), [])
})
test('组件契约检查拒绝虚构公开导出和错误源路径', (t) => {
  const { r, change } = registryFixture(t)
  change((m) => {
    m.components[0]!.exportName = 'GhostComponent'
  })
  assert(buildRegistry(r).violations.some((v) => v.code === 'CMP-002'))
})
test('组件契约检查拒绝与源码不一致的属性及事件', (t) => {
  const { r, change } = registryFixture(t)
  change((m) => {
    m.components[0]!.props[0]!.type = 'number'
    m.components[3]!.events[0]!.payload = 'none'
  })
  const report = buildRegistry(r)
  assert.equal(report.status, 'failed')
  assert(report.violations.filter((v) => v.code === 'CMP-004').length >= 2)
})
test('组件预览必须满足必填属性和属性类型', (t) => {
  const { r, change } = registryFixture(t)
  change((m) => {
    delete m.components[0]!.preview.title
    m.components[3]!.preview.options = 123
    m.components[1]!.preview.fake = true
  })
  const report = buildRegistry(r)
  assert.equal(report.status, 'failed')
  assert.equal(report.violations.filter((v) => v.code === 'CMP-005').length, 3)
})
test('未登记的真实公开 Vue 组件无法通过检查', (t) => {
  const { r } = registryFixture(t)
  f(
    r,
    'packages/ui/src/NewCard.vue',
    '<script setup lang="ts">defineProps<{title:string}>()</script><template><div>{{title}}</div></template>',
  )
  fs.appendFileSync(
    path.join(r, 'packages/ui/src/index.ts'),
    "\nexport { default as NewCard } from './NewCard.vue'\n",
  )
  assert(buildRegistry(r).violations.some((v) => v.code === 'CMP-006'))
})
test('重复组件编号阻断发现', (t) => {
  const { r, change } = registryFixture(t)
  change((m) => {
    m.components[1]!.id = m.components[0]!.id
  })
  assert(buildRegistry(r).violations.some((v) => v.code === 'CMP-003'))
})
test('未知组件宏必须标记检查不完整而非通过', (t) => {
  const { r } = registryFixture(t)
  f(
    r,
    'packages/ui/src/PageHeader.vue',
    '<script setup lang="ts">const model=defineModel<string>()</script><template><div>{{model}}</div></template>',
  )
  const report = buildRegistry(r)
  assert.equal(report.status, 'incomplete')
  assert(report.diagnostics.some((v) => v.code === 'CMP-UNSUPPORTED'))
})
test('组件清单变化触发指纹更新，且旧项目仍可运行架构检查', (t) => {
  const { r, change } = registryFixture(t)
  const first = buildRegistry(r)
  change((m) => {
    m.components[0]!.preview.title = '新标题'
  })
  const after = buildRegistry(r)
  assert.equal(after.status, 'passed')
  assert.notEqual(first.fingerprint, after.fingerprint)
  fs.unlinkSync(path.join(r, 'engineering/components.json'))
  assert.equal(buildRegistry(r).status, 'incomplete')
  assert.equal(report(r).status, 'passed')
})
test('拒绝组件清单路径穿越', (t) => {
  const { r, change } = registryFixture(t)
  change((m) => {
    m.components[0]!.source = '../apps/admin/src/app/App.vue'
  })
  assert(buildRegistry(r).violations.some((v) => v.code === 'CMP-001'))
})
test('手动新增真实组件及完整契约后自动进入发现结果', (t) => {
  const { r, change } = registryFixture(t)
  f(
    r,
    'packages/ui/src/Notice.vue',
    '<script setup lang="ts">defineProps<{title:string}>()</script><template><div>{{title}}</div></template>',
  )
  fs.appendFileSync(
    path.join(r, 'packages/ui/src/index.ts'),
    "\nexport { default as Notice } from './Notice.vue'\n",
  )
  change((m) =>
    m.components.push({
      id: 'notice',
      exportName: 'Notice',
      source: 'src/Notice.vue',
      category: '基础',
      description: '提醒组件',
      tags: ['提醒'],
      scenarios: ['任务提醒'],
      props: [{ name: 'title', type: 'string', required: true, description: '提醒标题' }],
      events: [],
      preview: { title: '提醒' },
    } as unknown as (typeof m.components)[number]),
  )
  const result = buildRegistry(r)
  assert.equal(result.status, 'passed', JSON.stringify(result))
  assert.equal(result.components.length, 6)
  assert.equal(searchComponents(result.components, 'notice')[0]?.component.id, 'notice')
})
test('间接公开入口不能冒充已完成组件检查', (t) => {
  const { r } = registryFixture(t)
  f(r, 'packages/ui/src/extra.ts', 'export const extra = 1')
  fs.appendFileSync(path.join(r, 'packages/ui/src/index.ts'), "\nexport * from './extra'\n")
  assert.equal(buildRegistry(r).status, 'incomplete')
})
