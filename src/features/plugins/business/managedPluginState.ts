import { existsSync, joinPath, readTextFileSync, writeTextFileAtomicSync } from '../../../backend/lib/fileHelper.js'

type JsonObject = Record<string, unknown>

const SETTINGS_KEYS = ['enabledPlugins', 'extraKnownMarketplaces', 'pluginConfigs']
const SECRETS_KEY = 'pluginSecrets'
const OWNER_ONLY = 0o600
const FILES_WITH_PATHS = ['known_marketplaces.json', 'installed_plugins.json']

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `{}` khi file chưa có, `null` khi file có mà không đọc được. */
function readObject(file: string): JsonObject | null {
  if (!existsSync(file)) return {}
  try {
    const parsed: unknown = JSON.parse(readTextFileSync(file))
    return isObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

function writeObject(file: string, value: JsonObject, opts?: { mode: number }): void {
  writeTextFileAtomicSync(file, `${JSON.stringify(value, null, 2)}\n`, opts)
}

const settingsFile = (configDir: string) => joinPath(configDir, 'settings.json')
const credentialsFile = (configDir: string) => joinPath(configDir, '.credentials.json')

/** Bỏ qua khi file cấu hình hỏng, để không ghi đè bản lưu tốt bằng bản rỗng. */
export function saveManagedPluginState(configDir: string, stateFile: string): void {
  const settings = readObject(settingsFile(configDir))
  const credentials = readObject(credentialsFile(configDir))
  if (!settings || !credentials) return
  const state: JsonObject = {}
  for (const key of SETTINGS_KEYS) state[key] = isObject(settings[key]) ? settings[key] : {}
  state[SECRETS_KEY] = isObject(credentials[SECRETS_KEY]) ? credentials[SECRETS_KEY] : {}
  writeObject(stateFile, state, { mode: OWNER_ONLY })
}

function restoreManagedPluginState(configDir: string, state: JsonObject): void {
  const settings = readObject(settingsFile(configDir))
  if (settings) {
    for (const key of SETTINGS_KEYS) if (isObject(state[key])) settings[key] = state[key]
    writeObject(settingsFile(configDir), settings)
  }
  const credentials = readObject(credentialsFile(configDir))
  const secrets = state[SECRETS_KEY]
  if (!credentials || !isObject(secrets)) return
  if (!Object.keys(secrets).length && !(SECRETS_KEY in credentials)) return
  writeObject(credentialsFile(configDir), { ...credentials, [SECRETS_KEY]: secrets }, { mode: OWNER_ONLY })
}

function rebasePaths(value: unknown, pluginsDir: string): unknown {
  if (typeof value === 'string') {
    const match = /^(?:\/|[A-Za-z]:[\\/]).*?\.claude[\\/]plugins[\\/](.+)$/.exec(value)
    return match ? joinPath(pluginsDir, match[1].replaceAll('\\', '/')) : value
  }
  if (Array.isArray(value)) return value.map((item) => rebasePaths(item, pluginsDir))
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rebasePaths(item, pluginsDir)]))
  }
  return value
}

// xem docs/plugins/README.md §4
export function prepareManagedPluginState(configDir: string, stateFile: string): void {
  if (existsSync(stateFile)) {
    const state = readObject(stateFile)
    if (!state) throw new Error(`plugin state file is corrupt: ${stateFile}`)
    restoreManagedPluginState(configDir, state)
    return
  }
  const pluginsDir = joinPath(configDir, 'plugins')
  for (const name of FILES_WITH_PATHS) {
    const file = joinPath(pluginsDir, name)
    const content = existsSync(file) ? readObject(file) : null
    if (content) writeObject(file, rebasePaths(content, pluginsDir) as JsonObject)
  }
  saveManagedPluginState(configDir, stateFile)
}
