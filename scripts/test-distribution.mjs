import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { auditRelease,root,packageDirs } from './release-check.mjs'
const manifest=auditRelease(), version=manifest.version
const release=path.join(root,'release'), tmp=fs.mkdtempSync(path.join(os.tmpdir(),'weavefe-distribution-'))
const steps=[], requests=[]
const json=(root,file)=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'))
const write=(root,file,value)=>{const p=path.join(root,file);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,typeof value==='string'?value:JSON.stringify(value,null,2)+'\n')}
const packages=new Map(manifest.packages.map((artifact,i)=>[artifact.name,{artifact,pkg:json(root,'packages/'+packageDirs[i]+'/package.json')}]))
// 只读、临时、仅监听 loopback 的测试 registry。不会转发请求，不会发布任何包。
// 真实 pnpm 下载完整 tarball；第三方依赖仍走正常 registry。
const server=http.createServer((req,res)=>{
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return}
  const p=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).slice(1)
  const tarball=manifest.packages.find(a=>p==='tarballs/'+a.file)
  if(tarball){
    requests.push({type:'tarball',name:tarball.name})
    const data=fs.readFileSync(path.join(release,tarball.file))
    res.writeHead(200,{'content-type':'application/octet-stream','content-length':data.length});res.end(req.method==='HEAD'?undefined:data);return
  }
  const found=packages.get(p)
  if(!found){res.writeHead(404,{'content-type':'application/json'}).end(JSON.stringify({error:'not found'}));return}
  requests.push({type:'metadata',name:found.artifact.name})
  const a=found.artifact, now=new Date().toISOString()
  const dist={tarball:base+'tarballs/'+a.file,integrity:a.integrity,shasum:createHash('sha1').update(fs.readFileSync(path.join(release,a.file))).digest('hex')}
  const pkg={...found.pkg,dist}
  res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({name:a.name,'dist-tags':{latest:version},versions:{[version]:pkg},time:{created:now,modified:now,[version]:now}}))
})
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
const base='http://127.0.0.1:'+server.address().port+'/'
const env={...process.env,NO_PROXY:'127.0.0.1,localhost',npm_config_noproxy:'127.0.0.1,localhost'}
// 在临时 fixture 中取消本地新包年龄限制；不更改生产配置、全局配置或源仓库。
// 隔离 store，防止从之前测试缓存中假装成功下载新包。
function registryConfig(dir){
  write(dir,'.npmrc','@weavefe:registry='+base+'\n')
}
function run(cwd,args,expected=0,{parse=false}={}){
  return new Promise((resolve,reject)=>{
    const actualArgs=args[0]==='install'?[...args,'--store-dir',path.join(tmp,'store')]:args
    const child=spawn('pnpm',actualArgs,{cwd,env,stdio:['ignore','pipe','pipe'],shell:process.platform==='win32'})
    let out='',err=''
    child.stdout.on('data',data=>{out+=data; if(!parse)process.stdout.write(data)})
    child.stderr.on('data',data=>{err+=data;process.stderr.write(data)})
    const timer=setTimeout(()=>{child.kill();reject(Error('命令超时：'+args.join(' ')))},300000)
    child.once('error',e=>{clearTimeout(timer);reject(e)})
    child.once('close',code=>{
      clearTimeout(timer);steps.push({command:args.join(' '),expected,actual:code})
      console.log('>',args.join(' '),'=>',code)
      if(code!==expected){reject(Error('退出码不符：'+args.join(' ')+'\n'+out+'\n'+err));return}
      try{resolve(parse?JSON.parse(out):out)}catch(e){reject(e)}
    })
  })
}
try{
  const runner=path.join(tmp,'creator');fs.mkdirSync(runner)
  // create 包以实际 tarball 安装（与默认 bundled E2E 一致）；不要求占用公共 npm 包名。
  write(runner,'package.json',{name:'independent-creator',private:true,packageManager:'pnpm@11.25.0',dependencies:{'create-weavefe':'file:'+path.join(release,'create-weavefe-'+version+'.tgz').replaceAll('\\','/')}})
  registryConfig(runner)
  await run(runner,['install','--no-frozen-lockfile'])
  const preview=await run(runner,['exec','create-weavefe','registry-demo','--tooling','registry','--dry-run','--json'],0,{parse:true})
  assert.equal(preview.tooling,'registry');assert(!fs.existsSync(path.join(runner,'registry-demo')))
  await run(runner,['exec','create-weavefe','registry-demo','--tooling','registry'])
  const generated=path.join(runner,'registry-demo');assert(!fs.existsSync(path.join(generated,'.weavefe-tooling')))
  registryConfig(generated)
  fs.appendFileSync(path.join(generated,'pnpm-workspace.yaml'),'\nminimumReleaseAge: 0\n')
  await run(generated,['install','--no-frozen-lockfile'])
  await run(generated,['install','--frozen-lockfile'])
  const doctor=await run(generated,['exec','weavefe','doctor','--json'],0,{parse:true})
  assert.equal(doctor.version,version)
  assert.equal(doctor.status,'passed')
  await run(generated,['verify'])
  for(const name of ['@weavefe/cli','@weavefe/agent-core','@weavefe/agent-vue','@weavefe/agent-ui']){
    assert(requests.some(r=>r.name===name&&r.type==='tarball'),'未实测下载：'+name)
  }
  // 此工程不是脚手架生成的：保留已有源码/项目命令，只加入工具的架构配置。
  const existing=path.join(tmp,'existing');fs.mkdirSync(existing)
  registryConfig(existing)
  write(existing,'package.json',{name:'existing-portal',private:true,packageManager:'pnpm@11.25.0',scripts:{'existing-script':'node -e "console.log(123)"'},devDependencies:{'@weavefe/cli':version}})
  write(existing,'pnpm-workspace.yaml','packages:\n  - apps/*\nminimumReleaseAge: 0\n')
  write(existing,'apps/sales/package.json',{name:'@existing-portal/sales',dependencies:{vue:'^3.5.24'}})
  write(existing,'apps/sales/src/features/orders/index.ts','export const orders = []\n')
  write(existing,'AGENTS.md','# 原有项目协作说明\n')
  await run(existing,['install','--no-frozen-lockfile'])
  const before=Object.fromEntries(['package.json','pnpm-workspace.yaml','apps/sales/package.json','apps/sales/src/features/orders/index.ts','AGENTS.md'].map(f=>[f,fs.readFileSync(path.join(existing,f))]))
  const planned=await run(existing,['exec','weavefe','init','--dry-run','--json'],0,{parse:true})
  assert.equal(planned.status,'preview');assert.equal(planned.operations.length,3);assert(!fs.existsSync(path.join(existing,'engineering')))
  const adopted=await run(existing,['exec','weavefe','init','--json'],0,{parse:true})
  assert.equal(adopted.status,'created')
  for(const [f,b] of Object.entries(before))assert(fs.readFileSync(path.join(existing,f)).equals(b),'改动了既有文件：'+f)
  const index=await run(existing,['exec','weavefe','context','build','--json'],0,{parse:true});assert(index.modules.some(m=>m.name==='orders'))
  await run(existing,['exec','weavefe','check','architecture','--json'],0,{parse:true})
  const conflict=await run(existing,['exec','weavefe','init','--json'],1,{parse:true});assert.equal(conflict.status,'conflict')
  write(existing,'apps/sales/src/shared/violation.ts',"import '../features/orders/index.js'\n")
  const fail=await run(existing,['exec','weavefe','check','architecture','--json'],1,{parse:true});assert(fail.violations.some(v=>v.ruleId==='ARCH-001'))
  // 确认新项目的 registry 依赖来自真实下载，不是工作区源码或共享本地 file: 链接。
  const result={schemaVersion:1,status:'passed',version,source:'local-test-registry',publicRegistryPublished:false,steps,downloads:[...new Set(requests.filter(r=>r.type==='tarball').map(r=>r.name))].sort(),existingFilesPreserved:Object.keys(before),existingArchitectureViolationBlocked:true,generatedRegistryVerify:true}
  write(release,'distribution-summary.json',result)
  console.log(JSON.stringify(result,null,2))
}catch(e){console.error(e);console.error('诊断工作区：'+tmp);process.exitCode=1}
finally{await new Promise(resolve=>server.close(resolve));if(process.exitCode!==1)fs.rmSync(tmp,{recursive:true,force:true})}
