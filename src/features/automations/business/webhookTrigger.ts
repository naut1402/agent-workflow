// xem docs/automations/webhook.md §2
import { emit } from '../../../backend/events/index.js'
import { loadRegistry } from '../../../backend/registry.js'
import {
  AUTOMATION_ID_PATTERN,
  type AutomationRuleRecord,
  type AutomationTrigger,
} from '../schemas/automation.js'
import { getBoundAutomationRunner } from './AutomationRunner.js'
import { getAutomation } from './rules.js'
import { getRuleState } from './runLedger.js'
import { verifyWebhookSecret } from './webhookSecret.js'

export const WEBHOOK_MAX_BODY_BYTES = 256 * 1024

export interface WebhookTarget {
  root: string
  projectId: string
  rule: AutomationRuleRecord
  triggerId: string
}

export interface WebhookRejection {
  status: number
  error: string
}

export function webhookPath(projectId: string, ruleId: string): string {
  return `/api/hooks/${projectId}/${ruleId}`
}

export function webhookTriggerOf(rule: AutomationRuleRecord): AutomationTrigger | undefined {
  return rule.triggers.find((t) => t.kind === 'webhook')
}

/** Xác thực trước, tra rule sau: sai secret luôn nhận cùng một 401 dù rule có tồn tại hay không. */
export function resolveWebhookTarget(
  projectId: string,
  ruleId: string,
  token: string | null,
): WebhookTarget | WebhookRejection {
  const project = loadRegistry().projects.find((p) => p.id === projectId)
  if (!project || !token || !AUTOMATION_ID_PATTERN.test(ruleId) || !verifyWebhookSecret(project.id, ruleId, token)) {
    return { status: 401, error: 'unauthorized' }
  }

  const rule = getAutomation(project.path, ruleId)
  const trigger = rule?.enabled ? webhookTriggerOf(rule) : undefined
  if (!rule || !trigger) return { status: 404, error: 'webhook not found' }

  return { root: project.path, projectId: project.id, rule, triggerId: trigger.id ?? '' }
}

/** Kích hoạt rule rồi mới phát event, để rule nghe `webhook.received` của chính nó thấy `inFlight` và bỏ qua. */
export async function startWebhookRun(
  target: WebhookTarget,
  body: unknown,
): Promise<{ accepted: true; runId?: string } | WebhookRejection> {
  const { root, projectId, rule, triggerId } = target
  if (getRuleState(projectId, rule.id).inFlight) return { status: 409, error: 'busy' }

  let run: unknown
  try {
    run = await getBoundAutomationRunner()({
      root,
      projectId,
      rule,
      source: 'webhook',
      triggerId,
      webhook: { body },
    })
  } catch (err) {
    console.warn(`[automations] webhook run failed for ${projectId}:${rule.id}:`, err)
    return { status: 500, error: 'failed to start automation' }
  }

  emit('webhook.received', { projectId, automationId: rule.id, triggerId })
  const runId = (run as { runId?: unknown } | undefined)?.runId
  return { accepted: true, ...(typeof runId === 'string' ? { runId } : {}) }
}
