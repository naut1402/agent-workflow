export interface PluginMarketplace {
  name: string
  /** Kiểu nguồn do trình quản lý báo: `github`, `git`, `url`, `directory`… */
  source: string
  /** `owner/repo` hoặc URL; `null` với nguồn local. */
  location: string | null
}

export interface PluginSummary {
  id: string
  name: string
  marketplace: string
  version: string | null
  description: string | null
}

export interface InstalledPlugin extends PluginSummary {
  enabled: boolean
  hasOptions: boolean
}

export interface PluginCatalog {
  installed: InstalledPlugin[]
  available: PluginSummary[]
}

export interface PluginOption {
  key: string
  type: string
  title: string
  description: string | null
  required: boolean
  sensitive: boolean
  choices: string[]
  set: boolean
  /** Luôn `null` với option nhạy cảm. */
  value: string | null
}

/** `message` đã rút gọn và che dữ liệu nhạy cảm, trả thẳng ra API được. */
export class PluginManagerError extends Error {
  override name = 'PluginManagerError'
}

export interface PluginManager {
  isWritable(): Promise<boolean>
  listMarketplaces(): Promise<PluginMarketplace[]>
  /** Trả tên marketplace vừa thêm. */
  addMarketplace(source: string): Promise<string>
  removeMarketplace(name: string): Promise<void>
  updateMarketplace(name: string): Promise<void>
  listPlugins(): Promise<PluginCatalog>
  install(plugin: string): Promise<void>
  uninstall(plugin: string): Promise<void>
  enable(plugin: string): Promise<void>
  disable(plugin: string): Promise<void>
  getOptions(plugin: string): Promise<PluginOption[]>
  setOptions(plugin: string, values: Record<string, string>): Promise<void>
}
