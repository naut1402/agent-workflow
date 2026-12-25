// Transport MCP qua HTTP + nhóm tool gọi REST, trên tiến trình standalone thật.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { DashboardMcpServer } from '../../mcp/DashboardMcpServer'
import { RemoteDashboardMcpServer } from '../../mcp/RemoteDashboardMcpServer'
import { publicJob } from '../../mcp/tools/JobTools'

const REPO_ROOT = path.resolve(import.meta.dir, '..', '..')
const TOKEN = 'a'.repeat(40)
const OPERATE_TOOLS = [
  'cancel_job',
  'create_automation',
  'create_task',
  'delete_automation',
  'resolve_task_gate',
  'review_job_proposal',
  'run_automation',
  'run_task_step',
  'save_agent',
  'save_knowledge',
  'save_pipeline_profile',
  'send_task_feedback',
  'toggle_automation',
  'update_automation',
  'write_artifact',
]

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer().once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo
      probe.close(() => resolve(port))
    })
  })
}

type Dashboard = { url: string; tmp: string; root: string; child: ChildProcess }

async function startDashboard(env: Record<string, string>): Promise<Dashboard> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-http-'))
  const root = path.join(tmp, 'project', '.dev-team-agent')
  fs.mkdirSync(path.join(root, '.dev-state'), { recursive: true })
  const port = await freePort()
  const base = { ...process.env } as Record<string, string>
  for (const key of ['DASHBOARD_JWT_SECRET', 'DEV_TEAM_SELF_BASE_URL', 'DEVTEAM_MCP_MODE', 'DEVTEAM_MCP_HTTP_MODE', 'DEVTEAM_MCP_HTTP_TOKEN']) {
    delete base[key]
  }
  const child = spawn('bun', ['src/backend/standalone.ts'], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
    env: {
      ...base,
      DEV_TEAM_ROOT: root,
      DEV_TEAM_DASHBOARD_HOME: path.join(tmp, 'home'),
      DEV_TEAM_DASHBOARD_HOST: '127.0.0.1',
      DEV_TEAM_DASHBOARD_PORT: String(port),
      ...env,
    },
  })
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${url}/api/i18n/manifest`).then((r) => r.ok, () => false)) return { url, tmp, root, child }
    await Bun.sleep(100)
  }
  child.kill('SIGKILL')
  throw new Error('dashboard không khởi động')
}

async function stopDashboard(d: Dashboard | undefined): Promise<void> {
  if (!d) return
  const exited = new Promise((resolve) => d.child.once('exit', resolve))
  d.child.kill('SIGKILL')
  await exited
  fs.rmSync(d.tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

async function withClient<T>(d: Dashboard, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: 'http-test', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${d.url}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
    }),
  )
  try {
    return await fn(client)
  } finally {
    await client.close()
  }
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res: any = await client.callTool({ name, arguments: args })
  const text = res.content?.[0]?.text ?? ''
  return { isError: res.isError === true, code: res._meta?.error?.code, text, data: res.isError ? null : JSON.parse(text) }
}

const rpc = (d: Dashboard, init: RequestInit) => fetch(`${d.url}/mcp`, init)
const LIST = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
const HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }

describe('phân quyền tool theo mode', () => {
  const names = (server: DashboardMcpServer) => server.tools().map((t) => t.name)

  test('tool thao tác chỉ có ở operator, job điều phối (full) không tự duyệt được gate', () => {
    const full = names(new DashboardMcpServer('full'))
    const operator = names(new DashboardMcpServer('operator'))
    expect(operator.filter((n) => !full.includes(n)).sort()).toEqual(OPERATE_TOOLS)
  })

  test('server qua HTTP không có orchestrator_decide', () => {
    expect(names(new RemoteDashboardMcpServer('operator'))).not.toContain('orchestrator_decide')
  })

  test('DEVTEAM_MCP_MODE không nâng quyền cho HTTP', () => {
    expect(RemoteDashboardMcpServer.resolveMode({ env: { DEVTEAM_MCP_MODE: 'operator' } })).toBe('readonly')
    expect(RemoteDashboardMcpServer.resolveMode({ env: { DEVTEAM_MCP_HTTP_MODE: 'operator' } })).toBe('operator')
  })
})

test('publicJob không lộ metadata nội bộ', () => {
  const out = publicJob({ id: 'j1', status: 'running', metadata: { taskId: 'T1', orchestratorToken: 'secret' } })
  expect(out.taskId).toBe('T1')
  expect(JSON.stringify(out)).not.toContain('secret')
})

describe('/mcp chưa cấu hình token', () => {
  let d: Dashboard | undefined
  beforeAll(async () => { d = await startDashboard({ DEVTEAM_MCP_HTTP_TOKEN: 'ngan' }) }, 20_000)
  afterAll(() => stopDashboard(d))

  test('token quá ngắn → 404, không trả SPA', async () => {
    const res = await rpc(d!, { method: 'POST', headers: { ...HEADERS, authorization: 'Bearer ngan' }, body: LIST })
    expect(res.status).toBe(404)
    expect(res.headers.get('content-type')).toContain('application/json')
  })
})

describe('/mcp mode operator, REST bật JWT', () => {
  let d: Dashboard | undefined
  beforeAll(async () => {
    d = await startDashboard({
      DEVTEAM_MCP_HTTP_TOKEN: TOKEN,
      DEVTEAM_MCP_HTTP_MODE: 'operator',
      DASHBOARD_JWT_SECRET: 'b'.repeat(40),
    })
  }, 20_000)
  afterAll(() => stopDashboard(d))

  test('thiếu hoặc sai token → 401', async () => {
    expect((await rpc(d!, { method: 'POST', headers: HEADERS, body: LIST })).status).toBe(401)
    const wrong = await rpc(d!, { method: 'POST', headers: { ...HEADERS, authorization: 'Bearer sai' }, body: LIST })
    expect(wrong.status).toBe(401)
  })

  test('GET → 405, body hỏng → 400', async () => {
    const auth = { ...HEADERS, authorization: `Bearer ${TOKEN}` }
    expect((await rpc(d!, { headers: auth })).status).toBe(405)
    expect((await rpc(d!, { method: 'POST', headers: auth, body: '{' })).status).toBe(400)
  })

  test('REST vẫn đòi JWT khi gọi thẳng', async () => {
    expect((await fetch(`${d!.url}/api/projects`)).status).toBe(401)
  })

  test('tạo task rồi đọc lại được', async () => {
    await withClient(d!, async (client) => {
      const created = await call(client, 'create_task', { prompt: 'Việc thử', name: 'Thử MCP' })
      expect(created.isError).toBe(false)
      expect(created.data.job).toBeNull()
      const listed = await call(client, 'list_tasks')
      expect(listed.data.tasks.map((t: any) => t.id)).toContain(created.data.taskId)
      expect((await call(client, 'list_jobs', { taskId: created.data.taskId })).data.jobs).toEqual([])
    })
  })

  test('vòng đời automation', async () => {
    await withClient(d!, async (client) => {
      const rule = {
        name: 'Rule thu',
        enabled: false,
        triggers: [{ kind: 'timer', startAt: '2099-01-01T00:00:00Z', repeat: { mode: 'once' } }],
        actions: [{ kind: 'runTask', mode: 'create', prompt: 'x' }],
      }
      const created = await call(client, 'create_automation', rule)
      const id = created.data.automation.id
      expect((await call(client, 'toggle_automation', { automationId: id, enabled: true })).data.automation.enabled).toBe(true)
      expect((await call(client, 'list_automations')).data.automations.map((a: any) => a.id)).toEqual([id])
      expect((await call(client, 'list_automation_runs', { automationId: id })).data.runs).toEqual([])
      expect((await call(client, 'delete_automation', { automationId: id })).isError).toBe(false)
      expect((await call(client, 'list_automations')).data.automations).toEqual([])
    })
  })

  test('knowledge, artifact và các tool tra cứu', async () => {
    await withClient(d!, async (client) => {
      expect((await call(client, 'save_knowledge', { title: 'Ghi chu', content: 'noi dung' })).isError).toBe(false)
      expect((await call(client, 'list_knowledge', { q: 'Ghi chu' })).data.entries).toHaveLength(1)
      const { taskId } = (await call(client, 'create_task', { prompt: 'x', name: 'y' })).data
      expect((await call(client, 'write_artifact', { taskId, name: 'note.md', content: 'abc' })).isError).toBe(false)
      expect((await call(client, 'read_artifact', { taskId, name: 'note.md' })).data.content).toBe('abc')
      const saved = await call(client, 'save_agent', {
        name: 'thu-thap',
        description: 'Agent thu',
        sections: { role: 'Vai tro thu', workflow: '1. Lam' },
      })
      expect(saved.data).toMatchObject({ saved: true, name: 'thu-thap', scope: 'project' })
      expect((await call(client, 'list_agents')).data.agents.map((a: any) => a.name)).toContain('thu-thap')
      const pipeline = { version: 1, steps: [{ id: 'thu-thap', agent: 'dashboard:thu-thap', produces: ['digest.md'], hitl: { mode: 'none' } }] }
      expect((await call(client, 'save_pipeline_profile', { name: 'luot-web', pipeline })).data).toMatchObject({ saved: true, name: 'luot-web' })
      expect((await call(client, 'list_pipeline_profiles', { name: 'luot-web' })).data.pipeline.steps[0].agent).toBe('dashboard:thu-thap')
      expect((await call(client, 'save_pipeline_profile', { name: 'hong', pipeline: { steps: [{ id: '__an' }] } })).isError).toBe(true)
      for (const name of ['list_runners', 'list_pipeline_profiles', 'list_agents', 'get_usage_stats', 'list_automation_event_types']) {
        const res = await call(client, name)
        expect({ name, isError: res.isError, text: res.isError ? res.text : '' }).toEqual({ name, isError: false, text: '' })
      }
    })
  })

  test('lỗi REST thành mã lỗi MCP', async () => {
    await withClient(d!, async (client) => {
      expect((await call(client, 'get_job', { jobId: 'khong-co' })).code).toBe('not_found')
      expect((await call(client, 'list_automations', { project: 'la' })).isError).toBe(true)
      const { taskId } = (await call(client, 'create_task', { prompt: 'x', name: 'y' })).data
      const gate = await call(client, 'resolve_task_gate', { taskId, gateId: 'gate-la', action: 'approve' })
      expect(gate.code).toBe('invalid_input')
    })
  })
})
