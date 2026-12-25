<script setup lang="ts">
import { computed } from 'vue'
import Icon from '../../../frontend/ui/Icon.vue'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import type { PluginSummary } from '../business/PluginManager'
import PluginList from './PluginList.vue'

const props = defineProps<{ plugins: PluginSummary[]; total: number; loading: boolean; locked: boolean }>()
const emit = defineEmits<{ install: [plugin: PluginSummary] }>()

const { t } = useI18nHelpers()
const truncated = computed(() => props.plugins.length > 0 && props.total > props.plugins.length)
</script>

<template>
  <PluginList :plugins="plugins" :loading="loading" :empty-text="t('plugins.emptyAvailable')">
    <template #actions="{ plugin }">
      <button
        type="button"
        class="icon-btn icon-btn-inline"
        :disabled="locked"
        :title="t('plugins.install')"
        :aria-label="t('plugins.install')"
        @click="emit('install', plugin)"
      >
        <Icon name="download" />
      </button>
    </template>
    <template #footer>
      <li v-if="truncated" class="muted truncated">
        {{ t('plugins.truncated', { shown: plugins.length, total }) }}
      </li>
    </template>
  </PluginList>
</template>

<style scoped lang="scss">
.truncated { padding: 1rem; text-align: center; }
</style>
