#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {cases} from './cases/cases.mjs'
import {prepare,start,finish,evaluate,retry,loadSuite,getRun} from './src/suite.mjs'
import {buildReport} from './src/report.mjs'
const usage=`WeaveFE Benchmark V0.6.1（独立工具；Node >=22、Git、pnpm）
  node benchmark/cli.mjs cases
  node benchmark/cli.mjs prepare --studio <Studio仓库> --out <新实验目录> --agent <codex|cursor> --model <固定模型> --mode <固定模式> [--case CASE-001,CASE-002] [--repeat 1]
  node benchmark/cli.mjs status --out <实验目录>
  node benchmark/cli.mjs start --out <实验目录> --run <id>
  node benchmark/cli.mjs finish --out <实验目录> --run <id> [--interventions 0] [--input-tokens N] [--output-tokens N] [--tool-calls N]
  node benchmark/cli.mjs evaluate --out <实验目录> --run <id>
  node benchmark/cli.mjs retry --out <实验目录> --run <id>
  node benchmark/cli.mjs report --out <实验目录>
不调用模型，不自动操作 Cursor/Codex；请在候选工作区使用自己的 Agent，按 README 执行。`
const commands={
  prepare:['studio','out','agent','model','mode','case','repeat','origin'],
  status:['out'], start:['out','run'],finish:['out','run','interventions','input-tokens','output-tokens','tool-calls'],
  evaluate:['out','run'],retry:['out','run'],report:['out'],cases:[]
}
try{
  const [cmd,...args]=process.argv.slice(2)
  if(!cmd||cmd==='--help'||cmd==='help'){console.log(usage);process.exit(0)}
  if(!commands[cmd])throw Error('未知命令 '+cmd)
  const {values}=parseArgs({args,options:Object.fromEntries(commands[cmd].map(k=>[k,{type:'string'}])),strict:true,allowPositionals:false})
  const o={...values,inputTokens:values['input-tokens'],outputTokens:values['output-tokens'],toolCalls:values['tool-calls']}
  if(cmd!=='cases'&&!o.out)throw Error('缺少 --out')
  if(['start','finish','evaluate','retry'].includes(cmd)&&!o.run)throw Error('缺少 --run')
  if(cmd==='prepare'&&!o.studio)throw Error('缺少 --studio')
  let result
  switch(cmd){
    case 'cases':result=cases.map(({id,title,requirement})=>({id,title,requirement}));break
    case 'prepare':result=prepare(o);break
    case 'start':result=start(o);break
    case 'finish':result=finish(o);break
    case 'evaluate':result=evaluate(o,(run,step)=>console.error('['+run+'] '+step));break
    case 'retry':result=retry(o);break
    case 'report':result=buildReport(o.out);break
    case 'status':{const {root,s}=loadSuite(o.out);result={agent:s.agent,model:s.model,mode:s.mode,origin:s.origin,sourceCommit:s.sourceCommit,runs:s.runs.map(x=>{const r=getRun(root,s,x.id);return {...x,state:r.state,durationMs:r.durationMs??null}})};break}
  }
  console.log(JSON.stringify(result,null,2))
}catch(e){console.error('Benchmark: '+e.message);process.exitCode=1}
