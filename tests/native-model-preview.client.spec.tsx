// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeModelOptions } from '../src/theme/client/ui/NativeModelOptions.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { EffortSliderController } from '../src/theme/client/runtime/effort-slider.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks(); document.body.replaceChildren() })

describe('native provider reasoning preview', () => {
  it('keeps a late-attached slider with the focused native owner across overlapping menus and stale closure', () => {
    const makeMenu = (id: string, initial: string) => {
      const select = vi.fn(async () => ({ ok: true, value: undefined }))
      const current = { provider: 'local', model: id, reasoningEffort: initial }
      const directory = { current, pending: null, status: 'ready', error: null, failures: [], groups: [
        { id: 'local', name: 'Local', models: ['first', 'next'].map(model => ({ id: model, name: model,
          reasoning: { defaultEffort: 'high', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] } })) },
      ] }
      const props = { locked: false, dismiss: vi.fn(), reportFailure: vi.fn(), load: vi.fn(), select,
        useStore: (selector: (state: unknown) => unknown) => selector({ settings: DEFAULT_PRISM_SETTINGS, localeCode: 'en' }),
        useDirectory: (selector: (state: unknown) => unknown) => selector(directory) }
      const view = render(<NativeModelOptions {...props as never} />)
      const root = view.container.querySelector<HTMLElement>('[data-model-selector-root]')!
      return { root, select, unmount: view.unmount, focus: () => root.querySelector('button')!.focus() }
    }
    const previous = makeMenu('first', 'high')
    const next = makeMenu('next', 'low')
    const slider = new EffortSliderController(document, localStorage)
    slider.configure({ enabled: true, effortSliderModule: 'on', effortSliderMaterial: 'starfield', effortMemory: 'on',
      localeCode: 'en', isDark: false, accentTone: 'follow', palette: 'host', ambientIntensity: 1, reduceMotion: true })
    slider.attach()
    try {
      const track = screen.getByRole('slider')
      expect(next.root.contains(track)).toBe(true)
      expect(track.getAttribute('aria-valuetext')).toBe('Low')
      previous.focus()
      expect(previous.root.contains(screen.getByRole('slider'))).toBe(true)
      expect(next.root.querySelector('[data-model-native-effort]')?.hasAttribute('hidden')).toBe(false)
      fireEvent.keyDown(track, { key: 'End' })
      next.focus()
      const current = screen.getByRole('slider')
      current.focus()
      previous.root.dispatchEvent(new CustomEvent('dsh:prism:query-model-state'))
      previous.unmount()
      expect(screen.getByRole('slider')).toBe(current)
      expect(document.activeElement).toBe(current)
      expect(previous.select).not.toHaveBeenCalled()
      for (const [model, reasoningEffort] of [['first', 'high'], ['next', 'removed']]) {
        next.root.dispatchEvent(new CustomEvent('dsh:prism:select-model', { detail: { provider: 'local', model, reasoningEffort } }))
      }
      expect(next.select).not.toHaveBeenCalled()
      fireEvent.keyDown(current, { key: 'End' })
      expect(next.select).toHaveBeenCalledExactlyOnceWith({ provider: 'local', model: 'next', reasoningEffort: 'high' })
      next.unmount()
      expect(slider.getState().mountedPrism).toBe(false)
    } finally { slider.destroy() }
  })

  it('shows the browsed provider ladder without selecting or persisting it, then enables the selected ladder', () => {
    const select = vi.fn(async () => ({ ok: true, value: undefined }))
    const current = { provider: 'deepseek', model: 'flash', reasoningEffort: 'high' }
    const directory = { current, pending: null, status: 'ready', error: null, failures: [], groups: [
      { id: 'deepseek', name: 'DeepSeek', models: [{ id: 'flash', name: 'DeepSeek Flash', reasoning: { defaultEffort: 'high', efforts: [{ id: 'high', name: 'High' }, { id: 'max', name: 'Max' }] } }] },
      { id: 'other', name: 'Other provider', models: [{ id: 'reasoner', name: 'Reasoner', reasoning: { defaultEffort: 'low', efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }] } }] },
    ] }
    const slider = new EffortSliderController(document, localStorage)
    slider.configure({ enabled: true, effortSliderModule: 'on', effortSliderMaterial: 'starfield', effortMemory: 'on',
      localeCode: 'en', isDark: false, accentTone: 'follow', palette: 'host', ambientIntensity: 1, reduceMotion: true })
    slider.attach()
    const props = { locked: false, dismiss: vi.fn(), reportFailure: vi.fn(), load: vi.fn(), select,
      useStore: (selector: (state: unknown) => unknown) => selector({ settings: DEFAULT_PRISM_SETTINGS, localeCode: 'en' }),
      useDirectory: (selector: (state: unknown) => unknown) => selector(directory) }
    const view = render(<NativeModelOptions {...props as never} />)
    fireEvent.click(screen.getByRole('button', { name: /Provider\s*DeepSeek/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Other provider/ }))
    const track = screen.getByRole('slider')
    expect(track.getAttribute('aria-disabled')).toBe('true')
    expect(track.getAttribute('aria-valuetext')).toBe('Low')
    fireEvent.keyDown(track, { key: 'End' })
    fireEvent.pointerDown(track, { button: 0, clientX: 180 })
    expect(select).not.toHaveBeenCalled()
    expect(screen.getByRole('note').textContent).toContain('Select a model')
    directory.current = { provider: 'other', model: 'reasoner', reasoningEffort: 'low' }
    view.rerender(<NativeModelOptions {...props as never} />)
    expect(screen.getByRole('slider').getAttribute('aria-disabled')).toBe('false')
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'End' })
    expect(select).toHaveBeenCalledWith({ provider: 'other', model: 'reasoner', reasoningEffort: 'medium' })
    slider.destroy()
  })
})
