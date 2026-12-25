// xem docs/mcp/server.md §4.17
import { z } from 'zod'
import { KNOWLEDGE_SCOPES } from '../../src/features/knowledge/schemas/knowledge.js'
import { USAGE_GROUP_BYS } from '../../src/features/statistics/schemas/usageStats.js'
import { AbstractApiTools } from '../AbstractApiTools.js'
import type { ToolDef } from '../AbstractMcpTools.js'
import { ProjectRef } from './ProjectTools.js'

const project = ProjectRef.optional()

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
        name: 'list_agents',
        access: 'read',
        title: 'List custom agents',
        description: 'List custom agents available to a project (project and global scope).',
        input: { project },
        run: ({ project: projectId }) => this.call('GET', '/api/custom-agents', { project: projectId }),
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
