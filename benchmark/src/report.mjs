import fs from 'node:fs'
import path from 'node:path'
import {loadSuite,getRun} from './suite.mjs'
import {readJSON,writeJSON,digest} from './common.mjs'
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function pct(n,d){return d?Number((n/d*100).toFixed(1)):null}
function avg(nums){return nums.length?Math.round(nums.reduce((a,b)=>a+b,0)/nums.length):null}
function sum(xs){return xs.reduce((a,b)=>a+b,0)}
export function buildReport(out){
  const {root,s}=loadSuite(out)
  const runs=s.runs.map(x=>{
    const r=getRun(root,s,x.id),file=path.join(root,'runs',x.id,'result.json')
    let result=fs.existsSync(file)?readJSON(file):null
    let evidenceValid=true
    if(result){
      evidenceValid=result.runId===r.id&&result.snapshotDigest===r.snapshotDigest&&result.sourceCommit===s.sourceCommit&&result.oracleDigest===s.dataset.find(c=>c.id===r.caseId).oracleDigest&&r.state==='evaluated'
      if(result.oracleResultDigest){const f=path.join(root,'runs',r.id,'evaluation','oracle-result.json');if(!fs.existsSync(f)||digest(fs.readFileSync(f))!==result.oracleResultDigest)evidenceValid=false}
      for(const cmd of result.commands??[]){
        const log=path.join(root,'runs',r.id,cmd.log)
        if(!cmd.log.startsWith('evaluation/logs/')||!fs.existsSync(log)||digest(fs.readFileSync(log))!==cmd.sha256)evidenceValid=false
      }
    }
    const eligible=Boolean(result&&evidenceValid&&['passed','failed','blocked'].includes(result.status)&&r.operatorMetrics?.interventions===0)
    return {id:r.id,caseId:r.caseId,trial:r.trial,arm:r.arm,state:r.state,status:result?(evidenceValid?result.status:'incomplete'):r.state,eligible,evidenceValid,durationMs:r.durationMs??null,operatorMetrics:r.operatorMetrics??null,result}
  })
  const pairs=[]
  for(const caseId of s.caseIds)for(let trial=1;trial<=s.repeat;trial++){
    const a=runs.find(r=>r.caseId===caseId&&r.trial===trial&&r.arm==='A'),b=runs.find(r=>r.caseId===caseId&&r.trial===trial&&r.arm==='B')
    pairs.push({caseId,trial,a:a?.id,b:b?.id,eligible:!!(a?.eligible&&b?.eligible)})
  }
  const eligibleIds=new Set(pairs.filter(x=>x.eligible).flatMap(x=>[x.a,x.b]))
  const aggregate={}
  for(const arm of ['A','B']){
    const rs=runs.filter(r=>r.arm===arm&&eligibleIds.has(r.id))
    // 仅完整配对进入比较；缺失 oracle（例如保护阻断）不虚构功能指标。
    const metric=kind=>{
      const known=rs.filter(r=>r.result.counts?.[kind]?.measured===r.result.counts?.[kind]?.total&&r.result.counts?.[kind]?.total>0)
      const passed=sum(known.map(r=>r.result.counts[kind].passed)),total=sum(known.map(r=>r.result.counts[kind].total))
      return {passed,total,coverageRuns:known.length,rate:pct(passed,total)}
    }
    aggregate[arm]={runs:rs.length,passed:rs.filter(r=>r.status==='passed').length,completion:pct(rs.filter(r=>r.status==='passed').length,rs.length),requirements:metric('requirements'),reuse:metric('reuse'),avoid:metric('avoid'),durationMs:s.origin==='fixture'?null:avg(rs.map(r=>r.durationMs).filter(Number.isFinite)),blocked:rs.filter(r=>r.status==='blocked').length}
  }
  const report={schemaVersion:1,generatedAt:new Date().toISOString(),origin:s.origin,agent:s.agent,model:s.model,mode:s.mode,sourceCommit:s.sourceCommit,plannedRuns:runs.length,eligiblePairs:pairs.filter(x=>x.eligible).length,plannedPairs:pairs.length,aggregate,pairs,runs}
  writeJSON(path.join(root,'report.json'),report)
  const badge=status=>'<span class="pill '+(status==='passed'?'pass':status==='failed'||status==='blocked'?'fail':'wait')+'">'+esc(status)+'</span>'
  const rates=x=>x===null?'—':x+'%'
  const bar=(label,n)=>'<div class="metric"><span>'+esc(label)+'</span><div class="track"><i style="width:'+Math.max(0,Math.min(100,n??0))+'%"></i></div><b>'+rates(n)+'</b></div>'
  const agg=Object.entries(aggregate).map(([arm,a])=>'<section class="card"><h2>'+arm+' 组 · '+(arm==='A'?'原生研发':'WeaveFE 辅助')+'</h2><div class="big">'+a.passed+' / '+a.runs+'</div><p>完整配对中的任务通过数</p>'+bar('任务完成率',a.completion)+bar('功能覆盖率',a.requirements.rate)+bar('指定组件复用',a.reuse.rate)+bar('不适用约束通过率',a.avoid.rate)+'<p>平均研发耗时 '+(a.durationMs===null?'—':(a.durationMs/1000).toFixed(1)+'s')+' · 功能测量 '+a.requirements.coverageRuns+'/'+a.runs+' 轮</p></section>').join('')
  const rows=runs.map(r=>'<tr><td>'+esc(r.id)+'</td><td>'+esc(r.arm)+'</td><td>'+badge(r.status)+'</td><td>'+esc(r.result?.counts?.requirements? r.result.counts.requirements.passed+'/'+r.result.counts.requirements.measured+'（应测 '+r.result.counts.requirements.total+'）':'—')+'</td><td>'+esc(r.result?.counts?.reuse?r.result.counts.reuse.passed+'/'+r.result.counts.reuse.measured:'—')+'</td><td>'+esc(s.origin==='fixture'||r.durationMs===null?'—':(r.durationMs/1000).toFixed(1)+'s')+'</td><td>'+ (r.result?'<a href="runs/'+r.id+'/result.json">结果</a> · <a href="runs/'+r.id+'/run.json">记录</a>':'待执行')+'</td></tr>').join('')
  const detail=runs.filter(r=>r.result).map(r=>'<details><summary>'+esc(r.id)+' · '+esc(r.status)+'</summary><p>'+esc(r.result.reasons.join('；')||'无阻断原因')+'</p><ul>'+r.result.commands.map(c=>'<li>'+badge(c.status)+' <a href="runs/'+r.id+'/'+esc(c.log)+'">'+esc(c.name)+'</a> · '+(c.durationMs/1000).toFixed(1)+'s</li>').join('')+'</ul><ul>'+r.result.checks.map(c=>'<li>'+badge(c.status)+' '+esc(c.kind+': '+c.name)+'</li>').join('')+'</ul></details>').join('')
  fs.writeFileSync(path.join(root,'report.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WeaveFE Benchmark</title><style> *{box-sizing:border-box}body{margin:0;background:#f4f6f8;color:#172e3c;font:15px/1.6 system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:36px 24px}h1{font-size:32px;line-height:1.2;margin:0 0 10px}h2{font-size:19px;margin:0 0 12px}p{margin:8px 0;color:#5b6d78}.banner{background:#e5f1ed;border:1px solid #bddcd0;padding:16px;border-radius:10px;overflow-wrap:anywhere}.fixture{background:#fff4e4;border-color:#eac68f}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin:24px 0}.card,details{background:white;border:1px solid #dce4e9;border-radius:12px;padding:20px}.big{font-size:38px;font-weight:750;line-height:1.3}.metric{display:grid;grid-template-columns:110px 1fr 55px;align-items:center;gap:12px;margin:10px 0;font-size:13px}.track{height:10px;border-radius:6px;background:#e5ebee;overflow:hidden}.track i{display:block;height:100%;background:#168679}.table-wrap{overflow:auto;background:white;border:1px solid #dce4e9;border-radius:12px}table{width:100%;min-width:680px;border-collapse:collapse;text-align:left}th,td{padding:12px;border-bottom:1px solid #e6ecef}th{background:#edf3f5}.pill{font-size:12px;border-radius:12px;padding:3px 8px}.pass{background:#e1f2e9;color:#12633e}.fail{background:#fce8e6;color:#a33027}.wait{background:#edf1f5;color:#536876}a{color:#08796d}details{margin:12px 0}summary{cursor:pointer;font-weight:650}@media(max-width:700px){.grid{grid-template-columns:1fr}main{padding:20px 12px}}</style><main><h1>WeaveFE Studio · Benchmark</h1><p>同一 Git 基线 / 同一 Agent、模型和模式 / 完整配对比较</p><div class="banner '+(s.origin==='fixture'?'fixture':'')+'"><strong>'+(s.origin==='fixture'?'验收 fixture：不是实际 AI Coding 结果，不统计研发耗时':'外部 Agent 操作者记录（工具未独立核验模型或会话）')+'</strong><p>'+esc(s.agent)+' / '+esc(s.model)+' / '+esc(s.mode)+' · '+report.eligiblePairs+'/'+report.plannedPairs+' 个完整可比较配对</p><p>Git '+esc(s.sourceCommit)+'</p></div><div class="grid">'+agg+'</div><h2>实验运行记录</h2><div class="table-wrap"><table><thead><tr><th>运行</th><th>分组</th><th>状态</th><th>功能</th><th>复用</th><th>研发耗时</th><th>证据</th></tr></thead><tbody>'+rows+'</tbody></table></div><p>未执行、未完整测量、有人为干预的记录不进入完整配对统计；受保护修改按任务阻断计入，且不捏造缺失功能指标。组件复用是独立断言：已有组件仍活跃也可能通过，不表示功能已经完成。耗时为操作者启动至冻结的墙钟时间。单次小规模试验不证明普遍收益。</p><h2>验证明细</h2>'+detail+'</main></html>')
  return {report:path.join(root,'report.html'),json:path.join(root,'report.json'),summary:aggregate,eligiblePairs:report.eligiblePairs,plannedPairs:report.plannedPairs}
}
