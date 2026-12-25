<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import CDialog from '../../../frontend/ui/CDialog.vue'
import CSelect from '../../../frontend/ui/CSelect.vue'
import { useApiAction } from '../../../frontend/composables/useApiAction'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import { isAbortError } from '../../../frontend/http/client'
import type { PluginOption } from '../business/PluginManager'
import { fetchPluginOptions, savePluginOptions } from '../scripts/pluginsApi'

const props = defineProps<{ plugin: string; writable: boolean }>()
const emit = defineEmits<{ close: []; saved: [] }>()

const { t } = useI18nHelpers()
const { pending, run } = useApiAction()
const options = ref<PluginOption[]>([])
const values = ref<Record<string, string>>({})
const loaded = ref(false)
const error = ref('')

const changed = computed(() =>
  Object.fromEntries(
    options.value
      .filter((o) => values.value[o.key] !== (o.value ?? ''))
      .map((o) => [o.key, values.value[o.key]]),
  ),
)
const canSave = computed(() => props.writable && !pending.value && Object.keys(changed.value).length > 0)

function perform(action: (signal: AbortSignal) => Promise<void>) {
  error.value = ''
  return run(async (signal) => {
    try {
      await action(signal)
    } catch (err) {
      if (!isAbortError(err)) error.value = String((err as Error).message || err)
    }
  })
}

onMounted(() =>
  perform(async (signal) => {
    const data = await fetchPluginOptions(props.plugin, { signal })
    options.value = data.options
    values.value = Object.fromEntries(data.options.map((o) => [o.key, o.value ?? '']))
    loaded.value = true
  }),
)

async function save() {
  if (!canSave.value) return
  await perform(async (signal) => {
    await savePluginOptions(props.plugin, changed.value, { signal })
    emit('saved')
  })
}

function placeholder(option: PluginOption): string {
  if (!option.sensitive) return ''
  return option.set ? t('plugins.optionsDialog.secretSet') : t('plugins.optionsDialog.secretUnset')
}
</script>

<template>
  <CDialog
    :title="t('plugins.optionsDialog.title', { plugin })"
    :loading="pending"
    width="min(560px, 94vw)"
    @close="emit('close')"
  >
    <form id="plugin-options-form" class="options-form" autocomplete="off" @submit.prevent="save">
      <div v-if="error" class="banner-danger" role="alert">{{ error }}</div>
      <p v-if="loaded && !options.length" class="modal-hint">{{ t('plugins.optionsDialog.empty') }}</p>
      <div v-for="o in options" :key="o.key" class="cfg-label" :data-option="o.key">
        <label :for="`plugin-option-${o.key}`">
          {{ o.title }}<span v-if="o.required" class="required" :title="t('plugins.optionsDialog.required')"> *</span>
        </label>
        <CSelect
          v-if="o.choices.length"
          v-model="values[o.key]"
          :options="o.choices.map((c) => ({ value: c, label: c }))"
          :aria-label="o.title"
        />
        <input
          v-else
          :id="`plugin-option-${o.key}`"
          v-model="values[o.key]"
          class="cfg-input"
          :type="o.sensitive ? 'password' : 'text'"
          :placeholder="placeholder(o)"
          :autocomplete="o.sensitive ? 'new-password' : 'off'"
          spellcheck="false"
        />
        <span v-if="o.description" class="modal-hint">{{ o.description }}</span>
      </div>
    </form>

    <template #footer>
      <div class="modal-foot">
        <button type="button" class="btn-ghost" @click="emit('close')">{{ t('plugins.cancel') }}</button>
        <button type="submit" form="plugin-options-form" class="btn-primary" :disabled="!canSave">
          {{ t('plugins.optionsDialog.save') }}
        </button>
      </div>
    </template>
  </CDialog>
</template>

<style scoped lang="scss">
.options-form { display: flex; flex-direction: column; gap: 14px; }
.required { color: var(--danger); }
</style>
