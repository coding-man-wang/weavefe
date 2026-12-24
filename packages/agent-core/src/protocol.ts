import { z } from 'zod'

export const PROTOCOL_VERSION = 1
const text = z.string().max(100_000)
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const revision = z.string().regex(/^[a-f0-9]{40,64}$/)
const relativePath = z
  .string()
  .min(1)
  .max(500)
  .refine(
    (p) =>
      !p.startsWith('/') &&
      !p.includes('\\') &&
      !p.includes(':') &&
      !p.split('/').some((s) => !s || s === '..' || s === '.'),
    '仅允许仓库相对路径',
  )
export const phaseSchema = z.enum([
  'planning',
  'retrieval',
  'investigation',
  'surface',
  'proposal',
  'apply',
  'verify',
])
export const decisionSchema = z.enum(['approve', 'reject'])
export const proposalSchema = z
  .object({
    proposalId: id,
    proposalSha256: digest,
    revision,
    summary: text,
    files: z
      .array(z.object({ path: relativePath, diff: text }).strict())
      .min(1)
      .max(100),
  })
  .strict()
  .refine((p) => p.files.length === new Set(p.files.map((f) => f.path)).size, '提案路径重复')
export const approvalIdentitySchema = z
  .object({ approvalId: id, proposalId: id, proposalSha256: digest, revision })
  .strict()
const envelope = {
  version: z.literal(PROTOCOL_VERSION),
  runId: id,
  seq: z.number().int().positive().max(10000),
  timestamp: z.iso.datetime(),
}
const event = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({ ...envelope, type: z.literal(type), payload }).strict()

export const eventSchema = z.discriminatedUnion('type', [
  event(
    'run.started',
    z.object({ task: z.string().min(1).max(3000), source: z.enum(['demo', 'live']) }).strict(),
  ),
  event('phase.changed', z.object({ phase: phaseSchema, proposalId: id.optional() }).strict()),
  event('message.delta', z.object({ messageId: id, text }).strict()),
  event(
    'tool.started',
    z.object({ callId: id, name: z.string().min(1).max(150), summary: text }).strict(),
  ),
  event(
    'tool.finished',
    z.object({ callId: id, status: z.enum(['succeeded', 'failed']), summary: text }).strict(),
  ),
  event('proposal.ready', proposalSchema),
  event('approval.requested', approvalIdentitySchema),
  event('approval.resolved', approvalIdentitySchema.extend({ decision: decisionSchema }).strict()),
  event('run.completed', z.object({ summary: text }).strict()),
  event('run.failed', z.object({ code: id, message: text }).strict()),
  event('run.cancelled', z.object({ reason: text }).strict()),
])

export const startRequestSchema = z
  .object({
    task: z.string().trim().min(1).max(3000),
    requestId: id,
    metadata: z.record(z.string().max(50), z.string().max(100)).optional(),
  })
  .strict()
export const startResponseSchema = z.object({ runId: id }).strict()
export const decisionRequestSchema = approvalIdentitySchema
  .extend({ requestId: id, expectedSeq: z.number().int().positive(), decision: decisionSchema })
  .strict()
export const cancelRequestSchema = z.object({ requestId: id }).strict()
export const ackSchema = z.object({ accepted: z.literal(true) }).strict()
export const runIdSchema = id

export type AgentEvent = z.infer<typeof eventSchema>
export type Phase = z.infer<typeof phaseSchema>
export type Proposal = z.infer<typeof proposalSchema>
export type ApprovalIdentity = z.infer<typeof approvalIdentitySchema>
export type Decision = z.infer<typeof decisionSchema>
export type StartRequest = z.infer<typeof startRequestSchema>
export type DecisionRequest = z.infer<typeof decisionRequestSchema>
export type CancelRequest = z.infer<typeof cancelRequestSchema>

export class ProtocolError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_EVENT'
      | 'GAP'
      | 'CONFLICT'
      | 'WRONG_RUN'
      | 'TRANSITION'
      | 'LIMIT',
    message: string,
  ) {
    super(message)
    this.name = 'ProtocolError'
  }
}

export function parseEvent(raw: unknown): AgentEvent {
  const result = eventSchema.safeParse(raw)
  if (!result.success)
    throw new ProtocolError(
      'INVALID_EVENT',
      '不支持或无效的事件：' + result.error.issues[0]?.message,
    )
  return result.data
}
