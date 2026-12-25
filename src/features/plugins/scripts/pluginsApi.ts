import { apiGet, apiPost, apiRequest } from '../../../frontend/http/client'
import type { PluginMarketplace, PluginOption } from '../business/PluginManager'
import type { PluginListFilter, PluginListResult, PluginsStatus } from '../business/PluginsBusiness'

export type PluginAction = 'install' | 'uninstall' | 'enable' | 'disable'

type SignalOption = { signal?: AbortSignal }

export function fetchPluginsStatus(): Promise<PluginsStatus> {
  return apiGet('/api/plugins/status')
}

export function fetchMarketplaces(): Promise<{ marketplaces: PluginMarketplace[] }> {
  return apiGet('/api/plugins/marketplaces')
}

export function addMarketplace(source: string, opts: SignalOption = {}): Promise<{ name: string }> {
  return apiPost('/api/plugins/marketplaces', { source }, opts)
}

export function removeMarketplace(name: string, opts: SignalOption = {}): Promise<{ name: string }> {
  return apiRequest('DELETE', `/api/plugins/marketplaces/${encodeURIComponent(name)}`, opts)
}

export function updateMarketplace(name: string, opts: SignalOption = {}): Promise<{ name: string }> {
  return apiPost(`/api/plugins/marketplaces/${encodeURIComponent(name)}/update`, undefined, opts)
}

export function fetchPlugins(filter: PluginListFilter): Promise<PluginListResult> {
  return apiGet('/api/plugins', filter)
}

export function changePlugin(action: PluginAction, plugin: string, opts: SignalOption = {}): Promise<{ plugin: string }> {
  return apiPost(`/api/plugins/${action}`, { plugin }, opts)
}

export function fetchPluginOptions(plugin: string, opts: SignalOption = {}): Promise<{ options: PluginOption[] }> {
  return apiGet('/api/plugins/options', { plugin }, opts)
}

export function savePluginOptions(
  plugin: string,
  values: Record<string, string>,
  opts: SignalOption = {},
): Promise<{ plugin: string }> {
  return apiRequest('PUT', '/api/plugins/options', { body: { plugin, values }, ...opts })
}
