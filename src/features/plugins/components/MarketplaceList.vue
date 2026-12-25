<script setup lang="ts">
import Icon from '../../../frontend/ui/Icon.vue'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import type { PluginSource } from '../composables/usePlugins'

defineProps<{ sources: PluginSource[]; selected: string; locked: boolean }>()
const emit = defineEmits<{ add: []; pick: [name: string]; refresh: [name: string]; remove: [name: string] }>()

const { t } = useI18nHelpers()
</script>

<template>
  <aside class="sources">
    <div class="sources-head">
      <strong>{{ t('plugins.marketplaces') }}</strong>
      <button
        type="button"
        class="icon-btn"
        :disabled="locked"
        :title="t('plugins.addMarketplace')"
        :aria-label="t('plugins.addMarketplace')"
        @click="emit('add')"
      >
        <Icon name="plus" />
      </button>
    </div>
    <ul class="sources-list">
      <li class="source" :class="{ active: !selected }">
        <button type="button" class="source-pick" @click="emit('pick', '')">{{ t('plugins.allMarketplaces') }}</button>
      </li>
      <li
        v-for="s in sources"
        :key="s.name"
        class="source"
        :class="{ active: selected === s.name }"
        :data-source="s.name"
      >
        <button type="button" class="source-pick" :title="s.location ?? s.name" @click="emit('pick', s.name)">
          <span class="source-text">{{ s.name }}</span>
          <span v-if="s.location" class="muted source-text">{{ s.location }}</span>
        </button>
        <span v-if="s.managed" class="icon-btn-group">
          <button
            type="button"
            class="icon-btn icon-btn-inline"
            :disabled="locked"
            :title="t('plugins.updateMarketplace')"
            :aria-label="t('plugins.updateMarketplace')"
            @click="emit('refresh', s.name)"
          >
            <Icon name="swap" :size="14" />
          </button>
          <button
            type="button"
            class="icon-btn icon-btn-inline danger"
            :disabled="locked"
            :title="t('plugins.removeMarketplace')"
            :aria-label="t('plugins.removeMarketplace')"
            @click="emit('remove', s.name)"
          >
            <Icon name="trash" :size="14" />
          </button>
        </span>
      </li>
    </ul>
  </aside>
</template>

<style scoped lang="scss">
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
.sources-list {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0 0.5rem 0.5rem;
  overflow-y: auto;
  list-style: none;
}
.source { display: flex; align-items: center; border-radius: 6px; color: var(--text); }
.source:hover { background: var(--panel-2); }
.source.active { background: var(--panel-2); color: var(--accent); }
.source-pick {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 0.4rem 0.5rem;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.source-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
