import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const version=JSON.parse(fs.readFileSync(path.join(source,'package.json'),'utf8')).version
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'weavefe-e2e-'))
const runner=path.join(tmp,'runner');fs.mkdirSync(runner)
fs.writeFileSync(path.join(runner,'package.json'),JSON.stringify({name:'weavefe-e2e-runner',private:true,packageManager:'pnpm@11.25.0',dependencies:{'create-weavefe':'file:'+path.join(source,'release/create-weavefe-'+version+'.tgz').replaceAll('\\','/')}}))
const steps=[]
function run(cwd,args,expected=0,{json=false}={}){
 const result=spawnSync('pnpm',args,{cwd,encoding:'utf8',shell:process.platform==='win32',timeout:240000,maxBuffer:8*1024*1024})
 const label=args.join(' ');steps.push({command:label,expected,actual:result.status})
 console.log('>',label,'=>',result.status)
 if(!json)console.log(result.stdout?.trim()||'')
 if(result.stderr)console.error(result.stderr)
 if(result.status!==expected)throw Error(label+' 预期退出码 '+expected+'，实际退出码 '+result.status+'\n'+result.stdout+'\n'+result.stderr)
 return json?JSON.parse(result.stdout):result.stdout
}
try{
 run(runner,['install','--no-frozen-lockfile'])
 const preview=run(runner,['exec','create-weavefe','sample-admin','--dry-run','--json'],0,{json:true})
 assert.equal(preview.status,'preview');assert(!fs.existsSync(path.join(runner,'sample-admin')))
 run(runner,['exec','create-weavefe','sample-admin']);const app=path.join(runner,'sample-admin')
 assert(fs.readFileSync(path.join(app,'.gitignore'),'utf8').includes('node_modules/'))
 assert(!fs.existsSync(path.join(app,'_gitignore')))
 for(const p of ['agent-core','agent-vue','agent-ui'])assert(fs.existsSync(path.join(app,'.weavefe-tooling/weavefe-'+p+'-'+version+'.tgz')))
 run(runner,['exec','create-weavefe','sample-admin'],1)
 run(app,['install','--no-frozen-lockfile'])
 run(app,['install','--frozen-lockfile'])
 // 增量计划也可能包含质量检查，需在首次 CI 执行前安装浏览器。
 if(process.env.WEAVEFE_E2E_INSTALL_BROWSER==='1'&&!process.env.WEAVEFE_CHROMIUM_PATH)run(app,['--dir','apps/agent-console','exec','playwright','install','--with-deps','chromium'])
 run(app,['verify'])
 const idx=run(app,['exec','weavefe','context','build','--json'],0,{json:true});assert(idx.modules.some(m=>m.name==='orders'));assert(fs.existsSync(path.join(app,'.weavefe/index.json')))
 run(app,['exec','weavefe','doctor','--json'],0,{json:true})
 const registry=run(app,['exec','weavefe','components','list','--json'],0,{json:true});assert.equal(registry.components.length,5)
 const search=run(app,['exec','weavefe','components','search','订单 筛选','--json'],0,{json:true});assert(search.results.some(x=>x.component.id==='filter-bar'))
 const contract=run(app,['exec','weavefe','components','inspect','filter-bar','--json'],0,{json:true});assert.equal(contract.component.events.length,3)
 run(app,['exec','weavefe','components','inspect','missing','--json'],1,{json:true})
 const catFile=path.join(app,'packages/ui/src/registry.json');const originalCatalog=fs.readFileSync(catFile,'utf8')
 const invalidCatalog=JSON.parse(originalCatalog);invalidCatalog.components[0].props[0].type='number'
 fs.writeFileSync(catFile,JSON.stringify(invalidCatalog))
 const invalid=run(app,['exec','weavefe','components','check','--json'],1,{json:true});assert(invalid.violations.some(v=>v.code==='CMP-004'));assert.equal(invalid.components.length,0)
 run(app,['exec','weavefe','components','search','订单','--json'],1,{json:true})
 fs.writeFileSync(catFile,originalCatalog)
 run(app,['check:components'])
 assert(fs.existsSync(path.join(app,'apps/workbench/dist/index.html')))
 assert(fs.existsSync(path.join(app,'apps/agent-console/dist/index.html')))

 run(app,['exec','weavefe','generate','feature','users','--app','admin','--dry-run','--json'],0,{json:true});assert(!fs.existsSync(path.join(app,'apps/admin/src/features/users')))
 run(app,['exec','weavefe','generate','feature','users','--app','admin'])
 run(app,['exec','weavefe','generate','feature','users','--app','admin'],1)
 const direct=path.join(app,'apps/admin/src/features/products');fs.mkdirSync(direct);fs.writeFileSync(path.join(direct,'index.ts'),'export {}\n')
 const idx2=run(app,['exec','weavefe','context','build','--json'],0,{json:true});assert.deepEqual(idx2.modules.map(m=>m.name),['orders','products','users'])
 run(app,['check:arch'])
 const bad=path.join(app,'apps/admin/src/shared/bad.ts');fs.writeFileSync(bad,"import '@/features/orders'\n")
 const fail=run(app,['exec','weavefe','check','architecture','--json'],1,{json:true});assert(fail.violations.some(v=>v.ruleId==='ARCH-001'))
 fs.writeFileSync(bad,"import './nonexistent'\n")
 const incomplete=run(app,['exec','weavefe','check','architecture','--json'],2,{json:true});assert.equal(incomplete.status,'incomplete')
 fs.unlinkSync(bad)
 run(app,['check:arch'])
 // V0.5: 在真实生成工程中建立独立 Git 历史、执行基准及门禁。
 fs.rmSync(path.join(app,'apps/admin/src/features/users'),{recursive:true,force:true})
 fs.rmSync(path.join(app,'apps/admin/src/features/products'),{recursive:true,force:true})
 const git=(...args)=>{const r=spawnSync('git',args,{cwd:app,encoding:'utf8',maxBuffer:8*1024*1024});if(r.status!==0)throw Error('Git fixture: '+r.stderr);return r.stdout.trim()}
 git('init','-q');git('config','user.name','WeaveFE E2E');git('config','user.email','weavefe-e2e@example.invalid')
 const commit=message=>{git('add','.');git('commit','-m',message);return git('rev-parse','HEAD')}
 const baseline=commit('生成项目基线')
 const entry=path.join(app,'apps/admin/src/features/orders/index.ts')
 fs.appendFileSync(entry,'\n// CI benchmark: 局部业务文件变更。\n')
 const head=commit('局部业务文件变更')
 const query=['exec','weavefe','ci']
 const incrementalPlan=run(app,[...query,'plan','--base',baseline,'--json'],0,{json:true})
 assert.equal(incrementalPlan.impact.strategy,'incremental')
 assert.deepEqual(incrementalPlan.impact.affectedWorkspaces,['@sample-admin/admin'])
 const incremental=run(app,[...query,'run','--base',baseline,'--concurrency','2','--json'],0,{json:true})
 assert.equal(incremental.status,'passed')
 assert.equal(incremental.headSha,head)
 run(app,[...query,'gate','--run-id',incremental.runId,'--json'],0,{json:true})
 run(app,[...query,'promote','--run-id',incremental.runId,'--environment','test'],1)
 const fullPlan=run(app,[...query,'plan','--base',baseline,'--full','--json'],0,{json:true})
 assert.equal(fullPlan.impact.strategy,'full');assert(fullPlan.tasks.some(t=>t.kind==='browser'))
 let full=null, staging=null
 if(process.env.WEAVEFE_E2E_BROWSER==='1'){
   full=run(app,[...query,'run','--base',baseline,'--full','--concurrency','2','--json'],0,{json:true})
   assert.equal(full.status,'passed');assert.equal(full.headSha,head)
   run(app,[...query,'gate','--run-id',full.runId,'--json'],0,{json:true})
   // 全量制品不重新构建，逐环境提升，同一份 manifest 摘要保持一致。
   const testEnv=run(app,[...query,'promote','--run-id',full.runId,'--environment','test'],0,{json:true})
   staging=run(app,[...query,'promote','--run-id',full.runId,'--environment','staging'],0,{json:true})
   assert.equal(testEnv.manifestDigest,staging.manifestDigest)
   const manifestPath=path.join(app,'.weavefe/ci/runs',full.runId,'artifact-manifest.json')
   const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'))
   assert.equal(manifest.complete,true)
   const target=path.join(app,'.weavefe/ci/runs',full.runId,'artifacts',manifest.files[0].path)
   const original=fs.readFileSync(target);fs.appendFileSync(target,'tampered')
   run(app,[...query,'gate','--run-id',full.runId],1)
   fs.writeFileSync(target,original)
   run(app,[...query,'gate','--run-id',full.runId],0)
   const execution=JSON.parse(fs.readFileSync(path.join(app,'.weavefe/ci/runs',full.runId,'execution.json'),'utf8'))
   const receipt=execution.results.find(x=>x.id.startsWith('quality:')).quality
   const qualityReport=path.join(app,'.weavefe/ci/runs',full.runId,receipt.directory,'report.html')
   const originalQuality=fs.readFileSync(qualityReport);fs.appendFileSync(qualityReport,'tampered')
   run(app,[...query,'gate','--run-id',full.runId],1)
   fs.writeFileSync(qualityReport,originalQuality)
   run(app,[...query,'gate','--run-id',full.runId],0)

 } else console.log('V0.5 全量浏览器验证未执行；设置 WEAVEFE_E2E_BROWSER=1 启用，不计入通过数')
 const scenarios=[]
 const planCase=(name,baseRef,expected,apps)=>{const p=run(app,[...query,'plan','--base',baseRef,'--json'],0,{json:true});assert.equal(p.impact.strategy,expected);if(apps)assert.deepEqual(p.impact.affectedWorkspaces,apps);scenarios.push({name,headSha:p.headSha,baseSha:p.baseSha,strategy:p.impact.strategy,affected:p.impact.affectedWorkspaces,reasons:p.impact.reasons,plannedTasks:p.tasks.length})}
 const ui=path.join(app,'packages/ui/src/index.ts');fs.appendFileSync(ui,'\n// Shared package impact.\n');commit('公共 UI 包变更')
 planCase('共享组件变更','HEAD^','incremental',['@sample-admin/admin','@sample-admin/ui','@sample-admin/workbench'])
 fs.appendFileSync(path.join(app,'pnpm-lock.yaml'),'\n# CI benchmark: lockfile changed\n');commit('锁文件变更')
 planCase('根锁文件变更','HEAD^','full')
 planCase('Git 基线不可用','missing-weavefe-base','full')
 fs.appendFileSync(path.join(app,'apps/agent-console/src/app/main.ts'),"\nimport './nonexistent-ci-fixture'\n");commit('未解析依赖')
 planCase('依赖解析不完整','HEAD^','full')
 git('reset','--hard',head)
 const ciEvidence=path.join(source,'release/ci-demo');fs.rmSync(ciEvidence,{recursive:true,force:true});fs.mkdirSync(ciEvidence,{recursive:true})
 for(const result of [incremental,full].filter(Boolean))fs.cpSync(path.join(app,'.weavefe/ci/runs',result.runId),path.join(ciEvidence,result.runId),{recursive:true})
 const benchmark={schemaVersion:1,baseSha:baseline,headSha:head,incremental,full,fullPlannedTasks:fullPlan.tasks.length,browserExecuted:!!full,staging,planOnlyScenarios:scenarios}
 if(full)benchmark.observed={taskReduction:full.plannedTasks-incremental.plannedTasks,durationDifferenceMs:full.durationMs-incremental.durationMs}
 fs.writeFileSync(path.join(ciEvidence,'benchmark.json'),JSON.stringify(benchmark,null,2)+'\n')
 console.log('CI BENCHMARK',JSON.stringify(benchmark))
 // 只保存验证证据，不写入执行机器的具体工作目录。
 fs.mkdirSync(path.join(source,'release'),{recursive:true});fs.writeFileSync(path.join(source,'release/e2e-summary.json'),JSON.stringify({status:'passed',steps,initial:{modules:idx.modules.length,files:idx.files.length,dependencies:idx.dependencies.length},manualAndGenerated:idx2.modules.map(m=>m.name),components:registry.components.map(c=>c.id),workbenchBuild:true,agentConsoleBuild:true,agentSdkTarballs:3,ciBenchmark:benchmark},null,2)+'\n')
 console.log('E2E PASSED',steps.length,'command checks')
 if(process.env.WEAVEFE_KEEP_E2E==='1')console.log('Kept sample:',app)
}catch(e){console.error(e);console.error('Diagnostic workspace:',tmp);process.exitCode=1}
finally{if(process.exitCode!==1&&process.env.WEAVEFE_KEEP_E2E!=='1')fs.rmSync(tmp,{recursive:true,force:true})}
