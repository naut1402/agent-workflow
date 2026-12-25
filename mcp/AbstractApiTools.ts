// xem docs/mcp/server.md §8.5
import type { ZodRawShape } from 'zod'
import {
  AbstractMcpTools,
  READ_ONLY_ANNOTATIONS,
  type McpErrorCode,
  type RootResolver,
  type ToolAccess,
  type ToolDef,
} from './AbstractMcpTools.js'
import type { ApiRequest, DashboardApi } from './DashboardApi.js'

type ApiToolSpec = {
  name: string
  access: ToolAccess
  title: string
  description: string
  input: ZodRawShape
  destructive?: boolean
  hint?: string
  run: (args: any) => Promise<any>
}

function errorCodeOf(status: number): McpErrorCode {
  if (status === 404) return 'not_found'
  return status >= 400 && status < 500 && status !== 401 ? 'invalid_input' : 'internal'
}

function errorTextOf(status: number, payload: any): string {
  const reason = typeof payload?.error === 'string' ? payload.error : 'dashboard từ chối yêu cầu'
  const details = payload?.details ? ` — ${JSON.stringify(payload.details)}` : ''
  return status ? `${reason} (HTTP ${status})${details}` : reason
}

export abstract class AbstractApiTools extends AbstractMcpTools {
  constructor(resolveRoot: RootResolver, protected readonly api: DashboardApi) {
    super(resolveRoot)
  }

  abstract override definitions(): ToolDef[]

  protected tool(spec: ApiToolSpec): ToolDef {
    const annotations = spec.access === 'read'
      ? READ_ONLY_ANNOTATIONS
      : { readOnlyHint: false, destructiveHint: spec.destructive === true, openWorldHint: true }
    return {
      name: spec.name,
      access: spec.access,
      hint: spec.hint,
      config: { title: spec.title, description: spec.description, inputSchema: spec.input, annotations },
      handler: spec.run,
    }
  }

  protected async call(
    method: string,
    path: string,
    request: ApiRequest = {},
    pick: (payload: any) => unknown = (payload) => payload,
  ): Promise<any> {
    const { status, payload } = await this.api.request(method, path, request)
    if (status < 200 || status >= 300) return this.fail(errorCodeOf(status), errorTextOf(status, payload))
    return this.ok(pick(payload), { structured: false })
  }
}
