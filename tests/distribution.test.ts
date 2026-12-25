import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {VERSION} from '../packages/contracts/src/index.js'
import {planTemplate,executePlan,describePlan} from '../packages/templates/src/index.js'
import {planAdoption} from '../packages/templates/src/adopt.js'
import {buildIndex} from '../packages/project-indexer/src/index.js'
import {evaluatePolicy} from '../packages/policy-engine/src/index.js'
import {loadConfig} from '../packages/contracts/src/index.js'
const template=fileURLToPath(new URL('../packages/create-weavefe/dist/template',import.meta.url))
function tmp(t:TestContext){const p=fs.mkdtempSync(path.join(os.tmpdir(),'weavefe-v083-'));t.after(()=>fs.rmSync(p,{recursive:true,force:true}));return p}
function put(root:string,rel:string,text:string){const p=path.join(root,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,text)}
function existing(t:TestContext){
  const root=tmp(t)
  put(root,'package.json','{"name":"existing-app","private":true}')
  put(root,'pnpm-workspace.yaml','packages:\n  - apps/*\n')
  put(root,'apps/sales/package.json','{"name":"sales","dependencies":{"vue":"^3.5.24"}}')
  put(root,'apps/sales/src/features/orders/index.ts','export const orders = []\n')
  put(root,'AGENTS.md','existing guidance\n')
  return root
}
test('registry 模式只切换四个依赖，保留精确版本与全部其他生成文件',t=>{
  const root=tmp(t),bundled=planTemplate(template,root,'bundled'),registry=planTemplate(template,root,'registry','registry')
  assert.equal(registry.tooling,'registry');assert(!fs.existsSync(registry.target))
  assert.equal(bundled.entries.length-registry.entries.length,4)
  assert(!registry.entries.some(e=>e.path.startsWith('.weavefe-tooling/')))
  executePlan(registry)
  const json=(rel:string)=>JSON.parse(fs.readFileSync(path.join(registry.target,rel),'utf8'))
  assert.equal(json('package.json').devDependencies['@weavefe/cli'],VERSION)
  for(const name of ['agent-core','agent-vue','agent-ui'])assert.equal(json('apps/agent-console/package.json').dependencies['@weavefe/'+name],VERSION)
  assert.throws(()=>planTemplate(template,root,'invalid','invalid' as 'registry'))
})
test('存量接入只新增三项架构配置，识别原有业务模块，不覆盖',t=>{
  const root=existing(t),before=fs.readFileSync(path.join(root,'package.json'))
  const plan=planAdoption(root);assert.equal(plan.entries.length,3);assert(!fs.existsSync(plan.target))
  executePlan(plan)
  assert(fs.readFileSync(path.join(root,'package.json')).equals(before))
  assert.equal(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),'existing guidance\n')
  const index=buildIndex(root);assert.equal(index.modules[0]?.name,'orders')
  assert.equal(evaluatePolicy(index,loadConfig(root).policy).status,'passed')
  assert(describePlan(planAdoption(root)).conflict)
  assert.throws(()=>executePlan(planAdoption(root)))
  put(root,'apps/sales/src/shared/bad.ts',"import '../features/orders/index.js'\n")
  assert.equal(evaluatePolicy(buildIndex(root),loadConfig(root).policy).status,'failed')
})
test('存量布局不支持或已有目录时不写入、不绕过',t=>{
  const root=existing(t)
  put(root,'pnpm-workspace.yaml','packages:\n  - apps/*\n  - other/*\n')
  assert.throws(()=>planAdoption(root));assert(!fs.existsSync(path.join(root,'engineering')))
  put(root,'pnpm-workspace.yaml','packages:\n  - apps/*\n')
  put(root,'engineering/custom.json','{}')
  const plan=planAdoption(root);assert(describePlan(plan).conflict)
  assert.throws(()=>executePlan(plan));assert.deepEqual(fs.readdirSync(plan.target),['custom.json'])
})
