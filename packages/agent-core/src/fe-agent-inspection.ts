import { z } from 'zod'

const sessionId=z.string().regex(/^[a-f0-9]{32}$/)
const proposalId=z.string().regex(/^[a-f0-9]{64}$/)
const revision=z.string().regex(/^[a-f0-9]{40,64}$/)
const classification=z.object({category:z.string().min(1).max(200),action:z.string().optional(),code:z.string().optional()}).passthrough()
const apply=z.object({proposal_id:proposalId,task_id:z.string(),workspace_id:proposalId,revision}).passthrough()
const commit=z.object({proposal_id:proposalId,task_id:z.string(),parent:revision,commit_sha:revision}).passthrough()
const summary=z.object({
  schema_version:z.literal(1),session_id:sessionId,full_run_id:sessionId.nullable(),case_id:z.string(),
  revision,verdict:classification,native_status:z.string().nullable(),evaluation_status:z.string().nullable(),
  approval_count:z.number().int().nonnegative(),apply_started_count:z.number().int().nonnegative(),
  checkpoints:z.number().int().nonnegative(),automatic_workflow_resume:z.literal(false),production_active_enabled:z.literal(false),
}).passthrough()
export const harnessInspectionSchema=z.object({
  session_id:sessionId,full_run_id:sessionId.nullable(),event_count:z.number().int().positive(),
  checkpoint_matches_native_record:z.boolean(),native_status:z.string().nullable(),classification:classification.nullable(),
  summary:summary.nullable(),last_event:z.string().min(1),apply_started:z.array(apply),commit_observed:z.array(commit),
  automatic_workflow_resume:z.literal(false),
}).passthrough().superRefine((v,ctx)=>{
  if(v.summary&&(v.summary.session_id!==v.session_id||v.summary.full_run_id!==v.full_run_id))
    ctx.addIssue({code:'custom',message:'摘要与会话身份不一致'})
  if(v.checkpoint_matches_native_record&&!v.full_run_id)
    ctx.addIssue({code:'custom',message:'缺少原生运行 ID，不能声明检查点匹配'})
})
export type HarnessInspection=z.infer<typeof harnessInspectionSchema>

// 仅展示 inspect 输出的已声明事实；不重放伪造的事件，也不执行 recover/approve。
export function parseHarnessInspection(input:unknown):HarnessInspection {
  return harnessInspectionSchema.parse(input)
}
