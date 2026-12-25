// xem docs/mcp/server.md §2.4
import { Buffer } from 'node:buffer'
import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { appendRequestLog } from '../src/backend/log/index.js'
import { RemoteDashboardMcpServer } from './RemoteDashboardMcpServer.js'

export const MCP_HTTP_PATH = '/mcp'
export const MCP_HTTP_TOKEN_ENV = 'DEVTEAM_MCP_HTTP_TOKEN'
export const MIN_TOKEN_LENGTH = 32
const MAX_BODY_BYTES = 4 * 1024 * 1024

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

function sendError(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers })
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }))
}

const digest = (value: string) => createHash('sha256').update(value).digest()

function isAuthorized(header: string | undefined, token: string): boolean {
  const match = /^Bearer +(\S+)$/i.exec(header ?? '')
  return match !== null && timingSafeEqual(digest(match[1]), digest(token))
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'request body too large')
    chunks.push(Buffer.from(chunk))
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'invalid JSON body')
  }
}

function describeCalls(body: unknown): string {
  return (Array.isArray(body) ? body : [body])
    .map((m: any) => [m?.method, m?.method === 'tools/call' ? m?.params?.name : null].filter(Boolean).join(' '))
    .join(', ')
    .slice(0, 200)
}

export function createMcpHttpHandler(env: Record<string, string | undefined> = process.env) {
  const token = env[MCP_HTTP_TOKEN_ENV]?.trim() ?? ''
  const enabled = token.length >= MIN_TOKEN_LENGTH
  const mode = RemoteDashboardMcpServer.resolveMode({ env })
  if (token && !enabled) {
    console.warn(`[mcp http] ${MCP_HTTP_TOKEN_ENV} ngắn hơn ${MIN_TOKEN_LENGTH} ký tự — ${MCP_HTTP_PATH} KHÔNG được bật`)
  }

  async function serve(req: IncomingMessage, res: ServerResponse): Promise<string> {
    if (!enabled) {
      sendError(res, 404, 'MCP over HTTP is disabled')
      return ''
    }
    if (!isAuthorized(req.headers.authorization, token)) {
      sendError(res, 401, 'unauthorized', { 'www-authenticate': 'Bearer' })
      return ''
    }
    if (req.method !== 'POST') {
      sendError(res, 405, 'method not allowed', { allow: 'POST' })
      return ''
    }

    const body = await readJsonBody(req)
    const server = new RemoteDashboardMcpServer(mode).build()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res, body)
    return describeCalls(body)
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const { pathname } = new URL(req.url || '/', 'http://localhost')
    if (pathname !== MCP_HTTP_PATH) return false

    const started = Date.now()
    let query = ''
    let error: string | null = null
    try {
      query = await serve(req, res)
    } catch (err: any) {
      error = String(err?.message ?? err)
      if (!res.headersSent) sendError(res, err instanceof HttpError ? err.status : 500, error)
    } finally {
      appendRequestLog({
        method: req.method || 'GET',
        path: MCP_HTTP_PATH,
        projectId: null,
        status: res.statusCode,
        durationMs: Date.now() - started,
        query,
        error,
      })
    }
    return true
  }
}
