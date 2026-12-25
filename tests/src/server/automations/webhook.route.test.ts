import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../../../../src/backend/apiServer.js'
import { createRegistryContext } from '../../../../src/backend/registry.js'
import { listTriggers, on, _resetEventBusForTest, _resetTriggersForTest } from '../../../../src/backend/events/index.js'
import type { DashboardEvent } from '../../../../src/backend/events/index.js'
import {
  bindAutomationRunner,
  type AutomationRunnerInput,
} from '../../../../src/features/automations/business/AutomationRunner.js'
import { runAutomation } from '../../../../src/features/automations/business/runAction.js'
import { getRuleState, listRuns, setRuleState } from '../../../../src/features/automations/business/runLedger.js'
import { WEBHOOK_MAX_BODY_BYTES } from '../../../../src/features/automations/business/webhookTrigger.js'

/** Webhook trigger qua HTTP — registry thật trên thư mục tạm, chỉ thay runner ở port `bindAutomationRunner`. */

const PROJECT = 'p1'
const WRONG_SECRET = 'a'.repeat(64)

let home: string
let root: string
let app: Awaited<ReturnType<typeof createApp>>
let calls: AutomationRunnerInput[]
let received: DashboardEvent[]
const prevEnv = {
  DEV_TEAM_DASHBOARD_HOME: process.env.DEV_TEAM_DASHBOARD_HOME,
  DASHBOARD_JWT_SECRET: process.env.DASHBOARD_JWT_SECRET,
}

beforeEach(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'automations-hookhome-'))
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'automations-hookroot-'))
  process.env.DEV_TEAM_DASHBOARD_HOME = home
  delete process.env.DASHBOARD_JWT_SECRET
  fs.writeFileSync(
    path.join(home, 'projects.json'),
    JSON.stringify({
      version: 1,
      projects: [{ id: PROJECT, name: 'P1', kind: 'local', path: root, addedAt: new Date().toISOString(), default: true }],
    }),
  )
  _resetEventBusForTest()
  _resetTriggersForTest()
  calls = []
  received = []
  on('webhook.received', (e) => {
    received.push(e)
  })
  app = await createApp(createRegistryContext())
  bindAutomationRunner((input) => {
    calls.push(input)
    return { runId: 'run-1' }
  })
})

afterEach(() => {
  for (const [key, value] of Object.entries(prevEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  bindAutomationRunner(async () => undefined)
  _resetEventBusForTest()
  _resetTriggersForTest()
  fs.rmSync(home, { recursive: true, force: true })
  fs.rmSync(root, { recursive: true, force: true })
})

const WEBHOOK_TRIGGERS = [{ kind: 'webhook' }]
const EVENT_TRIGGERS = [{ kind: 'event', eventType: 'job.failed' }]
const ACTIONS = [{ kind: 'runTask', mode: 'create', prompt: 'p' }]

function api(method: string, pathname: string, body?: unknown, query = `?project=${PROJECT}`) {
  return app.request(`${pathname}${query}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function createRule(over: Record<string, unknown> = {}): Promise<string> {
  const res = await api('POST', '/api/automations', {
    name: 'Hook rule',
    triggers: WEBHOOK_TRIGGERS,
    actions: ACTIONS,
    ...over,
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as any).automation.id
}

async function rotate(id: string): Promise<{ secret: string; url: string }> {
  const res = await api('POST', `/api/automations/${id}/webhook-secret`)
  expect(res.status).toBe(200)
  return (await res.json()) as any
}

function hook(id: string, secret: string | null, init: { body?: string; headers?: Record<string, string> } = {}) {
  return app.request(`/api/hooks/${PROJECT}/${id}`, {
    method: 'POST',
    headers: {
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
      ...init.headers,
    },
    ...(init.body === undefined ? {} : { body: init.body }),
  })
}

async function waitFor(cond: () => boolean, timeoutMs = 10_000): Promise<void> {
  const started = Date.now()
  while (!cond()) {
    if (Date.now() - started > timeoutMs) throw new Error('waitFor timeout')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

function filesUnder(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name))
}

describe('nhận webhook hợp lệ', () => {
  test('đúng secret → 202 kèm runId, runner nhận source webhook và body', async () => {
    const id = await createRule()
    const { secret, url } = await rotate(id)
    expect(url).toBe(`/api/hooks/${PROJECT}/${id}`)

    const res = await hook(id, secret, { body: JSON.stringify({ ref: 'main' }) })

    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ accepted: true, runId: 'run-1' })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      root,
      projectId: PROJECT,
      source: 'webhook',
      triggerId: 't1',
      webhook: { body: { ref: 'main' } },
    })
    expect(calls[0].rule.id).toBe(id)
  })

  test('header X-Webhook-Token tương đương Bearer; body rỗng được chấp nhận', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)

    const res = await hook(id, null, { headers: { 'X-Webhook-Token': secret } })

    expect(res.status).toBe(202)
    expect(calls[0].webhook).toEqual({ body: null })
  })

  test('phát webhook.received với payload tối thiểu, không có body hay secret', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)

    await hook(id, secret, { body: JSON.stringify({ note: 'riêng tư' }) })

    expect(received.map((e) => e.payload)).toEqual([{ projectId: PROJECT, automationId: id, triggerId: 't1' }])
  })

  test('không đi qua JWT dashboard, còn API quản lý secret thì có', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)
    process.env.DASHBOARD_JWT_SECRET = 'b'.repeat(32)

    expect((await hook(id, secret)).status).toBe(202)
    expect((await api('POST', `/api/automations/${id}/webhook-secret`)).status).toBe(401)
  })
})

describe('từ chối', () => {
  test('thiếu / sai secret, rule hoặc project không tồn tại → cùng một 401', async () => {
    const id = await createRule()
    await rotate(id)
    const noSecretId = await createRule({ name: 'No secret' })

    const responses = [
      await hook(id, null),
      await hook(id, WRONG_SECRET),
      await hook(noSecretId, WRONG_SECRET),
      await hook('khong-co', WRONG_SECRET),
      await hook('constructor', WRONG_SECRET),
      await app.request(`/api/hooks/khac/${id}`, { method: 'POST', headers: { Authorization: `Bearer ${WRONG_SECRET}` } }),
    ]

    for (const res of responses) {
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'unauthorized' })
    }
    expect(calls).toHaveLength(0)
    expect(received).toHaveLength(0)
  })

  test('rule đang tắt → 404 dù đúng secret', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)
    await api('POST', `/api/automations/${id}/toggle`, { enabled: false })

    expect((await hook(id, secret)).status).toBe(404)
    expect(calls).toHaveLength(0)
  })

  test('rule không còn trigger webhook → 404 dù đúng secret', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)
    await api('PUT', `/api/automations/${id}`, {
      name: 'Hook rule',
      enabled: true,
      triggers: EVENT_TRIGGERS,
      actions: ACTIONS,
    })

    expect((await hook(id, secret)).status).toBe(404)
    expect(calls).toHaveLength(0)
  })

  test('rule đang inFlight → 409 busy, không chạy chồng và không phát event', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)
    setRuleState(PROJECT, id, { lastRunAt: null, lastOutcome: null, inFlight: true })

    const res = await hook(id, secret)

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'busy' })
    expect(calls).toHaveLength(0)
    expect(received).toHaveLength(0)
  })

  test('body vượt 256 KiB → 413, đúng 256 KiB thì nhận', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)
    const jsonOfSize = (bytes: number) => JSON.stringify('x'.repeat(bytes - 2))

    expect((await hook(id, secret, { body: jsonOfSize(WEBHOOK_MAX_BODY_BYTES + 1) })).status).toBe(413)
    expect(calls).toHaveLength(0)
    expect((await hook(id, secret, { body: jsonOfSize(WEBHOOK_MAX_BODY_BYTES) })).status).toBe(202)
  })

  test('JSON hỏng → 400; content-type khác JSON → 415', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)

    expect((await hook(id, secret, { body: '{hỏng' })).status).toBe(400)
    expect((await hook(id, secret, { body: 'a=1', headers: { 'Content-Type': 'text/plain' } })).status).toBe(415)
    expect(calls).toHaveLength(0)
  })
})

describe('vòng đời secret', () => {
  test('secret gốc không nằm trong file nào — kể cả YAML rule', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)

    expect(secret).toMatch(/^[0-9a-f]{64}$/)
    const files = [...filesUnder(root), ...filesUnder(home)]
    expect(files.some((f) => f.endsWith(`${id}.yaml`))).toBe(true)
    expect(files.some((f) => f.endsWith('webhook-secrets.json'))).toBe(true)
    for (const file of files) expect(fs.readFileSync(file, 'utf8')).not.toContain(secret)
  })

  test('xoay secret làm secret cũ hết hiệu lực ngay', async () => {
    const id = await createRule()
    const first = await rotate(id)
    const second = await rotate(id)

    expect(second.secret).not.toBe(first.secret)
    expect((await hook(id, first.secret)).status).toBe(401)
    expect((await hook(id, second.secret)).status).toBe(202)
  })

  test('xoá rule xoá luôn secret — rule mới trùng id không thừa hưởng', async () => {
    const id = await createRule()
    const { secret } = await rotate(id)
    await api('DELETE', `/api/automations/${id}`)
    const secretFile = path.join(home, 'automations', PROJECT, 'webhook-secrets.json')
    expect(JSON.parse(fs.readFileSync(secretFile, 'utf8')).secrets).toEqual({})

    expect(await createRule()).toBe(id)
    expect((await hook(id, secret)).status).toBe(401)
  })

  test('request không kèm ?project= dùng id của project mặc định', async () => {
    const id = await createRule()
    const res = await api('POST', `/api/automations/${id}/webhook-secret`, undefined, '')
    const { secret, url } = (await res.json()) as any

    expect(url).toBe(`/api/hooks/${PROJECT}/${id}`)
    expect((await hook(id, secret)).status).toBe(202)
  })

  test('chỉ sinh secret cho rule có trigger webhook', async () => {
    const id = await createRule({ name: 'Event rule', triggers: EVENT_TRIGGERS })

    expect((await api('POST', `/api/automations/${id}/webhook-secret`)).status).toBe(400)
    expect((await api('POST', '/api/automations/khong-co/webhook-secret')).status).toBe(404)
  })

  test('danh sách rule báo configured + url, không lộ hash', async () => {
    const id = await createRule()
    await createRule({ name: 'Event rule', triggers: EVENT_TRIGGERS })
    // Thứ tự liệt kê rule theo thứ tự file của hệ điều hành — tra theo id.
    const snapshot = async () => {
      const { automations } = (await (await api('GET', '/api/automations')).json()) as any
      return {
        hook: automations.find((r: any) => r.id === id)?.webhook,
        others: automations.filter((r: any) => r.id !== id).map((r: any) => r.webhook),
      }
    }
    const url = `/api/hooks/${PROJECT}/${id}`

    expect(await snapshot()).toEqual({ hook: { configured: false, url }, others: [undefined] })
    await rotate(id)
    expect(await snapshot()).toEqual({ hook: { configured: true, url }, others: [undefined] })
  })

  test('trigger registry ghi nhận kind webhook', async () => {
    const id = await createRule()

    expect(listTriggers().find((r) => r.id === `${PROJECT}:${id}:t1`)?.kind).toBe('webhook')
  })
})

describe('runner thật', () => {
  test('biến {{trigger.body.…}} được thay trong input của action', async () => {
    bindAutomationRunner(runAutomation)
    const id = await createRule({
      actions: [
        {
          kind: 'httpRequest',
          method: 'POST',
          url: 'https://127.0.0.1/{{trigger.body.repo.name}}',
          body: '{{trigger.kind}} {{trigger.body.commits.0.id}} {{trigger.body.missing}}',
        },
      ],
    })
    const { secret } = await rotate(id)

    const res = await hook(id, secret, { body: JSON.stringify({ repo: { name: 'demo' }, commits: [{ id: 'c1' }] }) })
    const { runId } = (await res.json()) as any
    await waitFor(() => getRuleState(PROJECT, id).inFlight === false)

    const run = listRuns(PROJECT).find((r) => r.runId === runId)
    expect(run).toMatchObject({ source: 'webhook', triggerKind: 'webhook', triggerId: 't1' })
    expect(run?.steps?.[0].input).toMatchObject({
      url: 'https://127.0.0.1/demo',
      body: 'webhook c1 {{trigger.body.missing}}',
    })
  })
})
