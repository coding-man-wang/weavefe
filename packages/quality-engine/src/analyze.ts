import type {Bundle,Check,Issue,Report,Sample,Scenario,Status} from './contracts.js'
export const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b);const i=Math.floor(s.length/2);return s.length?(s.length%2?s[i]!:(s[i-1]!+s[i]!)/2):null}
export function state(checks:Check[],errors:string[]):Status{return checks.some(c=>c.status==='failed')?'failed':errors.length||checks.some(c=>c.status==='incomplete')?'incomplete':'passed'}
function scalar(id:string,actual:number|null,limit:number,unit:string,detail='固定制品或测量结果'):Check{
  return {id,actual,limit,unit,status:actual===null?'incomplete':actual>limit?'failed':'passed',detail}
}
function repeated(id:string,values:(number|null)[],limit:number,unit:string,expected:number,deterministic=false):Check{
  const present=values.filter((v):v is number=>v!==null)
  const actual=deterministic?(present.length?Math.max(...present):null):median(present)
  if(present.length!==expected)return {id,actual,limit,unit,status:'incomplete',detail:'有效样本不足 '+present.length+'/'+expected}
  const min=Math.min(...present),max=Math.max(...present)
  return {id,actual,limit,unit,status:deterministic?(max>limit?'failed':'passed'):min>limit?'failed':max<=limit?'passed':'incomplete',detail:(deterministic?'最大值':'中位数')+'；样本范围 '+min.toFixed(2)+'–'+max.toFixed(2)+(min<=limit&&max>limit&&!deterministic?'；跨阈值，需复测':'')}
}
const vals=(samples:Sample[],fn:(s:Sample)=>number|null)=>samples.map(s=>s.status==='measured'?fn(s):null)
export function checkBudgets(scenario:Scenario,bundle:Bundle|null,samples:Sample[]):Check[]{
  const b=scenario.budgets,c:Check[]=[]
  if(b.initialJsGzipKb!==undefined)c.push(scalar('initialJsGzipKb',bundle?.initialJsGzipBytes==null?null:bundle.initialJsGzipBytes/1024,b.initialJsGzipKb,'KiB','Vite manifest 静态 import 闭包'))
  if(b.totalJsGzipKb!==undefined)c.push(scalar('totalJsGzipKb',bundle?bundle.totalJsGzipBytes/1024:null,b.totalJsGzipKb,'KiB','所有 JS 文件独立 gzip(level=9)'))
  const add=(id:keyof Scenario['budgets'],fn:(s:Sample)=>number|null,unit:string,deterministic=false)=>{const limit=b[id];if(limit!==undefined)c.push(repeated(id,vals(samples,fn),limit,unit,scenario.samples,deterministic))}
  add('maxRuntimeErrors',s=>s.runtimeErrors.length,'条',true)
  add('maxNetworkErrors',s=>s.networkErrors.length,'条',true)
  add('maxA11yViolations',s=>s.a11y?.length??null,'规则',true)
  add('lcpMs',s=>s.lcpMs,'ms')
  add('cls',s=>s.cls,'')
  add('maxLongTaskMs',s=>s.longTasks?Math.max(0,...s.longTasks):null,'ms')
  return c
}
export function compareBaseline(current:Report,baseline:Report|null):Check[]{
  const regression=current.scenario.regression
  const c:Check[]=[]
  const compatible=!!baseline&&baseline.status==='passed'&&baseline.app===current.app&&
    JSON.stringify({...baseline.scenario,budgets:{},regression:{}})===JSON.stringify({...current.scenario,budgets:{},regression:{}})&&
    JSON.stringify(baseline.environment)===JSON.stringify(current.environment)&&!!current.environment.browser
  if(regression.maxBundleGrowthPercent!==undefined){
    const old=compatible?baseline?.bundle?.initialJsGzipBytes:null,now=current.bundle?.initialJsGzipBytes
    c.push(scalar('bundleGrowthPercent',old&&now!=null?(now/old-1)*100:null,regression.maxBundleGrowthPercent,'%','同场景已通过的基线；初始 JS gzip 相对增长率'))
  }
  if(regression.maxLcpGrowthPercent!==undefined){
    const limit=regression.maxLcpGrowthPercent
    const a=compatible?vals(baseline!.samples,s=>s.lcpMs):[]
    const b=vals(current.samples,s=>s.lcpMs)
    if(a.length!==current.scenario.samples||b.length!==current.scenario.samples||a.some(v=>v===null||v<=0)||b.some(v=>v===null)){
      c.push({id:'lcpGrowthPercent',actual:null,limit,unit:'%',status:'incomplete',detail:'基线环境或测量样本不兼容'})
    }else{
      const x=a as number[],y=b as number[],ratio=1+limit/100
      c.push({id:'lcpGrowthPercent',actual:(median(y)!/median(x)!-1)*100,limit,unit:'%',status:Math.min(...y)>Math.max(...x)*ratio?'failed':Math.max(...y)<=Math.min(...x)*ratio?'passed':'incomplete',detail:'比较两组区间，区间重叠时不武断判定回归'})
    }
  }
  return c
}
export function analyze(report:Report):Issue[]{
  const issues:Issue[]=[]
  for(const check of report.checks.filter(c=>c.status!=='passed')){
    const build=/JsGzip|bundleGrowth/i.test(check.id)
    const a11y=check.id==='maxA11yViolations'
    const errors=/Errors/.test(check.id)
    const hypotheses=build?['入口静态依赖、第三方库或新增业务资源体积增长']:a11y?['元素语义或可访问名称不符合自动规则']:errors?['运行异常、资源缺失或外部请求受阻']:['主线程工作、资源加载或布局变化；需要进一步定位']
    const recommendation=check.status==='incomplete'?'补齐证据或在相同环境重复运行；不要放宽预算掩盖缺失。':build?'按 bundle.json 排查最大的静态入口依赖，验证按需加载是否合适。':a11y?'根据 axe 规则与目标选择器修复，并人工验证键盘和读屏体验。':errors?'根据 sample JSON 中的错误内容及请求路径排查。':'查看 trace 与 CDP 指标，逐个验证假设；不能据此直接判断具体源码行。'
    issues.push({id:check.id,severity:check.status==='failed'?'error':'warning',observation:check.id+'：'+(check.actual??'无数据')+' '+check.unit+'，预算 '+check.limit,attribution:check.status==='incomplete'?'unresolved':build?'artifact':'browser-evidence',hypotheses,recommendation,evidence:build?['bundle.json']:report.samples.map(s=>'samples/sample-'+s.index+'.json')})
  }
  if(report.scenario.budgets.maxA11yViolations===undefined){
    const observed=report.samples.filter(s=>s.status==='measured').flatMap(s=>s.a11y??[])
    if(observed.length)issues.push({id:'a11y-observation',severity:'warning',observation:'检测到可访问性规则：'+[...new Set(observed.map(v=>v.id))].join('、'),attribution:'browser-evidence',hypotheses:['自动规则命中，需人工确认'],recommendation:'查看规则及目标选择器；当前未配置可访问性硬门禁。',evidence:report.samples.map(s=>'samples/sample-'+s.index+'.json')})
  }
  for(const error of report.errors)issues.push({id:'collection',severity:'warning',observation:error,attribution:'unresolved',hypotheses:[],recommendation:'检查安装、浏览器启动和构建产物，重新测量。',evidence:[]})
  return issues
}
