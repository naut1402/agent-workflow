import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../../../../../src/backend/apiServer.js'
import type { RegistryContext } from '../../../../../src/backend/http/types.js'
import { on, _resetEventBusForTest, type DashboardEvent } from '../../../../../src/backend/events/index.js'
import { resetLogDriver, setLogDriver } from '../../../../../src/backend/log/index.js'
import { AuditLogEntry, type LogEntry } from '../../../../../src/shared/log/schema.js'
import { ClaudeCliPluginManager } from '../../../../../src/features/plugins/business/ClaudeCliPluginManager.js'
import { setPluginManager } from '../../../../../src/features/plugins/business/index.js'

const FAKE_CLI = path.join(import.meta.dir, 'fakeClaude.mjs')
const SECRET = 's'.repeat(40)

let base: string
let configDir: string
let app: Awaited<ReturnType<typeof createApp>>
let changes = 0
let events: DashboardEvent[] = []
const logEntries: LogEntry[] = []
const prevHome = process.env.DEV_TEAM_DASHBOARD_HOME
const prevMode = process.env.DASHBOARD_PLUGINS_MODE

function fakeCtx(): RegistryContext {
  return {
    defaultRoot: base,
    resolveProjectRoot: () => base,
    registry: {
      list: () => ({ projects: [], defaultId: null }),
      get: () => null,
      add: () => ({ ok: false, status: 400, error: 'stub' }) as any,
      remove: () => ({ ok: false, status: 400, error: 'stub' }) as any,
      validateProjectPath: (() => ({ ok: false, status: 400, error: 'stub' })) as any,
      seedDefault: () => null,
    },
  }
}

function useFakeCli(over: Partial<ConstructorParameters<typeof ClaudeCliPluginManager>[0]> = {}) {
  setPluginManager(
    new ClaudeCliPluginManager({
      cliPath: process.execPath,
      prefixArgs: [FAKE_CLI],
      configDir,
      workDir: path.join(base, 'work'),
      onChanged: () => {
        changes++
      },
      ...over,
    }),
  )
}

function calls(): { argv: string[]; stdin: string | null }[] {
  const file = path.join(configDir, 'calls.jsonl')
  if (!fs.existsSync(file)) return []
  return fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}

function send(method: string, pathname: string, body?: unknown) {
  return app.request(pathname, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function json(res: Response | Promise<Response>): Promise<any> {
  return (await res).json()
}

beforeAll(async () => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'dtd-plugins-api-'))
  process.env.DEV_TEAM_DASHBOARD_HOME = path.join(base, 'home')
  delete process.env.DASHBOARD_PLUGINS_MODE
  app = await createApp(fakeCtx())
  setLogDriver({
    append: async (entry) => {
      logEntries.push(entry)
    },
    query: async () => [],
  })
  for (const type of ['entity.created', 'entity.updated', 'entity.deleted']) on(type, (e) => void events.push(e))
})

beforeEach(() => {
  configDir = fs.mkdtempSync(path.join(base, 'claude-'))
  fs.mkdirSync(path.join(configDir, 'plugins'))
  events = []
  logEntries.length = 0
  changes = 0
  useFakeCli()
})

afterAll(() => {
  setPluginManager(null)
  resetLogDriver()
  _resetEventBusForTest()
  if (prevHome === undefined) delete process.env.DEV_TEAM_DASHBOARD_HOME
  else process.env.DEV_TEAM_DASHBOARD_HOME = prevHome
  if (prevMode === undefined) delete process.env.DASHBOARD_PLUGINS_MODE
  else process.env.DASHBOARD_PLUGINS_MODE = prevMode
  fs.rmSync(base, { recursive: true, force: true })
})

describe('marketplace', () => {
  test('thêm → liệt kê → cập nhật → xoá; argv đúng, không lộ đường dẫn cài', async () => {
    const added = await send('POST', '/api/plugins/marketplaces', { source: 'acme/tools' })
    expect(added.status).toBe(200)
    expect(await added.json()).toEqual({ name: 'tools' })

    expect(await json(send('GET', '/api/plugins/marketplaces'))).toEqual({
      marketplaces: [{ name: 'tools', source: 'github', location: 'acme/tools' }],
    })
    expect((await send('POST', '/api/plugins/marketplaces/tools/update')).status).toBe(200)
    expect((await send('DELETE', '/api/plugins/marketplaces/tools')).status).toBe(200)

    expect(calls().map((c) => c.argv)).toEqual([
      ['plugin', 'marketplace', 'add', '--json', '--scope', 'user', '--', 'acme/tools'],
      ['plugin', 'marketplace', 'list', '--json'],
      ['plugin', 'marketplace', 'update', '--json', '--', 'tools'],
      ['plugin', 'marketplace', 'remove', '--json', '--', 'tools'],
    ])
    expect(changes).toBe(3)
    expect(events.map((e) => [e.type, e.payload])).toEqual([
      ['entity.created', { entity: 'plugin-marketplace', id: 'tools', projectId: null, detail: { action: 'add' } }],
      ['entity.updated', { entity: 'plugin-marketplace', id: 'tools', projectId: null, detail: { action: 'update' } }],
      ['entity.deleted', { entity: 'plugin-marketplace', id: 'tools', projectId: null, detail: { action: 'remove' } }],
    ])
  })

  test.each([
    'https://example.com/team/market.git',
    'https://example.com/marketplace.json?ref=main&x=$(whoami)',
  ])('URL https tới CLI nguyên văn, không qua shell: %s', async (source) => {
    expect((await send('POST', '/api/plugins/marketplaces', { source })).status).toBe(200)
    expect(calls()[0].argv.at(-1)).toBe(source)
  })

  test.each([
    '',
    './local',
    '../up',
    '/etc/plugins',
    'C:\\plugins',
    'C:/plugins',
    '~/plugins',
    'file:///etc/plugins',
    'http://example.com/x.git',
    'ssh://git@example.com/x.git',
    'git@github.com:acme/tools.git',
    '--scope',
    '-x/y',
    'acme/..',
    'acme/tools/extra',
    'acme/tools\n--evil',
    'https://example.com/a\u0000b',
    'https://example.com/a b',
    'https://user:pw@example.com/x.git',
    'https://localhost/x.git',
    'https://192.168.1.4/x.git',
    'https://[::1]/x.git',
    'https://',
  ])('từ chối nguồn %j trước khi gọi CLI', async (source) => {
    expect((await send('POST', '/api/plugins/marketplaces', { source })).status).toBe(400)
    expect(calls()).toEqual([])
  })

  test('CLI lỗi → 502 một dòng ngắn, không lộ thư mục cấu hình hay mật khẩu trong URL', async () => {
    const res = await send('POST', '/api/plugins/marketplaces', { source: 'nobody/missing' })
    expect(res.status).toBe(502)
    const { error } = await res.json()
    expect(error).toStartWith('Failed to clone into ~')
    expect(error).toEndWith('from https://example.com/x.git')
    expect(error).not.toContain(configDir)
    expect(events).toEqual([])
    expect(changes).toBe(0)
  })

  test('CLI treo → 502 hết thời gian chờ', async () => {
    useFakeCli({ timeoutMs: 1500 })
    const res = await send('POST', '/api/plugins/marketplaces', { source: 'nobody/hang' })
    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain('timed out')
  })

  test('không có CLI → 502', async () => {
    useFakeCli({ cliPath: path.join(base, 'no-such-claude'), prefixArgs: [] })
    const res = await send('GET', '/api/plugins/marketplaces')
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'cannot run the claude CLI' })
  })
})

describe('plugin', () => {
  test('danh sách bỏ plugin dựng sẵn và scope khác user; lọc theo marketplace, từ khoá, limit', async () => {
    await send('POST', '/api/plugins/install', { plugin: 'memory@demo' })
    const all = await json(send('GET', '/api/plugins'))
    expect(all.installed).toEqual([
      {
        id: 'memory@demo',
        name: 'memory',
        marketplace: 'demo',
        version: '1.2.3',
        description: null,
        enabled: true,
        hasOptions: true,
      },
    ])
    expect(all.total).toBe(3)
    expect(all.catalogs).toEqual([
      { name: 'demo', count: 2 },
      { name: 'other', count: 1 },
    ])

    const demo = await json(send('GET', '/api/plugins?marketplace=demo&limit=1'))
    expect(demo.available.map((p: any) => p.id)).toEqual(['alpha@demo'])
    expect(demo.total).toBe(2)

    const found = await json(send('GET', `/api/plugins?q=${encodeURIComponent('GHI NHỚ')}`))
    expect(found.available.map((p: any) => p.id)).toEqual(['alpha@demo'])
    expect((await send('GET', '/api/plugins?limit=0')).status).toBe(400)
  })

  test('danh sách được giữ lại giữa các lần đọc, thao tác ghi làm mới', async () => {
    const lists = () => calls().filter((c) => c.argv[1] === 'list').length
    await send('GET', '/api/plugins')
    await send('GET', '/api/plugins?q=a')
    expect(lists()).toBe(1)
    await send('POST', '/api/plugins/install', { plugin: 'alpha@demo' })
    await send('GET', '/api/plugins')
    expect(lists()).toBe(2)
  })

  test('cài → tắt → bật → gỡ: argv, event và audit', async () => {
    for (const action of ['install', 'disable', 'enable', 'uninstall']) {
      const res = await send('POST', `/api/plugins/${action}`, { plugin: 'alpha@demo' })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ plugin: 'alpha@demo' })
    }
    expect(calls().map((c) => c.argv)).toEqual(
      ['install', 'disable', 'enable', 'uninstall'].map((cmd) => [
        'plugin',
        cmd,
        '--json',
        '--scope',
        'user',
        '--',
        'alpha@demo',
      ]),
    )
    expect(events.map((e) => [e.type, (e.payload.detail as any).action])).toEqual([
      ['entity.created', 'install'],
      ['entity.updated', 'disable'],
      ['entity.updated', 'enable'],
      ['entity.deleted', 'uninstall'],
    ])
    const audits = logEntries.filter((e) => e.type === 'audit')
    expect(audits).toHaveLength(4)
    for (const entry of audits) expect(AuditLogEntry.safeParse(entry).success).toBe(true)
  })

  test.each(['alpha', '-x@demo', 'alpha@', 'alpha@de mo', 'a/b@demo', 'alpha@demo\n'])(
    'từ chối id %j',
    async (plugin) => {
      expect((await send('POST', '/api/plugins/install', { plugin })).status).toBe(400)
      expect(calls()).toEqual([])
    },
  )

  test('gỡ plugin chưa cài → 502 kèm thông điệp của CLI', async () => {
    const res = await send('POST', '/api/plugins/uninstall', { plugin: 'alpha@demo' })
    expect(res.status).toBe(502)
    expect((await res.json()).error).toBe('Plugin "alpha@demo" is not installed')
  })
})

describe('option', () => {
  test('giá trị đi qua stdin; option nhạy cảm chỉ trả set, không trả giá trị', async () => {
    const values = { hub_url: 'https://hub.example', token: SECRET }
    const saved = await send('PUT', '/api/plugins/options', { plugin: 'alpha@demo', values })
    expect(saved.status).toBe(200)

    const [call] = calls()
    expect(call.argv).toEqual(['plugin', 'configure', '--json', '--values-stdin', '--', 'alpha@demo'])
    expect(JSON.parse(call.stdin!)).toEqual(values)

    const res = await send('GET', '/api/plugins/options?plugin=alpha@demo')
    const text = await res.text()
    expect(text).not.toContain(SECRET)
    const { options } = JSON.parse(text)
    expect(options.find((o: any) => o.key === 'hub_url')).toMatchObject({ set: true, value: 'https://hub.example' })
    expect(options.find((o: any) => o.key === 'token')).toMatchObject({ sensitive: true, set: true, value: null })
    expect(options.find((o: any) => o.key === 'flag')).toMatchObject({ set: false, choices: ['true', 'false'] })

    expect(JSON.stringify([events, logEntries])).not.toContain(SECRET)
    expect(events).toHaveLength(1)
  })

  test('CLI nhắc lại giá trị trong lỗi → bị che', async () => {
    const res = await send('PUT', '/api/plugins/options', { plugin: 'alpha@demo', values: { nope: SECRET } })
    expect(res.status).toBe(502)
    expect((await res.json()).error).toBe('No option "nope" (got ***)')
  })

  test.each([{}, { token: 'a\nb' }, { '-x': 'a' }, { token: 1 }])('từ chối values %j', async (values) => {
    expect((await send('PUT', '/api/plugins/options', { plugin: 'alpha@demo', values })).status).toBe(400)
    expect(calls()).toEqual([])
  })
})

describe('status', () => {
  test('ghi được: mode theo biến môi trường, không để lại file thử', async () => {
    expect(await json(send('GET', '/api/plugins/status'))).toEqual({ mode: 'host', writable: true })
    process.env.DASHBOARD_PLUGINS_MODE = 'managed'
    try {
      expect(await json(send('GET', '/api/plugins/status'))).toEqual({ mode: 'managed', writable: true })
    } finally {
      delete process.env.DASHBOARD_PLUGINS_MODE
    }
    expect(fs.readdirSync(path.join(configDir, 'plugins'))).toEqual([])
  })

  test('không ghi được → writable false, thao tác ghi trả 409 và không gọi CLI', async () => {
    const blocked = path.join(base, 'blocked')
    fs.mkdirSync(blocked, { recursive: true })
    fs.writeFileSync(path.join(blocked, 'plugins'), '')
    useFakeCli({ configDir: blocked })
    expect(await json(send('GET', '/api/plugins/status'))).toEqual({ mode: 'host', writable: false })
    expect((await send('POST', '/api/plugins/install', { plugin: 'alpha@demo' })).status).toBe(409)
    expect((await send('POST', '/api/plugins/marketplaces', { source: 'acme/tools' })).status).toBe(409)
    expect(fs.existsSync(path.join(blocked, 'calls.jsonl'))).toBe(false)
  })
})

test('method không khai → 405', async () => {
  expect((await send('PATCH', '/api/plugins')).status).toBe(405)
})
