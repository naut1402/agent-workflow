import { z } from 'zod'
import {
  dirname,
  existsSync,
  homeDir,
  joinPath,
  mkdirSync,
  randomUUID,
  unlink,
  writeTextFile,
} from '../../../backend/lib/fileHelper.js'
// Peer sâu: `runner/business/index.js` đang nằm trong vòng import với `jobQueue.ts`,
// và chỗ này chỉ cần hàm spawn, không cần cả runner.
import { runCliProcess, type ProcResult } from '../../runner/business/providers/cliProcess.js'
import {
  PluginManagerError,
  type PluginCatalog,
  type PluginManager,
  type PluginMarketplace,
  type PluginOption,
} from './PluginManager.js'

const READ_TIMEOUT_MS = 30_000
const WRITE_TIMEOUT_MS = 120_000
const CATALOG_TTL_MS = 60_000
const MAX_MESSAGE_LENGTH = 300
const MIN_REDACTED_LENGTH = 4
const BUILTIN_MARKETPLACE = 'builtin'
const USER_SCOPE = 'user'

const optionalText = z.string().nullish().catch(null)

const MarketplaceListOutput = z.array(
  z.object({ name: z.string(), source: z.string().catch('unknown'), repo: optionalText, url: optionalText }),
)

const PluginListOutput = z.object({
  installed: z.array(
    z.object({
      id: z.string(),
      version: optionalText,
      scope: z.string().catch(USER_SCOPE),
      enabled: z.boolean().catch(false),
      hasUserConfig: z.boolean().catch(false),
      summary: optionalText,
    }),
  ),
  available: z
    .array(
      z.object({
        pluginId: z.string(),
        name: z.string(),
        marketplaceName: z.string(),
        version: optionalText,
        description: optionalText,
      }),
    )
    .default([]),
})

const OptionsOutput = z.object({
  schema: z.record(
    z.object({
      type: z.string().catch('string'),
      title: optionalText,
      description: optionalText,
      required: z.boolean().catch(false),
      sensitive: z.boolean().catch(false),
    }),
  ),
  inputs: z.record(z.unknown()).catch({}),
  choices: z.record(z.array(z.string())).catch({}),
  configured: z.array(z.string()).catch([]),
})

const FailureOutput = z.object({
  message: optionalText,
  refused: z.object({ message: optionalText }).nullish().catch(null),
})

const AddedMarketplaceOutput = z.object({ marketplace: z.string() })

export interface ClaudeCliPluginManagerOptions {
  cliPath?: string
  /** Đứng trước mọi tham số — trỏ vào script khi `cliPath` là runtime. */
  prefixArgs?: string[]
  configDir: string
  workDir: string
  timeoutMs?: number
  /** Gọi sau mỗi thao tác ghi thành công. */
  onChanged?: () => void
}

function parseJson(stdout: string): unknown {
  const text = stdout.trim()
  try {
    return JSON.parse(text)
  } catch {
    const lastObject = text
      .split('\n')
      .reverse()
      .find((line) => line.startsWith('{'))
    try {
      return lastObject ? JSON.parse(lastObject) : null
    } catch {
      return null
    }
  }
}

function splitPluginId(id: string): { name: string; marketplace: string } {
  const at = id.lastIndexOf('@')
  return at > 0 ? { name: id.slice(0, at), marketplace: id.slice(at + 1) } : { name: id, marketplace: '' }
}

function withoutUserInfo(text: string): string {
  return text.replace(/(https?:\/\/)[^/\s@]+@/gi, '$1')
}

export class ClaudeCliPluginManager implements PluginManager {
  private readonly cliPath: string
  private readonly prefixArgs: string[]
  private writes: Promise<unknown> = Promise.resolve()
  private catalog: { at: number; value: Promise<PluginCatalog> } | null = null

  constructor(private readonly opts: ClaudeCliPluginManagerOptions) {
    this.cliPath = opts.cliPath ?? 'claude'
    this.prefixArgs = opts.prefixArgs ?? []
  }

  async isWritable(): Promise<boolean> {
    const { configDir } = this.opts
    const target = [joinPath(configDir, 'plugins'), configDir, dirname(configDir)].find((p) => existsSync(p))
    if (!target) return false
    const probe = joinPath(target, `.write-probe-${randomUUID()}`)
    try {
      await writeTextFile(probe, '')
      await unlink(probe)
      return true
    } catch {
      return false
    }
  }

  async listMarketplaces(): Promise<PluginMarketplace[]> {
    const items = await this.read(MarketplaceListOutput, ['marketplace', 'list', '--json'])
    return items.map((m) => ({
      name: m.name,
      source: m.source,
      location: m.repo ?? (m.url ? withoutUserInfo(m.url) : null),
    }))
  }

  async addMarketplace(source: string): Promise<string> {
    const stdout = await this.write(['marketplace', 'add', '--json', '--scope', USER_SCOPE, '--', source])
    const parsed = AddedMarketplaceOutput.safeParse(parseJson(stdout))
    if (!parsed.success) throw new PluginManagerError('unexpected claude CLI output')
    return parsed.data.marketplace
  }

  async removeMarketplace(name: string): Promise<void> {
    await this.write(['marketplace', 'remove', '--json', '--', name])
  }

  async updateMarketplace(name: string): Promise<void> {
    await this.write(['marketplace', 'update', '--json', '--', name])
  }

  listPlugins(): Promise<PluginCatalog> {
    if (this.catalog && Date.now() - this.catalog.at < CATALOG_TTL_MS) return this.catalog.value
    const entry = { at: Date.now(), value: this.loadCatalog() }
    this.catalog = entry
    entry.value.catch(() => {
      if (this.catalog === entry) this.catalog = null
    })
    return entry.value
  }

  async install(plugin: string): Promise<void> {
    await this.write(['install', '--json', '--scope', USER_SCOPE, '--', plugin])
  }

  async uninstall(plugin: string): Promise<void> {
    await this.write(['uninstall', '--json', '--scope', USER_SCOPE, '--', plugin])
  }

  async enable(plugin: string): Promise<void> {
    await this.write(['enable', '--json', '--scope', USER_SCOPE, '--', plugin])
  }

  async disable(plugin: string): Promise<void> {
    await this.write(['disable', '--json', '--scope', USER_SCOPE, '--', plugin])
  }

  async getOptions(plugin: string): Promise<PluginOption[]> {
    const out = await this.read(OptionsOutput, ['configure', '--json', '--', plugin])
    return Object.entries(out.schema).map(([key, option]) => {
      const input = out.inputs[key]
      return {
        key,
        type: option.type,
        title: option.title || key,
        description: option.description ?? null,
        required: option.required,
        sensitive: option.sensitive,
        choices: out.choices[key] ?? [],
        set: out.configured.includes(key),
        value: option.sensitive || input === undefined || input === null ? null : String(input),
      }
    })
  }

  async setOptions(plugin: string, values: Record<string, string>): Promise<void> {
    await this.write(['configure', '--json', '--values-stdin', '--', plugin], values)
  }

  private async loadCatalog(): Promise<PluginCatalog> {
    const out = await this.read(PluginListOutput, ['list', '--json', '--available'])
    return {
      installed: out.installed
        .filter((p) => p.scope === USER_SCOPE)
        .map((p) => ({
          id: p.id,
          ...splitPluginId(p.id),
          version: p.version ?? null,
          description: p.summary ?? null,
          enabled: p.enabled,
          hasOptions: p.hasUserConfig,
        }))
        .filter((p) => p.marketplace !== BUILTIN_MARKETPLACE),
      available: out.available.map((p) => ({
        id: p.pluginId,
        name: p.name,
        marketplace: p.marketplaceName,
        version: p.version ?? null,
        description: p.description ?? null,
      })),
    }
  }

  private async read<S extends z.ZodTypeAny>(schema: S, args: string[]): Promise<z.output<S>> {
    const parsed = schema.safeParse(parseJson(await this.run(args, READ_TIMEOUT_MS)))
    if (!parsed.success) throw new PluginManagerError('unexpected claude CLI output')
    return parsed.data
  }

  /** Các thao tác ghi chạy lần lượt: CLI đọc rồi ghi đè nguyên file cấu hình. */
  private write(args: string[], values?: Record<string, string>): Promise<string> {
    const next = this.writes.then(async () => {
      try {
        const stdout = await this.run(args, WRITE_TIMEOUT_MS, values)
        this.opts.onChanged?.()
        return stdout
      } finally {
        this.catalog = null
      }
    })
    this.writes = next.catch(() => {})
    return next
  }

  private async run(args: string[], defaultTimeoutMs: number, values?: Record<string, string>): Promise<string> {
    const timeoutMs = this.opts.timeoutMs ?? defaultTimeoutMs
    let result: ProcResult
    try {
      mkdirSync(this.opts.workDir, { recursive: true })
      result = await runCliProcess(this.cliPath, [...this.prefixArgs, 'plugin', ...args], {
        cwd: this.opts.workDir,
        env: { ...process.env, CLAUDE_CONFIG_DIR: this.opts.configDir },
        timeoutMs,
        stdin: 'pipe',
        shell: false,
        stdinInput: values ? JSON.stringify(values) : undefined,
      })
    } catch {
      throw new PluginManagerError('cannot run the claude CLI')
    }
    if (result.killed) throw new PluginManagerError(`claude CLI timed out after ${Math.round(timeoutMs / 1000)}s`)
    if (result.exitCode !== 0) throw new PluginManagerError(this.failureMessage(result, Object.values(values ?? {})))
    return result.stdout
  }

  private failureMessage(result: ProcResult, submitted: string[]): string {
    const parsed = FailureOutput.safeParse(parseJson(result.stdout))
    const fromJson = parsed.success ? (parsed.data.message ?? parsed.data.refused?.message) : null
    const lines = (fromJson || result.stderr || result.stdout).split('\n').map((line) => line.trim())
    let message = lines.find(Boolean) ?? `claude CLI exit code ${result.exitCode ?? 'unknown'}`
    for (const value of submitted.filter((v) => v.length >= MIN_REDACTED_LENGTH)) {
      message = message.replaceAll(value, '***')
    }
    for (const dir of [this.opts.configDir, homeDir()]) {
      message = message.replaceAll(dir, '~').replaceAll(dir.replaceAll('\\', '/'), '~')
    }
    return withoutUserInfo(message).slice(0, MAX_MESSAGE_LENGTH)
  }
}
