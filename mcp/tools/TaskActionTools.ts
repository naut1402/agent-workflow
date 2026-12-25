// xem docs/mcp/server.md §4.14
import { z } from 'zod'
import { TaskIdSchema } from '../../src/features/monitor/schemas/taskCreate.js'
import { AbstractApiTools } from '../AbstractApiTools.js'
import type { ToolDef } from '../AbstractMcpTools.js'
import { publicJob } from './JobTools.js'
import { ProjectRef } from './ProjectTools.js'

const project = ProjectRef.optional()
const RunnerId = z.string().min(1).max(200).describe('Runner id (from list_runners); omit for the default.')

export class TaskActionTools extends AbstractApiTools {
  definitions(): ToolDef[] {
    return [
      this.tool({
        name: 'create_task',
        access: 'operate',
        hint: 'giao một việc mới cho dashboard; `run: true` để chạy ngay, rồi theo dõi bằng `list_jobs` / `get_task_state`.',
        title: 'Create task',
        description:
          'Create a pipeline task from a prompt. With `run: true` the first step (or the orchestrator, '
          + 'when the pipeline enables it) starts right away. Returns the task id and the job, if any.',
        input: {
          project,
          prompt: z.string().min(1).max(200_000).describe('Full brief, stored as `request.md`.'),
          name: z.string().min(1).max(500).optional(),
          profileName: z.string().min(1).optional().describe('Pipeline profile (from list_pipeline_profiles).'),
          runnerId: RunnerId.optional(),
          branch: z.string().max(200).optional().describe('Preferred git branch.'),
          parentTaskId: TaskIdSchema.optional(),
          knowledgeInputs: z.array(z.string().min(1)).optional().describe('Knowledge ids (from list_knowledge).'),
          autoReview: z.boolean().optional(),
          run: z.boolean().optional().describe('Start immediately. Default false.'),
        },
        run: ({ project: projectId, ...body }) =>
          this.call('POST', '/api/tasks', { project: projectId, body }, (p) => ({
            taskId: p?.task?.taskId ?? null,
            firstStepId: p?.task?.firstStep?.id ?? null,
            orchestrated: p?.orchestrated === true,
            job: publicJob(p?.job),
          })),
      }),
      this.tool({
        name: 'run_task_step',
        access: 'operate',
        title: 'Run task step',
        description:
          'Run the current step of a task. With `targetStepId` it keeps going until that step, a human '
          + 'gate or a failure.',
        input: {
          project,
          taskId: TaskIdSchema,
          targetStepId: TaskIdSchema.optional(),
          skipIntermediate: z.boolean().optional().describe('Jump straight to `targetStepId`.'),
          runnerId: RunnerId.optional(),
        },
        run: ({ project: projectId, taskId, ...body }) =>
          this.startJob(taskId, 'run-step', projectId, body),
      }),
      this.tool({
        name: 'send_task_feedback',
        access: 'operate',
        title: 'Send feedback to a task',
        description: 'Continue the agent session of a task (or of one step) with a message.',
        input: {
          project,
          taskId: TaskIdSchema,
          feedback: z.string().min(1).max(50_000),
          stepId: z.string().min(1).max(200).optional(),
          mode: z.enum(['queue', 'immediate']).optional()
            .describe('`queue` (default) waits for the running job; `immediate` cancels it.'),
        },
        run: ({ project: projectId, taskId, ...body }) =>
          this.startJob(taskId, 'feedback', projectId, body),
      }),
      this.tool({
        name: 'resolve_task_gate',
        access: 'operate',
        title: 'Approve or reject a human gate',
        description:
          'Answer the pending human-in-the-loop gate of a task. This is a human decision: call it only '
          + 'when the user explicitly approved or rejected this gate.',
        input: {
          project,
          taskId: TaskIdSchema,
          gateId: z.string().min(1).describe('`hitlPending` of the task (from list_tasks).'),
          action: z.enum(['approve', 'reject']),
          feedback: z.string().max(50_000).optional(),
        },
        run: (args) => this.resolveGate(args),
      }),
      this.tool({
        name: 'write_artifact',
        access: 'operate',
        title: 'Write task artifact',
        description:
          'Create or replace a markdown artifact of a task. Pass the `mtime` from read_artifact to '
          + 'refuse overwriting a newer version.',
        input: {
          project,
          taskId: TaskIdSchema,
          name: z.string().min(1).max(200).describe('File name ending in `.md`.'),
          content: z.string().max(1_000_000),
          mtime: z.number().optional(),
        },
        run: ({ project: projectId, taskId, name, content, mtime }) =>
          this.call(
            'PUT',
            '/api/artifact',
            { project: projectId, query: { id: taskId, name }, body: { content, mtime } },
            (p) => ({ taskId, name, mtime: p?.mtime ?? null }),
          ),
      }),
    ]
  }

  private startJob(taskId: string, action: string, projectId: string | undefined, body: unknown): Promise<any> {
    return this.call('POST', `/api/tasks/${taskId}/${action}`, { project: projectId, body }, (p) => ({
      ...p,
      job: publicJob(p?.job),
    }))
  }

  private async resolveGate({ project: projectId, taskId, gateId, action, feedback }: any): Promise<any> {
    const { status, payload } = await this.api.request('GET', '/api/tasks', { project: projectId })
    if (status !== 200) return this.fail(status === 404 ? 'not_found' : 'internal', payload?.error ?? `HTTP ${status}`)
    const task = (payload?.tasks ?? []).find((t: any) => t.task_id === taskId)
    if (!task) return this.fail('not_found', `task not found: ${taskId}`)
    if (task.hitl_pending !== gateId) {
      return this.fail('invalid_input', `gate đang chờ là ${JSON.stringify(task.hitl_pending ?? null)}, không phải ${gateId}`)
    }
    return this.call('PUT', '/api/task-state', {
      project: projectId,
      query: { id: taskId },
      body: { action, gate_id: gateId, feedback, mtime: task.state_mtime },
    })
  }
}
