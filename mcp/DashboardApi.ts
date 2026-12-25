// xem docs/mcp/server.md §8.5
import { sign } from 'hono/jwt'
import { SelfMcpServer } from '../src/features/mcp/business/index.js'

const API_TIMEOUT_MS = 30_000
const JWT_TTL_SECONDS = 60
const DEFAULT_PORT = '5174'

export type ApiQuery = Record<string, string | number | boolean | null | undefined>
export type ApiRequest = { project?: string; query?: ApiQuery; body?: unknown }
export type ApiResult = { status: number; payload: any }

export class DashboardApi {
  constructor(private readonly doFetch: typeof fetch = fetch) {}

  private baseUrl(): string {
    const port = process.env.DEV_TEAM_DASHBOARD_PORT || process.env.PORT || DEFAULT_PORT
    return SelfMcpServer.selfBaseUrl() || `http://127.0.0.1:${port}`
  }

  private async headers(hasBody: boolean): Promise<Record<string, string>> {
    const headers: Record<string, string> = hasBody ? { 'content-type': 'application/json' } : {}
    const secret = process.env.DASHBOARD_JWT_SECRET
    if (secret) {
      const now = Math.floor(Date.now() / 1000)
      const token = await sign({ sub: 'mcp', iat: now, exp: now + JWT_TTL_SECONDS }, secret, 'HS256')
      headers.authorization = `Bearer ${token}`
    }
    return headers
  }

  async request(method: string, path: string, { project, query, body }: ApiRequest = {}): Promise<ApiResult> {
    const url = new URL(path, this.baseUrl())
    for (const [key, value] of Object.entries({ ...query, project })) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
    try {
      const res = await this.doFetch(url, {
        method,
        headers: await this.headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      })
      return { status: res.status, payload: await res.json().catch(() => null) }
    } catch (err: any) {
      return { status: 0, payload: { error: `không gọi được dashboard: ${String(err?.message ?? err)}` } }
    }
  }
}
