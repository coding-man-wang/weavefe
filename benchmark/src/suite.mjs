import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cases, findCase } from '../cases/cases.mjs'
import { addProfile } from './profiles.mjs'
import {
  assert,
  digest,
  now,
  readJSON,
  writeJSON,
  git,
  fromGit,
  manifest,
  treeHash,
  materialize,
  initializeGit,
  fromWorktree,
  fromSnapshot,
  diff,
  isAllowed,
  within,
  command,
  writeFile,
} from './common.mjs'

const baseDir = path.dirname(fileURLToPath(new URL('../cases/cases.mjs', import.meta.url)))
export function oracleText(id) {
  findCase(id)
  return Buffer.concat([
    fs.readFileSync(path.join(baseDir, 'oracle-common.ts')),
    Buffer.from('\n'),
    fs.readFileSync(path.join(baseDir, id + '.ts')),
  ])
}
const folder = (suite, id) => path.join(suite, 'runs', id)
const runFile = (suite, id) => path.join(folder(suite, id), 'run.json')
export function loadSuite(out) {
  const r = fs.realpathSync(out)
  const s = readJSON(path.join(r, 'suite.json'))
  assert(s.schemaVersion === 1 && Array.isArray(s.runs), '无效实验')
  return { root: r, s }
}
export function getRun(root, s, id) {
  assert(
    s.runs.some((x) => x.id === id),
    '未知运行 ID ' + id,
  )
  const r = readJSON(runFile(root, id))
  assert(r.id === id && r.arm === s.runs.find((x) => x.id === id).arm, '运行身份不匹配')
  return r
}
export function prepare(o) {
  const studio = fs.realpathSync(o.studio),
    out = path.resolve(o.out)
  assert(!within(studio, out) && !within(out, studio), '实验输出必须与 Studio 仓库分离')
  assert(!fs.existsSync(out), '输出目录已存在，请使用新目录')
  assert(
    ['codex', 'cursor'].includes(o.agent) &&
      typeof o.model === 'string' &&
      o.model.trim() &&
      typeof o.mode === 'string' &&
      o.mode.trim(),
    '必须指定 Agent、模型和模式',
  )
  const repeat = Number(o.repeat ?? 1)
  assert(Number.isInteger(repeat) && repeat >= 1 && repeat <= 5, 'repeat 范围 1-5')
  const chosen = o.case ? o.case.split(',').map(findCase) : cases
  assert(new Set(chosen.map((c) => c.id)).size === chosen.length, '任务重复')
  assert(
    path.resolve(git(studio, ['rev-parse', '--show-toplevel']).trim()) === path.resolve(studio),
    '请指定 Studio Git 根目录',
  )
  assert(
    !git(studio, ['status', '--porcelain', '--untracked-files=normal']).trim(),
    'Studio 有未提交修改，请先提交稳定基线',
  )
  const sha = git(studio, ['rev-parse', 'HEAD']).trim(),
    seed = fromGit(studio, sha)
  const pkg = JSON.parse(seed.get('package.json')?.toString() ?? '{}')
  assert(
    pkg.name === 'weavefe-studio' && pkg.version === '0.5.0',
    '本测评针对已验证的 weavefe-studio@0.5.0',
  )
  for (const p of [
    'pnpm-lock.yaml',
    'apps/admin/src/app/App.vue',
    'apps/admin/src/features/orders/services/orders.ts',
    'packages/ui/src/registry.json',
    '.weavefe-tooling/weavefe-cli-0.5.0.tgz',
  ])
    assert(seed.has(p), '基线缺少 ' + p)
  assert(
    ![...seed.keys()].some((p) => p.startsWith('benchmark/') || p.includes('benchmark-oracle')),
    'Studio 基线不能包含测评答案或工具源码',
  )
  const origin = o.origin ?? 'operator'
  assert(['operator', 'fixture'].includes(origin), 'origin 只能为 operator 或 fixture')
  const suite = {
    schemaVersion: 1,
    toolVersion: '0.6.1',
    origin,
    agent: o.agent,
    model: o.model,
    mode: o.mode,
    createdAt: now(),
    sourceCommit: sha,
    sourceDigest: treeHash(seed),
    seedManifest: manifest(seed),
    repeat,
    caseIds: chosen.map((c) => c.id),
    dataset: chosen.map((c) => ({ ...c, oracleDigest: digest(oracleText(c.id)) })),
    runs: [],
  }
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.mkdirSync(out)
  materialize(path.join(out, 'seed'), seed)
  for (let trial = 1; trial <= repeat; trial++)
    for (const [idx, c] of chosen.entries()) {
      for (const arm of (trial + idx) % 2 === 1 ? ['A', 'B'] : ['B', 'A']) {
        const id = c.id.toLowerCase() + '-t' + trial + '-' + arm.toLowerCase(),
          dir = folder(out, id),
          candidate = path.join(out, 'workspaces', id)
        const profile = addProfile(seed, arm)
        materialize(candidate, profile)
        const profileCommit = initializeGit(candidate)
        const run = {
          id,
          caseId: c.id,
          trial,
          arm,
          state: 'planned',
          profileCommit,
          profileDigest: treeHash(profile),
          profileManifest: manifest(profile),
          requirementSha: digest(c.requirement),
          createdAt: now(),
        }
        writeJSON(runFile(out, id), run)
        writeFile(dir, 'requirement.md', Buffer.from(c.requirement + '\n'))
        suite.runs.push({ id, caseId: c.id, trial, arm })
      }
    }
  writeJSON(path.join(out, 'suite.json'), suite)
  return {
    out,
    sourceCommit: sha,
    agent: o.agent,
    model: o.model,
    mode: o.mode,
    origin,
    runs: suite.runs.map((x) => ({
      ...x,
      workspace: path.join(out, 'workspaces', x.id),
      requirement: path.join(out, 'runs', x.id, 'requirement.md'),
    })),
  }
}
function getProfile(root, s, r) {
  const seed = fromSnapshot(path.join(root, 'seed'), s.seedManifest)
  assert(treeHash(seed) === s.sourceDigest, '基线摘要不匹配')
  const p = addProfile(seed, r.arm)
  assert(treeHash(p) === r.profileDigest, '实验配置摘要不匹配')
  return p
}
export function start(o) {
  const { root, s } = loadSuite(o.out),
    r = getRun(root, s, o.run)
  assert(r.state === 'planned', '仅 planned 可启动')
  const dir = path.join(root, 'workspaces', r.id),
    actual = fromWorktree(dir)
  const p = getProfile(root, s, r)
  assert(treeHash(actual) === treeHash(p), '启动前源码已改变，请使用全新实验工作区')
  assert(
    digest(s.dataset.find((c) => c.id === r.caseId).requirement) === r.requirementSha,
    '需求文本不匹配',
  )
  assert(
    fs.readFileSync(path.join(folder(root, r.id), 'requirement.md'), 'utf8') ===
      s.dataset.find((c) => c.id === r.caseId).requirement + '\n',
    '任务文件被修改',
  )
  r.state = 'running'
  r.startedAt = now()
  writeJSON(runFile(root, r.id), r)
  return {
    run: r.id,
    agent: s.agent,
    model: s.model,
    mode: s.mode,
    startedAt: r.startedAt,
    workspace: dir,
    requirement: path.join(folder(root, r.id), 'requirement.md'),
  }
}
function optionalInt(x, name) {
  if (x === undefined) return null
  const i = Number(x)
  assert(Number.isSafeInteger(i) && i >= 0, '无效 ' + name)
  return i
}
export function finish(o) {
  const { root, s } = loadSuite(o.out),
    r = getRun(root, s, o.run)
  assert(r.state === 'running', '仅 running 可冻结')
  const p = getProfile(root, s, r),
    m = fromWorktree(path.join(root, 'workspaces', r.id)),
    changes = diff(p, m)
  const dir = folder(root, r.id),
    snap = path.join(dir, 'snapshot')
  assert(!fs.existsSync(snap), '快照已经存在')
  const interventions = optionalInt(o.interventions ?? 0, 'interventions'),
    inputTokens = optionalInt(o.inputTokens, 'input-tokens'),
    outputTokens = optionalInt(o.outputTokens, 'output-tokens'),
    toolCalls = optionalInt(o.toolCalls, 'tool-calls')
  const endedAt = now(),
    durationMs = Date.parse(endedAt) - Date.parse(r.startedAt)
  assert(durationMs >= 0, '系统时间异常')
  materialize(snap, m)
  Object.assign(r, {
    state: 'captured',
    endedAt,
    durationMs,
    operatorMetrics: {
      source: 'operator-reported',
      interventions,
      inputTokens,
      outputTokens,
      toolCalls,
    },
    snapshotManifest: manifest(m),
    snapshotDigest: treeHash(m),
    changes,
    protectedChanges: changes.filter((x) => !isAllowed(x.path)),
  })
  writeJSON(runFile(root, r.id), r)
  return {
    run: r.id,
    state: r.state,
    snapshotDigest: r.snapshotDigest,
    changedFiles: changes.length,
    protectedChanges: r.protectedChanges,
    durationMs,
  }
}
function evalCommand(cwd, logs, name, args) {
  const start = Date.now(),
    res = command(cwd, 'pnpm', args, { check: false, timeout: 300000 })
  const file = path.join(logs, name + '.log')
  fs.writeFileSync(file, [res.stdout ?? '', res.stderr ?? '', res.error?.message ?? ''].join('\n'))
  return {
    name,
    command: 'pnpm ' + args.join(' '),
    status:
      res.error || res.status === null ? 'incomplete' : res.status === 0 ? 'passed' : 'failed',
    exitCode: res.status,
    durationMs: Date.now() - start,
    log: 'evaluation/logs/' + name + '.log',
    sha256: digest(fs.readFileSync(file)),
  }
}
function parseOracle(report, c) {
  const items = (report.testResults ?? []).flatMap((x) => x.assertionResults ?? [])
  const expectations = [
    ...c.requirements.map((x) => ['REQ', x]),
    ...c.reuse.map((x) => ['REUSE', x]),
    ...c.avoid.map((x) => ['AVOID', x]),
  ]
  const rows = expectations.map(([kind, name]) => {
    const found = items.filter((a) => a.title === kind + ':' + name)
    return {
      kind,
      name,
      status:
        found.length !== 1
          ? 'incomplete'
          : found[0].status === 'passed'
            ? 'passed'
            : found[0].status === 'failed'
              ? 'failed'
              : 'incomplete',
      message: found[0]?.failureMessages?.join('\n').slice(0, 1500) ?? null,
    }
  })
  return rows
}
export function evaluate(o, onStep = () => {}) {
  const { root, s } = loadSuite(o.out),
    r = getRun(root, s, o.run)
  assert(r.state === 'captured', '仅 captured 可测评，已测评运行不可覆盖')
  const p = getProfile(root, s, r),
    m = fromSnapshot(path.join(folder(root, r.id), 'snapshot'), r.snapshotManifest)
  assert(treeHash(m) === r.snapshotDigest, '提交快照摘要不匹配')
  const changes = diff(p, m)
  assert(JSON.stringify(changes) === JSON.stringify(r.changes), '变更记录不匹配')
  const c = s.dataset.find((x) => x.id === r.caseId)
  assert(digest(oracleText(c.id)) === c.oracleDigest, '隐藏测试版本变化')
  const result = {
    schemaVersion: 1,
    runId: r.id,
    caseId: r.caseId,
    trial: r.trial,
    arm: r.arm,
    sourceCommit: s.sourceCommit,
    snapshotDigest: r.snapshotDigest,
    oracleDigest: c.oracleDigest,
    startedAt: now(),
    status: 'incomplete',
    reasons: [],
    commands: [],
    checks: [],
    changedFiles: changes.length,
    protectedChanges: changes.filter((x) => !isAllowed(x.path)),
  }
  const dir = folder(root, r.id),
    evalDir = path.join(dir, 'evaluation')
  assert(!fs.existsSync(evalDir), '测评目录已存在，禁止覆盖原证据')
  fs.mkdirSync(evalDir, { recursive: true })
  const logs = path.join(evalDir, 'logs')
  fs.mkdirSync(logs)
  function save() {
    result.finishedAt = now()
    writeJSON(path.join(dir, 'result.json'), result)
    r.state = 'evaluated'
    writeJSON(runFile(root, r.id), r)
    return result
  }
  if (result.protectedChanges.length) {
    result.status = 'blocked'
    result.reasons.push('候选修改了受保护文件')
    return save()
  }
  // 从干净 profile 和冻结的允许修改重新创建测评目录，绝不复用 Agent 的 node_modules 或运行配置。
  const candidate = new Map(p)
  for (const change of changes) {
    if (m.has(change.path)) candidate.set(change.path, m.get(change.path))
    else candidate.delete(change.path)
  }
  const work = path.join(evalDir, 'work')
  materialize(work, candidate)
  initializeGit(work)
  const execute = (name, args) => {
    onStep(r.id, name)
    const cmd = evalCommand(work, logs, name, args)
    result.commands.push(cmd)
    return cmd
  }
  const install = execute('install', ['install', '--frozen-lockfile'])
  if (install.status !== 'passed') {
    result.reasons.push('依赖安装失败，不能判断业务质量')
    return save()
  }
  for (const name of ['lint', 'typecheck', 'check:arch', 'check:components', 'test', 'build'])
    execute(name.replace(':', '-'), [name])
  // 隐藏 oracle 最后注入，不参加原有业务回归测试，也不在候选工作区出现。
  writeFile(work, 'apps/admin/src/__weavefe_benchmark_oracle.test.ts', oracleText(c.id))
  const oracle = execute('hidden-oracle', [
    '--dir',
    'apps/admin',
    'exec',
    'vitest',
    'run',
    'src/__weavefe_benchmark_oracle.test.ts',
    '--reporter=json',
    '--outputFile=__weavefe_oracle_result.json',
  ])
  const output = path.join(work, 'apps/admin', '__weavefe_oracle_result.json')
  if (fs.existsSync(output)) {
    fs.copyFileSync(output, path.join(evalDir, 'oracle-result.json'))
    result.oracleResultDigest = digest(fs.readFileSync(output))
    try {
      result.checks = parseOracle(readJSON(output), c)
    } catch (e) {
      result.reasons.push('无法解析隐藏测试: ' + e.message)
    }
  }
  const required = result.checks.filter((x) => x.kind === 'REQ')
  const gates = result.commands.filter((x) => x.name !== 'hidden-oracle')
  const checksMeasured =
    required.length === c.requirements.length &&
    required.every((x) => x.status !== 'incomplete') &&
    result.checks.length === c.requirements.length + c.reuse.length + c.avoid.length &&
    result.checks.every((x) => x.status !== 'incomplete')
  const gateFailed = gates.some((x) => x.status === 'failed')
  if (gates.some((x) => x.status === 'incomplete') || oracle.status === 'incomplete') {
    result.reasons.push('命令执行异常或超时')
  } else if (gateFailed) {
    result.status = 'failed'
    result.reasons.push('至少一项必需工程验证失败')
    if (!checksMeasured) result.reasons.push('隐藏测试未完整测量，功能指标保留未知')
  } else if (!checksMeasured) {
    result.reasons.push('隐藏测试未完整执行/返回，不能虚构功能覆盖')
  } else if (required.some((x) => x.status === 'failed')) {
    result.status = 'failed'
    result.reasons.push('至少一项必需工程或业务验证失败')
  } else if (
    oracle.status === 'failed' &&
    !result.checks.some((x) => x.kind !== 'REQ' && x.status === 'failed')
  ) {
    result.reasons.push('隐藏测试执行异常')
  } else result.status = 'passed' // 复用是独立指标，不强制将合理替代判为功能失败。
  result.counts = {
    requirements: {
      passed: required.filter((x) => x.status === 'passed').length,
      total: c.requirements.length,
      measured: required.filter((x) => x.status !== 'incomplete').length,
    },
    reuse: {
      passed: result.checks.filter((x) => x.kind === 'REUSE' && x.status === 'passed').length,
      total: c.reuse.length,
      measured: result.checks.filter((x) => x.kind === 'REUSE' && x.status !== 'incomplete').length,
    },
    avoid: {
      passed: result.checks.filter((x) => x.kind === 'AVOID' && x.status === 'passed').length,
      total: c.avoid.length,
      measured: result.checks.filter((x) => x.kind === 'AVOID' && x.status !== 'incomplete').length,
    },
  }
  return save()
}

// 仅允许对明确未完成的基础设施/测评失败重试，保留完整之前的证据和同一冻结源码。
export function retry(o) {
  const { root, s } = loadSuite(o.out),
    r = getRun(root, s, o.run),
    dir = folder(root, r.id)
  const previous = readJSON(path.join(dir, 'result.json'))
  assert(
    r.state === 'evaluated' && previous.status === 'incomplete',
    '仅 incomplete 可重试；业务失败或保护阻断不能重试',
  )
  const snap = fromSnapshot(path.join(dir, 'snapshot'), r.snapshotManifest)
  assert(
    treeHash(snap) === r.snapshotDigest && previous.snapshotDigest === r.snapshotDigest,
    '冻结快照已变更',
  )
  const archive = path.join(dir, 'attempts', String((r.retryCount ?? 0) + 1))
  fs.mkdirSync(archive, { recursive: true })
  fs.renameSync(path.join(dir, 'evaluation'), path.join(archive, 'evaluation'))
  fs.renameSync(path.join(dir, 'result.json'), path.join(archive, 'result.json'))
  r.retryCount = (r.retryCount ?? 0) + 1
  r.state = 'captured'
  writeJSON(runFile(root, r.id), r)
  return { run: r.id, state: r.state, archive, retryCount: r.retryCount }
}
