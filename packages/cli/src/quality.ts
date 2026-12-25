import {Command} from 'commander'
import {readReport,runQuality} from '../../quality-engine/src/index.js'
import {safePath} from '../../contracts/src/index.js'
export function registerQuality(cli:Command,root:()=>string){
  const quality=cli.command('quality').description('构建产物与浏览器质量测量')
  quality.command('run').requiredOption('--app <app>','应用目录名或包名').option('--baseline <runId>','已通过的历史质量运行').action(async(opts:{app:string;baseline?:string})=>{
    const result=await runQuality(root(),opts.app,opts.baseline)
    console.log(JSON.stringify({runId:result.report.runId,status:result.report.status,report:result.directory+'/report.html',checks:result.report.checks,errors:result.report.errors},null,2))
    process.exitCode=result.report.status==='passed'?0:result.report.status==='failed'?1:2
  })
  quality.command('report').requiredOption('--run-id <id>','质量运行 ID').action((opts:{runId:string})=>{
    const report=readReport(root(),opts.runId)
    console.log(JSON.stringify({runId:report.runId,status:report.status,report:safePath(root(),'.weavefe/quality/runs/'+opts.runId+'/report.html')},null,2))
  })
}
