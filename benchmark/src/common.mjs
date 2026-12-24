import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {spawnSync} from 'node:child_process'

export const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
export const now=()=>new Date().toISOString()
export const readJSON=p=>JSON.parse(fs.readFileSync(p,'utf8'))
export function writeJSON(p,v){fs.mkdirSync(path.dirname(p),{recursive:true});const tmp=p+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(v,null,2)+'\n',{flag:'wx'});fs.renameSync(tmp,p)}
export function fail(m){throw Error(m)}
export function assert(b,m){if(!b)fail(m)}
export function safeRelative(s){
  assert(typeof s==='string'&&s&& !s.includes('\\')&& !s.includes(':')&& !s.includes('\0')&& !s.startsWith('/')&&s.split('/').every(t=>t!==''&&t!=='.'&&t!=='..'&&t.toLowerCase()!=='.git'),'非法文件路径 '+s)
  return s
}
export function resolvedInside(root,p){return path.join(root,...safeRelative(p).split('/'))}
export function assertPlainFile(root,rel){
  const parts=safeRelative(rel).split('/');let curr=root
  for(let i=0;i<parts.length;i++){curr=path.join(curr,parts[i]);const st=fs.lstatSync(curr);assert(!st.isSymbolicLink()&&(i===parts.length-1?st.isFile():st.isDirectory()),'不支持符号链接或特殊文件 '+rel)}
  return curr
}
export function command(cwd,bin,args,opts={}){
  const win=process.platform==='win32'&&bin==='pnpm'
  // pnpm 的 Windows cmd shim 需要 shell。所有 pnpm 参数由测评器固定，不携带用户输入。
  const r=spawnSync(win?'pnpm.cmd':bin,args,{cwd,encoding:opts.binary?null:'utf8',maxBuffer:256*1024*1024,timeout:opts.timeout??120000,windowsHide:true,shell:win,env:{...process.env,...opts.env}})
  if(opts.check!==false&& (r.status!==0||r.error)) fail(bin+' '+args.join(' ')+' 失败: '+(r.error?.message||String(r.stderr).slice(-3000)))
  return r
}
export function git(cwd,args,opts){return command(cwd,'git',args,opts).stdout}
export function nul(b){return String(b).split('\0').filter(Boolean)}
export function initializeGit(dir){
  git(dir,['init','-q']);git(dir,['config','user.name','WeaveFE Benchmark']);git(dir,['config','user.email','benchmark@weavefe.local'])
  git(dir,['config','core.autocrlf','false']);git(dir,['add','--all','--force']);git(dir,['commit','-qm','benchmark: 固定实验源码快照'])
  return git(dir,['rev-parse','HEAD']).trim()
}
export function writeFile(root,rel,bytes){const file=resolvedInside(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes)}
export function fromGit(root,revision){
  const rows=nul(git(root,['ls-tree','-rz',revision]));const m=new Map()
  for(const row of rows){const idx=row.indexOf('\t');const [mode,type,oid]=row.slice(0,idx).split(' ');const name=safeRelative(row.slice(idx+1));assert(type==='blob'&&['100644','100755'].includes(mode),'不支持子模块/链接 '+name);assert(!m.has(name),'重复路径 '+name);m.set(name,git(root,['cat-file','blob',oid],{binary:true}))}
  return m
}
export function manifest(m){return Object.fromEntries([...m].sort(([a],[b])=>a.localeCompare(b)).map(([name,b])=>[name,digest(b)]))}
export function treeHash(m){return digest(JSON.stringify(manifest(m)))}
export function materialize(dir,m){fs.mkdirSync(dir,{recursive:true});for(const [p,b] of m)writeFile(dir,p,b)}
export function fromWorktree(root){
  const files=new Set(nul(git(root,['ls-files','-z','--cached','--others','--exclude-standard'])))
  const m=new Map();let size=0
  for(const rel of files){safeRelative(rel);const filename=resolvedInside(root,rel);if(!fs.existsSync(filename)){assert(!fs.lstatSync(filename,{throwIfNoEntry:false}),'拒绝悬空链接 '+rel);continue}
    const p=assertPlainFile(root,rel),st=fs.statSync(p);size+=st.size;assert(size<=32*1024*1024,'提交快照超过 32MiB');assert(st.size<=8*1024*1024,'文件过大 '+rel);m.set(rel,fs.readFileSync(p))}
  return m
}
export function fromSnapshot(dir,expected){
  const m=new Map()
  for(const [p,h] of Object.entries(expected)){const data=fs.readFileSync(assertPlainFile(dir,p));assert(digest(data)===h,'快照内容已变更 '+p);m.set(p,data)}
  // 精确集合校验，目录不含 symlink。
  function walk(d,prefix=''){for(const e of fs.readdirSync(d,{withFileTypes:true})){const rel=prefix+e.name;if(e.isDirectory())walk(path.join(d,e.name),rel+'/');else assert(e.isFile()&&m.has(rel),'快照出现额外文件 '+rel)}}
  walk(dir);return m
}
export function diff(a,b){return [...new Set([...a.keys(),...b.keys()])].sort().filter(k=>!a.has(k)||!b.has(k)||!a.get(k).equals(b.get(k))).map(k=>({path:k,kind:!a.has(k)?'added':!b.has(k)?'deleted':'modified',before:a.has(k)?digest(a.get(k)):null,after:b.has(k)?digest(b.get(k)):null}))}
export function isAllowed(p){
  return p.startsWith('apps/admin/src/')&&/\.(vue|ts|tsx|js|jsx|css|scss|json|md)$/.test(p)&&!(/(^|\/)(tests?|__tests__|__mocks__|\.weavefe|node_modules)(\/|$)|\.(test|spec|config)\.|benchmark-oracle/i.test(p))
}
export function within(a,b){const rel=path.relative(a,b);return rel===''||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel))}
