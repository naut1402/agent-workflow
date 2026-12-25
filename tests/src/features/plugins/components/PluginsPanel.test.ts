import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createTestI18n, mountWithI18n } from '../../../helpers/i18n'
import PluginsPanel from '@/features/plugins/components/PluginsPanel.vue'
import {
  addMarketplace,
  changePlugin,
  fetchMarketplaces,
  fetchPluginOptions,
  fetchPlugins,
  fetchPluginsStatus,
  removeMarketplace,
  savePluginOptions,
  updateMarketplace,
} from '@/features/plugins/scripts/pluginsApi'

vi.mock('@/features/plugins/scripts/pluginsApi', () => ({
  fetchPluginsStatus: vi.fn(),
  fetchMarketplaces: vi.fn(),
  addMarketplace: vi.fn(),
  removeMarketplace: vi.fn(),
  updateMarketplace: vi.fn(),
  fetchPlugins: vi.fn(),
  changePlugin: vi.fn(),
  fetchPluginOptions: vi.fn(),
  savePluginOptions: vi.fn(),
}))

const i18n = createTestI18n('vi')
const t = (key: string, params: Record<string, unknown> = {}) => (i18n.global.t as any)(`plugins.${key}`, params)

const ALPHA = { id: 'alpha@demo', name: 'alpha', marketplace: 'demo', version: '1.0.0', description: 'Ghi nhớ' }
const MEMORY = { ...ALPHA, id: 'memory@demo', name: 'memory', enabled: true, hasOptions: true }
const QUIET = { ...ALPHA, id: 'quiet@demo', name: 'quiet', enabled: false, hasOptions: false }

let wrapper: VueWrapper<any>

async function mountPanel() {
  wrapper = mountWithI18n(PluginsPanel, { attachTo: document.body })
  await flushPromises()
}

const button = (scope: string, label: string) =>
  document.body.querySelector<HTMLButtonElement>(`${scope} button[aria-label="${label}"]`)!

async function click(el: HTMLElement) {
  el.click()
  await flushPromises()
}

async function openInstalled() {
  await wrapper.findAll('[role="tab"]')[1].trigger('click')
}

beforeEach(() => {
  vi.mocked(fetchPluginsStatus).mockResolvedValue({ mode: 'managed', writable: true })
  vi.mocked(fetchMarketplaces).mockResolvedValue({
    marketplaces: [{ name: 'demo', source: 'github', location: 'acme/demo' }],
  })
  vi.mocked(fetchPlugins).mockResolvedValue({
    installed: [MEMORY, QUIET],
    available: [ALPHA],
    total: 1,
    catalogs: [
      { name: 'demo', count: 1 },
      { name: 'directory', count: 900 },
    ],
  })
  vi.mocked(changePlugin).mockResolvedValue({ plugin: 'x' })
  vi.mocked(removeMarketplace).mockResolvedValue({ name: 'demo' })
  vi.mocked(updateMarketplace).mockResolvedValue({ name: 'demo' })
  vi.mocked(savePluginOptions).mockResolvedValue({ plugin: 'memory@demo' })
})

afterEach(() => {
  wrapper.unmount()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('PluginsPanel', () => {
  it('nguồn không do người dùng thêm vẫn chọn được nhưng không có nút sửa / xoá', async () => {
    await mountPanel()
    expect(wrapper.findAll('[data-source]').map((li) => li.attributes('data-source'))).toEqual(['demo', 'directory'])
    expect(button('[data-source="demo"]', t('removeMarketplace'))).toBeTruthy()
    expect(button('[data-source="directory"]', t('removeMarketplace'))).toBeNull()

    await wrapper.find('[data-source="directory"] .source-pick').trigger('click')
    expect(vi.mocked(fetchPlugins).mock.lastCall![0]).toEqual({ marketplace: 'directory', q: '' })
  })

  it('cài plugin rồi tải lại danh sách', async () => {
    await mountPanel()
    await click(button('[data-plugin="alpha@demo"]', t('install')))
    expect(vi.mocked(changePlugin).mock.lastCall!.slice(0, 2)).toEqual(['install', 'alpha@demo'])
    expect(fetchPlugins).toHaveBeenCalledTimes(2)
    expect(wrapper.find('.ok-msg').text()).toBe(t('messages.installed', { plugin: 'alpha@demo' }))
  })

  it('tab đã cài: bật / tắt theo trạng thái, nút cấu hình chỉ có khi plugin có option', async () => {
    await mountPanel()
    await openInstalled()
    await click(button('[data-plugin="memory@demo"]', t('disable')))
    expect(vi.mocked(changePlugin).mock.lastCall!.slice(0, 2)).toEqual(['disable', 'memory@demo'])
    await click(button('[data-plugin="quiet@demo"]', t('enable')))
    expect(vi.mocked(changePlugin).mock.lastCall!.slice(0, 2)).toEqual(['enable', 'quiet@demo'])
    expect(button('[data-plugin="quiet@demo"]', t('configure'))).toBeNull()
  })

  it('gỡ plugin và xoá marketplace chỉ chạy khi xác nhận', async () => {
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    await mountPanel()
    await click(button('[data-source="demo"]', t('removeMarketplace')))
    await openInstalled()
    await click(button('[data-plugin="memory@demo"]', t('uninstall')))
    expect(removeMarketplace).not.toHaveBeenCalled()
    expect(changePlugin).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await click(button('[data-source="demo"]', t('removeMarketplace')))
    await click(button('[data-plugin="memory@demo"]', t('uninstall')))
    expect(vi.mocked(removeMarketplace).mock.lastCall![0]).toBe('demo')
    expect(vi.mocked(changePlugin).mock.lastCall!.slice(0, 2)).toEqual(['uninstall', 'memory@demo'])
  })

  it('chỉ đọc: hiện cảnh báo và khoá mọi nút ghi', async () => {
    vi.mocked(fetchPluginsStatus).mockResolvedValue({ mode: 'host', writable: false })
    await mountPanel()
    expect(wrapper.find('.readonly-banner').text()).toBe(t('readonly.host'))
    expect(button('.sources-head', t('addMarketplace')).disabled).toBe(true)
    expect(button('[data-source="demo"]', t('updateMarketplace')).disabled).toBe(true)
    expect(button('[data-plugin="alpha@demo"]', t('install')).disabled).toBe(true)
    await openInstalled()
    expect(button('[data-plugin="memory@demo"]', t('uninstall')).disabled).toBe(true)
  })

  it('lỗi API hiện ra và nút dùng lại được', async () => {
    vi.mocked(changePlugin).mockRejectedValueOnce(new Error('not found'))
    await mountPanel()
    await click(button('[data-plugin="alpha@demo"]', t('install')))
    expect(wrapper.find('[role="alert"]').text()).toBe('not found')
    expect(wrapper.find('.ok-msg').exists()).toBe(false)
    expect(button('[data-plugin="alpha@demo"]', t('install')).disabled).toBe(false)
  })

  it('danh sách rỗng có dòng thông báo', async () => {
    vi.mocked(fetchPlugins).mockResolvedValue({ installed: [], available: [], total: 0, catalogs: [] })
    await mountPanel()
    expect(wrapper.find('.plugins-empty').text()).toBe(t('emptyAvailable'))
    await openInstalled()
    expect(wrapper.find('.plugins-empty').text()).toBe(t('emptyInstalled'))
  })
})

describe('AddMarketplaceDialog', () => {
  async function submit(source: string) {
    await click(button('.sources-head', t('addMarketplace')))
    const input = document.body.querySelector<HTMLInputElement>('#add-marketplace-form input')!
    input.value = source
    input.dispatchEvent(new Event('input'))
    document.body.querySelector('#add-marketplace-form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises()
  }

  it('thêm xong thì đóng và chọn marketplace mới', async () => {
    vi.mocked(addMarketplace).mockResolvedValue({ name: 'fresh' })
    await mountPanel()
    await submit('  acme/fresh ')
    expect(vi.mocked(addMarketplace).mock.lastCall![0]).toBe('acme/fresh')
    expect(document.body.querySelector('#add-marketplace-form')).toBeNull()
    expect(vi.mocked(fetchPlugins).mock.lastCall![0]).toEqual({ marketplace: 'fresh', q: '' })
  })

  it('lỗi thì giữ dialog và hiện thông điệp', async () => {
    vi.mocked(addMarketplace).mockRejectedValue(new Error('invalid source'))
    await mountPanel()
    await submit('./local')
    expect(document.body.querySelector('#add-marketplace-form [role="alert"]')!.textContent).toBe('invalid source')
  })
})

describe('PluginOptionsDialog', () => {
  const option = (over: Record<string, unknown>) => ({
    type: 'string',
    title: String(over.key),
    description: null,
    required: false,
    sensitive: false,
    choices: [],
    set: false,
    value: null,
    ...over,
  })

  it('sinh form theo option, ô nhạy cảm là password rỗng, chỉ gửi giá trị đã đổi', async () => {
    vi.mocked(fetchPluginOptions).mockResolvedValue({
      options: [
        option({ key: 'hub_url', set: true, value: 'https://hub.example' }),
        option({ key: 'token', sensitive: true, set: true }),
        option({ key: 'flag', type: 'boolean', choices: ['true', 'false'], value: 'false' }),
      ] as any,
    })
    await mountPanel()
    await openInstalled()
    await click(button('[data-plugin="memory@demo"]', t('configure')))

    const token = document.body.querySelector<HTMLInputElement>('#plugin-option-token')!
    expect(token.type).toBe('password')
    expect(token.value).toBe('')
    expect(token.placeholder).toBe(t('optionsDialog.secretSet'))
    expect(document.body.querySelector('[data-option="flag"] .c-select')).toBeTruthy()

    const save = document.body.querySelector<HTMLButtonElement>('button[form="plugin-options-form"]')!
    expect(save.disabled).toBe(true)
    token.value = 'new-value'
    token.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(save.disabled).toBe(false)
    document.body.querySelector('#plugin-options-form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises()

    expect(vi.mocked(savePluginOptions).mock.lastCall!.slice(0, 2)).toEqual(['memory@demo', { token: 'new-value' }])
    expect(document.body.querySelector('#plugin-options-form')).toBeNull()
  })
})
