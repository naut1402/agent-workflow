import { computed, ref } from 'vue'
import { useKeyedApiAction } from '../../../frontend/composables/useApiAction'
import { isAbortError } from '../../../frontend/http/client'
import type { PluginMarketplace } from '../business/PluginManager'
import type { PluginListResult, PluginsStatus } from '../business/PluginsBusiness'
import {
  changePlugin,
  fetchMarketplaces,
  fetchPlugins,
  fetchPluginsStatus,
  removeMarketplace,
  updateMarketplace,
  type PluginAction,
} from '../scripts/pluginsApi'

export interface PluginSource {
  name: string
  location: string | null
  /** `false`: có plugin để cài nhưng không phải marketplace người dùng đã thêm. */
  managed: boolean
}

const EMPTY_LIST: PluginListResult = { installed: [], available: [], total: 0, catalogs: [] }

function messageOf(err: unknown): string {
  return String((err as Error)?.message || err)
}

export function usePlugins() {
  const status = ref<PluginsStatus | null>(null)
  const marketplaces = ref<PluginMarketplace[]>([])
  const list = ref<PluginListResult>(EMPTY_LIST)
  const selected = ref('')
  const query = ref('')
  const loading = ref(false)
  const error = ref('')
  const { pendingKey, pending, run } = useKeyedApiAction()
  let lastRequest = 0

  const writable = computed(() => status.value?.writable === true)

  const sources = computed<PluginSource[]>(() => {
    const names = new Set(marketplaces.value.map((m) => m.name))
    return [
      ...marketplaces.value.map((m) => ({ name: m.name, location: m.location, managed: true })),
      ...list.value.catalogs
        .filter((c) => !names.has(c.name))
        .map((c) => ({ name: c.name, location: null, managed: false })),
    ]
  })

  async function loadPlugins() {
    const request = ++lastRequest
    loading.value = true
    try {
      const next = await fetchPlugins({ marketplace: selected.value, q: query.value.trim() })
      if (request === lastRequest) list.value = { ...EMPTY_LIST, ...next }
    } catch (err) {
      if (request === lastRequest) error.value = messageOf(err)
    } finally {
      if (request === lastRequest) loading.value = false
    }
  }

  async function reload() {
    try {
      const [nextStatus, nextMarketplaces] = await Promise.all([fetchPluginsStatus(), fetchMarketplaces()])
      status.value = nextStatus
      marketplaces.value = nextMarketplaces.marketplaces || []
    } catch (err) {
      error.value = messageOf(err)
    }
    await loadPlugins()
  }

  function select(name: string) {
    selected.value = name
    return loadPlugins()
  }

  /** `true` khi thao tác xong; lỗi nằm ở `error`. */
  async function perform(key: string, action: (signal: AbortSignal) => Promise<unknown>): Promise<boolean> {
    const done = await run(key, async (signal) => {
      error.value = ''
      try {
        await action(signal)
      } catch (err) {
        if (!isAbortError(err)) error.value = messageOf(err)
        return false
      }
      await reload()
      return true
    })
    return done === true
  }

  function runPluginAction(action: PluginAction, plugin: string) {
    return perform(plugin, (signal) => changePlugin(action, plugin, { signal }))
  }

  function refreshMarketplace(name: string) {
    return perform(name, (signal) => updateMarketplace(name, { signal }))
  }

  function deleteMarketplace(name: string) {
    return perform(name, async (signal) => {
      await removeMarketplace(name, { signal })
      if (selected.value === name) selected.value = ''
    })
  }

  return {
    status,
    writable,
    sources,
    list,
    selected,
    query,
    loading,
    error,
    pending,
    pendingKey,
    reload,
    loadPlugins,
    select,
    runPluginAction,
    refreshMarketplace,
    deleteMarketplace,
  }
}
