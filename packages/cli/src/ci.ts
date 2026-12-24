import { type Command } from 'commander'
import fs from 'node:fs'
import path from 'node:path'
import { makePlan, executePlan, verifyEvidence, saveReport, promote, rollback, runPath, write } from '../../ci-engine/src/index.js'
type PlanOptions={base:string;full?:boolean;json?:boolean}
const out=(v:unknown)=>console.log(JSON.stringify(v,null,2))
function integer(raw:string,min:number,max:number){const n=Number(raw);if(!Number.isInteger(n)||n<min||n>max)throw new Error('参数范围：'+min+'-'+max);return n}
export function registerCi(cli:Command,root:()=>string){
  const ci=cli.command('ci').description('变更影响分析、验证计划、证据与本地交付')
  const planning=(c:Command)=>c.option('--base <ref>','Git 基线（将计算 merge-base）','HEAD^').option('--full','强制全量验证').option('--json','JSON 输出')
  planning(ci.command('changes').description('查看已提交变更')).action((o:PlanOptions)=>{const p=makePlan(root(),o.base,!!o.full);out({baseSha:p.baseSha,headSha:p.headSha,changes:p.changes,strategy:p.impact.strategy,reasons:p.impact.reasons})})
  planning(ci.command('impact').description('分析新旧依赖影响')).action((o:PlanOptions)=>{const p=makePlan(root(),o.base,!!o.full);out({baseSha:p.baseSha,headSha:p.headSha,...p.impact})})
  planning(ci.command('plan').description('生成确定性验证计划')).action((o:PlanOptions)=>out(makePlan(root(),o.base,!!o.full)))
  planning(ci.command('run').description('执行验证计划并保存完整证据')).option('--concurrency <count>','并行数 1-8','2').option('--timeout-ms <ms>','单任务超时','240000').action(async(o:PlanOptions&{concurrency:string;timeoutMs:string})=>{
    const r=root(),plan=makePlan(r,o.base,!!o.full)
    const result=await executePlan(r,plan,integer(o.concurrency,1,8),integer(o.timeoutMs,1000,3600000))
    saveReport(r,result.runId)
    const v={runId:result.runId,status:result.gate.status,strategy:plan.impact.strategy,headSha:plan.headSha,affectedWorkspaces:plan.impact.affectedWorkspaces,plannedTasks:plan.tasks.length,passedTasks:result.execution.results.filter(t=>t.status==='passed').length,durationMs:result.execution.durationMs,report:'.weavefe/ci/runs/'+result.runId+'/report.html',reasons:result.gate.reasons}
    out(v);if(result.gate.status!=='passed')process.exitCode=1
  })
  ci.command('gate').description('重新验证运行身份、任务、日志和制品').requiredOption('--run-id <id>','运行 ID').option('--json','JSON 输出').action((o:{runId:string})=>{
    const r=root(),dir=runPath(r,o.runId)
    if(!fs.existsSync(path.join(dir,'plan.json')))throw new Error('运行不存在')
    const gate=verifyEvidence(r,o.runId)
    // 重新计算门禁，而不是相信已有 gate.json。
    write(dir,'gate.json',gate);saveReport(r,o.runId,gate);out(gate);if(gate.status!=='passed')process.exitCode=1
  })
  ci.command('report').description('打开生成的 HTML 报告位置').requiredOption('--run-id <id>','运行 ID').action((o:{runId:string})=>{const r=root(),dir=runPath(r,o.runId);if(!fs.existsSync(path.join(dir,'plan.json')))throw new Error('运行不存在');const gate=verifyEvidence(r,o.runId);write(dir,'gate.json',gate);out({runId:o.runId,status:gate.status,report:saveReport(r,o.runId,gate),reasons:gate.reasons});if(gate.status!=='passed')process.exitCode=1})
  ci.command('promote').description('同一完整制品提升至本地 test / staging，不执行真实部署').requiredOption('--run-id <id>','运行 ID').requiredOption('--environment <name>','test 或 staging').action((o:{runId:string;environment:'test'|'staging'})=>out(promote(root(),o.runId,o.environment)))
  ci.command('rollback').description('回滚本地环境指针').requiredOption('--environment <name>','test 或 staging').action((o:{environment:'test'|'staging'})=>out(rollback(root(),o.environment)))
}
