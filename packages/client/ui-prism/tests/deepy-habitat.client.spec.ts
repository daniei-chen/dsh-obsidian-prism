// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { DEEPY_HABITAT_ART } from '../src/client/assets/habitat-props.ts'
import { resolveDeepyHabitat } from '../src/client/runtime/deepy-habitat.ts'
import { DeepyMascotController } from '../src/client/runtime/deepy-mascot.ts'
import { DEFAULT_PRISM_SETTINGS, PRISM_HABITAT_MODES, normalizePrismSettings, validateImportedConfigJson, buildSanitizedConfigExport } from '../src/shared/schema.ts'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('bundles all eleven pinned upstream sprites as matching transparent 24x30 PNGs', () => {
  expect(Object.keys(DEEPY_HABITAT_ART)).toHaveLength(11)
  for (const [mode, url] of Object.entries(DEEPY_HABITAT_ART)) {
    const png = Buffer.from(url.slice('data:image/png;base64,'.length), 'base64')
    expect(png.equals(readFileSync(resolve('packages/client/ui-prism/src/client/assets', `habitat-${mode}.png`)))).toBe(true)
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([24, 30, 6])
  }
})

it('resolves local-time scenery without replacing explicit choices during a pending interaction', () => {
  const local = new Date(2026, 10, 30, 8).getTime()
  expect(['coffee', 'cactus', 'books']).toContain(resolveDeepyHabitat('auto', local, false))
  expect(resolveDeepyHabitat('auto', local, true)).toBe('hourglass')
  expect(resolveDeepyHabitat('off', local, true)).toBeNull()
  for (const prop of Object.keys(DEEPY_HABITAT_ART) as (keyof typeof DEEPY_HABITAT_ART)[]) {
    expect(resolveDeepyHabitat(prop, local, true)).toBe(prop)
  }
  expect(['lamp', 'lantern', 'candle', 'campfire', 'crystal', 'starjar'])
    .toContain(resolveDeepyHabitat('auto', new Date(2026, 10, 30, 23).getTime(), false))
})

it('retains every scenery selection and the independent home glow through config export and import', () => {
  expect(DEFAULT_PRISM_SETTINGS.mascotHabitat).toBe('auto')
  for (const mascotHabitat of PRISM_HABITAT_MODES) {
    const settings = normalizePrismSettings({ mascotHabitat, homeGlow: false, homeRipple: true })
    const imported = validateImportedConfigJson(JSON.stringify(buildSanitizedConfigExport(settings)))
    expect(imported).toMatchObject({ ok: true, settings: { mascotHabitat, homeGlow: false, homeRipple: true } })
  }
})

it('uses the upstream habitat sprite without extra focus targets, timers, or external asset requests', () => {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  document.body.append(card)
  const controller = new DeepyMascotController(document)
  const config = { enabled: true, mascot: 'whale', habitat: 'crystal', motionLevel: 'off', osReducedMotion: true } as const
  try {
    controller.configure(config)
    controller.attach()
    const prop = card.querySelector<HTMLElement>('.ag-v2-habitat-prop')!
    expect(prop.getAttribute('data-habitat-mode')).toBe('crystal')
    expect(prop.getAttribute('data-habitat-light')).toBe('prism')
    expect(prop.getAttribute('aria-hidden')).toBe('true')
    expect(prop.style.backgroundImage).toContain('data:image/svg+xml')
    expect(prop.tabIndex).toBe(-1)
    expect(vi.getTimerCount()).toBe(0)
    controller.syncStageState()
    expect(card.querySelectorAll('.ag-v2-habitat-prop')).toHaveLength(1)
    controller.configure({ ...config, habitat: 'off' })
    expect(prop.style.display).toBe('none')
    controller.configure({ ...config, habitat: 'lamp' })
    expect(prop.getAttribute('data-habitat-light')).toBe('warm')
  } finally {
    controller.destroy()
  }
  expect(card.querySelector('.ag-cs-mascot-stage')).toBeNull()
  expect(vi.getTimerCount()).toBe(0)
})
