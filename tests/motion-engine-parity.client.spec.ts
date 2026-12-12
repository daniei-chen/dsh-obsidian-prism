// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism beta.10 motion behavior; native ownership regressions.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAnimatedIconSvg } from '../src/theme/client/runtime/animated-icons.ts'
import { bindMicroInteractions, springLinear, triggerIcon } from '../src/theme/client/runtime/motion-engine.ts'

const bindings: ReturnType<typeof bindMicroInteractions>[] = []
const frame = [{ transform: 'scale(1)' }, { transform: 'scale(0.965)' }, { transform: 'scale(1)' }]
function probe(node: Element, callback = animate) {
  return node.animate = vi.fn(callback)
}
const animate = () => ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation
const bind = () => {
  const binding = bindMicroInteractions(document, { motionTier: 'standard' })
  bindings.push(binding)
  return binding
}
function button(attrs = '') {
  const wrapper = document.createElement('div')
  wrapper.innerHTML = `<button ${attrs}><span>Native control</span></button>`
  document.body.append(wrapper)
  return wrapper.querySelector('button')!
}
afterEach(() => {
  bindings.splice(0).forEach(binding => binding.unbind())
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('beta.10 micro-interaction admission on native controls', () => {
  it.each([
    'data-testid="model-selector-trigger"', 'data-testid="permissions-selector-trigger"',
    'data-testid="input-send-button"', 'data-testid="send-button"',
    'data-testid="input-cancel-button"', 'data-testid="stop-button"',
    'data-testid="conversation-row-sidebar"', 'class="ag-pp2d-picker"',
    'data-composer-submit', 'data-composer-stop', 'role="treeitem" data-row-key="session:one"',
  ])('retains the native control press owner: %s', (attrs) => {
    const host = button(attrs)
    const spy = probe(host)
    bind()
    host.firstElementChild!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(spy).not.toHaveBeenCalled()
  })

  it.each(['data-slot="conversation.input.model"', 'data-slot="conversation.input.permission"', 'role="treeitem" data-row-key="session:one"'])('protects native slot/row ancestors: %s', (attrs) => {
    const host = button()
    host.parentElement!.setAttribute('data-owner', '')
    const wrapper = document.createElement('div')
    wrapper.innerHTML = `<div ${attrs}></div>`
    wrapper.firstElementChild!.append(host)
    document.body.append(wrapper)
    const spy = probe(host)
    bind()
    host.firstElementChild!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(spy).not.toHaveBeenCalled()
  })

  it('measures the admitted host before animating its icon and keeps its existing transform', () => {
    const host = button()
    host.style.transform = 'translateX(4px)'
    const svg = createAnimatedIconSvg(document, 'settings-gear')!
    host.append(svg)
    const sequence: string[] = []
    vi.spyOn(host, 'getBoundingClientRect').mockImplementation(() => {
      sequence.push('measure')
      return { width: 32, height: 32 } as DOMRect
    })
    probe(svg, () => { sequence.push('icon'); return animate() })
    const press = probe(host, () => { sequence.push('host'); return animate() })
    bind()
    svg.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(sequence).toEqual(['measure', 'icon', 'host'])
    expect(press.mock.calls[0]![0]).toEqual([{ scale: '1' }, { scale: '0.965' }, { scale: '1' }])
    expect(host.style.transform).toBe('translateX(4px)')
  })

  it('retains the ordinary button spring and removes delegated listeners on unbind', () => {
    const host = button()
    const spy = probe(host)
    const binding = bind()
    host.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(spy.mock.calls[0]![0]).toEqual(frame)
    binding.unbind()
    host.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(spy).toHaveBeenCalledOnce()
  })

  it('does not search descendants of unrelated event targets but preserves explicit container triggers', () => {
    const wrapper = document.createElement('section')
    const host = button()
    wrapper.append(host)
    document.body.append(wrapper)
    const svg = createAnimatedIconSvg(document, 'settings-gear')!
    host.append(svg)
    const spy = probe(svg)
    const pathSpies = [...svg.querySelectorAll('*')].map(node => probe(node))
    bind()
    wrapper.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    expect(spy).not.toHaveBeenCalled()
    expect(pathSpies.every(probe => probe.mock.calls.length === 0)).toBe(true)
    const explicit = triggerIcon(wrapper, 'hover', { motionTier: 'standard' })
    expect(explicit.handles.length).toBeGreaterThan(0)
    expect(spy.mock.calls.length + pathSpies.reduce((sum, probe) => sum + probe.mock.calls.length, 0)).toBeGreaterThan(0)
  })

  it('does not throw for document-dispatched pointer and focus notifications', () => {
    bind()
    expect(() => {
      document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
      document.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
      document.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    }).not.toThrow()
  })
})

const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const present = existsSync(resolve(fixture, '.git'))
const required = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
describe.skipIf(!present && !required)('pinned analytical motion oracle', () => {
  it('matches all six presets and all three damping branches to the actual pinned implementation', () => {
    const source = execFileSync('git', ['-C', fixture, 'show', '6a8919dd41ee5db907692d79cbf7094f18787456:motion-engine.js'])
    const sandbox = { module: { exports: {} as { springLinear: typeof springLinear } } }
    runInNewContext(source.toString(), sandbox)
    for (const options of [
      'snappy', 'bouncy', 'default', 'gentle', 'micro', 'indicator',
      { stiffness: 100, damping: 300, mass: 1, velocity: 2, sampleCount: 16 },
      { stiffness: 100, damping: 20, mass: 1, velocity: -1 },
      { stiffness: 430, damping: 10, mass: 0.8, velocity: 4 },
    ] as const) {
      const native = springLinear(options), upstream = sandbox.module.exports.springLinear(options)
      expect(native.easing).toBe(upstream.easing)
      expect(native.durationMs).toBe(upstream.durationMs)
      for (const time of [0, 0.01, 0.1, 0.3, 0.8, 2]) expect(native.solveAt(time)).toBe(upstream.solveAt(time))
    }
  })
})
