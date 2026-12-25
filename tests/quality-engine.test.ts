import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {inspectBundle} from '../packages/quality-engine/src/bundle.js'
import {scenarioSchema} from '../packages/quality-engine/src/contracts.js'
import {checkBudgets,median,state,compareBaseline} from '../packages/quality-engine/src/analyze.js'
import {emptySample} from '../packages/quality-engine/src/browser.js'
import {verifyReportDirectory} from '../packages/quality-engine/src/index.js'
import {sha256} from '../packages/contracts/src/index.js'
import type {Report} from '../packages/quality-engine/src/contracts.js'

test('静态入口闭包去重，不将动态 import 当成初始 JS',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'quality-test-'))
  try{
    fs.mkdirSync(path.join(dir,'.vite'));for(const f of ['index.html','main.js','shared.js','lazy.js'])fs.writeFileSync(path.join(dir,f),f.repeat(100))
    fs.writeFileSync(path.join(dir,'.vite/manifest.json'),JSON.stringify({'index.html':{file:'main.js',isEntry:true,imports:['shared','shared'],dynamicImports:['lazy']},shared:{file:'shared.js'},lazy:{file:'lazy.js'}}))
    const b=inspectBundle(dir);assert.deepEqual(b.entryFiles,['main.js','shared.js']);assert(b.totalJsGzipBytes>b.initialJsGzipBytes!)
    assert.equal(inspectBundle(dir).digest,b.digest)
    fs.unlinkSync(path.join(dir,'shared.js'));assert.equal(inspectBundle(dir).initialJsGzipBytes,null)
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
})
test('重复样本：跨阈值不通过；错误为最大值；缺样本不通过',()=>{
  const scenario=scenarioSchema.parse({budgets:{lcpMs:100,maxRuntimeErrors:0,initialJsGzipKb:10}})
  const samples=[90,110,95].map((lcpMs,i)=>({...emptySample(i+1),status:'measured' as const,lcpMs,runtimeErrors:i===1?['error']:[]}))
  const checks=checkBudgets(scenario,null,samples)
  assert.equal(checks.find(x=>x.id==='lcpMs')?.status,'incomplete')
  assert.equal(checks.find(x=>x.id==='maxRuntimeErrors')?.status,'failed')
  assert.equal(checks.find(x=>x.id==='initialJsGzipKb')?.status,'incomplete')
  assert.equal(state(checks,[]),'failed');assert.equal(median([9,2,5]),5)
  assert.equal(checkBudgets(scenario,null,samples.slice(0,2)).find(x=>x.id==='lcpMs')?.status,'incomplete')
})
test('基线回归：同环境区间明显变差阻断，环境变化无法比较',()=>{
  const scenario=scenarioSchema.parse({budgets:{lcpMs:1000},regression:{maxLcpGrowthPercent:10}})
  const mk=(lcp:number)=>({app:'app',status:'passed',scenario,environment:{browser:'x'},samples:[lcp,lcp+1,lcp+2].map((lcpMs,i)=>({...emptySample(i+1),status:'measured',lcpMs}))}) as unknown as Report
  const a=mk(100),b=mk(150)
  assert.equal(compareBaseline(b,a)[0]?.status,'failed')
  assert.equal(compareBaseline(mk(103),a)[0]?.status,'passed')
  assert.equal(compareBaseline(mk(110),a)[0]?.status,'incomplete')
  b.environment.browser='y';assert.equal(compareBaseline(b,a)[0]?.status,'incomplete')
})
test('质量证据缺失或被修改拒绝读取',()=>{
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'quality-integrity-'))
  try{
    const files:Record<string,string>={'report.json':JSON.stringify({schemaVersion:1,runId:'00000000-0000-0000-0000-000000000000',samples:[],checks:[],evidence:{}}),'report.html':'x','bundle.json':'null'}
    for(const [name,data] of Object.entries(files))fs.writeFileSync(path.join(d,name),data)
    fs.writeFileSync(path.join(d,'integrity.json'),JSON.stringify(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,sha256(v)]))))
    assert.equal(verifyReportDirectory(d).runId,'00000000-0000-0000-0000-000000000000')
    fs.appendFileSync(path.join(d,'report.html'),'tamper');assert.throws(()=>verifyReportDirectory(d),/摘要/)
  }finally{fs.rmSync(d,{recursive:true,force:true})}
})
test('配置拒绝跨域 URL、少于三次、空预算',()=>{
  for(const config of [{route:'//evil.test',budgets:{cls:0.1}},{samples:2,budgets:{cls:0.1}},{budgets:{}}])assert.equal(scenarioSchema.safeParse(config).success,false)
})
