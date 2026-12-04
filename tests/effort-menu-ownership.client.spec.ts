// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { EffortMenuBridge } from '../src/theme/client/runtime/effort-menu-bridge.ts'

afterEach(() => { document.body.replaceChildren() })

it('leaves the embedded catalog slider with its owner and adapts only native effort radios', () => {
  document.body.innerHTML = '<div role="menu" data-model-selector-panel aria-label="Reasoning Effort"><div role="slider"></div><button role="menuitemradio">Flash</button><button role="menuitemradio">Pro</button></div>'
  const bridge = new EffortMenuBridge({ doc: document, enabled: true, label: 'Reasoning Effort', reduceMotion: true, material: 'starfield' })
  try {
    bridge.attach()
    expect(document.querySelectorAll('[role="slider"]')).toHaveLength(1)
    expect(document.querySelector('[data-prism-effort-menu]')).toBeNull()
    bridge.configure({ enabled: false })
    document.body.innerHTML = '<div role="menu" aria-label="Reasoning Effort"><button role="menuitemradio" aria-checked="true">Low</button><button role="menuitemradio">Max</button></div>'
    bridge.configure({ enabled: true })
    expect(document.querySelectorAll('[role="slider"]')).toHaveLength(1)
    expect(document.querySelector('[data-prism-effort-menu]')).not.toBeNull()
    expect(document.querySelector('[role="slider"]')?.getAttribute('aria-valuetext')).toBe('Low')
  } finally { bridge.destroy() }
})
