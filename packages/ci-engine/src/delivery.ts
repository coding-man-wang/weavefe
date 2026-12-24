import fs from 'node:fs'
import path from 'node:path'
import { safePath } from '../../contracts/src/index.js'
import { digest } from './planner.js'
import { runPath, read, write, verifyArtifact, verifyEvidence, type ArtifactManifest } from './runner.js'

type Environment='test'|'staging'
type Pointer={schemaVersion:1;runId:string;manifestDigest:string;headSha:string;previous:Omit<Pointer,'previous'>|null;updatedAt:string}
function envDir(root:string,environment:string){
  if(environment!=='test'&&environment!=='staging')throw new Error('只允许本地 test / staging，禁止生产部署')
  return safePath(root,'.weavefe/ci/environments/'+environment)
}
function pointer(dir:string):Pointer|null{
  return fs.existsSync(safePath(dir,'current.json'))?read<Pointer>(dir,'current.json'):null
}
function stored(dir:string,p:Pick<Pointer,'runId'|'headSha'|'manifestDigest'>){
  if(!/^[a-f0-9-]{36}$/.test(p.runId))throw new Error('无效制品身份')
  const release=safePath(dir,'releases/'+p.runId)
  const manifest=read<ArtifactManifest>(release,'artifact-manifest.json')
  if(!manifest.complete||manifest.runId!==p.runId||manifest.headSha!==p.headSha||digest(manifest)!==p.manifestDigest)throw new Error('环境制品身份不一致')
  verifyArtifact(release,manifest);return release
}
export function promote(root:string,runId:string,environment:Environment){
  const gate=verifyEvidence(root,runId)
  if(gate.status!=='passed')throw new Error('发布门禁未通过：'+gate.reasons.join('；'))
  const source=runPath(root,runId),manifest=read<ArtifactManifest>(source,'artifact-manifest.json')
  if(!manifest.complete)throw new Error('只允许提升全量、完整且通过门禁的制品；增量制品不可作为完整发布')
  const identity={schemaVersion:1 as const,runId,headSha:manifest.headSha,manifestDigest:digest(manifest),updatedAt:new Date().toISOString()}
  if(environment==='staging'){
    const testDir=envDir(root,'test'),current=pointer(testDir)
    if(!current||current.runId!==runId||current.manifestDigest!==identity.manifestDigest)throw new Error('必须先将同一制品提升至 test')
    stored(testDir,current)
  }
  const dir=envDir(root,environment);fs.mkdirSync(dir,{recursive:true})
  const current=pointer(dir)
  if(current)stored(dir,current)
  const dest=safePath(dir,'releases/'+runId)
  if(!fs.existsSync(dest)){
    fs.mkdirSync(dest,{recursive:true})
    try{
      fs.cpSync(safePath(source,'artifacts'),safePath(dest,'artifacts'),{recursive:true,errorOnExist:true,force:false})
      write(dest,'artifact-manifest.json',manifest)
      stored(dir,identity)
    }catch(e){fs.rmSync(dest,{recursive:true,force:true});throw e}
  }else stored(dir,identity)
  if(current?.runId===runId&&current.manifestDigest===identity.manifestDigest)return current
  const next:Pointer={...identity,previous:current?{schemaVersion:1,runId:current.runId,headSha:current.headSha,manifestDigest:current.manifestDigest,updatedAt:current.updatedAt}:null}
  write(dir,'current.json',next);return next
}
export function rollback(root:string,environment:Environment){
  const dir=envDir(root,environment),current=pointer(dir)
  if(!current?.previous)throw new Error('无可回滚的上一制品')
  stored(dir,current.previous)
  const next:Pointer={...current.previous,updatedAt:new Date().toISOString(),previous:{schemaVersion:1,runId:current.runId,headSha:current.headSha,manifestDigest:current.manifestDigest,updatedAt:current.updatedAt}}
  write(dir,'current.json',next)
  return next
}
