// `claude plugin …` giả: ghi lại argv + stdin vào `<CLAUDE_CONFIG_DIR>/calls.jsonl`,
// giữ trạng thái trong `<CLAUDE_CONFIG_DIR>/fake.json`.
import fs from 'node:fs'
import path from 'node:path'

const configDir = process.env.CLAUDE_CONFIG_DIR
const argv = process.argv.slice(2)
const stateFile = path.join(configDir, 'fake.json')

const state = fs.existsSync(stateFile)
  ? JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  : { marketplaces: [], installed: {}, options: {} }

const stdin = argv.includes('--values-stdin') ? fs.readFileSync(0, 'utf8') : null
fs.appendFileSync(path.join(configDir, 'calls.jsonl'), `${JSON.stringify({ argv, stdin })}\n`)

const target = argv.at(-1)
const command = argv[1] === 'marketplace' ? `marketplace ${argv[2]}` : argv[1]

function save() {
  fs.writeFileSync(stateFile, JSON.stringify(state))
}

function ok(extra = {}) {
  save()
  console.log('Working…')
  console.log(JSON.stringify({ command, outcome: 'ok', ...extra }))
  process.exit(0)
}

function fail(message) {
  console.log(JSON.stringify({ command, outcome: 'failed', message }))
  console.error(`✘ ${message}`)
  process.exit(1)
}

const SCHEMA = {
  hub_url: { type: 'string', title: 'Hub URL', description: 'Địa chỉ hub', required: true },
  token: { type: 'string', title: 'Token', sensitive: true },
  flag: { type: 'boolean', title: 'Flag' },
}

switch (command) {
  case 'marketplace list':
    console.log(JSON.stringify(state.marketplaces, null, 2))
    break
  case 'marketplace add': {
    if (target === 'nobody/missing') {
      fail(
        `Failed to clone into ${path.join(configDir, 'plugins', 'x')} from https://user:pw@example.com/x.git\n\n` +
          `Original error: ${'e'.repeat(2000)}`,
      )
    }
    if (target === 'nobody/hang') {
      setInterval(() => {}, 1000)
      break
    }
    const name = target.split('/').at(-1)
    state.marketplaces.push({
      name,
      source: 'github',
      repo: target,
      installLocation: path.join(configDir, 'plugins', 'marketplaces', name),
    })
    ok({ marketplace: name })
    break
  }
  case 'marketplace remove':
    if (!state.marketplaces.some((m) => m.name === target)) fail(`Marketplace '${target}' not found`)
    state.marketplaces = state.marketplaces.filter((m) => m.name !== target)
    ok({ marketplace: target })
    break
  case 'marketplace update':
    ok({ marketplace: target })
    break
  case 'list':
    console.log(
      JSON.stringify({
        installed: [
          { id: 'internal@builtin', version: 'unknown', scope: 'user', enabled: true },
          { id: 'elsewhere@demo', version: '1.0.0', scope: 'project', enabled: true },
          ...Object.entries(state.installed).map(([id, enabled]) => ({
            id,
            version: '1.2.3',
            scope: 'user',
            enabled,
            installPath: path.join(configDir, 'plugins', 'cache', id),
            hasUserConfig: true,
          })),
        ],
        available: [
          { pluginId: 'alpha@demo', name: 'alpha', marketplaceName: 'demo', version: '1.0.0', description: 'Ghi nhớ' },
          { pluginId: 'beta@demo', name: 'beta', marketplaceName: 'demo', source: './beta' },
          { pluginId: 'gamma@other', name: 'gamma', marketplaceName: 'other', description: 'Khác' },
        ],
      }),
    )
    break
  case 'install':
    state.installed[target] = true
    ok({ pluginId: target })
    break
  case 'uninstall':
    if (!(target in state.installed)) fail(`Plugin "${target}" is not installed`)
    delete state.installed[target]
    ok({ pluginId: target })
    break
  case 'enable':
  case 'disable':
    state.installed[target] = command === 'enable'
    ok({ pluginId: target })
    break
  case 'configure': {
    if (stdin === null) {
      console.log(
        JSON.stringify(
          {
            pluginId: target,
            schema: SCHEMA,
            inputs: { hub_url: state.options.hub_url ?? '', token: state.options.token ?? '', flag: 'false' },
            choices: { flag: ['true', 'false'] },
            configured: Object.keys(state.options),
          },
          null,
          2,
        ),
      )
      break
    }
    const values = JSON.parse(stdin)
    const unknown = Object.keys(values).find((key) => !(key in SCHEMA))
    if (unknown) {
      const message = `No option "${unknown}" (got ${Object.values(values).join(', ')})`
      console.log(JSON.stringify({ pluginId: target, refused: { message } }, null, 2))
      process.exit(1)
    }
    Object.assign(state.options, values)
    ok({ pluginId: target })
    break
  }
  default:
    fail(`unknown command ${command}`)
}
