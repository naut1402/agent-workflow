<script setup lang="ts">
import { onMounted, ref } from 'vue'
import CDialog from '../../../frontend/ui/CDialog.vue'
import { useApiAction } from '../../../frontend/composables/useApiAction'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import { isAbortError } from '../../../frontend/http/client'
import { addMarketplace } from '../scripts/pluginsApi'

const emit = defineEmits<{ close: []; added: [name: string] }>()

const { t } = useI18nHelpers()
const { pending, run } = useApiAction()
const source = ref('')
const error = ref('')
const input = ref<HTMLInputElement | null>(null)

onMounted(() => input.value?.focus())

async function submit() {
  const value = source.value.trim()
  if (!value) return
  error.value = ''
  await run(async (signal) => {
    try {
      const { name } = await addMarketplace(value, { signal })
      emit('added', name)
    } catch (err) {
      if (!isAbortError(err)) error.value = String((err as Error).message || err)
    }
  })
}
</script>

<template>
  <CDialog :title="t('plugins.addDialog.title')" :loading="pending" width="min(520px, 94vw)" @close="emit('close')">
    <form id="add-marketplace-form" @submit.prevent="submit">
      <div v-if="error" class="banner-danger" role="alert">{{ error }}</div>
      <label class="cfg-label">
        {{ t('plugins.addDialog.source') }}
        <input
          ref="input"
          v-model="source"
          class="cfg-input"
          :placeholder="t('plugins.addDialog.placeholder')"
          autocomplete="off"
          spellcheck="false"
        />
      </label>
      <p class="modal-hint">{{ t('plugins.addDialog.hint') }}</p>
    </form>

    <template #footer>
      <div class="modal-foot">
        <button type="button" class="btn-ghost" @click="emit('close')">{{ t('plugins.cancel') }}</button>
        <button type="submit" form="add-marketplace-form" class="btn-primary" :disabled="pending || !source.trim()">
          {{ t('plugins.addDialog.submit') }}
        </button>
      </div>
    </template>
  </CDialog>
</template>

<style scoped lang="scss">
.modal-hint { margin-top: 8px; }
</style>
