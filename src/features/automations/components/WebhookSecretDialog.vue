<script setup lang="ts">
import { computed } from 'vue'
import { useCopyText } from '../../../frontend/composables/useCopyText'
import { useI18nHelpers } from '../../../frontend/composables/useI18nHelpers'
import CDialog from '../../../frontend/ui/CDialog.vue'
import Icon from '../../../frontend/ui/Icon.vue'

const props = defineProps<{
  ruleName: string
  /** Path webhook do server trả — null khi project chưa đăng ký. */
  path: string | null
  configured: boolean
  /** Secret vừa sinh — rỗng khi chưa sinh trong lần mở này. */
  secret: string
  busy: boolean
  error: string
}>()

const emit = defineEmits<{ close: []; rotate: [] }>()

const { t } = useI18nHelpers()
const { copyFlash, copyText } = useCopyText()

const fullUrl = computed(() => (props.path ? `${window.location.origin}${props.path}` : ''))

function onRotate(): void {
  if (props.configured && !confirm(t('automations.webhook.rotateConfirm'))) return
  emit('rotate')
}
</script>

<template>
  <CDialog
    class="webhook-secret"
    :title="t('automations.webhook.title', { name: props.ruleName })"
    :loading="props.busy"
    width="min(560px, calc(100vw - 32px))"
    @close="emit('close')"
  >
    <p v-if="!fullUrl" class="webhook-error">{{ t('automations.webhook.notRegistered') }}</p>
    <template v-else>
      <div class="webhook-field">
        <span class="webhook-label">{{ t('automations.webhook.url') }}</span>
        <div class="webhook-value">
          <code class="webhook-url">{{ fullUrl }}</code>
          <button
            type="button"
            class="icon-btn icon-btn-inline"
            :title="t('automations.webhook.copyUrl')"
            :aria-label="t('automations.webhook.copyUrl')"
            @click="copyText(fullUrl)"
          >
            <Icon name="copy" :size="14" />
          </button>
        </div>
        <span class="webhook-hint">{{ t('automations.webhook.usage') }}</span>
      </div>

      <div v-if="props.secret" class="webhook-field">
        <span class="webhook-label">{{ t('automations.webhook.secret') }}</span>
        <div class="webhook-value">
          <code class="webhook-secret-value">{{ props.secret }}</code>
          <button
            type="button"
            class="icon-btn icon-btn-inline"
            :title="t('automations.webhook.copySecret')"
            :aria-label="t('automations.webhook.copySecret')"
            @click="copyText(props.secret)"
          >
            <Icon name="copy" :size="14" />
          </button>
        </div>
        <span class="webhook-hint">{{ t('automations.webhook.secretOnce') }}</span>
      </div>
      <p v-else class="webhook-hint">
        {{ t(props.configured ? 'automations.webhook.configured' : 'automations.webhook.notConfigured') }}
      </p>
    </template>

    <p v-if="copyFlash" class="webhook-flash" role="status">{{ copyFlash }}</p>
    <p v-if="props.error" class="webhook-error">{{ props.error }}</p>

    <template #footer>
      <div class="modal-foot">
        <button type="button" class="btn-ghost" @click="emit('close')">{{ t('automations.webhook.close') }}</button>
        <button type="button" class="btn-primary webhook-rotate" :disabled="!fullUrl || props.busy" @click="onRotate">
          {{ t(props.configured ? 'automations.webhook.rotate' : 'automations.webhook.generate') }}
        </button>
      </div>
    </template>
  </CDialog>
</template>

<style scoped lang="scss">
.webhook-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0 0 12px;
}

.webhook-label {
  color: var(--muted);
  font-size: 12px;
}

.webhook-hint {
  color: var(--muted);
  font-size: 11px;
  margin: 2px 0 0;
}

.webhook-value {
  align-items: center;
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: 6px;
  display: flex;
  gap: 8px;
  padding: 6px 8px;

  code {
    flex: 1;
    font-family: var(--font-mono, monospace);
    font-size: 12px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
}

.webhook-flash {
  color: var(--accent);
  font-size: 12px;
  margin: 4px 0 0;
}

.webhook-error {
  color: var(--danger);
  font-size: 12px;
  margin: 4px 0 8px;
}
</style>
