import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'weavefe-e2e-'))
const runner = path.join(tmp, 'runner')
fs.mkdirSync(runner)

fs.writeFileSync(
  path.join(runner, 'package.json'),
  JSON.stringify({
    name: 'weavefe-e2e-runner',
    private: true,
    packageManager: 'pnpm@11.25.0',
    dependencies: {
      'create-weavefe':
        'file:' + path.join(source, 'release/create-weavefe-0.1.0.tgz').replaceAll('\\', '/'),
    },
  }),
)

const steps = []

function run(cwd, args, expected = 0, { json = false } = {}) {
  const result = spawnSync('pnpm', args, {
    cwd,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 240000,
    maxBuffer: 8 * 1024 * 1024,
  })

  const label = args.join(' ')
  steps.push({ command: label, expected, actual: result.status })
  console.log('>', label, '=>', result.status)
  if (!json) console.log(result.stdout?.trim() || '')
  if (result.stderr) console.error(result.stderr)
  if (result.status !== expected)
    throw Error(
      label +
        ' 预期退出码 ' +
        expected +
        '，实际退出码 ' +
        result.status +
        '\n' +
        result.stdout +
        '\n' +
        result.stderr,
    )
  return json ? JSON.parse(result.stdout) : result.stdout
}

try {
  run(runner, ['install', '--no-frozen-lockfile'])

  const preview = run(
    runner,
    ['exec', 'create-weavefe', 'sample-admin', '--dry-run', '--json'],
    0,
    { json: true },
  )

  assert.equal(preview.status, 'preview')
  assert(!fs.existsSync(path.join(runner, 'sample-admin')))
  run(runner, ['exec', 'create-weavefe', 'sample-admin'])
  const app = path.join(runner, 'sample-admin')
  run(runner, ['exec', 'create-weavefe', 'sample-admin'], 1)
  run(app, ['install', '--no-frozen-lockfile'])
  run(app, ['install', '--frozen-lockfile'])
  run(app, ['verify'])

  const idx = run(app, ['exec', 'weavefe', 'context', 'build', '--json'], 0, {
    json: true,
  })

  assert(idx.modules.some((m) => m.name === 'orders'))
  assert(fs.existsSync(path.join(app, '.weavefe/index.json')))
  run(app, ['exec', 'weavefe', 'doctor', '--json'], 0, { json: true })

  run(
    app,
    ['exec', 'weavefe', 'generate', 'feature', 'users', '--app', 'admin', '--dry-run', '--json'],
    0,
    { json: true },
  )

  assert(!fs.existsSync(path.join(app, 'apps/admin/src/features/users')))
  run(app, ['exec', 'weavefe', 'generate', 'feature', 'users', '--app', 'admin'])
  run(app, ['exec', 'weavefe', 'generate', 'feature', 'users', '--app', 'admin'], 1)
  const direct = path.join(app, 'apps/admin/src/features/products')
  fs.mkdirSync(direct)
  fs.writeFileSync(path.join(direct, 'index.ts'), 'export {}\n')

  const idx2 = run(app, ['exec', 'weavefe', 'context', 'build', '--json'], 0, {
    json: true,
  })

  assert.deepEqual(
    idx2.modules.map((m) => m.name),
    ['orders', 'products', 'users'],
  )

  run(app, ['check:arch'])
  const bad = path.join(app, 'apps/admin/src/shared/bad.ts')
  fs.writeFileSync(bad, "import '@/features/orders'\n")
  const fail = run(app, ['exec', 'weavefe', 'check', 'architecture', '--json'], 1, { json: true })
  assert(fail.violations.some((v) => v.ruleId === 'ARCH-001'))
  fs.writeFileSync(bad, "import './nonexistent'\n")

  const incomplete = run(app, ['exec', 'weavefe', 'check', 'architecture', '--json'], 2, {
    json: true,
  })

  assert.equal(incomplete.status, 'incomplete')
  fs.unlinkSync(bad)
  run(app, ['check:arch'])
  // 只保存验证证据，不写入执行机器的具体工作目录。
  fs.mkdirSync(path.join(source, 'release'), { recursive: true })

  fs.writeFileSync(
    path.join(source, 'release/e2e-summary.json'),
    JSON.stringify(
      {
        status: 'passed',
        steps,
        initial: {
          modules: idx.modules.length,
          files: idx.files.length,
          dependencies: idx.dependencies.length,
        },
        manualAndGenerated: idx2.modules.map((m) => m.name),
      },
      null,
      2,
    ) + '\n',
  )

  console.log('E2E PASSED', steps.length, 'command checks')
  if (process.env.WEAVEFE_KEEP_E2E === '1') console.log('Kept sample:', app)
} catch (e) {
  console.error(e)
  console.error('Diagnostic workspace:', tmp)
  process.exitCode = 1
} finally {
  if (process.exitCode !== 1 && process.env.WEAVEFE_KEEP_E2E !== '1')
    fs.rmSync(tmp, { recursive: true, force: true })
}
