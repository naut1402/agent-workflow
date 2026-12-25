// xem docs/mcp/server.md §2.4
import type { AbstractMcpTools } from './AbstractMcpTools.js'
import type { ModeSource, McpMode } from './AbstractMcpServer.js'
import { AbstractMcpServer } from './AbstractMcpServer.js'
import { DashboardMcpServer } from './DashboardMcpServer.js'
import { OrchestratorTools } from './tools/OrchestratorTools.js'

export class RemoteDashboardMcpServer extends DashboardMcpServer {
  static readonly HTTP_MODE_ENV_VAR = 'DEVTEAM_MCP_HTTP_MODE'

  static resolveMode(opts: ModeSource = {}): McpMode {
    return AbstractMcpServer.resolveMode({
      argv: [],
      ...opts,
      envVar: RemoteDashboardMcpServer.HTTP_MODE_ENV_VAR,
      label: `${DashboardMcpServer.SERVER_NAME} http`,
    })
  }

  protected toolGroups(): AbstractMcpTools[] {
    return super.toolGroups().filter((group) => !(group instanceof OrchestratorTools))
  }
}
