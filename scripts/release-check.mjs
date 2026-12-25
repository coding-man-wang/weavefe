import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
export const packageDirs=['agent-core','agent-vue','agent-ui','cli','create-weavefe']
const hash=(algo,b,encoding='hex')=>createHash(algo).update(b).digest(encoding)
const readJson=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const assert=(condition,message)=>{if(!condition)throw Error(message)}
const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort())
function tar(file,args){
  // tar 只列出/读取到 stdout，不展开到文件系统；适用于 GNU tar 与 Windows bsdtar。
  const r=spawnSync('tar',[...args,file],{maxBuffer:64*1024*1024,timeout:30000})
  if(r.status!==0)throw Error('无法读取 npm tarball：'+path.basename(file)+' '+String(r.stderr||r.error||''))
  return r.stdout
}
function tarRead(file,entry){
  const r=spawnSync('tar',['-xOf',file,'package/'+entry],{maxBuffer:64*1024*1024,timeout:30000})
  if(r.status!==0)throw Error('缺少包内文件：'+entry)
  return r.stdout
}
function walk(dir,prefix=''){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(d=>{
    assert(!d.isSymbolicLink(),'禁止发布符号链接：'+prefix+d.name)
    const rel=prefix+d.name
    return d.isDirectory()?walk(path.join(dir,d.name),rel+'/'):[rel]
  })
}
function packageManifest(dir,version){
  const p=readJson(path.join(root,'packages',dir,'package.json'))
  assert(p.version===version&&!p.private,'公共包版本或者私有标记不正确：'+dir)
  assert(p.publishConfig?.access==='public'&&p.license==='MIT','公开包元数据缺失：'+dir)
  return p
}
function filename(name,version){return name.replace(/^@/,'').replace('/','-')+'-'+version+'.tgz'}
const allowed=(p)=> !p.split('/').some(x=>x==='..'||x==='.'||!x||['node_modules','.git','.env','.npmrc'].includes(x)||x.startsWith('.env.'))&&!p.includes('\\')&&!p.includes(':')
export function auditRelease({write=false,directory=path.join(root,'release')}={}){
  const version=readJson(path.join(root,'package.json')).version
  assert(/^\d+\.\d+\.\d+$/.test(version),'版本必须为确定的 x.y.z')
  const release=directory, manifests=packageDirs.map(d=>packageManifest(d,version))
  const artifacts=new Map(manifests.map(m=>[m.name,fs.readFileSync(path.join(release,filename(m.name,version)))]))
  const packages=[]
  for(const [i,dir] of packageDirs.entries()){
    const expected=manifests[i], file=path.join(release,filename(expected.name,version)), bytes=artifacts.get(expected.name)
    const raw=tar(file,['-tzf']).toString('utf8').trim().split(/\r?\n/)
    assert(raw.every(p=>p.startsWith('package/')&&allowed(p.slice(8)))&&new Set(raw).size===raw.length,'不安全或重复的包内路径：'+dir)
    const types=tar(file,['-tvf']).toString('utf8').trim().split(/\r?\n/)
    assert(types.length===raw.length&&types.every(line=>line.startsWith('-')),'禁止发布链接、目录或特殊条目：'+dir)
    const files=raw.map(x=>x.slice(8)).sort()
    let wanted=['package.json','README.md','LICENSE']
    if(dir==='cli')wanted.push('dist/index.js')
    else if(dir==='create-weavefe'){
      wanted.push('dist/index.js',...walk(path.join(root,'packages/templates/vue-admin')).map(p=>'dist/template/'+(p==='.gitignore'?'_gitignore':p)),...manifests.filter(m=>m.name!=='create-weavefe').map(m=>'dist/template/.weavefe-tooling/'+filename(m.name,version)))
    }else if(dir==='agent-ui')wanted.push(...walk(path.join(root,'packages/agent-ui/src')).map(p=>'src/'+p))
    else wanted.push(...walk(path.join(root,'packages',dir,'dist')).map(p=>'dist/'+p))
    assert(same(wanted,files),'包内文件与当前构建/公开白名单不一致：'+dir+'；缺少 '+wanted.filter(x=>!files.includes(x)).join(',')+'；多出 '+files.filter(x=>!wanted.includes(x)).join(','))
    const packed=JSON.parse(tarRead(file,'package.json').toString())
    assert(packed.name===expected.name&&packed.version===version&&!packed.private&&packed.license==='MIT'&&packed.publishConfig?.access==='public','包内 manifest 身份不符：'+dir)
    for(const d of ['dependencies','peerDependencies']) {
      assert(JSON.stringify(packed[d]??{})===JSON.stringify(expected[d]??{}),'包内运行依赖不一致：'+dir)
      assert(Object.values(packed[d]??{}).every(v=>typeof v==='string'&&!/^(?:workspace:|file:|link:|git\+|https?:)/.test(v)),'包内运行依赖不得指向本地或 Git：'+dir)
    }
    assert(!Object.keys(packed.scripts??{}).some(x=>['preinstall','install','postinstall','prepare','prepublish','prepublishOnly','prepack','postpack','publish','postpublish'].includes(x)),'公共包不得携带自动生命周期脚本：'+dir)
    for(const e of Object.values(packed.bin??{}))assert(typeof e==='string'&&files.includes(e.replace(/^\.\//,'')),'命令入口缺失：'+dir)
    if(dir==='cli'||dir==='create-weavefe')assert(tarRead(file,'dist/index.js').toString('utf8').startsWith('#!/usr/bin/env node'),'CLI 缺少 shebang：'+dir)
    if(dir==='agent-core'||dir==='agent-vue')for(const p of ['dist/index.js','dist/index.d.ts'])assert(files.includes(p),'SDK 入口缺失：'+dir)
    if(dir==='create-weavefe'){
      for(const m of manifests.filter(m=>m.name!=='create-weavefe')){
        const bundled=tarRead(file,'dist/template/.weavefe-tooling/'+filename(m.name,version))
        assert(bundled.equals(artifacts.get(m.name)),'脚手架内嵌包与发布包字节不一致：'+m.name)
      }
      for(const source of walk(path.join(root,'packages/templates/vue-admin'))){
        const packedPath='dist/template/'+(source==='.gitignore'?'_gitignore':source)
        assert(tarRead(file,packedPath).equals(fs.readFileSync(path.join(root,'packages/templates/vue-admin',source))),'模板源码与包内不一致：'+source)
      }
      const template=JSON.parse(tarRead(file,'dist/template/_template.json').toString())
      assert(template.version===version,'模板版本不一致')
    }
    packages.push({name:packed.name,version,file:path.basename(file),size:bytes.length,sha256:hash('sha256',bytes),integrity:'sha512-'+hash('sha512',bytes,'base64'),fileCount:files.length,files})
  }
  const manifest={schemaVersion:1,version,packages}
  const output=path.join(release,'release-manifest.json')
  if(write)fs.writeFileSync(output,JSON.stringify(manifest,null,2)+'\n')
  else assert(JSON.stringify(readJson(output))===JSON.stringify(manifest),'制品清单与当前 tarball 不一致；禁止发布，重新构建并验证')
  return manifest
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const m=auditRelease()
    console.log(JSON.stringify({status:'passed',version:m.version,packages:m.packages.map(({name,file,size,sha256,integrity,fileCount})=>({name,file,size,sha256,integrity,fileCount}))},null,2))
  }catch(e){console.error(e.message);process.exitCode=1}
}
