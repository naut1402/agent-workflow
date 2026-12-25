<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import CLoadingOverlay from '../../../frontend/ui/CLoadingOverlay.vue'
import Icon from '../../../frontend/ui/Icon.vue'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import type { InstalledPlugin, PluginSummary } from '../business/PluginManager'
import { usePlugins } from '../composables/usePlugins'
import AddMarketplaceDialog from './AddMarketplaceDialog.vue'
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

const tab = ref<'available' | 'installed'>('available')
const adding = ref(false)
const configuring = ref('')
const message = ref('')
const locked = computed(() => !writable.value || pending.value)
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
      <h2>{{ t('plugins.title') }}</h2>
      <p class="muted">{{ t('plugins.subtitle') }}</p>
      <p v-if="status && !status.writable" class="readonly-banner" role="status">
        {{ t(`plugins.readonly.${status.mode}`) }}
      </p>
      <div v-if="error" class="banner-danger plugins-error" role="alert">{{ error }}</div>
      <p v-if="message && !error" class="ok-msg" role="status">{{ message }}</p>
    </header>

    <div class="plugins-body">
      <aside class="sources">
        <div class="sources-head">
          <strong>{{ t('plugins.marketplaces') }}</strong>
          <button
            type="button"
            class="icon-btn"
            :disabled="locked"
            :title="t('plugins.addMarketplace')"
            :aria-label="t('plugins.addMarketplace')"
            @click="adding = true"
          >
            <Icon name="plus" />
          </button>
        </div>
        <ul class="sources-list">
          <li :class="{ active: selected === '' }">
            <button type="button" class="source-pick" @click="pick('')">{{ t('plugins.allMarketplaces') }}</button>
          </li>
          <li v-for="s in sources" :key="s.name" :class="{ active: selected === s.name }" :data-source="s.name">
            <button type="button" class="source-pick" :title="s.location ?? s.name" @click="pick(s.name)">
              <span class="source-name">{{ s.name }}</span>
              <span v-if="s.location" class="muted source-location">{{ s.location }}</span>
            </button>
            <span v-if="s.managed" class="icon-btn-group">
              <button
                type="button"
                class="icon-btn icon-btn-inline"
                :disabled="locked"
                :title="t('plugins.updateMarketplace')"
                :aria-label="t('plugins.updateMarketplace')"
                @click="refresh(s.name)"
              >
                <Icon name="refresh" :size="14" />
              </button>
              <button
                type="button"
                class="icon-btn icon-btn-inline danger"
                :disabled="locked"
                :title="t('plugins.removeMarketplace')"
                :aria-label="t('plugins.removeMarketplace')"
                @click="removeSource(s.name)"
              >
                <Icon name="trash" :size="14" />
              </button>
            </span>
          </li>
        </ul>
      </aside>

      <section class="plugins-main">
        <CLoadingOverlay :active="pending" :label="t('plugins.working')" />
        <div class="plugins-toolbar">
          <div class="plugins-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              class="tab"
              :class="{ active: tab === 'available' }"
              :aria-selected="tab === 'available'"
              @click="tab = 'available'"
            >
              {{ t('plugins.tabs.available', { count: list.total }) }}
            </button>
            <button
              type="button"
              role="tab"
              class="tab"
              :class="{ active: tab === 'installed' }"
              :aria-selected="tab === 'installed'"
              @click="tab = 'installed'"
            >
              {{ t('plugins.tabs.installed', { count: list.installed.length }) }}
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

        <ul v-if="tab === 'available'" class="plugins-list" :aria-busy="loading">
          <li v-if="!list.available.length" class="plugins-empty muted">
            {{ loading ? t('plugins.loading') : t('plugins.emptyAvailable') }}
          </li>
          <li v-for="p in list.available" :key="p.id" :data-plugin="p.id">
            <div class="plugin-info">
              <strong>{{ p.name }}</strong>
              <span v-if="p.version" class="chip chip-xs">{{ p.version }}</span>
              <span class="muted">{{ p.marketplace }}</span>
              <p v-if="p.description" class="muted plugin-desc">{{ p.description }}</p>
            </div>
            <button
              type="button"
              class="icon-btn icon-btn-inline"
              :disabled="locked"
              :title="t('plugins.install')"
              :aria-label="t('plugins.install')"
              @click="install(p)"
            >
              <Icon name="download" />
            </button>
          </li>
          <li v-if="list.available.length && list.total > list.available.length" class="plugins-empty muted">
            {{ t('plugins.truncated', { shown: list.available.length, total: list.total }) }}
          </li>
        </ul>

        <ul v-else class="plugins-list" :aria-busy="loading">
          <li v-if="!list.installed.length" class="plugins-empty muted">
            {{ loading ? t('plugins.loading') : t('plugins.emptyInstalled') }}
          </li>
          <li v-for="p in list.installed" :key="p.id" :data-plugin="p.id" :class="{ off: !p.enabled }">
            <div class="plugin-info">
              <strong>{{ p.name }}</strong>
              <span v-if="p.version" class="chip chip-xs">{{ p.version }}</span>
              <span class="chip chip-xs" :class="{ 'chip-ok': p.enabled }">
                {{ p.enabled ? t('plugins.enabled') : t('plugins.disabled') }}
              </span>
              <span class="muted">{{ p.marketplace }}</span>
              <p v-if="p.description" class="muted plugin-desc">{{ p.description }}</p>
            </div>
            <span class="icon-btn-group">
              <button
                v-if="p.hasOptions"
                type="button"
                class="icon-btn icon-btn-inline"
                :disabled="pending"
                :title="t('plugins.configure')"
                :aria-label="t('plugins.configure')"
                @click="configuring = p.id"
              >
                <Icon name="pencil" />
              </button>
              <button
                type="button"
                class="icon-btn icon-btn-inline"
                :class="{ active: p.enabled }"
                :disabled="locked"
                :title="p.enabled ? t('plugins.disable') : t('plugins.enable')"
                :aria-label="p.enabled ? t('plugins.disable') : t('plugins.enable')"
                @click="toggle(p)"
              >
                <Icon :name="p.enabled ? 'stop' : 'play'" />
              </button>
              <button
                type="button"
                class="icon-btn icon-btn-inline danger"
                :disabled="locked"
                :title="t('plugins.uninstall')"
                :aria-label="t('plugins.uninstall')"
                @click="uninstall(p)"
              >
                <Icon name="trash" />
              </button>
            </span>
          </li>
        </ul>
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
  padding: 1rem 1.25rem 0.75rem;
  h2 { margin: 0 0 0.25rem; font-size: 1.25rem; font-weight: 500; }
  p { margin: 0; }
}
.muted { color: var(--muted); font-size: 0.8rem; }
.plugins-head .readonly-banner {
  margin-top: 0.5rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--accent);
  border-radius: 6px;
  font-size: 0.85rem;
}
.plugins-error { margin: 0.5rem 0 0; overflow-wrap: anywhere; }
.plugins-head .ok-msg { margin-top: 0.5rem; }

.plugins-body { flex: 1; min-height: 0; display: flex; border-top: 1px solid var(--border); }
.sources {
  flex: 0 0 240px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--border);
}
.sources-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 0.75rem;
}
.sources-list,
.plugins-list { list-style: none; margin: 0; flex: 1; min-height: 0; overflow-y: auto; }
.sources-list {
  padding: 0 0.5rem 0.5rem;
  li { display: flex; align-items: center; border-radius: 6px; }
  li:hover,
  li.active { background: var(--panel-2); }
}
.source-pick {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 0.4rem 0.5rem;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.sources-list .active .source-pick { color: var(--accent); }
.source-name,
.source-location { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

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
  &.active { color: var(--text); border-bottom-color: var(--accent); }
}
.plugins-search { width: min(260px, 100%); }
.plugins-list {
  padding: 0 1rem 1rem;
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.6rem 0.75rem;
    margin-bottom: 6px;
    border: 1px solid var(--border);
    border-radius: 8px;
  }
  li.off .plugin-info { opacity: 0.55; }
  li.plugins-empty { justify-content: center; border-style: dashed; }
}
.plugin-info {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  > * + * { margin-left: 0.4rem; }
}
.plugin-info .plugin-desc { margin: 0.2rem 0 0; }
</style>
