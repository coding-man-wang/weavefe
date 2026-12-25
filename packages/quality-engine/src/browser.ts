import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {createRequire} from 'node:module'
import {chromium} from 'playwright'
import type {Browser} from 'playwright'
import {safePath} from '../../contracts/src/index.js'
import type {Sample,Scenario} from './contracts.js'
const require=createRequire(import.meta.url)
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'}
export async function serve(dist:string){
  const server=http.createServer((req,res)=>{
    try {
      const name=decodeURIComponent(new URL(req.url??'/','http://localhost').pathname).replace(/^\/+/, '')
      const rel=name||'index.html'
      let file=safePath(dist,rel)
      if(!fs.existsSync(file)&&!path.extname(rel))file=safePath(dist,'index.html')
      if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return}
      res.writeHead(200,{'content-type':mime[path.extname(file)]??'application/octet-stream','cache-control':'no-store'})
      fs.createReadStream(file).pipe(res)
    }catch{res.writeHead(400);res.end()}
  })
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const address=server.address();if(!address||typeof address==='string')throw Error('无法绑定本地端口')
  return {origin:'http://127.0.0.1:'+address.port,close:()=>new Promise<void>(resolve=>server.close(()=>resolve()))}
}
export function launchBrowser(){return chromium.launch({headless:true,executablePath:process.env.WEAVEFE_CHROMIUM_PATH||undefined,timeout:20000})}
export function emptySample(index:number,error:string|null=null):Sample{return {index,status:'incomplete',error,browser:null,fcpMs:null,lcpMs:null,cls:null,longTasks:null,navigationMs:null,resources:[],runtimeErrors:[],networkErrors:[],a11y:null,cdp:{},trace:null,performanceTrace:null,interactionsCompleted:0}}
const clean=(s:string)=>s.replace(/https?:\/\/[^\s"'<>]+/g,v=>{try{const u=new URL(v);return u.pathname}catch{return '[URL]'}}).slice(0,500)
export async function collect(browser:Browser,origin:string,scenario:Scenario,index:number,dir:string):Promise<Sample>{
  const sample=emptySample(index);sample.browser=browser.version()
  const context=await browser.newContext({viewport:scenario.viewport,serviceWorkers:'block'})
  try{
    // 仅测试本地构建制品；外部请求不会被实际发送，明确记录为失败。
    await context.route('**/*',route=>{const url=route.request().url();return url.startsWith(origin+'/')||url.startsWith('data:')||url.startsWith('blob:')?route.continue():route.abort('blockedbyclient')})
    await context.tracing.start({screenshots:false,snapshots:false,sources:false})
    const page=await context.newPage()
    page.on('pageerror',e=>sample.runtimeErrors.push(clean(e.message)))
    page.on('requestfailed',r=>sample.networkErrors.push(clean(r.url())+' '+(r.failure()?.errorText??'失败')))
    page.on('response',r=>{if(r.status()>=400)sample.networkErrors.push(clean(r.url())+' HTTP '+r.status())})
    await page.addInitScript(()=>{
      const metrics={lcp:null as number|null,shifts:[] as {t:number;v:number}[],longTasks:[] as number[],supported:PerformanceObserver.supportedEntryTypes}
      Object.defineProperty(window,'__weavefeQuality',{value:metrics})
      for(const type of ['largest-contentful-paint','layout-shift','longtask']){
        if(!metrics.supported.includes(type))continue
        new PerformanceObserver(list=>{
          for(const raw of list.getEntries()){
            const e=raw as PerformanceEntry & {value?:number;hadRecentInput?:boolean}
            if(type==='largest-contentful-paint')metrics.lcp=e.startTime
            if(type==='layout-shift'&&!e.hadRecentInput)metrics.shifts.push({t:e.startTime,v:e.value??0})
            if(type==='longtask')metrics.longTasks.push(e.duration)
          }
        }).observe({type,buffered:true})
      }
    })
    const cdp=await context.newCDPSession(page);await cdp.send('Performance.enable')
    await cdp.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,loading',transferMode:'ReturnAsStream'})
    const response=await page.goto(origin+scenario.route,{waitUntil:'load',timeout:15000})
    if(!response||!response.ok())throw Error('导航失败')
    await page.waitForTimeout(scenario.settleMs)
    // 首屏 LCP 在交互前读取，避免将交互后指标误当为导航体验。
    sample.lcpMs=await page.evaluate(()=>((window as any).__weavefeQuality.lcp as number|null))
    for(const interaction of scenario.interactions){
      const locator=page.locator(interaction.selector)
      if(interaction.action==='click')await locator.click({timeout:3000})
      else await locator.fill(interaction.value!,{timeout:3000})
      sample.interactionsCompleted++
    }
    if(scenario.interactions.length)await page.waitForTimeout(scenario.settleMs)
    const measured=await page.evaluate(()=>{
      const m=(window as any).__weavefeQuality as {lcp:number|null;shifts:{t:number;v:number}[];longTasks:number[];supported:string[]}
      let cls=0,start=-Infinity,last=-Infinity,sum=0
      for(const s of m.shifts){if(s.t-last>1000||s.t-start>5000){sum=0;start=s.t}sum+=s.v;last=s.t;cls=Math.max(cls,sum)}
      const nav=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined
      return {fcpMs:performance.getEntriesByName('first-contentful-paint')[0]?.startTime??null,cls:m.supported.includes('layout-shift')?cls:null,longTasks:m.supported.includes('longtask')?m.longTasks:null,navigationMs:nav?.loadEventEnd??null,resources:performance.getEntriesByType('resource').map(raw=>{const r=raw as PerformanceResourceTiming;return {path:new URL(r.name,location.href).pathname,type:r.initiatorType,transferBytes:r.transferSize,decodedBytes:r.decodedBodySize,durationMs:r.duration}})}
    })
    Object.assign(sample,measured)
    const perf=await cdp.send('Performance.getMetrics');sample.cdp=Object.fromEntries(perf.metrics.map(m=>[m.name,m.value]))
    // 保存真实 CDP timeline；限量读取，避免大型 trace 无界占用磁盘。
    const complete=new Promise<{stream?:string}>(resolve=>cdp.once('Tracing.tracingComplete',resolve))
    await cdp.send('Tracing.end')
    const timeout=AbortSignal.timeout(10000)
    const event=await Promise.race([complete,new Promise<never>((_,reject)=>timeout.addEventListener('abort',()=>reject(Error('CDP trace 结束超时')),{once:true}))])
    if(!event.stream)throw Error('CDP trace 未返回流')
    const tracePath='traces/performance-'+index+'.json'
    const traceFile=path.join(dir,tracePath)
    let bytes=0
    const fd=fs.openSync(traceFile,'wx')
    try{
      while(true){
        const part=await cdp.send('IO.read',{handle:event.stream,size:1024*1024})
        const data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8')
        bytes+=data.length;if(bytes>30*1024*1024)throw Error('CDP trace 超出 30 MiB')
        fs.writeSync(fd,data);if(part.eof)break
      }
      sample.performanceTrace=tracePath
    }finally{fs.closeSync(fd);await cdp.send('IO.close',{handle:event.stream});if(!sample.performanceTrace)fs.rmSync(traceFile,{force:true})}
    await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')})
    sample.a11y=await page.evaluate(async()=>{
      const result=await (window as any).axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
      return result.violations.map((v:any)=>({id:v.id,impact:v.impact??null,targets:v.nodes.map((n:any)=>n.target.map((t:any)=>String(t))),help:v.help}))
    })
    sample.status='measured'
  }catch(e){sample.error=clean(e instanceof Error?e.message:String(e))}
  finally{
    try{const trace='traces/sample-'+index+'.zip';await context.tracing.stop({path:path.join(dir,trace)});sample.trace=trace}catch(e){sample.status='incomplete';sample.error=sample.error??clean(String(e))}
    await context.close()
  }
  return sample
}
