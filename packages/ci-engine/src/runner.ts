import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { safePath, sha256, slash } from '../../contracts/src/index.js'
import { assertClean, digest, makePlan, validateDag, type Plan, type Task } from './planner.js'

export type TaskResult = {
  id: string
  status: 'passed' | 'failed' | 'blocked'
  exitCode: number | null
  durationMs: number
  log: string | null
  logSha256: string | null
  message?: string
}
export interface Execution {
  schemaVersion: 1
  runId: string
  headSha: string
  planDigest: string
  startedAt: string
  finishedAt: string
  durationMs: number
  results: TaskResult[]
}
export interface ArtifactFile {
  path: string
  sha256: string
  size: number
}
export interface ArtifactManifest {
  schemaVersion: 1
  runId: string
  headSha: string
  planDigest: string
  complete: boolean
  apps: string[]
  files: ArtifactFile[]
}
export interface Gate {
  schemaVersion: 1
  runId: string
  status: 'passed' | 'blocked'
  reasons: string[]
  headSha: string | null
  planDigest: string | null
  artifactDigest: string | null
}
export function runPath(root: string, runId: string) {
  if (!/^[a-f0-9-]{36}$/.test(runId)) throw new Error('无效运行 ID')
  return safePath(root, '.weavefe/ci/runs/' + runId)
}
export const read = <T>(dir: string, rel: string): T =>
  JSON.parse(fs.readFileSync(safePath(dir, rel), 'utf8')) as T
export function write(dir: string, rel: string, data: unknown) {
  const file = safePath(dir, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
    fs.renameSync(tmp, file)
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
  }
}
const fileHash = (file: string) => sha256(fs.readFileSync(file))
export function inventory(dir: string): ArtifactFile[] {
  if (!fs.existsSync(dir)) return []
  const files: ArtifactFile[] = []
  let size = 0
  function walk(p: string) {
    for (const entry of fs
      .readdirSync(p, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(p, entry.name)
      if (entry.isSymbolicLink()) throw new Error('制品内禁止符号链接')
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) {
        const n = fs.statSync(full).size
        size += n
        if (files.length >= 10000 || size > 512 * 1024 * 1024)
          throw new Error('制品超出 V0.5 本地演示大小预算')
        files.push({ path: slash(path.relative(dir, full)), size: n, sha256: fileHash(full) })
      } else throw new Error('不支持的制品类型')
    }
  }
  if (fs.lstatSync(dir).isSymbolicLink() || !fs.statSync(dir).isDirectory())
    throw new Error('无效制品目录')
  walk(dir)
  return files.sort((a, b) => a.path.localeCompare(b.path))
}
export async function schedule(
  tasks: Task[],
  concurrency: number,
  execute: (task: Task) => Promise<TaskResult>,
): Promise<TaskResult[]> {
  validateDag(tasks)
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8)
    throw new Error('并发数必须为 1-8')
  const results = new Map<string, TaskResult>(),
    running = new Map<string, Promise<void>>()
  while (results.size < tasks.length) {
    for (const t of tasks) {
      if (results.has(t.id) || running.has(t.id)) continue
      if (t.dependsOn.some((d) => results.get(d) && results.get(d)!.status !== 'passed')) {
        results.set(t.id, {
          id: t.id,
          status: 'blocked',
          exitCode: null,
          durationMs: 0,
          log: null,
          logSha256: null,
          message: '前置任务未通过',
        })
      } else if (
        running.size < concurrency &&
        t.dependsOn.every((d) => results.get(d)?.status === 'passed')
      ) {
        const promise = Promise.resolve()
          .then(() => execute(t))
          .then(
            (r) => {
              results.set(t.id, r)
            },
            (e) => {
              results.set(t.id, {
                id: t.id,
                status: 'failed',
                exitCode: null,
                durationMs: 0,
                log: null,
                logSha256: null,
                message: e instanceof Error ? e.message : String(e),
              })
            },
          )
          .finally(() => {
            running.delete(t.id)
          })
        running.set(t.id, promise)
      }
    }
    if (running.size) await Promise.race(running.values())
    else if (
      results.size < tasks.length &&
      !tasks.some((t) => !results.has(t.id) && t.dependsOn.every((d) => results.has(d)))
    )
      throw new Error('调度无法推进')
  }
  return tasks.map((t) => results.get(t.id)!)
}
function cleanDist(root: string, t: Task) {
  if (t.kind !== 'build') return
  const relative = t.cwd + '/dist'
  // dist 为约定的可再生构建目录；禁止移除被 Git 跟踪的目录或链接。
  const tracked = execFileSync('git', ['ls-files', '-z', '--', relative], { cwd: root })
  if (tracked.length) throw new Error('构建目录受 Git 跟踪，拒绝清理：' + relative)
  const dir = safePath(root, relative)
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true })
}
function taskRunner(
  root: string,
  dir: string,
  task: Task,
  index: number,
  headSha: string,
  timeoutMs: number,
): Promise<TaskResult> {
  assertClean(root, headSha)
  cleanDist(root, task)
  const log = 'logs/task-' + String(index + 1).padStart(3, '0') + '.log'
  const file = safePath(dir, log)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const fd = fs.openSync(file, 'wx')
  const start = Date.now()
  const args = task.cwd === '.' ? ['run', task.script] : ['--dir', task.cwd, 'run', task.script]
  return new Promise((resolve) => {
    let ended = false,
      timed = false
    const child = spawn('pnpm', args, {
      cwd: root,
      stdio: ['ignore', fd, fd],
      shell: process.platform === 'win32',
      env: { ...process.env, CI: 'true' },
    })
    const finish = (code: number | null, message?: string) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      fs.closeSync(fd)
      resolve({
        id: task.id,
        status: code === 0 && !timed ? 'passed' : 'failed',
        exitCode: code,
        durationMs: Date.now() - start,
        log,
        logSha256: fileHash(file),
        ...(message ? { message } : {}),
      })
    }
    const timer = setTimeout(() => {
      timed = true
      child.kill('SIGTERM')
      setTimeout(() => {
        if (!ended) child.kill('SIGKILL')
      }, 3000).unref()
    }, timeoutMs)
    child.once('error', (e) => finish(null, e.message))
    child.once('close', (code) => finish(code, timed ? '任务超时' : undefined))
  })
}
function expectedApps(plan: Plan) {
  return plan.units
    .filter(
      (u) =>
        u.kind === 'app' && plan.tasks.some((t) => t.workspace === u.name && t.kind === 'build'),
    )
    .map((u) => u.path)
    .sort()
}
function collectArtifacts(
  root: string,
  dir: string,
  plan: Plan,
  runId: string,
  results: TaskResult[],
): ArtifactManifest {
  const apps = expectedApps(plan)
  for (const app of apps) {
    const t = plan.tasks.find((t) => t.cwd === app && t.kind === 'build')!
    if (results.find((r) => r.id === t.id)?.status !== 'passed') continue
    const from = safePath(root, app + '/dist'),
      to = safePath(dir, 'artifacts/' + app)
    if (!fs.existsSync(safePath(root, app + '/dist/index.html')))
      throw new Error('应用构建缺少 dist/index.html：' + app)
    const files = inventory(from)
    if (!files.length) throw new Error('空构建制品')
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false })
    if (digest(files) !== digest(inventory(to))) throw new Error('复制制品后摘要不一致')
  }
  const all = plan.units
    .filter((u) => u.kind === 'app')
    .map((u) => u.path)
    .sort()
  return {
    schemaVersion: 1,
    runId,
    headSha: plan.headSha,
    planDigest: digest(plan),
    complete:
      plan.impact.strategy === 'full' &&
      digest(apps) === digest(all) &&
      results.every((r) => r.status === 'passed'),
    apps: apps.filter((a) => fs.existsSync(safePath(dir, 'artifacts/' + a + '/index.html'))),
    files: inventory(safePath(dir, 'artifacts')),
  }
}
export function verifyArtifact(dir: string, manifest: ArtifactManifest) {
  if (
    manifest.schemaVersion !== 1 ||
    !Array.isArray(manifest.files) ||
    !Array.isArray(manifest.apps)
  )
    throw new Error('制品清单无效')
  if (digest(inventory(safePath(dir, 'artifacts'))) !== digest(manifest.files))
    throw new Error('制品内容、文件集合或 SHA-256 不匹配')
  for (const app of manifest.apps)
    if (!fs.existsSync(safePath(dir, 'artifacts/' + app + '/index.html')))
      throw new Error('制品入口缺失')
}
export function verifyEvidence(root: string, runId: string): Gate {
  const reasons: string[] = []
  const dir = runPath(root, runId)
  let headSha: string | null = null,
    planDigest: string | null = null,
    artifactDigest: string | null = null
  try {
    const plan = read<Plan>(dir, 'plan.json')
    headSha = assertClean(root, plan.headSha)
    const current = makePlan(root, plan.requestedBase, plan.requestedFull)
    planDigest = digest(current)
    if (digest(plan) !== planDigest) throw new Error('验证计划已过期或被修改')
    if (
      digest(read(dir, 'changes.json')) !== digest(plan.changes) ||
      digest(read(dir, 'impact.json')) !== digest(plan.impact)
    )
      throw new Error('变更或影响证据不一致')
    const run = read<Execution>(dir, 'execution.json')
    if (
      run.schemaVersion !== 1 ||
      run.runId !== runId ||
      run.headSha !== headSha ||
      run.planDigest !== planDigest ||
      !Array.isArray(run.results)
    )
      throw new Error('执行记录身份不匹配')
    if (run.results.length !== plan.tasks.length) throw new Error('验证任务集合不完整')
    for (let i = 0; i < plan.tasks.length; i++) {
      const task = plan.tasks[i]!,
        result = run.results[i]
      if (!result || result.id !== task.id) throw new Error('验证任务身份不匹配')
      if (result.status !== 'passed' || result.exitCode !== 0) {
        reasons.push('任务未通过：' + task.id)
        continue
      }
      if (
        result.log !== 'logs/task-' + String(i + 1).padStart(3, '0') + '.log' ||
        !result.logSha256 ||
        fileHash(safePath(dir, result.log)) !== result.logSha256
      )
        throw new Error('任务日志缺失或摘要不符：' + task.id)
      if (task.dependsOn.some((d) => run.results.find((r) => r.id === d)?.status !== 'passed'))
        throw new Error('前置任务未通过：' + task.id)
    }
    if (
      !fs.existsSync(safePath(dir, 'artifact-manifest.json')) &&
      fs.existsSync(safePath(dir, 'artifact-error.json'))
    )
      throw new Error(
        '制品采集失败：' + read<{ message: string }>(dir, 'artifact-error.json').message,
      )
    const manifest = read<ArtifactManifest>(dir, 'artifact-manifest.json')
    if (
      manifest.runId !== runId ||
      manifest.headSha !== headSha ||
      manifest.planDigest !== planDigest
    )
      throw new Error('制品身份不一致')
    verifyArtifact(dir, manifest)
    if (!reasons.length && digest(manifest.apps) !== digest(expectedApps(plan)))
      throw new Error('缺少应构建的应用制品')
    const complete =
      plan.impact.strategy === 'full' &&
      digest(expectedApps(plan)) ===
        digest(
          plan.units
            .filter((u) => u.kind === 'app')
            .map((u) => u.path)
            .sort(),
        ) &&
      !reasons.length
    if (manifest.complete !== complete) throw new Error('全量制品声明不一致')
    artifactDigest = digest(manifest)
    assertClean(root, headSha)
  } catch (e) {
    reasons.push(e instanceof Error ? e.message : String(e))
  }
  return {
    schemaVersion: 1,
    runId,
    status: reasons.length ? 'blocked' : 'passed',
    reasons,
    headSha,
    planDigest,
    artifactDigest,
  }
}
export async function executePlan(root: string, plan: Plan, concurrency = 2, timeoutMs = 240000) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8)
    throw new Error('并发数必须为 1-8')
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 3600000)
    throw new Error('超时参数无效')
  assertClean(root, plan.headSha)
  if (digest(makePlan(root, plan.requestedBase, plan.requestedFull)) !== digest(plan))
    throw new Error('计划已过期')
  const runId = randomUUID(),
    dir = runPath(root, runId)
  fs.mkdirSync(path.dirname(dir), { recursive: true })
  fs.mkdirSync(dir)
  write(dir, 'changes.json', plan.changes)
  write(dir, 'impact.json', plan.impact)
  write(dir, 'plan.json', plan)
  const startedAt = new Date().toISOString(),
    start = Date.now()
  const results = await schedule(plan.tasks, concurrency, (t) =>
    taskRunner(root, dir, t, plan.tasks.indexOf(t), plan.headSha, timeoutMs),
  )
  const execution: Execution = {
    schemaVersion: 1,
    runId,
    headSha: plan.headSha,
    planDigest: digest(plan),
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - start,
    results,
  }
  write(dir, 'execution.json', execution)
  try {
    assertClean(root, plan.headSha)
    write(dir, 'artifact-manifest.json', collectArtifacts(root, dir, plan, runId, results))
  } catch (e) {
    write(dir, 'artifact-error.json', { message: e instanceof Error ? e.message : String(e) })
  }
  const gate = verifyEvidence(root, runId)
  write(dir, 'gate.json', gate)
  return { runId, dir, execution, gate }
}
