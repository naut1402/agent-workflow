// xem docs/automations/webhook.md §3
import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import {
  joinPath,
  mkdirSync,
  randomBytes,
  readTextFileSync,
  writeTextFileAtomicSync,
} from '../../../backend/lib/fileHelper.js'
import { automationRuntimeDir } from './runLedger.js'

const SECRET_BYTES = 32
const NO_SECRET_HASH = '0'.repeat(64)

const WebhookSecretFile = z.object({
  version: z.literal(1),
  secrets: z.record(
    z.object({
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      updatedAt: z.string(),
    }),
  ),
})
type WebhookSecretFile = z.infer<typeof WebhookSecretFile>

function secretFile(projectId: string): string {
  return joinPath(automationRuntimeDir(projectId), 'webhook-secrets.json')
}

function loadSecrets(projectId: string): WebhookSecretFile {
  try {
    const parsed = WebhookSecretFile.safeParse(JSON.parse(readTextFileSync(secretFile(projectId))))
    if (parsed.success) return parsed.data
  } catch {
    /* missing/corrupt → fresh */
  }
  return { version: 1, secrets: {} }
}

function saveSecrets(projectId: string, data: WebhookSecretFile): void {
  mkdirSync(automationRuntimeDir(projectId), { recursive: true })
  writeTextFileAtomicSync(secretFile(projectId), JSON.stringify(data, null, 2), { mode: 0o600 })
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

/** Sinh hoặc xoay secret — trả bản gốc đúng một lần, chỉ lưu SHA-256. */
export function rotateWebhookSecret(projectId: string, ruleId: string): string {
  const secret = randomBytes(SECRET_BYTES).toString('hex')
  const data = loadSecrets(projectId)
  data.secrets[ruleId] = { sha256: sha256Hex(secret), updatedAt: new Date().toISOString() }
  saveSecrets(projectId, data)
  return secret
}

export function verifyWebhookSecret(projectId: string, ruleId: string, token: string): boolean {
  const { secrets } = loadSecrets(projectId)
  const stored = Object.hasOwn(secrets, ruleId) ? secrets[ruleId].sha256 : NO_SECRET_HASH
  return timingSafeEqual(Buffer.from(sha256Hex(token), 'hex'), Buffer.from(stored, 'hex'))
}

/** Id các rule đã có secret. */
export function webhookSecretRuleIds(projectId: string): Set<string> {
  return new Set(Object.keys(loadSecrets(projectId).secrets))
}

export function removeWebhookSecret(projectId: string, ruleId: string): void {
  const data = loadSecrets(projectId)
  if (!Object.hasOwn(data.secrets, ruleId)) return
  delete data.secrets[ruleId]
  saveSecrets(projectId, data)
}
