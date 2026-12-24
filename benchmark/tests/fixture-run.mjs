import path from 'node:path'
import {prepare,start,finish,loadSuite,evaluate} from '../src/suite.mjs'
import {applyReference} from './reference-fixtures.mjs'
import {buildReport} from '../src/report.mjs'
const [action,studioOrOut,maybeOut]=process.argv.slice(2)
if(action==='prepare'){
  const o={studio:studioOrOut,out:maybeOut,agent:'codex',model:'fixture-no-model',mode:'reference-vs-unchanged',origin:'fixture'}
  const suite=prepare(o)
  for(const r of suite.runs){start({out:o.out,run:r.id});if(r.arm==='B')applyReference(r.workspace,r.caseId);finish({out:o.out,run:r.id})}
  console.log(JSON.stringify(suite,null,2))
}else if(action==='evaluate'){
  const result=evaluate({out:studioOrOut,run:maybeOut},(run,step)=>console.error(run,step))
  console.log(JSON.stringify({id:result.runId,status:result.status,reasons:result.reasons,counts:result.counts,commands:result.commands.map(x=>({name:x.name,status:x.status}))},null,2))
}else if(action==='report'){console.log(JSON.stringify(buildReport(studioOrOut),null,2))}
else throw Error('fixture-run prepare <studio> <out> | evaluate <out> <run> | report <out>')
