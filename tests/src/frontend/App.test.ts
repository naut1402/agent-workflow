import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { mountWithI18n as mount, createTestI18n } from '../helpers/i18n'
import { makeSseStream } from '../helpers/sseStream'
import App from '../../../src/frontend/App.vue'
import MonitorLayout from '@/features/monitor/components/MonitorLayout.vue'
import PipelineEditor from '@/features/pipeline-editor/components/PipelineEditor.vue'
import AgentEditor from '@/features/agent-editor/components/AgentEditor.vue'
import QuickActionPanel from '@/features/quick-action/components/QuickActionPanel.vue'
import KnowledgePanel from '@/features/knowledge/components/KnowledgePanel.vue'
import RunnerConfigPanel from '@/features/runner/components/RunnerConfigPanel.vue'
import AutomationsPanel from '@/features/automations/components/AutomationsPanel.vue'
import LogsPanel from '@/features/logs/components/LogsPanel.vue'
import StatisticsPanel from '@/features/statistics/components/StatisticsPanel.vue'
import PluginsPanel from '@/features/plugins/components/PluginsPanel.vue'
import { createContainer } from '@/frontend/container/index'
import { containerKey } from '@/frontend/shell/containerKey'
import { createStaticModeAccess, modeAccessToken } from '@/frontend/shell/modeAccess'
import { createModeRegistry, modeRegistryToken, type ModeRegistry } from '@/frontend/shell/modeRegistry'
import { STORAGE_KEY, useAppSettings } from '@/frontend/composables/useAppSettings'
import { fetchProjects } from '@/features/monitor/scripts/monitorApi'

// Cùng cơ chế auto-discovery với `main.ts` (glob thay vì import + gọi từng
// registerXMode) — App.test.ts phải exercise đúng wiring thật, không phải mock
// rời rạc, để còn là safety net cho refactor App.vue.
const modeModules = import.meta.glob('../../../src/features/*/registerMode.ts', { eager: true })

vi.mock('@/features/monitor/scripts/monitorApi', () => ({
  fetchProjects: vi.fn(async () => ({ projects: [], defaultId: null })),
  fetchTasks: vi.fn(async () => ({ root: '/tmp/root', tasks: [] })),
  // ProjectBar chỉ render khi `projects` không rỗng; hai hàm này nằm trên
  // đường import của nó nên phải có mặt trong mock.
  addProject: vi.fn(async () => ({ project: { id: 'new-1', name: 'New' } })),
  removeProject: vi.fn(async () => ({ removed: true })),
}))
vi.mock('@/features/runner/scripts/runnerApi', () => ({
  fetchJobs: vi.fn(async () => ({ jobs: [] })),
}))
vi.mock('@/features/settings/scripts/SettingsDialogApi', () => ({
  fetchAutoscanConfig: vi.fn(async () => ({ config: { enabled: false, whitelist: [] } })),
  runAutoscan: vi.fn(async () => ({ report: {} })),
  fetchLoggingConfig: vi.fn(async () => ({ config: { showLogsTab: true } })),
}))

// VueFlow's canvas (SVG getBBox / ResizeObserver) không chạy được dưới jsdom —
// cùng cách mock với tests/src/features/pipeline-editor/components/PipelineEditor.test.ts.
vi.mock('@vue-flow/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vue-flow/core')>()
  return {
    ...actual,
    VueFlow: { name: 'VueFlow', props: ['nodes', 'edges', 'nodeTypes'], template: '<div />' },
    useVueFlow: (...args: Parameters<typeof actual.useVueFlow>) => {
      const vueFlow = actual.useVueFlow(...args)
      ;(vueFlow as unknown as { fitView: unknown }).fitView = vi.fn()
      return vueFlow
    },
  }
})

// `key` = thứ tự nút trong `.mode-toggle` (khớp thứ tự template hiện tại của App.vue).
const MODE_DEFS = [
  { key: 'monitor', labelKey: 'common.modes.monitor', component: MonitorLayout },
  { key: 'editor', labelKey: 'common.modes.pipelineEditor', component: PipelineEditor },
  { key: 'agentEditor', labelKey: 'common.modes.agentEditor', component: AgentEditor },
  { key: 'quickAction', labelKey: 'common.modes.quickAction', component: QuickActionPanel },
  { key: 'knowledge', labelKey: 'common.modes.knowledge', component: KnowledgePanel },
  { key: 'runner', labelKey: 'common.modes.runner', component: RunnerConfigPanel },
  { key: 'automations', labelKey: 'common.modes.automations', component: AutomationsPanel },
  { key: 'logs', labelKey: 'common.modes.logs', component: LogsPanel },
  { key: 'statistics', labelKey: 'common.modes.statistics', component: StatisticsPanel },
  { key: 'plugins', labelKey: 'common.modes.plugins', component: PluginsPanel },
]

const i18n = createTestI18n('vi')
const t = (key: string, params?: Record<string, unknown>) => (i18n.global.t as any)(key, params ?? {})

function buildContainer() {
  const registry = createModeRegistry()
  for (const mod of Object.values(modeModules)) {
    ;(mod as { registerMode: (registry: ModeRegistry) => void }).registerMode(registry)
  }

  const container = createContainer()
  container.register(modeRegistryToken, () => registry)
  // Shell resolve thêm token này để lọc mode — không đăng ký là App.vue throw ngay ở setup.
  container.register(modeAccessToken, () => createStaticModeAccess(registry))
  return container
}

// App mở SSE `/api/tasks/stream` và tự reconnect sau 1s khi stream kết thúc.
// Wrapper không unmount sẽ reconnect qua `fetch` stub của test SAU → dư lượt gọi.
const mountedWrappers: ReturnType<typeof mount>[] = []

function mountApp(options: Record<string, any> = {}) {
  const { global: g = {}, ...rest } = options
  const wrapper = mount(App, {
    attachTo: document.body,
    ...rest,
    global: {
      ...g,
      provide: { [containerKey]: buildContainer(), ...(g.provide ?? {}) },
    },
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

function unmountLeftoverWrappers() {
  for (const wrapper of mountedWrappers.splice(0)) {
    if (!wrapper.vm.$.isUnmounted) wrapper.unmount()
  }
}

// `onClickOutside` (@vueuse/core) chặn cú click thứ hai trong cùng một macrotask
// bằng cờ `isProcessingClick` (setTimeout 0) — click mở menu và click chọn item
// phải nằm ở hai macrotask khác nhau.
function flushMacrotask() {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })
}

const RAIL_PROJECTS = [
  { id: 'p-current', name: 'Current project', default: true },
  { id: 'p-other', name: 'Other project', default: false },
  { id: 'p-third', name: 'Third project', default: false },
]

describe('App', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>
  let warnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    // Sub-sidebar của monitor persist vào localStorage — dọn để mỗi test khởi
    // động từ trạng thái mặc định, không nhận state của test trước.
    localStorage.clear()
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // Catch-all cho fetch của các panel con (KnowledgePanel/AutomationsPanel/LogsPanel/
    // StatisticsPanel/...) — App.test.ts chỉ quan tâm shell (sidebar/status/main panel),
    // không mock riêng API của từng feature con.
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } }),
      ),
    )
  })

  afterEach(() => {
    unmountLeftoverWrappers()
    localStorage.clear()
    document.body.innerHTML = ''
    errorSpy.mockRestore()
    warnSpy.mockRestore()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('mount app: hiện đủ 9 nút mode trong sidebar theo đúng thứ tự', async () => {
    const wrapper = mountApp()
    await flushPromises()

    const buttons = wrapper.findAll('.mode-toggle .mode-btn')
    expect(buttons).toHaveLength(MODE_DEFS.length)
    MODE_DEFS.forEach((def, i) => {
      expect(buttons[i].text()).toContain(t(def.labelKey))
    })
  })

  it.each(MODE_DEFS)(
    'mode "$key": active sidebar + main panel đúng component',
    async (def) => {
      const wrapper = mountApp()
      await flushPromises()

      const index = MODE_DEFS.findIndex((m) => m.key === def.key)
      const buttons = wrapper.findAll('.mode-toggle .mode-btn')
      await buttons[index].trigger('click')
      await flushPromises()

      // Sidebar: đúng nút active, các nút khác không active.
      const buttonsAfter = wrapper.findAll('.mode-toggle .mode-btn')
      buttonsAfter.forEach((btn, i) => {
        expect(btn.classes('active')).toBe(i === index)
      })

      // TC-E1 (test-spec.md §E): không mode nào còn hiện message "tạm dừng polling" ở footer —
      // khái niệm statusKind live/paused đã bỏ hẳn cùng lúc chuyển sang SSE (design.md §3.5).
      expect(wrapper.find('footer.status').text()).not.toMatch(/paused|tạm dừng/i)

      // Main panel: đúng component, đã mount trong <main>.
      const panel = wrapper.findComponent(def.component as any)
      expect(panel.exists()).toBe(true)

      wrapper.unmount()
    },
  )

  it('TC-E2: dot trạng thái kết nối vẫn hiện đúng connected/disconnected, không bị xoá theo message paused', async () => {
    // Ghi đè fetch mặc định (luôn OK) để mở stream lỗi ngay lần đầu → onError → disconnected.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    const wrapper = mountApp()
    await flushPromises()

    const dot = () => wrapper.find('.sidebar .brand .dot')
    expect(dot().exists()).toBe(true)
    expect(dot().classes()).not.toContain('live')
    expect(dot().attributes('title')).toBe(t('common.sidebar.disconnected'))

    // Ghi đè lại thành công cho lần retry tiếp theo → connected trở lại true.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } })),
    )
    await vi.waitUntil(() => dot().classes().includes('live'), { timeout: 3000, interval: 50 })
    expect(dot().attributes('title')).toBe(t('common.sidebar.connected'))

    wrapper.unmount()
  })

  it('TC-A5: đổi project đóng stream cũ, mở lại task-stream đúng project mới', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        calls.push(url)
        if (url.includes('/stream')) return { ok: true, body: makeSseStream().stream }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } })
      }),
    )
    const wrapper = mountApp()
    await flushPromises()

    const tasksStreamCalls = () => calls.filter((u) => u.includes('/api/tasks/stream'))
    expect(tasksStreamCalls()).toHaveLength(1)
    expect(tasksStreamCalls()[0]).not.toContain('project=')

    const panel = wrapper.findComponent(MonitorLayout as any)
    await panel.vm.$emit('select-project', 'p-7')
    await flushPromises()

    expect(tasksStreamCalls()).toHaveLength(2) // stream cũ đóng, stream mới mở lại
    expect(tasksStreamCalls()[1]).toContain('project=p-7')

    wrapper.unmount()
  })

  it('mode monitor: MonitorLayout nhận đủ 11 props + 10 event listener', async () => {
    const wrapper = mountApp()
    await flushPromises()

    const panel = wrapper.findComponent(MonitorLayout as any)
    expect(panel.exists()).toBe(true)
    const props = panel.props()
    for (const key of [
      'projects',
      'defaultProjectId',
      'selectedProjectId',
      'tasks',
      'selectedId',
      'selected',
      'openArtifact',
      'connected',
      'error',
      'lastUpdated',
      'subSidebarCollapsed',
    ]) {
      expect(props).toHaveProperty(key)
    }

    await panel.vm.$emit('select-task', 't-1')
    await panel.vm.$emit('open-artifact', { taskId: 't-1', name: 'a.md' })
    await panel.vm.$emit('create-task')
    await flushPromises()
    // Không throw / không có handler bị thiếu khi emit các event chính.
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('mode editor: PipelineEditor nhận đủ 6 props + update:scope / update:task-id', async () => {
    const wrapper = mountApp()
    await flushPromises()
    await wrapper.findAll('.mode-toggle .mode-btn')[1].trigger('click')
    await flushPromises()

    const panel = wrapper.findComponent(PipelineEditor as any)
    expect(panel.exists()).toBe(true)
    const props = panel.props()
    for (const key of ['scope', 'taskId', 'tasks', 'projectId', 'appSidebarCollapsed', 'subSidebarCollapsed']) {
      expect(props).toHaveProperty(key)
    }

    await panel.vm.$emit('update:scope', 'task')
    await panel.vm.$emit('update:task-id', 't-9')
    await flushPromises()
    expect(wrapper.findComponent(PipelineEditor as any).props('scope')).toBe('task')
    expect(wrapper.findComponent(PipelineEditor as any).props('taskId')).toBe('t-9')
  })

  describe('click mode icon — 3 trạng thái', () => {
    const MONITOR = MODE_DEFS.findIndex((m) => m.key === 'monitor')
    const EDITOR = MODE_DEFS.findIndex((m) => m.key === 'editor')
    const LOGS = MODE_DEFS.findIndex((m) => m.key === 'logs')

    const modeBtns = (wrapper: any) => wrapper.findAll('.mode-toggle .mode-btn')

    it('mode chưa chọn: chỉ chọn mode, không toggle sub-sidebar của nó', async () => {
      const wrapper = mountApp()
      await flushPromises()

      await modeBtns(wrapper)[EDITOR].trigger('click')
      await flushPromises()

      const panel = wrapper.findComponent(PipelineEditor as any)
      expect(panel.exists()).toBe(true)
      expect(panel.props('subSidebarCollapsed')).toBe(false)
      expect(modeBtns(wrapper)[EDITOR].classes('active')).toBe(true)
    })

    it('mode đang chọn: click lật ẩn/hiện sub-sidebar, mode không đổi', async () => {
      const wrapper = mountApp()
      await flushPromises()
      expect(wrapper.findComponent(MonitorLayout as any).props('subSidebarCollapsed')).toBe(false)

      await modeBtns(wrapper)[MONITOR].trigger('click')
      await flushPromises()
      expect(wrapper.findComponent(MonitorLayout as any).props('subSidebarCollapsed')).toBe(true)
      expect(modeBtns(wrapper)[MONITOR].classes('active')).toBe(true)

      await modeBtns(wrapper)[MONITOR].trigger('click')
      await flushPromises()
      expect(wrapper.findComponent(MonitorLayout as any).props('subSidebarCollapsed')).toBe(false)
      expect(modeBtns(wrapper)[MONITOR].classes('active')).toBe(true)
    })

    it('state sub-sidebar giữ riêng theo mode khi chuyển qua lại', async () => {
      const wrapper = mountApp()
      await flushPromises()

      await modeBtns(wrapper)[MONITOR].trigger('click') // monitor → ẩn
      await flushPromises()

      await modeBtns(wrapper)[EDITOR].trigger('click') // sang editor: vẫn hiện
      await flushPromises()
      expect(wrapper.findComponent(PipelineEditor as any).props('subSidebarCollapsed')).toBe(false)

      await modeBtns(wrapper)[MONITOR].trigger('click') // về monitor: vẫn ẩn
      await flushPromises()
      expect(wrapper.findComponent(MonitorLayout as any).props('subSidebarCollapsed')).toBe(true)
    })

    it('mode không có sub-sidebar: click lại là no-op, không lỗi', async () => {
      const wrapper = mountApp()
      await flushPromises()

      await modeBtns(wrapper)[LOGS].trigger('click')
      await flushPromises()
      await modeBtns(wrapper)[LOGS].trigger('click')
      await flushPromises()

      expect(modeBtns(wrapper)[LOGS].classes('active')).toBe(true)
      expect(wrapper.findComponent(LogsPanel as any).exists()).toBe(true)
      expect(errorSpy).not.toHaveBeenCalled()
    })

    it('aria-expanded chỉ có trên mode đang chọn + có sub-sidebar, và bám theo state', async () => {
      const wrapper = mountApp()
      await flushPromises()

      expect(modeBtns(wrapper)[MONITOR].attributes('aria-expanded')).toBe('true')
      expect(modeBtns(wrapper)[EDITOR].attributes('aria-expanded')).toBeUndefined()
      expect(modeBtns(wrapper)[LOGS].attributes('aria-expanded')).toBeUndefined()

      await modeBtns(wrapper)[MONITOR].trigger('click')
      await flushPromises()
      expect(modeBtns(wrapper)[MONITOR].attributes('aria-expanded')).toBe('false')

      await modeBtns(wrapper)[LOGS].trigger('click')
      await flushPromises()
      expect(modeBtns(wrapper)[LOGS].attributes('aria-expanded')).toBeUndefined()
    })

    it('tooltip mode đang chọn gợi ý hành động toggle, mode khác giữ tên mode', async () => {
      const wrapper = mountApp()
      await flushPromises()

      expect(modeBtns(wrapper)[MONITOR].attributes('title')).toBe(
        `${t('common.modes.monitor')} — ${t('common.sidebar.collapseSubSidebar')}`,
      )
      expect(modeBtns(wrapper)[EDITOR].attributes('title')).toBe(t('common.modes.pipelineEditor'))
      expect(modeBtns(wrapper)[LOGS].attributes('title')).toBe(t('common.modes.logs'))

      await modeBtns(wrapper)[MONITOR].trigger('click')
      await flushPromises()
      expect(modeBtns(wrapper)[MONITOR].attributes('title')).toBe(
        `${t('common.modes.monitor')} — ${t('common.sidebar.expandSubSidebar')}`,
      )
    })

    it('panel tự mở lại sub-sidebar qua update: emit (state 2 chiều)', async () => {
      const wrapper = mountApp()
      await flushPromises()
      await modeBtns(wrapper)[EDITOR].trigger('click')
      await flushPromises()

      await modeBtns(wrapper)[EDITOR].trigger('click') // ẩn panel trái
      await flushPromises()
      expect(wrapper.findComponent(PipelineEditor as any).props('subSidebarCollapsed')).toBe(true)
      expect(modeBtns(wrapper)[EDITOR].attributes('aria-expanded')).toBe('false')

      await wrapper.findComponent(PipelineEditor as any).vm.$emit('update:subSidebarCollapsed', false)
      await flushPromises()
      expect(wrapper.findComponent(PipelineEditor as any).props('subSidebarCollapsed')).toBe(false)
      expect(modeBtns(wrapper)[EDITOR].attributes('aria-expanded')).toBe('true')
    })

    // Enter/Space trên một <button> được trình duyệt dịch thành click; jsdom không
    // implement default activation đó, nên khoá lại đúng 2 điều kiện làm nên tương
    // đương: control là <button> thật, focus được — và đường kích hoạt (`.click()`,
    // chính là đường Enter/Space đi qua) cho cùng kết quả với chuột.
    it('kích hoạt bằng bàn phím tương đương click', async () => {
      const wrapper = mountApp()
      await flushPromises()

      const el = modeBtns(wrapper)[MONITOR].element as HTMLButtonElement
      expect(el.tagName).toBe('BUTTON')
      expect(el.disabled).toBe(false)
      expect(el.getAttribute('tabindex')).toBeNull() // không bị đẩy khỏi tab order
      el.focus()
      expect(document.activeElement).toBe(el)

      el.click()
      await flushPromises()
      expect(wrapper.findComponent(MonitorLayout as any).props('subSidebarCollapsed')).toBe(true)
      expect(modeBtns(wrapper)[MONITOR].attributes('aria-expanded')).toBe('false')

      ;(modeBtns(wrapper)[MONITOR].element as HTMLButtonElement).click()
      await flushPromises()
      expect(wrapper.findComponent(MonitorLayout as any).props('subSidebarCollapsed')).toBe(false)
      expect(modeBtns(wrapper)[MONITOR].attributes('aria-expanded')).toBe('true')
    })

    // Toggle giờ xảy ra thường xuyên hơn nút cũ nhiều, mà `v-if` trong panel vẫn
    // remount ProjectBar/TaskList mỗi lần hiện lại (out of scope, design §6/R6) —
    // xác nhận lựa chọn project/task sống ở shell nên không mất theo chu kỳ ẩn/hiện.
    it('ẩn rồi hiện lại monitor không mất project/task đang chọn', async () => {
      const wrapper = mountApp()
      await flushPromises()

      const panel = () => wrapper.findComponent(MonitorLayout as any)
      await panel().vm.$emit('select-project', 'p-7')
      await panel().vm.$emit('select-task', 'B4488')
      await flushPromises()
      expect(panel().props('selectedProjectId')).toBe('p-7')
      expect(panel().props('selectedId')).toBe('B4488')

      await modeBtns(wrapper)[MONITOR].trigger('click') // ẩn
      await flushPromises()
      await modeBtns(wrapper)[MONITOR].trigger('click') // hiện lại
      await flushPromises()

      expect(panel().props('subSidebarCollapsed')).toBe(false)
      expect(panel().props('selectedProjectId')).toBe('p-7')
      expect(panel().props('selectedId')).toBe('B4488')
      expect(errorSpy).not.toHaveBeenCalled()
    })

    it('monitor nhớ trạng thái ẩn qua reload, editor thì không', async () => {
      const first = mountApp()
      await flushPromises()
      await first.findAll('.mode-toggle .mode-btn')[MONITOR].trigger('click')
      await first.findAll('.mode-toggle .mode-btn')[EDITOR].trigger('click')
      await flushPromises()
      await first.findAll('.mode-toggle .mode-btn')[EDITOR].trigger('click')
      await flushPromises()
      first.unmount()

      const second = mountApp() // remount = reload
      await flushPromises()
      expect(second.findComponent(MonitorLayout as any).props('subSidebarCollapsed')).toBe(true)

      await second.findAll('.mode-toggle .mode-btn')[EDITOR].trigger('click')
      await flushPromises()
      expect(second.findComponent(PipelineEditor as any).props('subSidebarCollapsed')).toBe(false)
    })
  })

  it('không có console.error / console.warn khi mount và chuyển mode', async () => {
    const wrapper = mountApp()
    await flushPromises()
    for (const btn of wrapper.findAll('.mode-toggle .mode-btn')) {
      await btn.trigger('click')
      await flushPromises()
    }
    expect(errorSpy).not.toHaveBeenCalled()
  })

  // TC-R5 (T86917a08) — `.project-select-menu` nằm trong danh sách ignore của
  // onClickOutside ở App.vue, nên click chọn project trong menu đã Teleport ra
  // body không được thu gọn rail sidebar.
  //
  // Vì sao bật setting GIỮA luồng: trigger của select nằm ngoài rail, nên với
  // setting bật sẵn thì chính cú click mở menu đã thu gọn rail (hành vi đúng,
  // có từ trước) ⇒ assert sau đó không phân biệt được gì. Bật setting khi menu
  // đã mở thì cú click duy nhất được chấm là cú click vào menu — đúng thứ F3
  // sửa. Handler đọc setting ngay lúc click nên đây là luồng thật, không phải
  // mẹo test: người dùng đổi setting trong Settings dialog bất cứ lúc nào.
  it('TC-R5: click chọn project trong menu teleport không thu gọn rail sidebar', async () => {
    const { load, update } = useAppSettings()
    vi.mocked(fetchProjects).mockResolvedValue({ projects: RAIL_PROJECTS, defaultId: 'p-current' } as any)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ collapseAppSidebarOnOutside: false }))
      load()

      const wrapper = mountApp()
      await flushPromises()

      const rail = () => wrapper.find('.sidebar')
      expect(rail().classes()).not.toContain('sidebar-collapsed')
      expect(wrapper.find('.project-select-trigger').exists()).toBe(true)

      await wrapper.find('.project-select-trigger').trigger('click')
      await flushMacrotask()
      expect(rail().classes()).not.toContain('sidebar-collapsed')

      update({ collapseAppSidebarOnOutside: true })
      const picks = Array.from(
        document.body.querySelectorAll('.project-select-menu .project-pick'),
      ) as HTMLElement[]
      expect(picks).toHaveLength(RAIL_PROJECTS.length)

      await new DOMWrapper(picks[1]).trigger('click')
      await flushPromises()

      expect(rail().classes()).not.toContain('sidebar-collapsed')
      wrapper.unmount()
    } finally {
      vi.mocked(fetchProjects).mockResolvedValue({ projects: [], defaultId: null } as any)
      localStorage.clear()
      load()
    }
  })
})
