// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import { NativeModelOptions } from '../src/client/ui/NativeModelOptions.tsx'
import { createPrismStore } from '../src/client/store.ts'
import { EffortSliderController } from '../src/client/runtime/effort-slider.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

describe('RC8 native model options', () => {
  it('opens with models and the real effort renderer, browses providers without selecting, and commits through the native directory', async () => {
    const prism = createPrismStore().create()
    prism.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 1)
    prism.actions.syncEnvironment('zh-CN', 'light')
    const current: ModelSelection = { provider: 'a', model: 'flash', reasoningEffort: 'low' }
    const directory = createSnapshotStore({ current,
      groups: [
        { id: 'a', name: 'DeepSeek', models: [{ id: 'flash', name: 'DeepSeek Flash', reasoning: { defaultEffort: 'low', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] } }] },
        { id: 'b', name: 'Provider B', models: [{ id: 'next', name: 'Model B', reasoning: { defaultEffort: 'high', efforts: [{ id: 'high', name: 'High' }] } }] },
      ], failures: [], pending: null, status: 'ready', error: null })
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.update((state) => { state.current = selection })
      return { ok: true, value: undefined } as const
    })
    const dismiss = vi.fn()
    const effort = new EffortSliderController(document)
    effort.configure({ enabled: true, effortSliderModule: 'on', effortSliderMaterial: 'starfield', effortMemory: 'off', localeCode: 'zh-CN', isDark: false, accentTone: 'follow', palette: 'obsidian', ambientIntensity: 1, reduceMotion: true })
    effort.attach()
    const view = render(<div role="menu"><NativeModelOptions useStore={bindSnapshotSelector(prism.store)} useDirectory={bindSnapshotSelector(directory)} locked={false}
      actions={prism.actions} dismiss={dismiss} reportFailure={vi.fn()} select={select} load={vi.fn(async () => {})} /></div>)
    try {
      expect(view.getByRole('menuitemradio', { name: /DeepSeek Flash/ })).toBeTruthy()
      const slider = await view.findByRole('slider', { name: '推理等级' })
      fireEvent.keyDown(slider, { key: 'ArrowRight' })
      await waitFor(() => { expect(select).toHaveBeenCalledWith({ provider: 'a', model: 'flash', reasoningEffort: 'high' }) })
      fireEvent.click(view.getByRole('button', { name: /供应商/ }))
      fireEvent.click(view.getByRole('menuitemradio', { name: /Provider B/ }))
      expect(select).toHaveBeenCalledTimes(1)
      expect(view.queryByRole('slider')).toBeNull()
      fireEvent.click(view.getByRole('menuitemradio', { name: /Model B/ }))
      await waitFor(() => { expect(select).toHaveBeenCalledWith({ provider: 'b', model: 'next', reasoningEffort: 'high' }) })
      expect(dismiss).toHaveBeenCalledOnce()
    } finally { effort.destroy() }
  })
})
