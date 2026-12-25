import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {auditRelease,root} from '../scripts/release-check.mjs'
test('完整发布包与清单一致；篡改或缺包拒绝',()=>{
  const m=auditRelease(), tmp=fs.mkdtempSync(path.join(os.tmpdir(),'weavefe-release-test-'))
  try{
    const files=['release-manifest.json',...m.packages.map(x=>x.file)]
    for(const f of files)fs.copyFileSync(path.join(root,'release',f),path.join(tmp,f))
    assert.equal(auditRelease({directory:tmp}).packages.length,5)
    const target=path.join(tmp,m.packages[0].file)
    const original=fs.readFileSync(target)
    fs.appendFileSync(target,Buffer.from('tampered'))
    assert.throws(()=>auditRelease({directory:tmp}))
    fs.writeFileSync(target,original)
    fs.unlinkSync(target)
    assert.throws(()=>auditRelease({directory:tmp}))
  }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

import {spawnSync} from 'node:child_process'
test('前置检查在昂贵 CI 前拒绝残留冲突与错误脚本',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'weavefe-preflight-'))
  try{
    fs.mkdirSync(path.join(tmp,'scripts'))
    fs.copyFileSync(path.join(root,'scripts/preflight.mjs'),path.join(tmp,'scripts/preflight.mjs'))
    const git=(...args)=>{const r=spawnSync('git',args,{cwd:tmp,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r}
    git('init','-q')
    const bad=path.join(tmp,'scripts/bad.mjs'), conflict=path.join(tmp,'config.json')
    fs.writeFileSync(bad,'const =\n')
    fs.writeFileSync(conflict,'<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> branch\n')
    git('add','.')
    const run=()=>spawnSync(process.execPath,[path.join(tmp,'scripts/preflight.mjs')],{cwd:tmp,encoding:'utf8'})
    const failed=run();assert.equal(failed.status,1);assert.match(failed.stderr,/脚本语法错误/);assert.match(failed.stderr,/残留 Git 冲突标记/)
    fs.writeFileSync(bad,'const good = 1\n');fs.writeFileSync(conflict,'{}\n')
    assert.equal(run().status,0)
  }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})
