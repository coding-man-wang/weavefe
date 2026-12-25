import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
// 前置检查只读 Git 已跟踪的代码/配置，避免耗时构建完成后才发现残留冲突或 Node 脚本语法错误。
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const files=execFileSync('git',['ls-files','-z'],{cwd:root,maxBuffer:16*1024*1024}).toString('utf8').split('\0').filter(Boolean)
const errors=[]
for(const file of files){
  if(!/\.(?:[cm]?js|[cm]?ts|jsx|tsx|vue|json|ya?ml|sh|ps1|mdc)$/.test(file))continue
  const absolute=path.resolve(root,file)
  if(!absolute.startsWith(root+path.sep)||!fs.existsSync(absolute)||!fs.lstatSync(absolute).isFile()){errors.push('无法检查：'+file);continue}
  const lines=fs.readFileSync(absolute,'utf8').split(/\r?\n/)
  lines.forEach((line,i)=>{if(/^(?:<<<<<<< |\|\|\|\|\|\|\| |=======$|>>>>>>> )/.test(line))errors.push(file+':'+(i+1)+' 残留 Git 冲突标记')})
  if(file.startsWith('scripts/')&&/\.[cm]?js$/.test(file)){
    try{execFileSync(process.execPath,['--check',absolute],{cwd:root,stdio:'pipe'})}
    catch(e){errors.push(file+' 脚本语法错误：'+String(e.stderr??e.message))}
  }
}
if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
else console.log('前置检查通过：无残留冲突标记，已跟踪 Node 工程脚本语法正确')
