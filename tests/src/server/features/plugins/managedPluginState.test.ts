import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  prepareManagedPluginState,
  saveManagedPluginState,
} from '../../../../../src/features/plugins/business/managedPluginState.js'

let base: string
let configDir: string
let stateFile: string

const write = (name: string, value: unknown) => {
  const file = path.join(configDir, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}
const read = (name: string) => JSON.parse(fs.readFileSync(path.join(configDir, name), 'utf8'))
const readState = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'dtd-plugin-state-'))
  configDir = path.join(base, '.claude')
  stateFile = path.join(base, 'state.json')
  fs.mkdirSync(configDir)
})

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe('lần đầu', () => {
  test('đổi đường dẫn của host sang thư mục hiện tại và lưu trạng thái', () => {
    write('settings.json', { model: 'opus', enabledPlugins: { 'a@m': true } })
    write('plugins/known_marketplaces.json', {
      m: { source: { source: 'github', repo: 'acme/m' }, installLocation: '/home/someone/.claude/plugins/marketplaces/m' },
      local: { source: { source: 'directory', path: '/srv/market' }, installLocation: '/srv/market' },
    })
    write('plugins/installed_plugins.json', {
      version: 2,
      plugins: { 'a@m': [{ scope: 'user', installPath: 'C:\\Users\\x\\.claude\\plugins\\cache\\m\\a\\1.0.0' }] },
    })

    prepareManagedPluginState(configDir, stateFile)

    const markets = read('plugins/known_marketplaces.json')
    expect(markets.m.installLocation).toBe(path.join(configDir, 'plugins/marketplaces/m'))
    expect(markets.local.installLocation).toBe('/srv/market')
    expect(read('plugins/installed_plugins.json').plugins['a@m'][0].installPath).toBe(
      path.join(configDir, 'plugins/cache/m/a/1.0.0'),
    )
    expect(readState()).toEqual({
      enabledPlugins: { 'a@m': true },
      extraKnownMarketplaces: {},
      pluginConfigs: {},
      pluginSecrets: {},
    })
  })

  test('chưa có file nào vẫn chạy được', () => {
    prepareManagedPluginState(configDir, stateFile)
    expect(readState().enabledPlugins).toEqual({})
  })
})

describe('khởi động lại sau khi host chép đè', () => {
  test('khoá plugin lấy từ bản lưu, khoá khác giữ của host', () => {
    write('settings.json', {
      enabledPlugins: { 'mine@m': true },
      extraKnownMarketplaces: { m: { source: { source: 'github', repo: 'acme/m' } } },
      pluginConfigs: { 'mine@m': { options: { hub_url: 'https://hub.example' } } },
    })
    write('.credentials.json', { pluginSecrets: { 'mine@m': { token: 'x'.repeat(20) } } })
    saveManagedPluginState(configDir, stateFile)

    write('settings.json', { model: 'opus', enabledPlugins: { 'host@h': true } })
    write('.credentials.json', { claudeAiOauth: { marker: 1 } })
    prepareManagedPluginState(configDir, stateFile)

    expect(read('settings.json')).toEqual({
      model: 'opus',
      enabledPlugins: { 'mine@m': true },
      extraKnownMarketplaces: { m: { source: { source: 'github', repo: 'acme/m' } } },
      pluginConfigs: { 'mine@m': { options: { hub_url: 'https://hub.example' } } },
    })
    expect(read('.credentials.json')).toEqual({
      claudeAiOauth: { marker: 1 },
      pluginSecrets: { 'mine@m': { token: 'x'.repeat(20) } },
    })
  })

  test('bản lưu không có secret thì không tạo file credential', () => {
    write('settings.json', {})
    saveManagedPluginState(configDir, stateFile)
    prepareManagedPluginState(configDir, stateFile)
    expect(fs.existsSync(path.join(configDir, '.credentials.json'))).toBe(false)
  })
})

describe('file hỏng', () => {
  test('settings.json hỏng → không ghi đè bản lưu, không đụng settings.json', () => {
    write('settings.json', { enabledPlugins: { 'a@m': true } })
    saveManagedPluginState(configDir, stateFile)
    write('settings.json', '{hỏng')
    saveManagedPluginState(configDir, stateFile)
    prepareManagedPluginState(configDir, stateFile)
    expect(readState().enabledPlugins).toEqual({ 'a@m': true })
    expect(fs.readFileSync(path.join(configDir, 'settings.json'), 'utf8')).toBe('{hỏng')
  })

  test('bản lưu hỏng → báo lỗi, giữ nguyên cấu hình', () => {
    write('settings.json', { enabledPlugins: { 'a@m': true } })
    fs.writeFileSync(stateFile, '{hỏng')
    expect(() => prepareManagedPluginState(configDir, stateFile)).toThrow('corrupt')
    expect(read('settings.json')).toEqual({ enabledPlugins: { 'a@m': true } })
  })

  test.skipIf(process.platform === 'win32')('bản lưu chỉ chủ sở hữu đọc được', () => {
    saveManagedPluginState(configDir, stateFile)
    expect(fs.statSync(stateFile).mode & 0o777).toBe(0o600)
  })
})
