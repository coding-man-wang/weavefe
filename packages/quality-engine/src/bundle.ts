import fs from 'node:fs'
import path from 'node:path'
import {gzipSync} from 'node:zlib'
import {safePath,sha256,slash} from '../../contracts/src/index.js'
import type {Bundle,FileMetric} from './contracts.js'

export function inspectBundle(dist:string):Bundle {
  if(!fs.statSync(dist).isDirectory()||!fs.existsSync(safePath(dist,'index.html')))throw Error('缺少构建产物 index.html，先执行 build')
  const files:FileMetric[]=[]
  const walk=(dir:string)=>{
    for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      const abs=path.join(dir,entry.name),rel=slash(path.relative(dist,abs))
      if(entry.isSymbolicLink())throw Error('制品不允许符号链接：'+rel)
      if(entry.isDirectory())walk(abs)
      else if(entry.isFile()){const data=fs.readFileSync(abs);files.push({path:rel,bytes:data.length,gzipBytes:gzipSync(data,{level:9}).length,sha256:sha256(data)})}
      else throw Error('不支持的制品类型：'+rel)
    }
  }
  walk(dist);files.sort((a,b)=>a.path.localeCompare(b.path))
  const js=files.filter(f=>/\.(?:m?js)$/i.test(f.path))
  let entryFiles:string[]|null=null,manifestError:string|null=null
  try{
    const manifest=JSON.parse(fs.readFileSync(safePath(dist,'.vite/manifest.json'),'utf8')) as Record<string,{file:string;isEntry?:boolean;imports?:string[]}>
    const entries=Object.keys(manifest).filter(k=>manifest[k]?.isEntry)
    const entry=entries.includes('index.html')?'index.html':entries.length===1?entries[0]:undefined
    if(!entry)throw Error('无法唯一确定入口')
    const keys=new Set<string>(),assets=new Set<string>()
    const visit=(key:string)=>{
      if(keys.has(key))return;keys.add(key)
      const item=manifest[key]
      if(!item||typeof item.file!=='string'||!files.some(f=>f.path===item.file))throw Error('manifest 引用不存在：'+key)
      safePath(dist,item.file);assets.add(item.file)
      if(item.imports!==undefined&&!Array.isArray(item.imports))throw Error('manifest imports 格式不合法')
      for(const dep of item.imports??[])visit(dep)
    }
    visit(entry)
    entryFiles=[...assets].sort()
  }catch(e){manifestError=e instanceof Error?e.message:String(e)}
  return {files,digest:sha256(JSON.stringify(files)),entryFiles,initialJsGzipBytes:entryFiles?js.filter(f=>entryFiles!.includes(f.path)).reduce((sum,f)=>sum+f.gzipBytes,0):null,totalJsGzipBytes:js.reduce((sum,f)=>sum+f.gzipBytes,0),manifestError}
}
