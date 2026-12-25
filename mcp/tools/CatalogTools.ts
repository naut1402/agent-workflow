// xem docs/mcp/server.md §4.17
import { z } from 'zod'
import { KNOWLEDGE_SCOPES } from '../../src/features/knowledge/schemas/knowledge.js'
import { USAGE_GROUP_BYS } from '../../src/features/statistics/schemas/usageStats.js'
import { AbstractApiTools } from '../AbstractApiTools.js'
import type { ToolDef } from '../AbstractMcpTools.js'
import { ProjectRef } from './ProjectTools.js'

const project = ProjectRef.optional()
const AgentSection = z.string().max(100_000)

export class CatalogTools extends AbstractApiTools {
  definitions(): ToolDef[] {
    return [
      this.tool({
        name: 'list_pipeline_profiles',
        access: 'read',
        title: 'List pipeline profiles',
        description: 'List pipeline profiles of a project, or read one when `name` is given.',
        input: { project, name: z.string().min(1).max(100).optional() },
        run: ({ project: projectId, name }) =>
          this.call('GET', '/api/pipeline-profiles', { project: projectId, query: { name } }),
      }),
      this.tool({
        name: 'save_pipeline_profile',
        access: 'operate',
        title: 'Save pipeline profile',
        description:
          'Create a pipeline profile, or replace the one with the same name. `pipeline` has the shape '
          + '`list_pipeline_profiles` returns for one profile.',
        input: {
          project,
          name: z.string().min(1).max(100),
          pipeline: z
            .object({ steps: z.array(z.record(z.string(), z.unknown())).min(1).max(50) })
            .passthrough(),
        },
        run: ({ project: projectId, name, pipeline }) =>
          this.call('POST', '/api/pipeline-profiles', { project: projectId, body: { name, pipeline } }),
      }),
      this.tool({
        name: 'list_agents',
        access: 'read',
        title: 'List custom agents',
        description: 'List custom agents available to a project (project and global scope).',
        input: { project },
        run: ({ project: projectId }) => this.call('GET', '/api/custom-agents', { project: projectId }),
      }),
      this.tool({
        name: 'save_agent',
        access: 'operate',
        title: 'Save custom agent',
        description:
          'Create a custom agent of the project, or replace the one with the same name. A pipeline step '
          + 'refers to it as `dashboard:<name>`.',
        input: {
          project,
          name: z.string().min(1).max(100),
          description: z.string().max(1000).optional(),
          model: z.string().min(1).max(100).optional(),
          skills: z.array(z.string().min(1).max(200)).max(32).optional(),
          sections: z
            .object({
              role: AgentSection.optional(),
              workflow: AgentSection.optional(),
              guardrail: AgentSection.optional(),
              output: AgentSection.optional(),
            })
            .describe('Body of the agent prompt, one markdown text per section.'),
        },
        run: ({ project: projectId, ...draft }) =>
          this.call('POST', '/api/custom-agents', { project: projectId, body: { draft, scope: 'project' } }),
      }),
      this.tool({
        name: 'list_knowledge',
        access: 'read',
        title: 'Search knowledge',
        description: 'List or search knowledge entries. Read the content with get_knowledge_bundle.',
        input: {
          project,
          q: z.string().max(200).optional(),
          scope: z.enum([...KNOWLEDGE_SCOPES, 'all']).optional(),
          tags: z.array(z.string().min(1).max(32)).max(10).optional(),
        },
        run: ({ project: projectId, q, scope, tags }) =>
          this.call('GET', '/api/knowledge', { project: projectId, query: { q, scope, tags: tags?.join(',') } }),
      }),
      this.tool({
        name: 'save_knowledge',
        access: 'operate',
        title: 'Save knowledge entry',
        description: 'Create a knowledge entry, or replace an existing one when `id` is given.',
        input: {
          project,
          id: z.string().min(1).max(200).optional().describe('`<scope>/<slug>` of an existing entry.'),
          title: z.string().min(1).max(200),
          content: z.string().min(1).max(512 * 1024),
          scope: z.enum(KNOWLEDGE_SCOPES).optional().describe('Default `project`.'),
          tags: z.array(z.string().min(1).max(32)).max(16).optional(),
        },
        run: ({ project: projectId, id, ...body }) =>
          this.call(id ? 'PUT' : 'POST', '/api/knowledge', { project: projectId, query: { id }, body }),
      }),
      this.tool({
        name: 'get_usage_stats',
        access: 'read',
        title: 'Get token usage',
        description: 'Token usage of runner jobs, grouped by one dimension.',
        input: {
          projectId: z.string().min(1).max(200).optional().describe('Only this project.'),
          taskId: z.string().min(1).max(200).optional(),
          from: z.string().max(200).optional().describe('ISO date or datetime.'),
          to: z.string().max(200).optional(),
          groupBy: z.enum(USAGE_GROUP_BYS).optional().describe('Default `task`.'),
        },
        run: ({ projectId, taskId, from, to, groupBy }) =>
          this.call('GET', '/api/statistics/usage', { project: projectId, query: { task: taskId, from, to, groupBy } }),
      }),
    ]
  }
}
