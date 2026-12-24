import {
  ackSchema,
  parseEvent,
  ProtocolError,
  runIdSchema,
  startResponseSchema,
  type AgentEvent,
  type CancelRequest,
  type DecisionRequest,
  type StartRequest,
} from './protocol.js'

export interface AgentTransport {
  start(input: StartRequest, signal: AbortSignal): Promise<{ runId: string }>
  connect(runId: string, after: number, signal: AbortSignal): Promise<AsyncIterable<AgentEvent>>
  decide(runId: string, input: DecisionRequest, signal: AbortSignal): Promise<void>
  cancel(runId: string, input: CancelRequest, signal: AbortSignal): Promise<void>
}

export class HttpError extends Error {
  constructor(public readonly status: number) {
    super('服务请求失败（HTTP ' + status + '）')
    this.name = 'HttpError'
  }
}

const MAX_FRAME = 512 * 1024
// 基于完整 SSE 行与空行帧解析，不把 chunk 边界当作消息边界。
export async function* decodeSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<AgentEvent> {
  const reader = stream.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = '',
    data: string[] = [],
    eventId: string | undefined,
    frameSize = 0
  const consume = (line: string): AgentEvent | undefined => {
    if (line === '') {
      if (!data.length) {
        eventId = undefined
        frameSize = 0
        return
      }
      let raw: unknown
      try {
        raw = JSON.parse(data.join('\n'))
      } catch {
        throw new ProtocolError('INVALID_EVENT', 'SSE data 不是有效 JSON')
      }
      const e = parseEvent(raw)
      if (eventId !== undefined && eventId !== String(e.seq))
        throw new ProtocolError('CONFLICT', 'SSE id 与事件序号不一致')
      data = []
      eventId = undefined
      frameSize = 0
      return e
    }
    if (line.startsWith(':')) return
    const colon = line.indexOf(':')
    const field = colon < 0 ? line : line.slice(0, colon)
    const raw = colon < 0 ? '' : line.slice(colon + 1)
    const value = raw.startsWith(' ') ? raw.slice(1) : raw
    frameSize += line.length
    if (frameSize > MAX_FRAME) throw new ProtocolError('LIMIT', 'SSE 单帧超出限制')
    if (field === 'data') data.push(value)
    if (field === 'id') eventId = value
  }
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      // 支持 CRLF、LF 和 CR，末尾 CR 等待下一 chunk。
      while (true) {
        const idx = buffer.search(/[\r\n]/)
        if (idx < 0 || (buffer[idx] === '\r' && idx === buffer.length - 1 && !done)) break
        const line = buffer.slice(0, idx)
        buffer = buffer.slice(idx + (buffer[idx] === '\r' && buffer[idx + 1] === '\n' ? 2 : 1))
        const event = consume(line)
        if (event) yield event
      }
      if (buffer.length > MAX_FRAME) throw new ProtocolError('LIMIT', 'SSE 行超出限制')
      if (done) break // EOF 未完成帧不提交，由重连补齐
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      /* 连接可能已关闭 */
    }
    reader.releaseLock()
  }
}

export class HttpTransport implements AgentTransport {
  private readonly base: string
  private readonly fetcher: typeof fetch

  constructor(baseUrl: string, fetcher: typeof fetch = globalThis.fetch) {
    this.fetcher = fetcher.bind(globalThis)

    if (!baseUrl.startsWith('/') && !/^https?:\/\//.test(baseUrl)) {
      throw new Error('必须使用 HTTP(S) 或站点相对 API 地址')
    }

    if (baseUrl.startsWith('//')) {
      throw new Error('拒绝协议相对地址')
    }

    this.base = baseUrl.replace(/\/+$/, '')
  }
  private route(runId: string, suffix: string) {
    return this.base + '/runs/' + encodeURIComponent(runIdSchema.parse(runId)) + suffix
  }
  private async post(url: string, body: unknown, signal: AbortSignal) {
    const r = await this.fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    })
    if (!r.ok) throw new HttpError(r.status)
    return r.json()
  }
  async start(input: StartRequest, signal: AbortSignal) {
    return startResponseSchema.parse(await this.post(this.base + '/runs', input, signal))
  }
  async connect(runId: string, after: number, signal: AbortSignal) {
    if (!Number.isSafeInteger(after) || after < 0) throw new Error('无效重放游标')
    const r = await this.fetcher(this.route(runId, '/events?after=' + after), {
      method: 'GET',
      headers: { Accept: 'text/event-stream', 'Last-Event-ID': String(after) },
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    })
    if (!r.ok) throw new HttpError(r.status)
    if (!r.headers.get('content-type')?.toLowerCase().includes('text/event-stream') || !r.body)
      throw new ProtocolError('INVALID_EVENT', '响应非 SSE 事件流')
    return decodeSse(r.body)
  }
  async decide(runId: string, input: DecisionRequest, signal: AbortSignal) {
    ackSchema.parse(await this.post(this.route(runId, '/decisions'), input, signal))
  }
  async cancel(runId: string, input: CancelRequest, signal: AbortSignal) {
    ackSchema.parse(await this.post(this.route(runId, '/cancel'), input, signal))
  }
}
