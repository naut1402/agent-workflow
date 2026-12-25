<script setup lang="ts" generic="T extends PluginSummary & { enabled?: boolean }">
import { computed } from 'vue'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import type { PluginSummary } from '../business/PluginManager'

const props = defineProps<{ plugins: T[]; loading: boolean; emptyText: string }>()

const { t } = useI18nHelpers()
const placeholder = computed(() => (props.loading ? t('plugins.loading') : props.emptyText))
const rows = computed(() =>
  props.plugins.map((plugin) => ({
    plugin,
    off: plugin.enabled === false,
    state: plugin.enabled === undefined ? '' : t(plugin.enabled ? 'plugins.enabled' : 'plugins.disabled'),
  })),
)
</script>

<template>
  <ul class="plugins-list" :aria-busy="loading">
    <li v-if="!rows.length" class="plugins-empty muted">{{ placeholder }}</li>
    <li v-for="{ plugin, off, state } in rows" :key="plugin.id" class="plugin-row" :data-plugin="plugin.id">
      <div class="plugin-info" :class="{ off }">
        <div class="plugin-title">
          <strong>{{ plugin.name }}</strong>
          <span v-if="plugin.version" class="chip chip-xs">{{ plugin.version }}</span>
          <span v-if="state" class="chip chip-xs" :class="{ 'chip-ok': !off }">{{ state }}</span>
          <span class="muted">{{ plugin.marketplace }}</span>
        </div>
        <p v-if="plugin.description" class="muted plugin-desc">{{ plugin.description }}</p>
      </div>
      <span class="icon-btn-group"><slot name="actions" :plugin="plugin" /></span>
    </li>
    <slot name="footer" />
  </ul>
</template>

<style scoped lang="scss">
.plugins-list {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0 1rem 1rem;
  overflow-y: auto;
  list-style: none;
}
.plugin-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.6rem 0.75rem;
  margin-bottom: 6px;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.plugins-empty { padding: 1rem; text-align: center; }
.plugin-info { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.plugin-info.off { opacity: 0.55; }
.plugin-title { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
.plugin-desc { margin: 0.2rem 0 0; }
</style>
