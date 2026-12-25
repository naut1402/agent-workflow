// xem docs/mcp/server.md §4.15
import { z } from 'zod'
import { AbstractApiTools } from '../AbstractApiTools.js'
import type { ToolDef } from '../AbstractMcpTools.js'

const JobId = z.string().min(1).max(200).regex(/^[\w-]+$/, 'invalid job id').describe('Job id (from list_jobs).')
const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled', 'awaiting_approval'] as const
const DEFAULT_JOB_LIMIT = 20
const JOB_SCAN_LIMIT = 500
const LOG_TAIL_DEFAULT = 20_000
const LOG_TAIL_MAX = 100_000

export function publicJob(job: any): any {
  if (!job) return null
  return {
    id: job.id,
    status: job.status,
    runnerId: job.runnerId,
    agentRef: job.agentRef,
    projectId: job.metadata?.projectId ?? null,
    taskId: job.metadata?.taskId ?? null,
    stepId: job.metadata?.pipelineStepId ?? null,
    createdAt: job.createdAt,
    startedAt: job.startedAt ?? null,
    finishedAt: job.finishedAt ?? null,
    exitCode: job.exitCode ?? null,
    error: job.error ?? null,
    artifactsFound: job.artifactsFound ?? [],
    usage: job.usage ?? null,
  }
}

export class JobTools extends AbstractApiTools {
  definitions(): ToolDef[] {
    return [
      this.tool({
        name: 'list_jobs',
        access: 'read',
        hint: 'job của runner; lọc theo `taskId` để theo dõi một task vừa giao.',
        title: 'List runner jobs',
        description: 'List runner jobs across all projects, newest first. Filter by status and/or task.',
        input: {
          status: z.enum(JOB_STATUSES).optional(),
          taskId: z.string().min(1).max(200).optional(),
          limit: z.number().int().min(1).max(100).optional().describe('Default 20.'),
        },
        run: ({ status, taskId, limit = DEFAULT_JOB_LIMIT }) =>
          this.call('GET', '/api/jobs', { query: { status, limit: taskId ? JOB_SCAN_LIMIT : limit } }, (p) => ({
            jobs: (p?.jobs ?? [])
              .filter((j: any) => !taskId || j.metadata?.taskId === taskId)
              .slice(0, limit)
              .map(publicJob),
          })),
      }),
      this.tool({
        name: 'get_job',
        access: 'read',
        title: 'Get runner job',
        description: 'Read one job, including the agent\'s final reply (`output`) when it was captured.',
        input: { jobId: JobId },
        run: ({ jobId }) =>
          this.call('GET', `/api/jobs/${jobId}`, {}, (p) => ({
            job: publicJob(p?.job),
            output: typeof p?.job?.stdout === 'string' ? p.job.stdout.slice(-LOG_TAIL_MAX) : null,
          })),
      }),
      this.tool({
        name: 'get_job_log',
        access: 'read',
        title: 'Read job log',
        description: 'Read the tail of a job log.',
        input: {
          jobId: JobId,
          tailChars: z.number().int().min(100).max(LOG_TAIL_MAX).optional().describe('Default 20000.'),
        },
        run: ({ jobId, tailChars = LOG_TAIL_DEFAULT }) =>
          this.call('GET', `/api/jobs/${jobId}/log`, {}, (p) => {
            const text = String(p?.text ?? '')
            return {
              jobId,
              text: text.slice(-tailChars),
              size: p?.size ?? text.length,
              truncated: p?.truncated === true || text.length > tailChars,
            }
          }),
      }),
      this.tool({
        name: 'get_job_proposal',
        access: 'read',
        title: 'Read job proposal',
        description: 'Read the diff proposed by a job in status `awaiting_approval`.',
        input: { jobId: JobId },
        run: ({ jobId }) => this.call('GET', `/api/jobs/${jobId}/proposal`),
      }),
      this.tool({
        name: 'cancel_job',
        access: 'operate',
        destructive: true,
        title: 'Cancel job',
        description: 'Cancel a queued or running job.',
        input: { jobId: JobId },
        run: ({ jobId }) => this.call('POST', `/api/jobs/${jobId}/cancel`, { body: {} }),
      }),
      this.tool({
        name: 'review_job_proposal',
        access: 'operate',
        destructive: true,
        title: 'Approve, discard or send back a job proposal',
        description:
          'Decide on a job in status `awaiting_approval`: `approve` writes the proposal to the real '
          + 'artifact, `discard` drops it, `feedback` asks the agent for another round. '
          + 'This is a human gate: approve only when the user asked for it.',
        input: {
          jobId: JobId,
          decision: z.enum(['approve', 'discard', 'feedback']),
          feedback: z.string().min(1).max(50_000).optional().describe('Required for `feedback`.'),
        },
        run: async ({ jobId, decision, feedback }) => {
          if (decision === 'feedback' && !feedback) return this.fail('invalid_input', 'feedback is required')
          return this.call(
            'POST',
            `/api/jobs/${jobId}/${decision}`,
            { body: decision === 'feedback' ? { feedback } : {} },
            (p) => ({ job: publicJob(p?.job) }),
          )
        },
      }),
      this.tool({
        name: 'list_runners',
        access: 'read',
        title: 'List runners',
        description: 'List configured runners (id, provider, model) and the effective default. No credentials.',
        input: {},
        run: () =>
          this.call('GET', '/api/runners', {}, (p) => ({
            defaultRunnerId: p?.effectiveDefaultRunnerId ?? p?.defaultRunnerId ?? null,
            runners: (p?.runners ?? []).map((r: any) => ({
              id: r.id,
              name: r.name ?? null,
              enabled: r.enabled !== false,
              providerId: (p?.connections ?? []).find((c: any) => c.id === r.connectionId)?.providerId ?? null,
              model: r.config?.model ?? null,
            })),
          })),
      }),
    ]
  }
}
