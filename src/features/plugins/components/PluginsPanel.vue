<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import CLoadingOverlay from '../../../frontend/ui/CLoadingOverlay.vue'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import type { InstalledPlugin, PluginSummary } from '../business/PluginManager'
import { usePlugins } from '../composables/usePlugins'
import AddMarketplaceDialog from './AddMarketplaceDialog.vue'
import AvailablePlugins from './AvailablePlugins.vue'
import InstalledPlugins from './InstalledPlugins.vue'
import MarketplaceList from './MarketplaceList.vue'
import PluginOptionsDialog from './PluginOptionsDialog.vue'

const { t } = useI18nHelpers()
const {
  status,
  writable,
  sources,
  list,
  selected,
  query,
  loading,
  error,
  pending,
  reload,
  loadPlugins,
  select,
  runPluginAction,
  refreshMarketplace,
  deleteMarketplace,
} = usePlugins()

type Tab = 'available' | 'installed'

const tab = ref<Tab>('available')
const adding = ref(false)
const configuring = ref('')
const message = ref('')
const locked = computed(() => !writable.value || pending.value)
const readonlyText = computed(() =>
  status.value && !status.value.writable ? t(`plugins.readonly.${status.value.mode}`) : '',
)
const tabs = computed<{ key: Tab; label: string }[]>(() => [
  { key: 'available', label: t('plugins.tabs.available', { count: list.value.total }) },
  { key: 'installed', label: t('plugins.tabs.installed', { count: list.value.installed.length }) },
])
const search = useDebounceFn(loadPlugins, 300)

onMounted(reload)

async function act(done: Promise<boolean>, text: string) {
  message.value = ''
  if (await done) message.value = text
}

function install(p: PluginSummary) {
  return act(runPluginAction('install', p.id), t('plugins.messages.installed', { plugin: p.id }))
}

function toggle(p: InstalledPlugin) {
  return p.enabled
    ? act(runPluginAction('disable', p.id), t('plugins.messages.disabled', { plugin: p.id }))
    : act(runPluginAction('enable', p.id), t('plugins.messages.enabled', { plugin: p.id }))
}

async function uninstall(p: InstalledPlugin) {
  if (!confirm(t('plugins.confirmUninstall', { plugin: p.id }))) return
  await act(runPluginAction('uninstall', p.id), t('plugins.messages.uninstalled', { plugin: p.id }))
}

function refresh(name: string) {
  return act(refreshMarketplace(name), t('plugins.messages.marketplaceUpdated', { name }))
}

async function removeSource(name: string) {
  if (!confirm(t('plugins.confirmRemoveMarketplace', { name }))) return
  await act(deleteMarketplace(name), t('plugins.messages.marketplaceRemoved', { name }))
}

function pick(name: string) {
  tab.value = 'available'
  return select(name)
}

async function onAdded(name: string) {
  adding.value = false
  message.value = t('plugins.messages.marketplaceAdded', { name })
  tab.value = 'available'
  selected.value = name
  await reload()
}

async function onConfigured() {
  message.value = t('plugins.messages.configured', { plugin: configuring.value })
  configuring.value = ''
  await reload()
}
</script>

<template>
  <div class="plugins-panel flex-col-fill">
    <header class="plugins-head">
      <h2 class="plugins-title">{{ t('plugins.title') }}</h2>
      <span class="muted">{{ t('plugins.subtitle') }}</span>
      <div v-if="readonlyText" class="readonly-banner" role="status">{{ readonlyText }}</div>
      <div v-if="error" class="banner-danger plugins-error" role="alert">{{ error }}</div>
      <div v-else-if="message" class="ok-msg" role="status">{{ message }}</div>
    </header>

    <div class="plugins-body">
      <MarketplaceList
        :sources="sources"
        :selected="selected"
        :locked="locked"
        @add="adding = true"
        @pick="pick"
        @refresh="refresh"
        @remove="removeSource"
      />

      <section class="plugins-main">
        <CLoadingOverlay :active="pending" :label="t('plugins.working')" />
        <div class="plugins-toolbar">
          <div role="tablist">
            <button
              v-for="item in tabs"
              :key="item.key"
              type="button"
              role="tab"
              class="tab"
              :class="{ active: tab === item.key }"
              :aria-selected="tab === item.key"
              @click="tab = item.key"
            >
              {{ item.label }}
            </button>
          </div>
          <input
            v-if="tab === 'available'"
            v-model="query"
            type="search"
            class="cfg-input plugins-search"
            :placeholder="t('plugins.search')"
            :aria-label="t('plugins.search')"
            @input="search"
          />
        </div>

        <AvailablePlugins
          v-if="tab === 'available'"
          :plugins="list.available"
          :total="list.total"
          :loading="loading"
          :locked="locked"
          @install="install"
        />
        <InstalledPlugins
          v-else
          :plugins="list.installed"
          :loading="loading"
          :locked="locked"
          :pending="pending"
          @configure="configuring = $event.id"
          @toggle="toggle"
          @uninstall="uninstall"
        />
      </section>
    </div>

    <AddMarketplaceDialog v-if="adding" @close="adding = false" @added="onAdded" />
    <PluginOptionsDialog
      v-if="configuring"
      :plugin="configuring"
      :writable="writable"
      @close="configuring = ''"
      @saved="onConfigured"
    />
  </div>
</template>

<style scoped lang="scss">
.plugins-panel { overflow: hidden; }
.plugins-head {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 1rem 1.25rem 0.75rem;
}
.plugins-title { margin: 0; font-size: 1.25rem; font-weight: 500; }
.readonly-banner { padding: 0.5rem 0.75rem; border: 1px solid var(--accent); border-radius: 6px; font-size: 0.85rem; }
.plugins-error { margin: 0; overflow-wrap: anywhere; }

.plugins-body { flex: 1; min-height: 0; display: flex; border-top: 1px solid var(--border); }
.plugins-main { position: relative; flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.plugins-toolbar {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 1rem;
}
.tab {
  padding: 0.35rem 0.75rem;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}
.tab.active { color: var(--text); border-bottom-color: var(--accent); }
.plugins-search { width: min(260px, 100%); }
</style>
