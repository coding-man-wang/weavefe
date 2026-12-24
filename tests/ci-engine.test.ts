import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { makePlan, parseChanges, schedule, validateDag, executePlan, verifyEvidence, runPath, read, write, promote, rollback, saveReport, type Task, type TaskResult, type Execution, type ArtifactManifest } from '../packages/ci-engine/src/index.js'
import { ruleIds } from '../packages/contracts/src/index.js'

function fixture(t: {after(fn:()=>void):void}, minimal=false){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'weavefe-ci-fixture-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  function put(p:string,data:string){const file=path.join(root,p);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data)}
  function json(p:string,data:unknown){put(p,JSON.stringify(data,null,2)+'\n')}
  function git(...args:string[]){return execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']}).toString().trim()}
  function commit(message:string){git('add','.');git('commit','-m',message);return git('rev-parse','HEAD')}
  git('init','-q');git('config','user.name','WeaveFE Fixture');git('config','user.email','fixture@example.invalid')
  put('.gitignore','node_modules/\n.weavefe/\ndist/\n')
  put('pnpm-workspace.yaml',"packages:\n  - 'apps/*'\n  - 'packages/*'\n")
  json('engineering/project.json',{schemaVersion:1,name:'fixture',sourceDir:'src',featureDir:'features',publicEntry:'index.ts'})
  json('engineering/architecture.json',{schemaVersion:1,appPatterns:['apps/*'],packagePatterns:['packages/*'],aliasPrefix:'@/'})
  json('engineering/policy.json',{schemaVersion:1,rules:Object.fromEntries(ruleIds.map(r=>[r,'error']))})
  json('engineering/ci.json',{schemaVersion:1,browserWorkspaces:[]})
  // 独立合成 Git fixture：真实子进程与文件制品，不冒充业务工程验证。
  json('package.json',{name:'fixture',private:true,packageManager:'pnpm@11.25.0',scripts:{lint:'node -e "process.exit(0)"','check:arch':'node -e "process.exit(0)"','check:components':'node -e "process.exit(0)"'}})
  const appScripts={typecheck:'node -e "process.exit(0)"',test:'node test.mjs',build:'node build.mjs'}
  const names=minimal?['admin']:['admin','workbench','agent']
  for(const n of names){
    json('apps/'+n+'/package.json',{name:'@fixture/'+n,private:true,scripts:appScripts,dependencies:!minimal&&n!=='agent'?{'@fixture/ui':'workspace:*'}:{}})
    put('apps/'+n+'/src/index.ts',!minimal&&n!=='agent'?"import { ui } from '@fixture/ui'\nexport const value = ui\n":'export const value = 1\n')
    put('apps/'+n+'/src/features/orders/index.ts','export const order = 1\n')
    put('apps/'+n+'/test.mjs','if (1 + 1 !== 2) process.exit(1)\n')
    put('apps/'+n+'/build.mjs',"import fs from 'node:fs'; fs.mkdirSync('dist',{recursive:true}); fs.writeFileSync('dist/index.html','<html>fixture</html>')\n")
  }
  if(!minimal){
    json('packages/ui/package.json',{name:'@fixture/ui',private:true,exports:{'.':'./src/index.ts'},scripts:{typecheck:'node -e "process.exit(0)"'}})
    put('packages/ui/src/index.ts','export const ui = 1\n')
  }
  if(minimal)execFileSync('pnpm',['install','--offline'],{cwd:root,stdio:'pipe'})
  return {root,put,json,git,commit,base:commit('fixture baseline')}
}
test('CI：Git NUL Diff 解析重命名、删除、普通路径与截断拒绝',()=>{
  assert.deepEqual(parseChanges(Buffer.from('R100\0a b.ts\0b c.ts\0D\0x.ts\0M\0y.ts\0')),[{status:'R100',oldPath:'a b.ts',path:'b c.ts'},{status:'D',path:'x.ts'},{status:'M',path:'y.ts'}])
  assert.throws(()=>parseChanges(Buffer.from('M\0../x\0')),/路径/)
  assert.throws(()=>parseChanges(Buffer.from('M\0a')),/截断/)
})
test('CI：真实 Git 局部修改只选择所属应用，共享包反向传播',t=>{
  const f=fixture(t)
  f.put('apps/admin/src/features/orders/index.ts','export const order = 2\n');f.commit('local app')
  const local=makePlan(f.root,f.base)
  assert.equal(local.impact.strategy,'incremental');assert.deepEqual(local.impact.affectedWorkspaces,['@fixture/admin'])
  assert.equal(local.tasks.some(t=>t.workspace==='@fixture/agent'),false)
  f.put('packages/ui/src/index.ts','export const ui = 2\n');const ui=f.commit('shared')
  const shared=makePlan(f.root,'HEAD^')
  assert.equal(shared.headSha,ui);assert.deepEqual(shared.impact.affectedWorkspaces,['@fixture/admin','@fixture/ui','@fixture/workbench'])
  assert.deepEqual(shared.impact.changedWorkspaces,['@fixture/ui'])
  assert(shared.impact.affectedFiles.includes('apps/admin/src/index.ts'))
})
test('CI：删除和重命名使用新旧索引，未知基线、配置和未解析导入全量降级',t=>{
  const f=fixture(t)
  f.git('mv','apps/admin/src/features/orders/index.ts','apps/admin/src/features/orders/other.ts')
  f.commit('rename')
  const renamed=makePlan(f.root,f.base)
  assert(renamed.changes.some(c=>c.oldPath==='apps/admin/src/features/orders/index.ts'))
  assert(renamed.impact.affectedFiles.includes('apps/admin/src/features/orders/index.ts'))
  f.put('pnpm-lock.yaml','lockfileVersion: 9.0\n');f.commit('lock')
  assert.equal(makePlan(f.root,'HEAD^').impact.strategy,'full')
  assert.equal(makePlan(f.root,'missing-ref').impact.strategy,'full')
  f.put('apps/agent/src/index.ts',"import './does-not-exist'\n");f.commit('unresolved')
  assert(makePlan(f.root,'HEAD^').impact.reasons.some(r=>r.includes('未解析')))
})
test('CI：工作区非干净、旧 HEAD 及超出根目录拒绝执行',t=>{
  const f=fixture(t);f.put('uncommitted.txt','dirty')
  assert.throws(()=>makePlan(f.root),/未提交/)
  fs.unlinkSync(path.join(f.root,'uncommitted.txt'));assert.throws(()=>makePlan(path.join(f.root,'apps/admin')),/根目录/)
})
test('CI：DAG 并行上限、失败阻断后继、循环拒绝',async()=>{
  const task=(id:string,dependsOn:string[]=[]):Task=>({id,kind:'test',workspace:null,cwd:'.',script:'test',dependsOn})
  const tasks=[task('a'),task('b'),task('c',['a']),task('d',['b'])]
  let active=0,max=0
  const results=await schedule(tasks,2,async(t):Promise<TaskResult>=>{
    active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,15));active--
    return {id:t.id,status:t.id==='a'?'failed':'passed',exitCode:t.id==='a'?1:0,durationMs:15,log:null,logSha256:null}
  })
  assert.equal(max,2);assert.deepEqual(results.map(r=>r.status),['failed','passed','blocked','passed'])
  assert.throws(()=>validateDag([task('x',['y']),task('y',['x'])]),/循环/)
  assert.throws(()=>validateDag([task('x',['missing'])]),/缺失/)
})
test('CI：真实子进程、版本与日志门禁、完整制品提升及回滚',async(t)=>{
  const f=fixture(t,true)
  const first=await executePlan(f.root,makePlan(f.root,'HEAD^',true),4)
  assert.equal(first.gate.status,'passed',JSON.stringify({gate:first.gate,status:f.git('status','--short'),results:first.execution.results}))
  assert.equal(read<ArtifactManifest>(first.dir,'artifact-manifest.json').complete,true)
  assert(fs.existsSync(saveReport(f.root,first.runId)))
  promote(f.root,first.runId,'test');const stage=promote(f.root,first.runId,'staging')
  assert.equal(stage.runId,first.runId)
  const manifest=read<ArtifactManifest>(first.dir,'artifact-manifest.json')
  const victim=path.join(first.dir,'artifacts',manifest.files[0]!.path)
  const original=fs.readFileSync(victim);fs.appendFileSync(victim,'tampered')
  assert.equal(verifyEvidence(f.root,first.runId).status,'blocked');fs.writeFileSync(victim,original)
  const exec=read<Execution>(first.dir,'execution.json')
  const log=path.join(first.dir,exec.results[0]!.log!)
  const bytes=fs.readFileSync(log);fs.appendFileSync(log,'tampered')
  assert.equal(verifyEvidence(f.root,first.runId).status,'blocked');fs.writeFileSync(log,bytes)
  write(first.dir,'execution.json',{...exec,results:exec.results.slice(1)})
  assert.equal(verifyEvidence(f.root,first.runId).status,'blocked');write(first.dir,'execution.json',exec)
  assert.equal(verifyEvidence(f.root,first.runId).status,'passed')
  f.put('apps/admin/src/index.ts','export const value = 2\n');f.commit('next revision')
  assert.equal(verifyEvidence(f.root,first.runId).status,'blocked')
  const second=await executePlan(f.root,makePlan(f.root,'HEAD^',true),4)
  assert.equal(second.gate.status,'passed',JSON.stringify(second.gate))
  promote(f.root,second.runId,'test');promote(f.root,second.runId,'staging')
  assert.equal(rollback(f.root,'staging').runId,first.runId)
  assert.equal(runPath(f.root,second.runId),second.dir)
})
test('CI：真实失败任务不得通过发布门禁，不生成完整制品',async(t)=>{
  const f=fixture(t,true)
  f.put('apps/admin/test.mjs','process.exit(7)\n');f.commit('bad test')
  const result=await executePlan(f.root,makePlan(f.root,'HEAD^',true),4)
  assert.equal(result.gate.status,'blocked')
  assert(result.execution.results.some(r=>r.id==='test:@fixture/admin'&&r.exitCode===7))
  assert(result.execution.results.some(r=>r.id==='build:@fixture/admin'&&r.status==='blocked'))
  assert.throws(()=>promote(f.root,result.runId,'test'),/门禁/)
})
