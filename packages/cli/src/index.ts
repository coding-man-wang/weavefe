import { Command } from 'commander'
import { registerQuality } from './quality.js'
import { registerCi } from './ci.js'
import fs from 'node:fs'
import path from 'node:path'
import { VERSION,findRoot,loadConfig,safePath } from '../../contracts/src/index.js'
import { buildIndex } from '../../project-indexer/src/index.js'
import { evaluatePolicy } from '../../policy-engine/src/index.js'
import { buildRegistry, searchComponents } from '../../component-registry/src/index.js'
import { planAdoption } from '../../templates/src/adopt.js'
import { planFeature,describePlan,executePlan } from '../../templates/src/index.js'
const cli=new Command().name('weavefe').description('WeaveFE 项目本地前端工程工具链').version(VERSION).option('--root <path>','项目位置（默认从当前目录向上查找）')
const root=()=>findRoot(cli.opts().root??process.cwd())
const print=(value:unknown)=>console.log(JSON.stringify(value,null,2))
function writeIndex(r:string,index:ReturnType<typeof buildIndex>){
  const dir=safePath(r,'.weavefe');fs.mkdirSync(dir,{recursive:true})
  const dest=safePath(r,'.weavefe/index.json');const tmp=path.join(dir,'index-'+process.pid+'-'+Date.now()+'.tmp')
  try{fs.writeFileSync(tmp,JSON.stringify(index,null,2)+'\n',{flag:'wx'});fs.renameSync(tmp,dest)}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
cli.command('init').description('接入已有标准 Vue 3 pnpm 工作区（只创建架构配置）').option('--dry-run','仅预览，不写入文件').option('--json','以 JSON 格式输出').action((opts:{dryRun?:boolean;json?:boolean})=>{
  const plan=planAdoption(cli.opts().root??process.cwd())
  const preview=describePlan(plan)
  const result=preview.conflict||opts.dryRun?{status:preview.conflict?'conflict':'preview',...preview}:executePlan(plan)
  if(opts.json)print(result)
  else console.log(result.status==='conflict'?'已有 engineering 目录，拒绝覆盖':(result.status==='preview'?'预览：':'已接入：')+result.target+'（仅架构配置，下一步执行 weavefe context build 和 weavefe check architecture）')
  if(result.conflict)process.exitCode=1
})
cli.command('doctor').description('诊断项目与工作区').option('--json','以 JSON 格式输出').action((opts:{json?:boolean})=>{
  const r=root();const index=buildIndex(r)
  const out={status:index.diagnostics.length?'incomplete':'passed',root:r,version:VERSION,workspaces:index.units.map(u=>({name:u.name,kind:u.kind,path:u.path})),diagnostics:index.diagnostics}
  if(opts.json)print(out);else{console.log('WeaveFE '+VERSION+' '+(out.status==='passed'?'通过':'检查不完整')+' - '+r);out.workspaces.forEach(u=>console.log((u.kind==='app'?'应用':'共享包')+' '+u.path));out.diagnostics.forEach(d=>console.log(d.code+' '+d.message))}
  if(index.diagnostics.length)process.exitCode=2
})
cli.command('context').description('项目上下文与源码索引').command('build').description('构建源码事实索引与依赖图').option('--json','以 JSON 格式输出').action((opts:{json?:boolean})=>{
  const r=root();const index=buildIndex(r);writeIndex(r,index)
  if(opts.json)print(index);else console.log('源码索引：'+index.files.length+' 个文件，'+index.modules.length+' 个模块，'+index.dependencies.length+' 条依赖；'+index.diagnostics.length+' 条诊断 -> .weavefe/index.json')
  if(index.diagnostics.length)process.exitCode=2
})
cli.command('check').description('执行工程检查').command('architecture').description('检查架构规则与依赖边界').option('--json','以 JSON 格式输出').action((opts:{json?:boolean})=>{
  const r=root();const index=buildIndex(r);const report=evaluatePolicy(index,loadConfig(r).policy)
  if(opts.json)print(report);else{console.log('架构检查：'+({passed:'通过',failed:'失败',incomplete:'检查不完整'}[report.status])+'（'+report.summary.errors+' 个错误，'+report.summary.warnings+' 个警告，'+report.diagnostics.length+' 条诊断）');for(const v of report.violations)console.log((v.severity==='error'?'错误':'警告')+' '+v.ruleId+' '+v.source+(v.line?':'+v.line:'')+' -> '+(v.target??'')+' '+v.message);for(const d of report.diagnostics)console.log(d.code+' '+(d.file??'')+' '+d.message)}
  process.exitCode=report.status==='failed'?1:report.status==='incomplete'?2:0
})
cli.command('generate').description('生成标准工程模块').command('feature <name>').description('创建业务模块（不覆盖已有代码）').option('--app <app>','应用目录名称或包名').option('--dry-run','仅预览，不写入文件').option('--json','以 JSON 格式输出').action((name:string,opts:{app?:string;dryRun?:boolean;json?:boolean})=>{
  const r=root();const cfg=loadConfig(r);const idx=buildIndex(r);const apps=idx.units.filter(u=>u.kind==='app'&&(!opts.app||u.name===opts.app||path.basename(u.path)===opts.app))
  if(apps.length!==1)throw Error('请使用 --app 唯一指定目标应用')
  const plan=planFeature(r,apps[0]!.path,cfg.project.sourceDir,cfg.project.featureDir,cfg.project.publicEntry,name)
  const result=opts.dryRun?{status:'preview',...describePlan(plan)}:executePlan(plan)
  if(opts.json)print(result);else console.log((result.status==='preview'?'预览：':'已创建：')+result.target+'（'+result.operations.length+' 个文件）')
  if(result.conflict)process.exitCode=1
})
const components = cli.command('components').description('发现并验证共享组件契约')
function verifiedRegistry(opts: {json?:boolean}, action: (report: ReturnType<typeof buildRegistry>) => void) {
  const report = buildRegistry(root())
  if (report.status !== 'passed') {
    if (opts.json) print({...report, components: []})
    else {
      console.log('组件检查：' + (report.status === 'failed' ? '失败' : '不完整'))
      for (const i of [...report.violations, ...report.diagnostics]) console.error(i.code + ' ' + (i.file ?? '') + ' ' + i.message)
    }
    process.exitCode = report.status === 'failed' ? 1 : 2
    return
  }
  action(report)
}
components.command('check').description('验证组件源码、公开入口、契约与预览数据').option('--json','以 JSON 格式输出').action((opts: {json?:boolean}) => {
  verifiedRegistry(opts, report => {
    if (opts.json) print(report)
    else console.log('组件检查：通过（' + report.components.length + ' 个组件）')
  })
})
components.command('list').description('列出已验证组件').option('--json','以 JSON 格式输出').action((opts: {json?:boolean}) => {
  verifiedRegistry(opts, report => {
    if (opts.json) print(report)
    else for (const c of report.components) console.log(c.id + ' · ' + c.exportName + ' · ' + c.description)
  })
})
components.command('search <query>').description('按名称、标签、场景搜索已验证组件').option('--json','以 JSON 格式输出').action((query: string, opts: {json?:boolean}) => {
  verifiedRegistry(opts, report => {
    const results = searchComponents(report.components, query)
    if (opts.json) print({schemaVersion:1,status:'passed',fingerprint:report.fingerprint, query, results})
    else if (!results.length) console.log('未找到匹配组件')
    else for (const r of results) console.log(r.component.id + ' · ' + r.component.description + '（' + r.score + '）')
  })
})
components.command('inspect <id>').description('查看指定组件契约及公开导入路径').option('--json','以 JSON 格式输出').action((id: string, opts: {json?:boolean}) => {
  verifiedRegistry(opts, report => {
    const c = report.components.find(c => c.id === id)
    if (!c) {
      if (opts.json) print({schemaVersion:1,status:'not_found',fingerprint:report.fingerprint,id})
      else console.error('未找到组件：' + id)
      process.exitCode = 1
    } else if (opts.json) print({schemaVersion:1,status:'passed',fingerprint:report.fingerprint,component:c})
    else { console.log(c.description); console.log("import { " + c.exportName + " } from '" + c.packageName + "'"); print({props:c.props,events:c.events,preview:c.preview}) }
  })
})
registerCi(cli,root)
registerQuality(cli,root)
cli.parseAsync().catch(e=>{console.error(e instanceof Error?e.message:String(e));process.exitCode=1})
