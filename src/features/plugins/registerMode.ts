import type { ModeRegistry } from '../../frontend/shell/modeRegistry'
import PluginsPanel from './components/PluginsPanel.vue'

export function registerMode(registry: ModeRegistry): void {
  registry.registerMode({
    key: 'plugins',
    labelKey: 'common.modes.plugins',
    icon: 'plugins',
    order: 10,
    panel: PluginsPanel,
    descriptionKey: 'common.modeDesc.plugins',
    maturity: 'beta',
    defaultEnabled: true,
  })
}
