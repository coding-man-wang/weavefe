import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fromSnapshot,digest,manifest,materialize,initializeGit,treeHash,isAllowed,safeRelative,diff,writeFile} from '../src/common.mjs'
import {addProfile} from '../src/profiles.mjs'
import {prepare,start,finish,evaluate,loadSuite,getRun} from '../src/suite.mjs'
import {buildReport} from '../src/report.mjs'

function fixture(t){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'wfb-test-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}))
 const studio=path.join(d,'studio');fs.mkdirSync(studio)
 const entries={
 'package.json':'{"name":"weavefe-studio","version":"0.5.0"}',
 'pnpm-lock.yaml':'lockfileVersion: 9',
 'apps/admin/src/app/App.vue':'<template>test</template>',
 'apps/admin/src/features/orders/services/orders.ts':'export const orders=[]',
 'packages/ui/src/registry.json':'{}',
 '.weavefe-tooling/weavefe-cli-0.5.0.tgz':'fixture',
 '.gitignore':'node_modules/\n.weavefe/\n',
 'AGENTS.md':'old guide',
 'engineering/policy.json':'{}'
 }
 materialize(studio,new Map(Object.entries(entries).map(([k,v])=>[k,Buffer.from(v)])));initializeGit(studio)
 const out=path.join(d,'suite');return {d,studio,out}
}
const config=f=>({studio:f.studio,out:f.out,agent:'cursor',model:'test-no-model',mode:'fixture',case:'CASE-001',origin:'fixture'})
test('文件变更白名单：业务源码可改，测试、配置、共享包不可改',()=>{
 assert(isAllowed('apps/admin/src/pages/CustomersPage.vue'))
 for(const p of ['apps/admin/src/foo.test.ts','apps/admin/src/__tests__/a.ts','apps/admin/src/foo.config.ts','apps/workbench/src/a.vue','packages/ui/src/a.vue','engineering/policy.json','pnpm-lock.yaml'])assert(!isAllowed(p),p)
 for(const p of ['../x','a/../x','a\\b','.git/config','C://x','/etc/a'])assert.throws(()=>safeRelative(p))
})
test('实验指引只有 AGENTS.md 不同，原始业务知识一致',()=>{
 const seed=new Map([['apps/admin/src/app/App.vue',Buffer.from('same')],['packages/ui/src/registry.json',Buffer.from('same-registry')]])
 const a=addProfile(seed,'A'),b=addProfile(seed,'B')
 assert.deepEqual(diff(a,b).map(x=>x.path),['AGENTS.md'])
 assert(!a.get('AGENTS.md').toString().includes('components search'));assert(b.get('AGENTS.md').toString().includes('components search'))
})
test('快照拒绝内容篡改、额外文件和符号链接',t=>{
 const f=fixture(t),dir=path.join(f.d,'snap'),m=new Map([['a.txt',Buffer.from('one')]])
 materialize(dir,m);assert.equal(treeHash(fromSnapshot(dir,manifest(m))),treeHash(m))
 fs.writeFileSync(path.join(dir,'a.txt'),'two');assert.throws(()=>fromSnapshot(dir,manifest(m)),/变更/)
 fs.writeFileSync(path.join(dir,'a.txt'),'one');fs.writeFileSync(path.join(dir,'extra'),'x');assert.throws(()=>fromSnapshot(dir,manifest(m)),/额外/)
 fs.unlinkSync(path.join(dir,'extra'))
 if(process.platform!=='win32'){fs.unlinkSync(path.join(dir,'a.txt'));fs.symlinkSync(path.join(f.d,'studio','package.json'),path.join(dir,'a.txt'));assert.throws(()=>fromSnapshot(dir,manifest(m)),/符号链接/)}
})
test('准备隔离实验并验证状态、保护文件阻断和未配对统计',t=>{
 const f=fixture(t),s=prepare(config(f));assert.equal(s.runs.length,2)
 const a=s.runs[0],b=s.runs[1]
 assert(!fs.existsSync(path.join(a.workspace,'benchmark')));assert(!fs.existsSync(path.join(a.workspace,'apps/admin/src/__weavefe_benchmark_oracle.test.ts')))
 assert.throws(()=>finish({out:f.out,run:a.id}),/running/)
 assert.throws(()=>prepare(config(f)),/目录已存在/)
 start({out:f.out,run:a.id});assert.throws(()=>start({out:f.out,run:a.id}),/planned/)
 writeFile(a.workspace,'engineering/policy.json',Buffer.from('{"changed":true}'))
 const captured=finish({out:f.out,run:a.id});assert.equal(captured.protectedChanges.length,1)
 const r=evaluate({out:f.out,run:a.id});assert.equal(r.status,'blocked');assert.equal(r.commands.length,0)
 assert.throws(()=>evaluate({out:f.out,run:a.id}),/captured/)
 const report=buildReport(f.out);assert.equal(report.eligiblePairs,0);assert.equal(report.summary.A.completion,null)
 assert(fs.readFileSync(report.report,'utf8').includes('不是实际 AI Coding 结果'))
 assert.equal(getRun(f.out,loadSuite(f.out).s,b.id).state,'planned')
})
test('启动前已有修改会被拒绝；用户原仓不受影响',t=>{
 const f=fixture(t),s=prepare(config(f)),r=s.runs[0]
 writeFile(r.workspace,'apps/admin/src/app/App.vue',Buffer.from('<template>changed</template>'))
 assert.throws(()=>start({out:f.out,run:r.id}),/启动前源码已改变/)
 assert(fs.readFileSync(path.join(f.studio,'apps/admin/src/app/App.vue'),'utf8').includes('test'))
})
test('来源 Git 脏状态和输出嵌套被拒绝',t=>{
 const f=fixture(t)
 assert.throws(()=>prepare({...config(f),out:path.join(f.studio,'run')}),/分离/)
 fs.writeFileSync(path.join(f.studio,'apps/admin/src/app/App.vue'),'dirty')
 assert.throws(()=>prepare(config(f)),/未提交修改/)
})
test('冻结后编辑候选源码不会改变已存快照；篡改快照会拒绝测评',t=>{
 const f=fixture(t),s=prepare(config(f)),r=s.runs[0];start({out:f.out,run:r.id})
 writeFile(r.workspace,'apps/admin/src/app/App.vue',Buffer.from('answer'))
 finish({out:f.out,run:r.id})
 writeFile(r.workspace,'apps/admin/src/app/App.vue',Buffer.from('new answer'))
 const snap=path.join(f.out,'runs',r.id,'snapshot','apps/admin/src/app/App.vue')
 assert.equal(fs.readFileSync(snap,'utf8'),'answer')
 fs.writeFileSync(snap,'tampered')
 assert.throws(()=>evaluate({out:f.out,run:r.id}),/快照内容已变更/)
})
