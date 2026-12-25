import { AbstractBusiness, type BusinessError } from '../../../backend/business/AbstractBusiness.js'
import { PluginManagerError, type InstalledPlugin, type PluginManager, type PluginSummary } from './PluginManager.js'

const DEFAULT_LIST_LIMIT = 200

export type PluginsMode = 'host' | 'managed'

export interface PluginsStatus {
  mode: PluginsMode
  writable: boolean
}

export interface PluginListFilter {
  marketplace?: string
  q?: string
  limit?: number
}

export interface PluginListResult {
  installed: InstalledPlugin[]
  available: PluginSummary[]
  /** Số plugin khớp bộ lọc trước khi cắt theo `limit`. */
  total: number
  /** Mọi marketplace còn plugin để cài, kể cả nguồn không nằm trong danh sách đã thêm. */
  catalogs: { name: string; count: number }[]
}

export class PluginsBusiness extends AbstractBusiness {
  constructor(
    private readonly manager: PluginManager,
    private readonly mode: PluginsMode,
  ) {
    super()
  }

  async status(): Promise<PluginsStatus> {
    return { mode: this.mode, writable: await this.manager.isWritable() }
  }

  listMarketplaces() {
    return this.guard(async () => ({ marketplaces: await this.manager.listMarketplaces() }))
  }

  addMarketplace(source: string) {
    return this.change(async () => ({ name: await this.manager.addMarketplace(source) }))
  }

  removeMarketplace(name: string) {
    return this.change(async () => {
      await this.manager.removeMarketplace(name)
      return { name }
    })
  }

  updateMarketplace(name: string) {
    return this.change(async () => {
      await this.manager.updateMarketplace(name)
      return { name }
    })
  }

  listPlugins(filter: PluginListFilter): Promise<PluginListResult | BusinessError> {
    return this.guard(async () => {
      const { installed, available } = await this.manager.listPlugins()
      const counts = new Map<string, number>()
      for (const p of available) counts.set(p.marketplace, (counts.get(p.marketplace) ?? 0) + 1)
      const needle = filter.q?.trim().toLowerCase()
      const matched = available.filter(
        (p) =>
          (!filter.marketplace || p.marketplace === filter.marketplace) &&
          (!needle || `${p.name}\n${p.description ?? ''}`.toLowerCase().includes(needle)),
      )
      return {
        installed,
        available: matched.slice(0, filter.limit ?? DEFAULT_LIST_LIMIT),
        total: matched.length,
        catalogs: [...counts].map(([name, count]) => ({ name, count })),
      }
    })
  }

  install(plugin: string) {
    return this.changePlugin(plugin, () => this.manager.install(plugin))
  }

  uninstall(plugin: string) {
    return this.changePlugin(plugin, () => this.manager.uninstall(plugin))
  }

  enable(plugin: string) {
    return this.changePlugin(plugin, () => this.manager.enable(plugin))
  }

  disable(plugin: string) {
    return this.changePlugin(plugin, () => this.manager.disable(plugin))
  }

  getOptions(plugin: string) {
    return this.guard(async () => ({ plugin, options: await this.manager.getOptions(plugin) }))
  }

  setOptions(plugin: string, values: Record<string, string>) {
    return this.changePlugin(plugin, () => this.manager.setOptions(plugin, values))
  }

  private changePlugin(plugin: string, action: () => Promise<void>) {
    return this.change(async () => {
      await action()
      return { plugin }
    })
  }

  private async change<T>(action: () => Promise<T>): Promise<T | BusinessError> {
    if (!(await this.manager.isWritable())) return this.fail(409, 'plugin directory is read-only')
    return this.guard(action)
  }

  private async guard<T>(action: () => Promise<T>): Promise<T | BusinessError> {
    try {
      return await action()
    } catch (err) {
      if (err instanceof PluginManagerError) return this.fail(502, err.message)
      throw err
    }
  }
}
