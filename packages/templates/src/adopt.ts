import fs from 'node:fs'
import path from 'node:path'
import { parse } from 'yaml'
import { architectureSchema, policySchema, projectSchema, ruleIds, safePath } from '../../contracts/src/index.js'
import type { GenerationPlan } from './index.js'

/**
 * 存量接入的最小安全边界：只创建三个配置文件，不重写现有源码、
 * package.json、AGENTS、.gitignore、CI 或已有 engineering。
 * 布局无法完全识别时拒绝，而非静默只覆盖部分工作区。
 */
export function planAdoption(root: string): GenerationPlan {
  const parent = fs.realpathSync(root)
  const read = (rel: string) => fs.readFileSync(safePath(parent, rel), 'utf8')
  const pkg = JSON.parse(read('package.json'))
  if (typeof pkg.name !== 'string' || !pkg.name.trim()) throw Error('项目根 package.json 需声明 name')
  const ws = parse(read('pnpm-workspace.yaml'))
  const patterns: unknown = ws?.packages
  if (!Array.isArray(patterns) || patterns.length !== new Set(patterns).size ||
      !patterns.includes('apps/*') || patterns.some(x => x !== 'apps/*' && x !== 'packages/*'))
    throw Error('仅支持 apps/* 与可选 packages/* 的 pnpm 工作区布局；复杂布局请手动评审配置')
  const names = new Set<string>()
  let appCount = 0
  for (const group of ['apps','packages'] as const) {
    if (!patterns.includes(group+'/*')) continue
    const dir = safePath(parent, group)
    if (!fs.existsSync(dir)) {
      if (group === 'apps') throw Error('缺少 apps 目录')
      continue
    }
    for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      if (entry.isSymbolicLink()) throw Error('不支持符号链接工作区：'+group+'/'+entry.name)
      if (!entry.isDirectory()) continue
      const rel = group+'/'+entry.name
      if (!/^[a-zA-Z0-9_-]+$/.test(entry.name)) throw Error('不支持的工作区目录：'+rel)
      const manifest = JSON.parse(read(rel+'/package.json'))
      if (typeof manifest.name !== 'string' || !manifest.name.trim() || names.has(manifest.name)) throw Error('工作区包名缺失或重复：'+rel)
      names.add(manifest.name)
      if (!fs.statSync(safePath(parent,rel+'/src')).isDirectory()) throw Error('工作区必须存在 src：'+rel)
      if (group === 'apps') {
        const vue = manifest.dependencies?.vue ?? manifest.devDependencies?.vue
        if (typeof vue !== 'string' || !/^(?:\^|~)?3(?:\.\d+){1,2}$/.test(vue)) throw Error('应用必须明确依赖 Vue 3：'+rel)
        appCount++
      }
    }
  }
  if (!appCount) throw Error('没有可接入的 Vue 3 应用')
  const project = projectSchema.parse({schemaVersion:1,name:pkg.name,sourceDir:'src',featureDir:'features',publicEntry:'index.ts'})
  const architecture = architectureSchema.parse({schemaVersion:1,appPatterns:['apps/*'],packagePatterns:patterns.includes('packages/*')?['packages/*']:[],aliasPrefix:'@/'})
  const policy = policySchema.parse({schemaVersion:1,rules:Object.fromEntries(ruleIds.map(id=>[id,'error']))})
  return {
    operation:'adopt_project',
    target:safePath(parent,'engineering'),
    entries:Object.entries({'project.json':project,'architecture.json':architecture,'policy.json':policy})
      .map(([file,value])=>({path:file,content:Buffer.from(JSON.stringify(value,null,2)+'\n')})),
  }
}
