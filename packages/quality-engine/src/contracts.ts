import { z } from 'zod'
const limit = z.number().finite().nonnegative()
export const scenarioSchema = z.object({
  route:z.string().regex(/^\/(?!\/)[^?#]*$/).default('/'),
  samples:z.number().int().min(3).max(7).default(3),
  settleMs:z.number().int().min(400).max(5000).default(800),
  viewport:z.object({width:z.number().int().min(320).max(2560),height:z.number().int().min(320).max(1600)}).strict().default({width:1440,height:900}),
  interactions:z.array(z.object({selector:z.string().min(1),action:z.enum(['click','fill']),value:z.string().optional()}).strict().refine(x=>x.action!=='fill'||x.value!==undefined)).max(10).default([]),
  budgets:z.object({initialJsGzipKb:limit.optional(),totalJsGzipKb:limit.optional(),maxRuntimeErrors:limit.int().optional(),maxNetworkErrors:limit.int().optional(),maxA11yViolations:limit.int().optional(),lcpMs:limit.optional(),cls:limit.optional(),maxLongTaskMs:limit.optional()}).strict().refine(v=>Object.keys(v).length>0,'必须配置至少一个预算'),
  regression:z.object({maxBundleGrowthPercent:limit.optional(),maxLcpGrowthPercent:limit.optional()}).strict().default({}),
}).strict()
export const configSchema=z.object({schemaVersion:z.literal(1),workspaces:z.record(z.string().min(1),scenarioSchema)}).strict()
export type Scenario=z.infer<typeof scenarioSchema>
export type Status='passed'|'failed'|'incomplete'
export type FileMetric={path:string;bytes:number;gzipBytes:number;sha256:string}
export type Bundle={files:FileMetric[];digest:string;entryFiles:string[]|null;initialJsGzipBytes:number|null;totalJsGzipBytes:number;manifestError:string|null}
export type Sample={index:number;status:'measured'|'incomplete';error:string|null;browser:string|null;fcpMs:number|null;lcpMs:number|null;cls:number|null;longTasks:number[]|null;navigationMs:number|null;resources:{path:string;type:string;transferBytes:number;decodedBytes:number;durationMs:number}[];runtimeErrors:string[];networkErrors:string[];a11y:{id:string;impact:string|null;targets:string[][];help:string}[]|null;cdp:Record<string,number>;trace:string|null;performanceTrace:string|null;interactionsCompleted:number}
export type Check={id:string;status:Status;actual:number|null;limit:number;unit:string;detail:string}
export type Issue={id:string;severity:'error'|'warning'|'info';observation:string;attribution:'artifact'|'browser-evidence'|'unresolved';hypotheses:string[];recommendation:string;evidence:string[]}
export type Report={schemaVersion:1;runId:string;app:string;gitHead:string|null;gitDirty:boolean|null;startedAt:string;finishedAt:string;scenario:Scenario;environment:{node:string;platform:string;arch:string;browser:string|null;browserExecutableHash:string|null};bundle:Bundle|null;samples:Sample[];checks:Check[];issues:Issue[];status:Status;baseline:{runId:string;reportSha256:string}|null;errors:string[];evidence:Record<string,string>}
