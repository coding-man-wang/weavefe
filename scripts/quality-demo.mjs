import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'weavefe-quality-'))
const studio=path.join(tmp,'quality-fixture')
const out=path.join(source,'release','quality-demo')
fs.mkdirSync(out,{recursive:true})
function run(command,args,cwd,expected=0){
  const r=spawnSync(command,args,{cwd,encoding:'utf8',shell:process.platform==='win32'&&command==='pnpm',timeout:240000,maxBuffer:8*1024*1024})
  console.log(command,args.join(' '),'->',r.status)
  if(r.status!==expected)throw Error(r.stdout+'\n'+r.stderr+'\n预期 '+expected+'，实际 '+r.status)
  return r.stdout
}
function pnpm(args,cwd=studio,expected=0){return run('pnpm',args,cwd,expected)}
function git(...args){return run('git',args,studio).trim()}
function commit(message){git('add','.');git('commit','-m',message)}
function build(){pnpm(['--dir','apps/admin','build'])}
function audit(name,expected,baseline){
  const args=['exec','weavefe','quality','run','--app','admin',...(baseline?['--baseline',baseline]:[])]
  const value=JSON.parse(pnpm(args,studio,expected))
  const dir=path.join(studio,'.weavefe/quality/runs',value.runId)
  const report=JSON.parse(fs.readFileSync(path.join(dir,'report.json'),'utf8'))
  fs.cpSync(dir,path.join(out,name),{recursive:true})
  return report
}
try{
  run(process.execPath,[path.join(source,'packages/create-weavefe/dist/index.js'),'quality-fixture'],tmp)
  pnpm(['install','--no-frozen-lockfile']);pnpm(['install','--frozen-lockfile'])
  const cf=path.join(studio,'engineering/quality.json'),config=JSON.parse(fs.readFileSync(cf)),scenario=config.workspaces['@quality-fixture/admin']
  Object.assign(scenario.budgets,{initialJsGzipKb:80,maxA11yViolations:1,maxLongTaskMs:1000})
  const writeConfig=()=>fs.writeFileSync(cf,JSON.stringify(config,null,2)+'\n')
  writeConfig()
  git('init','-q');git('config','user.name','WeaveFE quality fixture');git('config','user.email','quality@example.invalid');commit('受控质量实验基线')
  build()
  const baseline=audit('01-baseline',0)
  const main=path.join(studio,'apps/admin/src/app/main.ts'),original=fs.readFileSync(main,'utf8')
  const payload=Buffer.concat(Array.from({length:4096},(_,i)=>createHash('sha256').update('weavefe-quality-fixture-'+i).digest())).toString('base64')
  fs.appendFileSync(main,'\n// 受控缺陷，仅存在于一次性实验工程。\nObject.assign(window,{__qualityPayload:'+JSON.stringify(payload)+'})\n'+
    'document.body.insertAdjacentHTML("beforeend",\'<button style="width:50px;height:30px"></button>\')\n'+
    'void fetch("/__quality_missing__.json")\nsetTimeout(()=>{throw new Error("WEAVEFE_CONTROLLED_RUNTIME_ERROR")},0)\n'+
    'const start=performance.now(); while(performance.now()-start<1300) { /* 受控长任务 */ }\n')
  scenario.regression={maxBundleGrowthPercent:0};writeConfig();commit('植入可控质量缺陷')
  build()
  const defective=audit('02-defective',1,baseline.runId)
  for(const id of ['initialJsGzipKb','maxRuntimeErrors','maxNetworkErrors','maxA11yViolations','maxLongTaskMs','bundleGrowthPercent'])assert.equal(defective.checks.find(c=>c.id===id)?.status,'failed',id)
  fs.writeFileSync(main,original);commit('移除受控缺陷')
  build()
  const repaired=audit('03-repaired',0,baseline.runId)
  assert.equal(repaired.bundle.digest,baseline.bundle.digest)
  const manifest=path.join(studio,'apps/admin/dist/.vite/manifest.json'),saved=fs.readFileSync(manifest)
  fs.unlinkSync(manifest)
  const incomplete=audit('04-incomplete',2,baseline.runId)
  fs.writeFileSync(manifest,saved)
  assert.equal(incomplete.checks.find(c=>c.id==='initialJsGzipKb')?.status,'incomplete')
  const summary=[baseline,defective,repaired,incomplete].map(r=>({runId:r.runId,status:r.status,bundle:r.bundle?.initialJsGzipBytes,checks:r.checks,samples:r.samples.map(s=>({index:s.index,lcpMs:s.lcpMs,longTasks:s.longTasks,runtime:s.runtimeErrors.length,network:s.networkErrors.length,a11y:s.a11y?.map(v=>v.id)}))}))
  fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({schemaVersion:1,fixture:true,description:'真实 Chromium、Vite 构建、受控注入与移除；非普遍收益证明',runs:summary},null,2)+'\n')
  console.log('QUALITY DEMO PASSED',JSON.stringify(summary))
}catch(e){console.error(e);console.error('诊断工程：',studio);process.exitCode=1}
finally{if(!process.exitCode&&process.env.WEAVEFE_KEEP_QUALITY_FIXTURE!=='1')fs.rmSync(tmp,{recursive:true,force:true})}
