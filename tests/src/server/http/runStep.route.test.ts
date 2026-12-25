import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../../../../src/backend/apiServer.js'
import type { RegistryContext } from '../../../../src/backend/http/types.js'
import { cancelJob, loadJob, listJobs, registerProvider, submitJob, upsertConnection, upsertRunner } from '../../../../src/features/runner/business/index.js'
import type { JobRecord } from '../../../../src/features/runner/business/index.js'
import { runTaskStep } from '../../../../src/features/monitor/business/index.js'
import type { ExecuteRequest, ExecuteResult, RunnerProvider } from '../../../../src/features/runner/business/types.js'
import { on } from '../../../../src/backend/events/index.js'

// Route-level contract for POST /api/tasks/:id/run-step — clicking a pipeline
// node to run the task's current step. Every successful gate-less step keeps
// this chain going automatically, `targetStepId` (when given) only makes it
// stop exactly there. Driven via Hono's app.request, same style as
// jobApproval.route.test.ts. A stub provider "succeeds" instantly so the
// job-queue's chain-on-success hook (jobQueue.ts advancePipelineStepChain)
// runs synchronously enough for `settle()` polling to observe it.

const PROVIDER_ID = 'stub-run-step-route-api'

let resolveGate: (() => void) | null = null
let gated = false

const stubProvider: RunnerProvider = {
  providerId: PROVIDER_ID,
  validateRunnerConfig: () => ({ ok: true, errors: [] }),
  validateCredential: () => ({ ok: true, errors: [] }),
  capabilities: () => ({ supportsAgentFile: false, supportsStreaming: false, maxConcurrency: 1 }),
  async execute(_req: ExecuteRequest): Promise<ExecuteResult> {
    if (gated) {
      await new Promise<void>((r) => {
        // Job của ca trước có thể cũng đang đợi ở đây; mở gate là thả tất cả.
        const previous = resolveGate
        resolveGate = () => {
          previous?.()
          r()
        }
      })
    }
    return { ok: true, exitCode: 0, durationMs: 1 }
  },
}

let root: string
let app: Awaited<ReturnType<typeof createApp>>
const savedEnv = { ...process.env }

function fakeCtx(): RegistryContext {
  return {
    defaultRoot: root,
    resolveProjectRoot: (id: string | null) => (id ? null : root),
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

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function settle(id: string) {
  for (let i = 0; i < 400; i++) {
    const j = loadJob(id)
    if (j && j.status !== 'queued' && j.status !== 'running') return j
    await sleep(5)
  }
  throw new Error(`job ${id} never settled (status=${loadJob(id)?.status})`)
}

async function waitForPhase(taskId: string, predicate: (phase: string | null) => boolean, tries = 400) {
  const stateFile = path.join(root, '.dev-state', `${taskId}.json`)
  for (let i = 0; i < tries; i++) {
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    if (predicate(state.current_phase ?? null)) return state
    await sleep(5)
  }
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  throw new Error(`current_phase never matched (last=${state.current_phase})`)
}

/** Gate mở sau khi job của step có gate chạy xong, tức sau lúc `current_phase` đổi. */
async function waitForGate(taskId: string, tries = 400) {
  const stateFile = path.join(root, '.dev-state', `${taskId}.json`)
  for (let i = 0; i < tries; i++) {
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    if (state.hitl_pending) return state
    await sleep(5)
  }
  throw new Error(`gate of ${taskId} never opened`)
}

function seedTask(taskId: string, state: Record<string, unknown>, requestBody = 'do the thing') {
  fs.mkdirSync(path.join(root, '.dev-state'), { recursive: true })
  fs.mkdirSync(path.join(root, 'tasks', taskId), { recursive: true })
  fs.writeFileSync(
    path.join(root, '.dev-state', `${taskId}.json`),
    JSON.stringify({ task_id: taskId, ...state }, null, 2),
    'utf8',
  )
  fs.writeFileSync(path.join(root, 'tasks', taskId, 'request.md'), requestBody, 'utf8')
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'dtd-run-step-route-'))
  process.env.DEV_TEAM_DASHBOARD_HOME = path.join(root, '.home')
  registerProvider(stubProvider)
  upsertConnection({ id: 'stub-conn-run-step', kind: 'local-console', providerId: PROVIDER_ID, cliPath: 'stub' })
  upsertRunner({ id: 'stub-runner-run-step', connectionId: 'stub-conn-run-step', config: {} })
  fs.writeFileSync(
    path.join(root, 'pipeline.yaml'),
    [
      'version: 1',
      'steps:',
      "  - id: implementer",
      "    agent: ' '",
      "  - id: reviewer",
      "    agent: ' '",
      "    hitl: { mode: manual, gate_id: hitl-3 }",
      "  - id: pr-creator",
      "    agent: ' '",
    ].join('\n'),
    'utf8',
  )
  app = await createApp(fakeCtx())
})
afterAll(() => {
  process.env = savedEnv
  fs.rmSync(root, { recursive: true, force: true })
})
afterEach(() => {
  gated = false
  // Nhả job còn chờ gate — bỏ resolver mà không gọi là để job đó treo mãi, giữ slot của runner.
  resolveGate?.()
  resolveGate = null
})

describe('POST /api/tasks/:id/run-step', () => {
  test('201: submits a job for the current step and advances phase past a gate-less step', async () => {
    seedTask('R1', { current_phase: 'implementer' })
    const res = await app.request('/api/tasks/R1/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    expect(job.metadata.pipelineStepId).toBe('implementer')
    expect(job.metadata.inputSessionMode).toBe('new')
    await settle(job.id)
    await waitForPhase('R1', (p) => p === 'reviewer')
  })

  test('chains across gate-less steps but stops once it hits a HITL-gated step', async () => {
    seedTask('R2', { current_phase: 'implementer' })
    const res = await app.request('/api/tasks/R2/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step', targetStepId: 'pr-creator' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    await settle(job.id)
    // implementer → reviewer chained automatically; reviewer has a gate so the
    // chain must not reach pr-creator on its own — instead its gate opens.
    await waitForPhase('R2', (p) => p === 'reviewer')
    const state = await waitForGate('R2')
    expect(state.current_phase).toBe('reviewer')
    expect(state.hitl_pending).toBe('hitl-3')
  })

  test('skipIntermediate jumps to target without chaining through gated steps', async () => {
    seedTask('R2b', { current_phase: 'implementer' })
    const res = await app.request('/api/tasks/R2b/run-step', {
      method: 'POST',
      body: JSON.stringify({
        runnerId: 'stub-runner-run-step',
        targetStepId: 'pr-creator',
        skipIntermediate: true,
      }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    expect(job.metadata.pipelineStepId).toBe('pr-creator')
    expect(job.metadata.chainTarget).toBeUndefined()
    await settle(job.id)
    await waitForPhase('R2b', (p) => p === 'completed')
    const reviewerJob = listJobs(50).find(
      (j) => j.metadata?.taskId === 'R2b' && j.metadata?.pipelineStepId === 'reviewer',
    )
    expect(reviewerJob).toBeUndefined()
    const state = JSON.parse(fs.readFileSync(path.join(root, '.dev-state', 'R2b.json'), 'utf8'))
    expect(state.hitl_pending).toBeFalsy()
  })

  test('auto-chains through multiple gate-less steps with no targetStepId given', async () => {
    seedTask('R12', { current_phase: 'stepA' })
    fs.mkdirSync(path.join(root, 'tasks', 'R12'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'tasks', 'R12', 'pipeline.yaml'),
      [
        'steps_replace: true',
        'steps:',
        "  - id: stepA",
        "    agent: ' '",
        "  - id: stepB",
        "    agent: ' '",
        "  - id: stepC",
        "    agent: ' '",
        "    hitl: { mode: manual, gate_id: hitl-r12 }",
      ].join('\n'),
      'utf8',
    )
    // No targetStepId: the previous behaviour required `chainTarget` to keep
    // chaining, so this used to stop dead after stepA even though stepB has
    // no gate — reproduces the bug report directly.
    const res = await app.request('/api/tasks/R12/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    expect(job.metadata.pipelineStepId).toBe('stepA')
    await settle(job.id)
    await waitForPhase('R12', (p) => p === 'stepC')
    const state = await waitForGate('R12')
    expect(state.hitl_pending).toBe('hitl-r12')
    // stepB must have been auto-submitted and run without a second run-step call.
    const stepBJob = listJobs(50).find(
      (j) => j.metadata?.taskId === 'R12' && j.metadata?.pipelineStepId === 'stepB',
    )
    expect(stepBJob).toBeTruthy()
    expect(stepBJob?.status).toBe('succeeded')
  })

  test('auto-chains to completed when the entire pipeline is gate-less', async () => {
    seedTask('R13', { current_phase: 'stepA' })
    fs.mkdirSync(path.join(root, 'tasks', 'R13'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'tasks', 'R13', 'pipeline.yaml'),
      [
        'steps_replace: true',
        'steps:',
        "  - id: stepA",
        "    agent: ' '",
        "  - id: stepB",
        "    agent: ' '",
      ].join('\n'),
      'utf8',
    )
    const res = await app.request('/api/tasks/R13/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    await settle(job.id)
    await waitForPhase('R13', (p) => p === 'completed')
  })

  test('skipIntermediate with unknown targetStepId returns 400 and does not jump', async () => {
    seedTask('R2b-bad', { current_phase: 'implementer' })
    const res = await app.request('/api/tasks/R2b-bad/run-step', {
      method: 'POST',
      body: JSON.stringify({
        runnerId: 'stub-runner-run-step',
        targetStepId: 'nope',
        skipIntermediate: true,
      }),
    })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('invalid target step')
    const state = JSON.parse(fs.readFileSync(path.join(root, '.dev-state', 'R2b-bad.json'), 'utf8'))
    expect(state.current_phase).toBe('implementer')
  })

  test('skipIntermediate with a past targetStepId returns 400 and does not jump', async () => {
    seedTask('R2b-past', { current_phase: 'pr-creator' })
    const res = await app.request('/api/tasks/R2b-past/run-step', {
      method: 'POST',
      body: JSON.stringify({
        runnerId: 'stub-runner-run-step',
        targetStepId: 'implementer',
        skipIntermediate: true,
      }),
    })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('invalid target step')
    const state = JSON.parse(fs.readFileSync(path.join(root, '.dev-state', 'R2b-past.json'), 'utf8'))
    expect(state.current_phase).toBe('pr-creator')
  })

  test('chain (no skipIntermediate) with an unknown targetStepId returns 400 and does not submit', async () => {
    seedTask('R2d-bad', { current_phase: 'implementer' })
    const res = await app.request('/api/tasks/R2d-bad/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step', targetStepId: 'nope' }),
    })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('invalid target step')
    const state = JSON.parse(fs.readFileSync(path.join(root, '.dev-state', 'R2d-bad.json'), 'utf8'))
    expect(state.current_phase).toBe('implementer')
  })

  test('chain (no skipIntermediate) with a past targetStepId returns 400 and does not submit', async () => {
    seedTask('R2d-past', { current_phase: 'pr-creator' })
    const res = await app.request('/api/tasks/R2d-past/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step', targetStepId: 'implementer' }),
    })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('invalid target step')
    const state = JSON.parse(fs.readFileSync(path.join(root, '.dev-state', 'R2d-past.json'), 'utf8'))
    expect(state.current_phase).toBe('pr-creator')
  })

  test('tags produces from the pipeline step onto the submitted job', async () => {
    const pipelinePath = path.join(root, 'pipeline.yaml')
    const originalPipeline = fs.readFileSync(pipelinePath, 'utf8')
    try {
      fs.writeFileSync(
        pipelinePath,
        [
          'version: 1',
          'steps:',
          "  - id: implementer",
          "    agent: ' '",
          "    produces: [phpstan.md]",
          "  - id: reviewer",
          "    agent: ' '",
          "    hitl: { mode: manual, gate_id: hitl-3 }",
          "  - id: pr-creator",
          "    agent: ' '",
        ].join('\n'),
        'utf8',
      )
      seedTask('R2c', { current_phase: 'implementer' })
      const res = await app.request('/api/tasks/R2c/run-step', {
        method: 'POST',
        body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
      })
      expect(res.status).toBe(201)
      const { job } = await res.json()
      expect(job.produces).toEqual(['phpstan.md'])
      await settle(job.id)
    } finally {
      // Restore root pipeline for later tests in this file, even if an
      // assertion above threw.
      fs.writeFileSync(pipelinePath, originalPipeline, 'utf8')
    }
  })

  test('chains all the way to the target when no gate is in between', async () => {
    seedTask('R3', { current_phase: 'implementer' })
    // Rewrite pipeline for this task only: implementer → pr-creator, no gate.
    fs.mkdirSync(path.join(root, 'tasks', 'R3'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'tasks', 'R3', 'pipeline.yaml'),
      [
        'steps_replace: true',
        'steps:',
        "  - id: implementer",
        "    agent: ' '",
        "  - id: pr-creator",
        "    agent: ' '",
      ].join('\n'),
      'utf8',
    )
    const res = await app.request('/api/tasks/R3/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step', targetStepId: 'pr-creator' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    await settle(job.id)
    await waitForPhase('R3', (p) => p === 'completed')
  })

  test('400 when the task is waiting on a HITL gate', async () => {
    seedTask('R4', { current_phase: 'reviewer', hitl_pending: 'hitl-3' })
    const res = await app.request('/api/tasks/R4/run-step', { method: 'POST', body: JSON.stringify({}) })
    expect(res.status).toBe(400)
  })

  test('404 when request.md is missing', async () => {
    fs.mkdirSync(path.join(root, '.dev-state'), { recursive: true })
    fs.writeFileSync(
      path.join(root, '.dev-state', 'R5.json'),
      JSON.stringify({ task_id: 'R5', current_phase: 'implementer' }),
      'utf8',
    )
    const res = await app.request('/api/tasks/R5/run-step', { method: 'POST', body: JSON.stringify({}) })
    expect(res.status).toBe(404)
  })

  test('409 when a job is already running for the task', async () => {
    gated = true
    seedTask('R6', { current_phase: 'implementer' })
    const first = await app.request('/api/tasks/R6/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(first.status).toBe(201)
    const { job: firstJob } = await first.json()
    for (let i = 0; i < 200 && loadJob(firstJob.id)?.status !== 'running'; i++) await sleep(5)
    expect(loadJob(firstJob.id)?.status).toBe('running')

    const second = await app.request('/api/tasks/R6/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(second.status).toBe(409)

    gated = false
    resolveGate?.()
    await settle(firstJob.id)
  })

  test('concurrent requests for the same task submit exactly one job', async () => {
    gated = true
    seedTask('R6b', { current_phase: 'implementer' })
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        app.request('/api/tasks/R6b/run-step', {
          method: 'POST',
          body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
        }),
      ),
    )
    const created = responses.filter((r) => r.status === 201)
    const conflicted = responses.filter((r) => r.status === 409)
    expect(created.length).toBe(1)
    expect(conflicted.length).toBe(4)

    const jobsForTask = listJobs(50).filter((j) => j.metadata?.taskId === 'R6b')
    expect(jobsForTask.length).toBe(1)

    gated = false
    resolveGate?.()
    await settle(jobsForTask[0].id)
  })

  test('tags inputSessionMode new so each step starts a fresh CLI session', async () => {
    seedTask('R7', { current_phase: 'implementer' })
    const res = await app.request('/api/tasks/R7/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    expect(job.metadata.inputSessionMode).toBe('new')
    await settle(job.id)
  })

  test('advances current_phase before marking the job succeeded (no stale-phase window)', async () => {
    seedTask('R8', { current_phase: 'implementer' })
    const res = await app.request('/api/tasks/R8/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    const stateFile = path.join(root, '.dev-state', 'R8.json')
    let sawSucceeded = false
    for (let i = 0; i < 400; i++) {
      const j = loadJob(job.id)
      if (!j) {
        await sleep(5)
        continue
      }
      if (j.status === 'succeeded') {
        sawSucceeded = true
        const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
        // Phase must already have moved by the time status is succeeded.
        expect(state.current_phase).not.toBe('implementer')
        expect(state.current_phase).toBe('reviewer')
        break
      }
      await sleep(5)
    }
    expect(sawSucceeded).toBe(true)
  })

  // Td2be3c3e [must, review.md] — a `respawn` job (metadata.respawn: true) is a
  // brand-new session for a step that already ran; it must NOT be mistaken for
  // the "heal a stuck phase" signal below, or a respawn "succeeding" would
  // silently advance current_phase with no real step ever running for it (the
  // exact invariant `respawn` promises to hold — design.md §1/§4.4).
  test('does not heal past current_phase using a respawn job (metadata.respawn) — Td2be3c3e', async () => {
    seedTask('R18', { current_phase: 'implementer' })
    const respawnJobId = crypto.randomUUID()
    const jobsDir = path.join(root, '.home', 'jobs')
    fs.mkdirSync(jobsDir, { recursive: true })
    fs.writeFileSync(
      path.join(jobsDir, `${respawnJobId}.json`),
      JSON.stringify({
        id: respawnJobId,
        status: 'succeeded',
        runnerId: 'stub-runner-run-step',
        agentRef: ' ',
        workspace: path.join(root, 'tasks', 'R18'),
        userPrompt: 'do the thing',
        createdAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        exitCode: 0,
        pid: null,
        metadata: {
          taskId: 'R18',
          pipelineStepId: 'implementer',
          devTeamRoot: root,
          respawn: true,
        },
      }),
      'utf8',
    )

    const res = await app.request('/api/tasks/R18/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    // Must re-run implementer, NOT skip to reviewer using the respawn job.
    expect(job.metadata.pipelineStepId).toBe('implementer')
  })

  test('heals a stuck current_phase when a prior succeeded job already ran that step', async () => {
    seedTask('R9', { current_phase: 'implementer' })
    // Simulate crash-between-succeed-and-advance: job finished for
    // implementer but current_phase never moved.
    const stuckJobId = crypto.randomUUID()
    const jobsDir = path.join(root, '.home', 'jobs')
    fs.mkdirSync(jobsDir, { recursive: true })
    fs.writeFileSync(
      path.join(jobsDir, `${stuckJobId}.json`),
      JSON.stringify({
        id: stuckJobId,
        status: 'succeeded',
        runnerId: 'stub-runner-run-step',
        agentRef: ' ',
        workspace: path.join(root, 'tasks', 'R9'),
        userPrompt: 'do the thing',
        createdAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        exitCode: 0,
        pid: null,
        metadata: {
          taskId: 'R9',
          pipelineStepId: 'implementer',
          devTeamRoot: root,
        },
      }),
      'utf8',
    )

    const res = await app.request('/api/tasks/R9/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step', targetStepId: 'pr-creator' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    // Heal advanced implementer → reviewer; new job must start at reviewer
    // (gated) rather than re-running implementer.
    expect(job.metadata.pipelineStepId).toBe('reviewer')
    await settle(job.id)
    const state = JSON.parse(fs.readFileSync(path.join(root, '.dev-state', 'R9.json'), 'utf8'))
    expect(state.current_phase).toBe('reviewer')
    expect(state.hitl_pending).toBe('hitl-3')
  })

  // #225 vấn đề 4: restart (reset) rolls current_phase back to a step whose OLD
  // succeeded job is still sitting in job history — without `last_reset_at`, the
  // "heal stuck phase" logic above would mistake that stale job for "already done"
  // and auto-advance past the step the user asked to run again.
  test('does not heal past a step whose only succeeded job predates the last reset (restart)', async () => {
    seedTask('R11', { current_phase: 'implementer', last_reset_at: new Date().toISOString() })
    const staleJobId = crypto.randomUUID()
    const jobsDir = path.join(root, '.home', 'jobs')
    fs.mkdirSync(jobsDir, { recursive: true })
    fs.writeFileSync(
      path.join(jobsDir, `${staleJobId}.json`),
      JSON.stringify({
        id: staleJobId,
        status: 'succeeded',
        runnerId: 'stub-runner-run-step',
        agentRef: ' ',
        workspace: path.join(root, 'tasks', 'R11'),
        userPrompt: 'do the thing',
        createdAt: '2020-01-01T00:00:00.000Z',
        startedAt: '2020-01-01T00:00:00.000Z',
        finishedAt: '2020-01-01T00:00:00.000Z',
        exitCode: 0,
        pid: null,
        metadata: {
          taskId: 'R11',
          pipelineStepId: 'implementer',
          devTeamRoot: root,
        },
      }),
      'utf8',
    )

    const res = await app.request('/api/tasks/R11/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    // Must re-run implementer, not skip to reviewer using the stale (pre-reset) job.
    expect(job.metadata.pipelineStepId).toBe('implementer')
  })

  test('chained step jobs also use inputSessionMode new', async () => {
    seedTask('R10', { current_phase: 'implementer' })
    fs.mkdirSync(path.join(root, 'tasks', 'R10'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'tasks', 'R10', 'pipeline.yaml'),
      [
        'steps_replace: true',
        'steps:',
        "  - id: implementer",
        "    agent: ' '",
        "  - id: pr-creator",
        "    agent: ' '",
      ].join('\n'),
      'utf8',
    )
    const res = await app.request('/api/tasks/R10/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step', targetStepId: 'pr-creator' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    expect(job.metadata.inputSessionMode).toBe('new')
    await settle(job.id)
    await waitForPhase('R10', (p) => p === 'completed')
    // Find the chained pr-creator job and assert it also started fresh.
    const chained = listJobs(50).find(
      (j) => j.metadata?.taskId === 'R10' && j.metadata?.pipelineStepId === 'pr-creator',
    )
    expect(chained).toBeTruthy()
    expect(chained?.metadata?.inputSessionMode).toBe('new')
  })
})

// #B202608_1902 vấn đề: user cần dừng (Stop) một chain đang tự chạy — reuses
// the pre-existing POST /api/jobs/:id/cancel endpoint (no new backend surface).
describe('POST /api/jobs/:id/cancel (stopping a running chain)', () => {
  test('cancels the running step, blocks the chain, and leaves current_phase unchanged', async () => {
    gated = true
    seedTask('R14', { current_phase: 'implementer' })
    const res = await app.request('/api/tasks/R14/run-step', {
      method: 'POST',
      body: JSON.stringify({ runnerId: 'stub-runner-run-step' }),
    })
    expect(res.status).toBe(201)
    const { job } = await res.json()
    for (let i = 0; i < 200 && loadJob(job.id)?.status !== 'running'; i++) await sleep(5)
    expect(loadJob(job.id)?.status).toBe('running')

    const cancelRes = await app.request(`/api/jobs/${job.id}/cancel`, { method: 'POST' })
    expect(cancelRes.status).toBe(200)
    const cancelBody = await cancelRes.json()
    expect(cancelBody.cancelled).toBe(true)
    expect(loadJob(job.id)?.status).toBe('cancelled')

    // Let the (already-cancelled) job's execute() resolve — runJob's early
    // return on `status === 'cancelled'` must stop it before advancing phase
    // or chaining, even though the stub's result is `ok: true`.
    gated = false
    resolveGate?.()
    await sleep(50)

    const state = JSON.parse(fs.readFileSync(path.join(root, '.dev-state', 'R14.json'), 'utf8'))
    expect(state.current_phase).toBe('implementer')
    const reviewerJob = listJobs(50).find(
      (j) => j.metadata?.taskId === 'R14' && j.metadata?.pipelineStepId === 'reviewer',
    )
    expect(reviewerJob).toBeUndefined()
  })

  test('succeeds without error for a job awaiting_recovery (no live pid to kill)', async () => {
    seedTask('R15', { current_phase: 'implementer' })
    const staleJobId = crypto.randomUUID()
    const jobsDir = path.join(root, '.home', 'jobs')
    fs.mkdirSync(jobsDir, { recursive: true })
    fs.writeFileSync(
      path.join(jobsDir, `${staleJobId}.json`),
      JSON.stringify({
        id: staleJobId,
        status: 'awaiting_recovery',
        runnerId: 'stub-runner-run-step',
        agentRef: ' ',
        workspace: path.join(root, 'tasks', 'R15'),
        userPrompt: 'do the thing',
        createdAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        finishedAt: null,
        exitCode: 1,
        pid: null,
        metadata: { taskId: 'R15', pipelineStepId: 'implementer', devTeamRoot: root },
      }),
      'utf8',
    )

    const res = await app.request(`/api/jobs/${staleJobId}/cancel`, { method: 'POST' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.cancelled).toBe(true)
    expect(loadJob(staleJobId)?.status).toBe('cancelled')
    const reviewerJob = listJobs(50).find(
      (j) => j.metadata?.taskId === 'R15' && j.metadata?.pipelineStepId === 'reviewer',
    )
    expect(reviewerJob).toBeUndefined()
  })

  test('400s for a job that already succeeded, without touching its state (Stop/succeed race)', async () => {
    const doneJobId = crypto.randomUUID()
    const jobsDir = path.join(root, '.home', 'jobs')
    fs.mkdirSync(jobsDir, { recursive: true })
    fs.writeFileSync(
      path.join(jobsDir, `${doneJobId}.json`),
      JSON.stringify({
        id: doneJobId,
        status: 'succeeded',
        runnerId: 'stub-runner-run-step',
        agentRef: ' ',
        workspace: path.join(root, 'tasks', 'R16'),
        userPrompt: 'do the thing',
        createdAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        exitCode: 0,
        pid: null,
        metadata: { taskId: 'R16', pipelineStepId: 'implementer', devTeamRoot: root },
      }),
      'utf8',
    )

    const res = await app.request(`/api/jobs/${doneJobId}/cancel`, { method: 'POST' })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('job already finished')
    expect(loadJob(doneJobId)?.status).toBe('succeeded')
  })

  test('cancels a chained job before it starts, stopping the chain right there', async () => {
    seedTask('R17', { current_phase: 'implementer' })
    fs.mkdirSync(path.join(root, 'tasks', 'R17'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'tasks', 'R17', 'pipeline.yaml'),
      [
        'steps_replace: true',
        'steps:',
        "  - id: implementer",
        "    agent: ' '",
        "  - id: pr-creator",
        "    agent: ' '",
      ].join('\n'),
      'utf8',
    )

    // `job.queued` fires synchronously from submitJob(), before the job is
    // pushed onto the run queue — cancelling here from the listener beats
    // pumpQueue's microtask to it, so the chained job never leaves `queued`.
    const off = on('job.queued', (event: any) => {
      const jobId = event.payload?.jobId
      const queuedJob = jobId ? loadJob(jobId) : null
      if (queuedJob?.metadata?.taskId === 'R17' && queuedJob.metadata?.pipelineStepId === 'pr-creator') {
        cancelJob(jobId)
      }
    })

    try {
      const res = await app.request('/api/tasks/R17/run-step', {
        method: 'POST',
        body: JSON.stringify({ runnerId: 'stub-runner-run-step', targetStepId: 'pr-creator' }),
      })
      expect(res.status).toBe(201)
      const { job } = await res.json()
      await settle(job.id)
      await sleep(50)

      const prCreatorJob = listJobs(50).find(
        (j) => j.metadata?.taskId === 'R17' && j.metadata?.pipelineStepId === 'pr-creator',
      )
      expect(prCreatorJob?.status).toBe('cancelled')

      const state = JSON.parse(fs.readFileSync(path.join(root, '.dev-state', 'R17.json'), 'utf8'))
      expect(state.current_phase).toBe('pr-creator')
    } finally {
      off()
    }
  })
})

describe('POST /api/tasks with run:true', () => {
  test('tags pipelineStepId so a successful first-step job advances current_phase', async () => {
    const res = await app.request('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        taskId: 'CREATE1',
        source: 'prompt',
        prompt: 'do the thing',
        run: true,
        runnerId: 'stub-runner-run-step',
      }),
    })
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.job?.metadata?.pipelineStepId).toBe('implementer')
    expect(body.job?.metadata?.createTaskRun).toBe(true)
    await settle(body.job.id)
    // Root pipeline's first step (implementer) is gate-less → advance to reviewer.
    await waitForPhase('CREATE1', (p) => p === 'reviewer')
  })
})

/**
 * Cùng `taskId` ở hai project khác nhau (T0d57ff58).
 *
 * Automation có thể trỏ một bước sang project khác, nên hai data root cùng giữ
 * một task id là đường chạy thường chứ không còn là trùng hợp hiếm. Job của
 * project này không được làm project kia trông như đang bận (409 giả), cũng
 * không được đẩy con trỏ pipeline của task cùng tên bên kia.
 *
 * Gọi thẳng `runTaskStep` vì route chỉ resolve được một root.
 */
describe('runTaskStep — lọc job theo data root', () => {
  const TASK = 'SHARED1'
  let rootA: string
  let rootB: string

  function seedRoot(dataRoot: string): void {
    fs.writeFileSync(
      path.join(dataRoot, 'pipeline.yaml'),
      ['version: 1', 'steps:', '  - id: implementer', "    agent: ' '", '  - id: reviewer', "    agent: ' '"].join('\n'),
      'utf8',
    )
    fs.mkdirSync(path.join(dataRoot, '.dev-state'), { recursive: true })
    fs.mkdirSync(path.join(dataRoot, 'tasks', TASK), { recursive: true })
    fs.writeFileSync(
      path.join(dataRoot, '.dev-state', `${TASK}.json`),
      JSON.stringify({ task_id: TASK, current_phase: 'implementer' }),
      'utf8',
    )
    fs.writeFileSync(path.join(dataRoot, 'tasks', TASK, 'request.md'), 'do the thing', 'utf8')
  }

  function phaseOf(dataRoot: string): string | null {
    const state = JSON.parse(fs.readFileSync(path.join(dataRoot, '.dev-state', `${TASK}.json`), 'utf8'))
    return state.current_phase ?? null
  }

  beforeEach(() => {
    rootA = fs.mkdtempSync(path.join(os.tmpdir(), 'dtd-run-step-a-'))
    rootB = fs.mkdtempSync(path.join(os.tmpdir(), 'dtd-run-step-b-'))
    seedRoot(rootA)
    seedRoot(rootB)
  })

  afterEach(async () => {
    // Step gate-less tự chuỗi sang step kế: job của ca trước có thể còn giữ
    // slot duy nhất của runner (maxConcurrency 1) khi ca sau bắt đầu.
    const ours = (j: JobRecord) => [rootA, rootB].some((r) => j.workspace?.startsWith(r))
    let idle = 0
    for (let i = 0; i < 600 && idle < 10; i++) {
      const busy = listJobs().some((j) => ours(j) && (j.status === 'queued' || j.status === 'running'))
      idle = busy ? 0 : idle + 1
      await sleep(5)
    }
    fs.rmSync(rootA, { recursive: true, force: true })
    fs.rmSync(rootB, { recursive: true, force: true })
  })

  test('job đang chạy ở project A không làm project B trả 409', async () => {
    gated = true
    const a = await runTaskStep(rootA, 'proj-a', TASK, { runnerId: 'stub-runner-run-step' })
    expect(a.ok).toBe(true)
    const jobA = (a as { ok: true; job: JobRecord }).job
    for (let i = 0; i < 200 && loadJob(jobA.id)?.status !== 'running'; i++) await sleep(5)
    expect(loadJob(jobA.id)?.status).toBe('running')

    // Task cùng id ở project B đang rảnh — phải submit được.
    const b = await runTaskStep(rootB, 'proj-b', TASK, { runnerId: 'stub-runner-run-step' })
    expect(b.ok).toBe(true)
    expect((b as { ok: true; job: JobRecord }).job.metadata?.devTeamRoot).toBe(rootB)

    gated = false
    resolveGate?.()
    await settle(jobA.id)
    await settle((b as { ok: true; job: JobRecord }).job.id)
  })

  test('job succeeded ở project A không auto-advance con trỏ pipeline của project B', async () => {
    const a = await runTaskStep(rootA, 'proj-a', TASK, { runnerId: 'stub-runner-run-step' })
    expect(a.ok).toBe(true)
    await settle((a as { ok: true; job: JobRecord }).job.id)
    // A tự tiến qua implementer rồi chuỗi tiếp (mọi step đều gate-less).
    for (let i = 0; i < 400 && phaseOf(rootA) === 'implementer'; i++) await sleep(5)
    expect(phaseOf(rootA)).not.toBe('implementer')

    // B vẫn ở implementer: job succeeded của A không được kéo con trỏ của B đi.
    expect(phaseOf(rootB)).toBe('implementer')
    const b = await runTaskStep(rootB, 'proj-b', TASK, { runnerId: 'stub-runner-run-step' })

    expect(b.ok).toBe(true)
    expect((b as { ok: true; job: JobRecord }).job.metadata?.pipelineStepId).toBe('implementer')
    await settle((b as { ok: true; job: JobRecord }).job.id)
  })

  test('job cũ không có devTeamRoot trong metadata vẫn chặn (backward-compat)', async () => {
    gated = true
    // Job submit thẳng, không qua runTaskStep → metadata giống job ghi trước
    // khi `devTeamRoot` tồn tại.
    const legacy = submitJob({
      runnerId: 'stub-runner-run-step',
      agentRef: ' ',
      workspace: path.join(rootA, 'tasks', TASK),
      userPrompt: 'legacy',
      metadata: { taskId: TASK, pipelineStepId: 'implementer' },
    })
    for (let i = 0; i < 200 && loadJob(legacy.id)?.status !== 'running'; i++) await sleep(5)
    expect(loadJob(legacy.id)?.status).toBe('running')

    const blocked = await runTaskStep(rootA, 'proj-a', TASK, { runnerId: 'stub-runner-run-step' })

    expect(blocked.ok).toBe(false)
    expect((blocked as { ok: false; status: number }).status).toBe(409)

    gated = false
    resolveGate?.()
    await settle(legacy.id)
  })
})
