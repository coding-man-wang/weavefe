import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import {safePath,sha256} from '../../contracts/src/index.js'
import {buildIndex} from '../../project-indexer/src/index.js'
import {configSchema,type Report} from './contracts.js'
import {inspectBundle} from './bundle.js'
import {collect,emptySample,launchBrowser,serve} from './browser.js'
import {analyze,checkBudgets,compareBaseline,state} from './analyze.js'
import {html} from './report.js'
const write=(dir:string,file:string,data:unknown)=>fs.writeFileSync(safePath(dir,file),JSON.stringify(data,null,2)+'\n')
const hash=(file:string)=>sha256(fs.readFileSync(file))
const runIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function readReport(root:string,id:string):Report{
  if(!runIdPattern.test(id))throw Error('无效的质量运行 ID')
  const dir=safePath(root,'.weavefe/quality/runs/'+id)
  const r=verifyReportDirectory(dir)
  if(r.runId!==id)throw Error('质量运行身份不一致')
  return r
}
export function verifyReportDirectory(dir:string):Report{
  const integrity=JSON.parse(fs.readFileSync(safePath(dir,'integrity.json'),'utf8')) as Record<string,string>
  if(!integrity['report.json']||!integrity['report.html']||!integrity['bundle.json'])throw Error('证据清单缺失')
  for(const [file,digest] of Object.entries(integrity))if(hash(safePath(dir,file))!==digest)throw Error('证据摘要不匹配：'+file)
  const r=JSON.parse(fs.readFileSync(safePath(dir,'report.json'),'utf8')) as Report
  if(!runIdPattern.test(r.runId)||r.schemaVersion!==1||!Array.isArray(r.samples)||!Array.isArray(r.checks))throw Error('报告格式不合法')
  for(const [file,digest] of Object.entries(r.evidence))if(integrity[file]!==digest)throw Error('报告证据不完整：'+file)
  return r
}
function git(root:string,args:string[]){try{return execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch{return null}}
export async function runQuality(root:string,app:string,baselineId?:string):Promise<{report:Report;directory:string}>{
  const config=configSchema.parse(JSON.parse(fs.readFileSync(safePath(root,'engineering/quality.json'),'utf8')))
  const apps=buildIndex(root).units.filter(u=>u.kind==='app'&&(u.name===app||path.basename(u.path)===app))
  if(apps.length!==1)throw Error('请唯一指定 --app')
  const unit=apps[0]!,scenario=config.workspaces[unit.name]
  if(!scenario)throw Error('该应用未配置质量场景：'+unit.name)
  const runId=randomUUID(),dir=safePath(root,'.weavefe/quality/runs/'+runId)
  fs.mkdirSync(safePath(dir,'samples'),{recursive:true});fs.mkdirSync(safePath(dir,'traces'),{recursive:true})
  const dirty=git(root,['status','--porcelain'])
  const report:Report={schemaVersion:1,runId,app:unit.name,gitHead:git(root,['rev-parse','HEAD']),gitDirty:dirty===null?null:dirty!=='',startedAt:new Date().toISOString(),finishedAt:'',scenario,environment:{node:process.version,platform:os.platform(),arch:os.arch(),browser:null,browserExecutableHash:null},bundle:null,samples:[],checks:[],issues:[],status:'incomplete',baseline:null,errors:[],evidence:{}}
  let baseline:Report|null=null
  if(baselineId)try{baseline=readReport(root,baselineId);report.baseline={runId:baselineId,reportSha256:hash(safePath(root,'.weavefe/quality/runs/'+baselineId+'/report.json'))}}catch(e){report.errors.push('基线不可用：'+String(e))}
  const dist=safePath(root,unit.path+'/dist')
  try{report.bundle=inspectBundle(dist)}catch(e){report.errors.push('制品采集失败：'+String(e))}
  if(report.bundle){
    try{
      const server=await serve(dist)
      try{
        const browser=await launchBrowser()
        try{
          report.environment.browser=browser.version()
          if(process.env.WEAVEFE_CHROMIUM_PATH)report.environment.browserExecutableHash=hash(process.env.WEAVEFE_CHROMIUM_PATH)
          for(let i=1;i<=scenario.samples;i++)report.samples.push(await collect(browser,server.origin,scenario,i,dir))
        }finally{await browser.close()}
      }finally{await server.close()}
      if(inspectBundle(dist).digest!==report.bundle.digest)report.errors.push('测量期间构建制品发生变化')
    }catch(e){report.errors.push('浏览器采集失败：'+String(e).slice(0,1500))}
  }
  while(report.samples.length<scenario.samples)report.samples.push(emptySample(report.samples.length+1,'未完成浏览器采集'))
  for(const sample of report.samples){
    if(sample.status!=='measured')report.errors.push('样本 '+sample.index+' 未完成：'+sample.error)
    write(dir,'samples/sample-'+sample.index+'.json',sample)
    if(sample.trace)report.evidence[sample.trace]=hash(safePath(dir,sample.trace))
    if(sample.performanceTrace)report.evidence[sample.performanceTrace]=hash(safePath(dir,sample.performanceTrace))
    report.evidence['samples/sample-'+sample.index+'.json']=hash(safePath(dir,'samples/sample-'+sample.index+'.json'))
  }
  write(dir,'bundle.json',report.bundle);report.evidence['bundle.json']=hash(safePath(dir,'bundle.json'))
  report.checks=checkBudgets(scenario,report.bundle,report.samples)
  report.checks.push(...compareBaseline(report,baseline))
  report.status=state(report.checks,report.errors);report.issues=analyze(report);report.finishedAt=new Date().toISOString()
  write(dir,'report.json',report);fs.writeFileSync(safePath(dir,'report.html'),html(report))
  write(dir,'integrity.json',{...report.evidence,'report.json':hash(safePath(dir,'report.json')),'report.html':hash(safePath(dir,'report.html'))})
  return {report,directory:dir}
}
