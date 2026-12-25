import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version
const external=['typescript','@vue/compiler-sfc','fast-glob','yaml','zod','commander','playwright','axe-core']
for(const p of ['cli','create-weavefe']){
 const dir=path.join(root,'packages',p,'dist');fs.rmSync(dir,{recursive:true,force:true})
 await build({entryPoints:[path.join(root,'packages',p,'src/index.ts')],outfile:path.join(dir,'index.js'),bundle:true,platform:'node',format:'esm',target:'node22',external,banner:{js:'#!/usr/bin/env node'},sourcemap:false})
 fs.chmodSync(path.join(dir,'index.js'),0o755)
}
const release=path.join(root,'release');fs.mkdirSync(release,{recursive:true})
function pack(p){const result=spawnSync('npm',['pack','--ignore-scripts','--pack-destination',release,'--json'],{cwd:path.join(root,'packages',p),encoding:'utf8',shell:process.platform==='win32'});if(result.status!==0)throw Error(result.stderr);const parsed=JSON.parse(result.stdout);const file=path.join(release,parsed[0].filename);console.log('已打包：',path.basename(file));return file}
for(const p of ['agent-core','agent-vue']){
 const dir=path.join(root,'packages',p,'dist')
 fs.rmSync(dir,{recursive:true,force:true})
 const tsc=spawnSync(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'-p',path.join(root,'packages',p,'tsconfig.build.json')],{cwd:root,encoding:'utf8'})
 if(tsc.status!==0)throw Error(tsc.stdout+'\n'+tsc.stderr)
}
const sdk=['agent-core','agent-vue','agent-ui'].map(p=>pack(p))
const cli=pack('cli')
const template=path.join(root,'packages/create-weavefe/dist/template');fs.cpSync(path.join(root,'packages/templates/vue-admin'),template,{recursive:true})
// npm pack 会忽略 .gitignore；传输中使用普通文件名，生成时还原。
fs.renameSync(path.join(template,'.gitignore'),path.join(template,'_gitignore'))
const local=path.join(template,'.weavefe-tooling');fs.mkdirSync(local,{recursive:true});fs.copyFileSync(cli,path.join(local,'weavefe-cli-'+version+'.tgz'))
for(const file of sdk)fs.copyFileSync(file,path.join(local,path.basename(file)))
pack('create-weavefe')
const {auditRelease}=await import('./release-check.mjs')
const manifest=auditRelease({write:true})
console.log('发布制品校验通过：'+manifest.packages.length+' 个包，'+manifest.version)
