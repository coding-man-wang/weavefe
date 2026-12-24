import { z } from 'zod'

const text = z.string().trim().min(1).max(500)
const name = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/)
const id = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
export const propType = z.enum(['string', 'number', 'boolean', 'string[]'])
export const propSchema = z
  .object({
    name,
    type: propType,
    required: z.boolean(),
    description: text,
  })
  .strict()
export const eventSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-zA-Z0-9]*(?::[a-zA-Z][a-zA-Z0-9]*)?$/),
    payload: z.enum(['string', 'none']),
    description: text,
  })
  .strict()
export const previewValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])
export const componentSchema = z
  .object({
    id,
    exportName: z.string().regex(/^[A-Z][a-zA-Z0-9]*$/),
    source: z.string().regex(/^src\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.vue$/),
    category: z.enum(['基础', '复合']),
    description: text,
    tags: z.array(text).min(1).max(20),
    scenarios: z.array(text).min(1).max(20),
    props: z.array(propSchema).max(40),
    events: z.array(eventSchema).max(40),
    preview: z.record(name, previewValue),
  })
  .strict()
export const catalogSchema = z
  .object({
    schemaVersion: z.literal(1),
    components: z.array(componentSchema).min(1).max(200),
  })
  .strict()
export const registryConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    packages: z.array(z.string().min(1)).min(1).max(30),
  })
  .strict()
  .refine((v) => new Set(v.packages).size === v.packages.length, '共享组件包不得重复')

export type ComponentContract = z.infer<typeof componentSchema>
export type PropType = z.infer<typeof propType>
export type RegisteredComponent = ComponentContract & { packageName: string; manifest: string }
export type RegistryIssue = { code: string; message: string; file?: string; componentId?: string }
export type RegistryReport = {
  schemaVersion: 1
  status: 'passed' | 'failed' | 'incomplete'
  fingerprint: string
  projectFingerprint: string
  components: RegisteredComponent[]
  violations: RegistryIssue[]
  diagnostics: RegistryIssue[]
}
