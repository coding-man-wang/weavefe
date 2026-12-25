import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { z } from 'zod'
import { buildIndex } from '../../project-indexer/src/index.js'
import { safePath, sha256, slash, type ProjectIndex, type WorkspaceUnit } from '../../contracts/src/index.js'

export const digest = (value: unknown) => sha256(JSON.stringify(value))
export type Change = { status: string; path: string; oldPath?: string }
export type TaskKind = 'lint' | 'architecture' | 'components' | 'typecheck' | 'test' | 'build' | 'browser' | 'quality'
export interface Task { id: string; kind: TaskKind; workspace: string | null; cwd: string; script: string; dependsOn: string[] }
export interface Impact {
  strategy: 'incremental' | 'full'
  reasons: string[]
  changedFiles: string[]
  affectedFiles: string[]
  affectedModules: string[]
  changedWorkspaces: string[]
  affectedWorkspaces: string[]
  unaffectedWorkspaces: string[]
  edges: { from: string; to: string; source: 'manifest' | 'import' }[]
}
export interface Plan {
  schemaVersion: 1
  requestedBase: string
  requestedFull: boolean
  baseSha: string | null
  headSha: string
  indexDigest: string
  changes: Change[]
  impact: Impact
  units: WorkspaceUnit[]
  tasks: Task[]
}
const sort = (set: Iterable<string>) => [...new Set(set)].sort()
const git = (root: string, args: string[], maxBuffer = 32 * 1024 * 1024) =>
  execFileSync('git', args, { cwd: root, maxBuffer, stdio: ['ignore', 'pipe', 'pipe'] })
const gitText = (root: string, args: string[]) => git(root, args).toString('utf8').trim()
const shaRE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
export function assertClean(root: string, expected?: string): string {
  if (fs.realpathSync(gitText(root, ['rev-parse', '--show-toplevel'])) !== fs.realpathSync(root))
    throw new Error('CI 项目必须位于 Git 仓库根目录')
  const head = gitText(root, ['rev-parse', '--verify', 'HEAD^{commit}'])
  if (!shaRE.test(head) || (expected && head !== expected)) throw new Error('Git HEAD 已变化或无效')
  if (git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']).length)
    throw new Error('工作区存在未提交的变更；请先自行提交或切换至干净工作区')
  return head
}
function validateGitPath(p: string) {
  if (!p || p.includes('\uFFFD') || p.includes('\\') || p.startsWith('/') || p.split('/').some(s => !s || s === '.' || s === '..' || s.toLowerCase() === '.git') || /^[A-Za-z]:/.test(p))
    throw new Error('不支持的 Git 路径')
  return p
}
export function parseChanges(raw: Buffer): Change[] {
  if (raw.length && raw.at(-1) !== 0) throw new Error('Git 变更数据截断')
  const parts = raw.toString('utf8').split('\0').slice(0, -1)
  const out: Change[] = []
  for (let i = 0; i < parts.length;) {
    const status = parts[i++]!
    const first = validateGitPath(parts[i++] ?? '')
    if (/^[RC]\d+$/.test(status)) out.push({ status, oldPath: first, path: validateGitPath(parts[i++] ?? '') })
    else if (/^[AMDTUXB]$/.test(status)) out.push({ status, path: first })
    else throw new Error('无法识别的 Git 变更状态：' + status)
  }
  return out
}
function baseSnapshot(root: string, sha: string): ProjectIndex {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'weavefe-base-'))
  try {
    const entries = git(root, ['ls-tree', '-rz', '--full-tree', sha]).toString('utf8').split('\0').filter(Boolean)
    if (entries.length > 5000) throw new Error('基线文件数量超过分析预算')
    let bytes = 0
    for (const entry of entries) {
      const tab = entry.indexOf('\t')
      const [mode, type, blob] = entry.slice(0, tab).split(' ')
      const relative = validateGitPath(entry.slice(tab + 1))
      if (type !== 'blob' || !['100644', '100755'].includes(mode ?? '') || !shaRE.test(blob ?? '')) throw new Error('基线包含不支持的链接或子模块')
      const b = git(root, ['cat-file', 'blob', blob!], 32 * 1024 * 1024)
      bytes += b.length
      if (bytes > 96 * 1024 * 1024) throw new Error('基线超过分析字节预算')
      const file = safePath(tmp, relative)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, b, { flag: 'wx' })
    }
    return buildIndex(tmp)
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
}
function owner(units: WorkspaceUnit[], file: string) {
  return units.filter(u => file.startsWith(u.path + '/')).sort((a, b) => b.path.length - a.path.length)[0]
}
const globalFile = (file: string) => /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig[^/]*\.json|vite\.config\.[^/]+|eslint\.config\.[^/]+|playwright\.config\.[^/]+|\.npmrc|\.env[^/]*|.*\.tgz)$/.test(file)
function reverseClosure(seeds: Iterable<string>, edges: {from:string;to:string}[]) {
  const result = new Set(seeds)
  const reverse = new Map<string, string[]>()
  for (const e of edges) { const list = reverse.get(e.to) ?? []; list.push(e.from); reverse.set(e.to, list) }
  const queue = [...result]
  for (let i = 0; i < queue.length; i++) for (const dependent of reverse.get(queue[i]!) ?? []) if (!result.has(dependent)) { result.add(dependent); queue.push(dependent) }
  return result
}
export function analyzeImpact(head: ProjectIndex, base: ProjectIndex | null, changes: Change[], initialReasons: string[] = []): Impact {
  const reasons = [...initialReasons]
  const changedFiles = sort(changes.flatMap(c => [c.path, ...(c.oldPath ? [c.oldPath] : [])]))
  const indexes = base ? [base, head] : [head]
  if (!base) reasons.push('基线不可用，无法证明增量覆盖')
  if (indexes.some(i => i.diagnostics.length)) reasons.push('源码索引存在未解析诊断')
  const changed = new Set<string>()
  for (const file of changedFiles) {
    const owners = indexes.flatMap(i => {const o = owner(i.units, file); return o ? [o.name] : []})
    for (const n of owners) changed.add(n)
    if (!owners.length || globalFile(file)) reasons.push('全局或影响未知的文件：' + file)
  }
  if (changes.some(c => /^[TUXB]/.test(c.status))) reasons.push('变更含类型变化或未知状态')
  // 旧、新版本并集；包声明边覆盖 CSS、资源、非源码脚本等未被 AST 识别的包内变更。
  const edges: Impact['edges'] = []
  const edgeKeys = new Set<string>()
  const add = (from: string, to: string, source: 'manifest'|'import') => {
    const key = JSON.stringify([from,to,source])
    if (from !== to && !edgeKeys.has(key)) { edgeKeys.add(key); edges.push({from,to,source}) }
  }
  const fileEdges: {from:string;to:string}[] = []
  for (const idx of indexes) {
    const names = new Set(idx.units.map(u => u.name))
    for (const unit of idx.units) for (const dep of unit.dependencies) if (names.has(dep)) add(unit.name, dep, 'manifest')
    for (const e of idx.dependencies) if (e.targetKind === 'local') {
      fileEdges.push({from:e.from,to:e.to})
      const a = owner(idx.units,e.from), b = owner(idx.units,e.to)
      if (a && b) add(a.name,b.name,'import')
      else reasons.push('本地依赖端点不在工作区：' + e.from)
    }
  }
  edges.sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  const directChanged = sort(changed)
  const files = reverseClosure(changedFiles,fileEdges)
  for (const f of files) for (const idx of indexes) { const unit = owner(idx.units, f); if (unit) changed.add(unit.name) }
  const affected = reverseClosure(changed, edges)
  const strategy = reasons.length ? 'full' : 'incremental'
  const selected = head.units.filter(u => strategy === 'full' || affected.has(u.name)).map(u=>u.name)
  return { strategy, reasons: sort(reasons), changedFiles, affectedFiles: sort(files), affectedModules: sort(indexes.flatMap(i=>i.modules.filter(m=>[...files].some(f=>f.startsWith(m.path+'/'))).map(m=>m.id))), changedWorkspaces: directChanged, affectedWorkspaces: sort(selected), unaffectedWorkspaces: sort(head.units.filter(u=>!selected.includes(u.name)).map(u=>u.name)), edges }
}

const ciSchema = z.object({schemaVersion:z.literal(1),browserWorkspaces:z.array(z.string()).default([]),qualityWorkspaces:z.array(z.string()).default([])}).strict()
function scripts(root: string, cwd: string): Record<string,string> {
  const m = JSON.parse(fs.readFileSync(safePath(root, cwd === '.' ? 'package.json' : cwd + '/package.json'), 'utf8'))
  return z.record(z.string(), z.string()).parse(m.scripts ?? {})
}
export function validateDag(tasks: Task[]) {
  const ids = new Set(tasks.map(t=>t.id))
  if (ids.size !== tasks.length) throw new Error('任务 ID 重复')
  const done = new Set<string>()
  for (const t of tasks) if (t.dependsOn.some(d=>!ids.has(d))) throw new Error('任务依赖缺失：'+t.id)
  while(done.size < tasks.length) {
    const next = tasks.filter(t=>!done.has(t.id)&&t.dependsOn.every(d=>done.has(d)))
    if (!next.length) throw new Error('任务依赖图存在循环，不能执行')
    for(const t of next) done.add(t.id)
  }
}
export function createTasks(root: string, units: WorkspaceUnit[], impact: Impact, currentEdges = impact.edges): Task[] {
  const ciPath = safePath(root,'engineering/ci.json')
  const config: {schemaVersion:number;browserWorkspaces:string[];qualityWorkspaces:string[]} = fs.existsSync(ciPath) ? ciSchema.parse(JSON.parse(fs.readFileSync(ciPath,'utf8'))) : {schemaVersion:1,browserWorkspaces:[],qualityWorkspaces:[]}
  const tasks: Task[] = []
  const rootScripts = scripts(root,'.')
  const global = [['lint','lint'],['architecture','check:arch'],['components','check:components']] as const
  for (const [kind,script] of global) {
    if (!rootScripts[script]) throw new Error('缺少必要全局验证命令：'+script)
    tasks.push({id:kind,kind,workspace:null,cwd:'.',script,dependsOn:[]})
  }
  for (const name of [...config.browserWorkspaces,...config.qualityWorkspaces]) if (!units.some(u=>u.name===name&&u.kind==='app')) throw new Error('浏览器验证应用不存在：'+name)
  const selected=units.filter(u=>impact.affectedWorkspaces.includes(u.name))
  // 支持标准安全工作区路径；不会从报告执行任意命令。
  for (const u of selected) {
    if (!/^[a-zA-Z0-9_./-]+$/.test(u.path)) throw new Error('不支持的工作区路径：'+u.path)
    const ss=scripts(root,u.path)
    const add=(kind:TaskKind,script:string,required:boolean)=>{
      if(!ss[script]) {if(required)throw new Error('缺少必要验证命令：'+u.name+' '+script);return}
      tasks.push({id:kind+':'+u.name,kind,workspace:u.name,cwd:u.path,script,dependsOn:global.map(g=>g[0])})
    }
    add('typecheck','typecheck',true)
    add('test','test',u.kind==='app')
    add('build','build',u.kind==='app')
    if (config.browserWorkspaces.includes(u.name)||ss['test:browser']) add('browser','test:browser',true)
    if (config.qualityWorkspaces.includes(u.name)) add('quality','test:quality',true)
  }
  // 如果依赖的包有构建脚本而当前未受影响，也必须构建它以确保干净 Runner 上具备产物。
  // 模板 UI 以源码分发，无 build；对于有构建产物的共享依赖保守纳入完整验证。
  const missingBuildDeps = (u: WorkspaceUnit) => currentEdges.filter(e=>e.from===u.name).map(e=>units.find(x=>x.name===e.to)).filter((x):x is WorkspaceUnit=>!!x&&!selected.some(s=>s.name===x.name)&&!!scripts(root,x.path).build)
  if(selected.some(u=>missingBuildDeps(u).length)) throw new Error('发现未纳入计划的构建型工作区依赖，需使用全量验证')
  const ids=new Set(tasks.map(t=>t.id))
  for(const t of tasks.filter(t=>t.workspace!==null)){
    const name=t.workspace!
    if(t.kind==='build') for(const k of ['typecheck','test']) if(ids.has(k+':'+name))t.dependsOn.push(k+':'+name)
    if(t.kind==='browser'||t.kind==='quality') {if(!ids.has('build:'+name))throw new Error('浏览器任务缺少构建');t.dependsOn.push('build:'+name)}
    for(const edge of currentEdges.filter(e=>e.from===name)) if(ids.has('build:'+edge.to)) t.dependsOn.push('build:'+edge.to)
    t.dependsOn=sort(t.dependsOn)
  }
  // 质量采样在其他任务完成后串行执行，减少 Runner 内部资源争用。
  const qualityTasks=tasks.filter(t=>t.kind==='quality')
  for(const [i,t] of qualityTasks.entries()) t.dependsOn=sort([...new Set([...t.dependsOn,...tasks.filter(x=>x.kind!=='quality').map(x=>x.id),...qualityTasks.slice(0,i).map(x=>x.id)])])
  validateDag(tasks)
  return tasks
}
export function makePlan(root: string, requestedBase = 'HEAD^', requestedFull = false): Plan {
  const headSha = assertClean(root)
  const head = buildIndex(root)
  const reasons:string[]=[]
  if(requestedFull)reasons.push('显式要求全量验证')
  let baseSha:string|null=null, base:ProjectIndex|null=null, changes:Change[]=[]
  try {
    const rev=gitText(root,['rev-parse','--verify','--end-of-options',requestedBase+'^{commit}'])
    if(!shaRE.test(rev))throw new Error('invalid')
    const resolved=gitText(root,['merge-base',rev,headSha])
    if(!shaRE.test(resolved))throw new Error('no merge base')
    baseSha=resolved
    changes=parseChanges(git(root,['diff','--name-status','-z','-M',baseSha,headSha,'--']))
    base=baseSha===headSha?head:baseSnapshot(root,baseSha)
  } catch {
    reasons.push('Git 基线、Diff 或旧版本索引不可用')
  }
  let impact=analyzeImpact(head,base,changes,reasons)
  // 遇到构建型依赖必须准备其制品。保守全量降级而非隐式依赖未验证的磁盘产物。
  if(impact.strategy==='incremental' && impact.edges.some(e=>impact.affectedWorkspaces.includes(e.from)&&impact.unaffectedWorkspaces.includes(e.to)&&head.units.some(u=>u.name===e.to&&!!scripts(root,u.path).build))){
    impact=analyzeImpact(head,base,changes,[...reasons,'受影响任务依赖其他工作区构建产物'])
  }
  const tasks=createTasks(root,head.units,impact,analyzeImpact(head,head,[]).edges)
  assertClean(root,headSha)
  return {schemaVersion:1,requestedBase,requestedFull,baseSha,headSha,indexDigest:head.fingerprint,changes,impact,units:head.units,tasks}
}
