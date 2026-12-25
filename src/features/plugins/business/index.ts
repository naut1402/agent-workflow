import { homeDir, joinPath } from '../../../backend/lib/fileHelper.js'
import { registryHome } from '../../../backend/registry.js'
import { ClaudeCliPluginManager } from './ClaudeCliPluginManager.js'
import { saveManagedPluginState } from './managedPluginState.js'
import type { PluginManager } from './PluginManager.js'
import { PluginsBusiness, type PluginsMode } from './PluginsBusiness.js'

export { PluginsBusiness }

let manager: PluginManager | null = null

function pluginsMode(): PluginsMode {
  return process.env.DASHBOARD_PLUGINS_MODE?.trim() === 'managed' ? 'managed' : 'host'
}

function defaultPluginManager(): PluginManager {
  const configDir = process.env.CLAUDE_CONFIG_DIR?.trim() || joinPath(homeDir(), '.claude')
  return new ClaudeCliPluginManager({
    configDir,
    workDir: registryHome(),
    onChanged: () => {
      if (pluginsMode() !== 'managed') return
      try {
        saveManagedPluginState(configDir, joinPath(registryHome(), 'claude-plugins-state.json'))
      } catch (err) {
        console.warn('[dev-team-dashboard] cannot save plugin state:', (err as Error).message)
      }
    },
  })
}

/** Thay trình quản lý plugin của tiến trình; `null` trả về mặc định. */
export function setPluginManager(next: PluginManager | null): void {
  manager = next
}

export function createPluginsBusiness(): PluginsBusiness {
  manager ??= defaultPluginManager()
  return new PluginsBusiness(manager, pluginsMode())
}
