import { z } from 'zod'
import { AbstractHttpController } from '../../backend/http/AbstractHttpController.js'
import { Controller, Delete, Get, Post, Put } from '../../backend/http/decorators.js'
import { FormRequest, type RequestSource } from '../../backend/http/FormRequest.js'
import { emitEntity } from '../../backend/events/index.js'
import { isPrivateHostname } from '../../backend/lib/netUtils.js'
import { emitAudit } from '../../backend/log/store.js'
import { createPluginsBusiness, type PluginsBusiness } from './business/index.js'

const NAME = '[A-Za-z0-9][A-Za-z0-9._-]{0,99}'
const GITHUB_REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/
const OPTION_KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,99}$/
const MAX_SOURCE_LENGTH = 500
const MAX_OPTION_LENGTH = 8192

const nameSchema = z.string().regex(new RegExp(`^${NAME}$`))
const pluginIdSchema = z.string().regex(new RegExp(`^${NAME}@${NAME}$`))

function isSingleLine(value: string): boolean {
  return !/[\p{Cc}\u2028\u2029]/u.test(value)
}

function isPublicHttpsUrl(value: string): boolean {
  if (!/^https:\/\/[^\s\\]+$/i.test(value)) return false
  try {
    const url = new URL(value)
    return !url.username && !url.password && !url.hostname.startsWith('[') && !isPrivateHostname(url.hostname)
  } catch {
    return false
  }
}

const AddMarketplaceSchema = z.object({
  source: z
    .string()
    .max(MAX_SOURCE_LENGTH)
    .refine((value) => isSingleLine(value) && (GITHUB_REPO.test(value) || isPublicHttpsUrl(value))),
})
const MarketplaceNameSchema = z.object({ name: nameSchema })
const PluginSchema = z.object({ plugin: pluginIdSchema })
const ListPluginsSchema = z.object({
  marketplace: nameSchema.optional(),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
})
const SetPluginOptionsSchema = z.object({
  plugin: pluginIdSchema,
  values: z
    .record(z.string().regex(OPTION_KEY), z.string().max(MAX_OPTION_LENGTH).refine(isSingleLine))
    .refine((values) => Object.keys(values).length > 0),
})

export class AddMarketplaceRequest extends FormRequest<typeof AddMarketplaceSchema> {
  static schema = AddMarketplaceSchema
  static source: RequestSource = 'body'
  static invalid = 'invalid marketplace source: use owner/repo or a public https:// URL'
}

export class MarketplaceNameRequest extends FormRequest<typeof MarketplaceNameSchema> {
  static schema = MarketplaceNameSchema
  static source: RequestSource = 'params'
  static invalid = 'invalid marketplace name'
}

export class ListPluginsRequest extends FormRequest<typeof ListPluginsSchema> {
  static schema = ListPluginsSchema
  static invalid = 'invalid plugin list query'

  prepare(raw: Record<string, unknown>) {
    return { marketplace: raw.marketplace || undefined, q: raw.q || undefined, limit: raw.limit || undefined }
  }
}

export class PluginRequest extends FormRequest<typeof PluginSchema> {
  static schema = PluginSchema
  static source: RequestSource = 'body'
  static invalid = 'invalid plugin id: use name@marketplace'
}

export class PluginOptionsRequest extends FormRequest<typeof PluginSchema> {
  static schema = PluginSchema
  static invalid = 'invalid plugin id: use name@marketplace'
}

export class SetPluginOptionsRequest extends FormRequest<typeof SetPluginOptionsSchema> {
  static schema = SetPluginOptionsSchema
  static source: RequestSource = 'body'
  static invalid = 'invalid plugin options: values must be single-line strings'
}

const EVENT_OP = { create: 'created', update: 'updated', delete: 'deleted' } as const

type ChangeOp = keyof typeof EVENT_OP
type Failure = { status: number; error: string }

@Controller({ order: 62, inject: () => createPluginsBusiness() })
export class PluginsController extends AbstractHttpController {
  constructor(private readonly biz: PluginsBusiness) {
    super()
  }

  @Get('/api/plugins/status')
  status() {
    return this.biz.status()
  }

  @Get('/api/plugins/marketplaces')
  async listMarketplaces() {
    return this.reply(await this.biz.listMarketplaces())
  }

  @Post('/api/plugins/marketplaces', AddMarketplaceRequest)
  async addMarketplace(req: AddMarketplaceRequest) {
    return this.marketplaceChanged('create', 'add', await this.biz.addMarketplace(req.data.source))
  }

  @Delete('/api/plugins/marketplaces/:name', MarketplaceNameRequest)
  async removeMarketplace(req: MarketplaceNameRequest) {
    return this.marketplaceChanged('delete', 'remove', await this.biz.removeMarketplace(req.data.name))
  }

  @Post('/api/plugins/marketplaces/:name/update', MarketplaceNameRequest)
  async updateMarketplace(req: MarketplaceNameRequest) {
    return this.marketplaceChanged('update', 'update', await this.biz.updateMarketplace(req.data.name))
  }

  @Get('/api/plugins', ListPluginsRequest)
  async listPlugins(req: ListPluginsRequest) {
    return this.reply(await this.biz.listPlugins(req.data))
  }

  @Post('/api/plugins/install', PluginRequest)
  async install(req: PluginRequest) {
    return this.pluginChanged('create', 'install', await this.biz.install(req.data.plugin))
  }

  @Post('/api/plugins/uninstall', PluginRequest)
  async uninstall(req: PluginRequest) {
    return this.pluginChanged('delete', 'uninstall', await this.biz.uninstall(req.data.plugin))
  }

  @Post('/api/plugins/enable', PluginRequest)
  async enable(req: PluginRequest) {
    return this.pluginChanged('update', 'enable', await this.biz.enable(req.data.plugin))
  }

  @Post('/api/plugins/disable', PluginRequest)
  async disable(req: PluginRequest) {
    return this.pluginChanged('update', 'disable', await this.biz.disable(req.data.plugin))
  }

  @Get('/api/plugins/options', PluginOptionsRequest)
  async getOptions(req: PluginOptionsRequest) {
    return this.reply(await this.biz.getOptions(req.data.plugin))
  }

  @Put('/api/plugins/options', SetPluginOptionsRequest)
  async setOptions(req: SetPluginOptionsRequest) {
    const { plugin, values } = req.data
    return this.pluginChanged('update', 'configure', await this.biz.setOptions(plugin, values))
  }

  private marketplaceChanged(op: ChangeOp, action: string, result: { name: string } | Failure) {
    if (!('error' in result)) this.record(op, 'plugin-marketplace', result.name, action)
    return this.reply(result)
  }

  private pluginChanged(op: ChangeOp, action: string, result: { plugin: string } | Failure) {
    if (!('error' in result)) this.record(op, 'plugin', result.plugin, action)
    return this.reply(result)
  }

  private record(op: ChangeOp, entity: 'plugin' | 'plugin-marketplace', id: string, action: string) {
    emitAudit({ op, entity, identifier: id, projectId: null, detail: { action } })
    emitEntity(EVENT_OP[op], entity, { id, projectId: null, detail: { action } })
  }

  private reply<T extends object>(result: T | Failure) {
    return 'error' in result ? this.fail(result.status, result.error) : result
  }
}
