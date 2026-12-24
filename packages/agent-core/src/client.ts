import {
  ProtocolError,
  startRequestSchema,
  runIdSchema,
  decisionSchema,
  type Decision,
  type StartRequest,
  type DecisionRequest,
} from './protocol.js'
import { initialRun, isTerminal, reduceEvent, type RunState } from './reducer.js'
import { HttpError, type AgentTransport } from './transport.js'

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'closed'
  | 'error'
export interface ClientSnapshot {
  run: RunState | null
  connection: ConnectionStatus
  command: 'start' | 'decision' | 'cancel' | null
  error: string | null
}
export interface ClientOptions {
  maxReconnects?: number
  retryDelayMs?: number
}
type Listener = (snapshot: ClientSnapshot) => void
const definitiveRejection = (e: unknown) =>
  e instanceof HttpError && [400, 401, 403, 404, 409, 422].includes(e.status)
const message = (e: unknown) => (e instanceof Error ? e.message : '未知请求错误')
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })

export class AgentClient {
  private state: ClientSnapshot = { run: null, connection: 'idle', command: null, error: null }
  private listeners = new Set<Listener>()
  private observer: AbortController | null = null
  private commandAbort: AbortController | null = null
  private generation = 0
  private disposed = false
  private startAttempt: StartRequest | null = null
  private decisionAttempts = new Map<string, DecisionRequest>()
  private readonly retries: number
  private readonly retryDelay: number

  constructor(
    private readonly transport: AgentTransport,
    options: ClientOptions = {},
  ) {
    this.retries = options.maxReconnects ?? 3
    this.retryDelay = options.retryDelayMs ?? 300
    if (
      !Number.isInteger(this.retries) ||
      this.retries < 0 ||
      this.retries > 20 ||
      !Number.isFinite(this.retryDelay) ||
      this.retryDelay < 0
    )
      throw new Error('无效重连策略')
  }

  getSnapshot(): ClientSnapshot {
    return structuredClone(this.state)
  }
  subscribe(listener: Listener): () => void {
    if (this.disposed) throw new Error('客户端已销毁')
    this.listeners.add(listener)
    listener(this.getSnapshot())
    return () => {
      this.listeners.delete(listener)
    }
  }
  private update(patch: Partial<ClientSnapshot>) {
    if (this.disposed) return
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) {
      try {
        l(this.getSnapshot())
      } catch {
        /* 单个订阅者故障不影响事件流 */
      }
    }
  }
  private requireUsable() {
    if (this.disposed) throw new Error('客户端已销毁')
  }
  private requireNoCommand() {
    this.requireUsable()
    if (this.state.command) throw new Error('已有控制请求正在处理')
  }
  private stopObserver() {
    this.generation++
    this.observer?.abort()
    this.observer = null
  }

  async start(task: string, metadata?: Record<string, string>): Promise<string> {
    this.requireNoCommand()
    if (this.state.run && !isTerminal(this.state.run))
      throw new Error('当前运行尚未结束，请取消或恢复当前运行')
    const candidate = startRequestSchema.parse({ task, requestId: crypto.randomUUID(), metadata })
    if (this.startAttempt) {
      if (
        JSON.stringify([candidate.task, candidate.metadata]) !==
        JSON.stringify([this.startAttempt.task, this.startAttempt.metadata])
      )
        throw new Error('上一启动请求结果未知，请使用相同参数重试以避免重复执行')
      candidate.requestId = this.startAttempt.requestId
    }
    this.startAttempt = candidate
    const abort = new AbortController()
    this.commandAbort = abort
    this.update({ command: 'start', error: null })
    try {
      const response = await this.transport.start(candidate, abort.signal)
      this.requireUsable()
      const runId = runIdSchema.parse(response.runId)
      this.startAttempt = null
      this.update({ command: null })
      this.attach(runId)
      return runId
    } catch (e) {
      if (definitiveRejection(e)) this.startAttempt = null
      this.update({ command: null, error: message(e) })
      throw e
    } finally {
      if (this.commandAbort === abort) this.commandAbort = null
    }
  }

  // 从 0 重新构建已有运行；仅观察，不会重启服务端任务。
  attach(runId: string): void {
    this.requireNoCommand()
    const run = initialRun(runId)
    this.stopObserver()
    this.update({ run, connection: 'connecting', error: null })
    this.begin()
  }
  pause(): void {
    this.requireUsable()
    this.stopObserver()
    if (this.state.run && !isTerminal(this.state.run)) this.update({ connection: 'disconnected' })
  }
  resume(): void {
    this.requireUsable()
    if (!this.state.run || isTerminal(this.state.run)) return
    this.stopObserver()
    this.begin()
  }
  private begin() {
    const abort = new AbortController()
    this.observer = abort
    const generation = this.generation
    void this.pump(abort, generation)
  }

  private async pump(abort: AbortController, generation: number) {
    const active = () => !this.disposed && !abort.signal.aborted && generation === this.generation
    let failures = 0
    while (active()) {
      const run = this.state.run
      if (!run || isTerminal(run)) {
        this.update({ connection: 'closed' })
        return
      }
      this.update({ connection: failures ? 'reconnecting' : 'connecting' })
      try {
        const stream = await this.transport.connect(run.runId, run.cursor, abort.signal)
        if (!active()) return
        this.update({ connection: 'connected', error: null })
        for await (const event of stream) {
          if (!active()) return
          const before = this.state.run!
          const next = reduceEvent(before, event)
          if (next !== before) {
            failures = 0
            if (event.type === 'approval.resolved' || isTerminal(next))
              this.decisionAttempts.delete(next.runId)
            this.update({ run: next })
          }
          if (isTerminal(next)) {
            this.update({ connection: 'closed' })
            return
          }
        }
        if (!active()) return
        throw new Error('流在终态前断开，尝试重放')
      } catch (e) {
        if (!active()) return
        failures++
        const retryable =
          (!(e instanceof ProtocolError) || e.code === 'GAP') &&
          (!(e instanceof HttpError) || e.status >= 500 || e.status === 408 || e.status === 429)
        if (!retryable || failures > this.retries) {
          this.update({ connection: 'error', error: message(e) })
          return
        }
        this.update({ connection: 'reconnecting', error: message(e) })
        try {
          await sleep(Math.min(5000, this.retryDelay * 2 ** (failures - 1)), abort.signal)
        } catch {
          return
        }
      }
    }
  }

  async decide(decision: Decision): Promise<void> {
    this.requireNoCommand()
    decisionSchema.parse(decision)
    const run = this.state.run
    if (
      !run?.pending ||
      run.status !== 'awaiting_approval' ||
      this.state.connection !== 'connected'
    )
      throw new Error('仅允许在已连接且等待审批时发送决策')
    const identity = run.pending
    // 请求与回执分离：HTTP 接收成功绝不意味着提案已批准。
    const prior = this.decisionAttempts.get(run.runId)
    if (prior && prior.approvalId === identity.approvalId && prior.decision !== decision)
      throw new Error('上一审批请求尚未收到服务端确认，请重试原决策或恢复运行')
    const input =
      prior?.approvalId === identity.approvalId
        ? prior
        : { ...identity, decision, expectedSeq: run.cursor, requestId: crypto.randomUUID() }
    this.decisionAttempts.set(run.runId, input)
    try {
      await this.control('decision', (signal) => this.transport.decide(run.runId, input, signal))
    } catch (e) {
      if (definitiveRejection(e)) this.decisionAttempts.delete(run.runId)
      throw e
    }
  }
  async cancel(): Promise<void> {
    this.requireNoCommand()
    const run = this.state.run
    if (!run || isTerminal(run) || run.status === 'idle') throw new Error('没有可取消的运行')
    await this.control('cancel', (signal) =>
      this.transport.cancel(run.runId, { requestId: 'cancel-' + run.runId.slice(0, 120) }, signal),
    )
  }
  private async control(
    kind: 'decision' | 'cancel',
    invoke: (signal: AbortSignal) => Promise<void>,
  ) {
    const abort = new AbortController()
    this.commandAbort = abort
    this.update({ command: kind, error: null })
    try {
      await invoke(abort.signal)
    } catch (e) {
      this.update({ error: message(e) })
      throw e
    } finally {
      if (this.commandAbort === abort) {
        this.commandAbort = null
        this.update({ command: null })
      }
    }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.stopObserver()
    this.commandAbort?.abort()
    this.commandAbort = null
    this.listeners.clear()
    this.decisionAttempts.clear()
  }
}
