import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const external = ['typescript', '@vue/compiler-sfc', 'fast-glob', 'yaml', 'zod', 'commander']
for (const p of ['cli', 'create-weavefe']) {
  const dir = path.join(root, 'packages', p, 'dist')
  fs.rmSync(dir, { recursive: true, force: true })

  await build({
    entryPoints: [path.join(root, 'packages', p, 'src/index.ts')],
    outfile: path.join(dir, 'index.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external,
    banner: { js: '#!/usr/bin/env node' },
    sourcemap: true,
  })

  fs.chmodSync(path.join(dir, 'index.js'), 0o755)
}
const release = path.join(root, 'release')
fs.mkdirSync(release, { recursive: true })

function pack(p) {
  const result = spawnSync(
    'npm',
    ['pack', '--ignore-scripts', '--pack-destination', release, '--json'],
    {
      cwd: path.join(root, 'packages', p),
      encoding: 'utf8',
      shell: process.platform === 'win32',
    },
  )

  if (result.status !== 0) throw Error(result.stderr)
  const parsed = JSON.parse(result.stdout)
  const file = path.join(release, parsed[0].filename)
  console.log('已打包：', path.basename(file))
  return file
}

const cli = pack('cli')
const template = path.join(root, 'packages/create-weavefe/dist/template')

fs.cpSync(path.join(root, 'packages/templates/vue-admin'), template, {
  recursive: true,
})

const local = path.join(template, '.weavefe-tooling')
fs.mkdirSync(local, { recursive: true })
fs.copyFileSync(cli, path.join(local, 'weavefe-cli-0.1.0.tgz'))
pack('create-weavefe')
