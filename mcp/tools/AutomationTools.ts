// xem docs/mcp/server.md §4.16
import { z } from 'zod'
import {
  AutomationAction,
  AutomationIdSchema,
  AutomationTrigger,
  MAX_ACTIONS,
  MAX_TRIGGERS,
} from '../../src/features/automations/schemas/automation.js'
import { AbstractApiTools } from '../AbstractApiTools.js'
import type { ToolDef } from '../AbstractMcpTools.js'
import { ProjectRef } from './ProjectTools.js'

const project = ProjectRef.optional()
const AutomationId = AutomationIdSchema.describe('Automation id (from list_automations).')

const RULE_FIELDS = {
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  triggers: z.array(AutomationTrigger).min(1).max(MAX_TRIGGERS)
    .describe('Any match starts the rule. `timer` (once / interval / cron from `startAt`), `event` or `webhook` (secret is created on the dashboard).'),
  actions: z.array(AutomationAction).min(1).max(MAX_ACTIONS)
    .describe(
      'Run in order. `runTask` mode=create needs `prompt`, mode=existing needs `taskId`; '
      + 'later steps may use `{{trigger.…}}` and `{{steps.N.…}}`.',
    ),
}

export class AutomationTools extends AbstractApiTools {
  definitions(): ToolDef[] {
    return [
      this.tool({
        name: 'list_automations',
        access: 'read',
        title: 'List automations',
        description: 'List the automation rules of a project with their last outcome and next run.',
        input: { project },
        run: ({ project: projectId }) => this.call('GET', '/api/automations', { project: projectId }),
      }),
      this.tool({
        name: 'list_automation_runs',
        access: 'read',
        title: 'List automation runs',
        description: 'List recent automation runs of a project, with the result of each step.',
        input: {
          project,
          automationId: AutomationId.optional(),
          limit: z.number().int().min(1).max(50).optional().describe('Default 20.'),
        },
        run: ({ project: projectId, automationId, limit = 20 }) =>
          this.call('GET', '/api/automations/runs', { project: projectId, query: { limit: 50 } }, (p) => ({
            runs: (p?.runs ?? [])
              .filter((r: any) => !automationId || r.automationId === automationId)
              .slice(0, limit),
          })),
      }),
      this.tool({
        name: 'list_automation_event_types',
        access: 'read',
        title: 'List automation event types',
        description: 'List the event types usable in an `event` trigger.',
        input: {},
        run: () => this.call('GET', '/api/automations/event-types'),
      }),
      this.tool({
        name: 'create_automation',
        access: 'operate',
        hint: 'giao việc lặp lại hoặc theo sự kiện; việc chạy một lần ngay thì dùng `create_task`.',
        title: 'Create automation',
        description: 'Create an automation rule: triggers (timer, event or webhook) that start a chain of actions.',
        input: { project, ...RULE_FIELDS, enabled: z.boolean().optional().describe('Default true.') },
        run: ({ project: projectId, ...body }) =>
          this.call('POST', '/api/automations', { project: projectId, body }),
      }),
      this.tool({
        name: 'update_automation',
        access: 'operate',
        title: 'Update automation',
        description: 'Replace the whole content of an automation rule: read it first, send every field back.',
        input: { project, automationId: AutomationId, ...RULE_FIELDS, enabled: z.boolean() },
        run: ({ project: projectId, automationId, ...body }) =>
          this.call('PUT', `/api/automations/${automationId}`, { project: projectId, body }),
      }),
      this.tool({
        name: 'toggle_automation',
        access: 'operate',
        title: 'Enable or disable automation',
        description: 'Turn an automation rule on or off.',
        input: { project, automationId: AutomationId, enabled: z.boolean() },
        run: ({ project: projectId, automationId, enabled }) =>
          this.call('POST', `/api/automations/${automationId}/toggle`, { project: projectId, body: { enabled } }),
      }),
      this.tool({
        name: 'run_automation',
        access: 'operate',
        title: 'Run automation now',
        description: 'Start an automation rule now. Returns the run; follow it with list_automation_runs.',
        input: { project, automationId: AutomationId },
        run: ({ project: projectId, automationId }) =>
          this.call('POST', `/api/automations/${automationId}/run`, { project: projectId, body: {} }),
      }),
      this.tool({
        name: 'delete_automation',
        access: 'operate',
        destructive: true,
        title: 'Delete automation',
        description: 'Delete an automation rule and its runtime state.',
        input: { project, automationId: AutomationId },
        run: ({ project: projectId, automationId }) =>
          this.call('DELETE', `/api/automations/${automationId}`, { project: projectId }),
      }),
    ]
  }
}
