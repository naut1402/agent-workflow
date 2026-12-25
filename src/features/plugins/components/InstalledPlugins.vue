<script setup lang="ts">
import Icon from '../../../frontend/ui/Icon.vue'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import type { InstalledPlugin } from '../business/PluginManager'
import PluginList from './PluginList.vue'

defineProps<{ plugins: InstalledPlugin[]; loading: boolean; locked: boolean; pending: boolean }>()
const emit = defineEmits<{
  configure: [plugin: InstalledPlugin]
  toggle: [plugin: InstalledPlugin]
  uninstall: [plugin: InstalledPlugin]
}>()

const { t } = useI18nHelpers()

function toggleLabel(plugin: InstalledPlugin): string {
  return t(plugin.enabled ? 'plugins.disable' : 'plugins.enable')
}
</script>

<template>
  <PluginList :plugins="plugins" :loading="loading" :empty-text="t('plugins.emptyInstalled')">
    <template #actions="{ plugin }">
      <button
        v-if="plugin.hasOptions"
        type="button"
        class="icon-btn icon-btn-inline"
        :disabled="pending"
        :title="t('plugins.configure')"
        :aria-label="t('plugins.configure')"
        @click="emit('configure', plugin)"
      >
        <Icon name="pencil" />
      </button>
      <button
        type="button"
        class="icon-btn icon-btn-inline"
        :class="{ active: plugin.enabled }"
        :disabled="locked"
        :title="toggleLabel(plugin)"
        :aria-label="toggleLabel(plugin)"
        @click="emit('toggle', plugin)"
      >
        <Icon :name="plugin.enabled ? 'stop' : 'play'" />
      </button>
      <button
        type="button"
        class="icon-btn icon-btn-inline danger"
        :disabled="locked"
        :title="t('plugins.uninstall')"
        :aria-label="t('plugins.uninstall')"
        @click="emit('uninstall', plugin)"
      >
        <Icon name="trash" />
      </button>
    </template>
  </PluginList>
</template>
