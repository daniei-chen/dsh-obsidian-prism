// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createNativePeriodicPicker, periodicNativeContext } from '../src/theme/client/runtime/native-periodic.ts'
import upstream from '../src/theme/client/runtime/periodic-upstream/periodic-picker.cjs'

describe('upstream periodic keyboard native catalog bridge', () => {
  it('keeps an open keyboard through native save locks while refusing to open during a pending save', () => {
    const button = document.createElement('button')
    button.setAttribute('aria-haspopup', 'menu')
    button.setAttribute('aria-label', 'Select model')
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    card.append(button); document.body.append(card)
    const state = { current: null, pending: null as unknown, groups: [{ id: 'a', name: 'A', models: [{ id: 'm', name: 'M' }] }] }
    const open = vi.fn(() => true)
    let bridge: { isModelTriggerLocked(button: HTMLButtonElement): boolean }
    const mount = vi.spyOn(upstream, 'mountPeriodicPicker').mockImplementation(options => {
      bridge = options.hostBridge
      return { open, destroy: vi.fn(), getStatus: vi.fn() }
    })
    const picker = createNativePeriodicPicker({ getState: () => state, select: vi.fn(), onError: vi.fn() })
    try {
      expect(picker.open()).toBe(true)
      button.disabled = true; state.pending = { model: 'm' }
      expect(bridge!.isModelTriggerLocked(button)).toBe(false)
      expect(picker.open()).toBe(false)
      expect(open).toHaveBeenCalledTimes(1)
      state.pending = null
      expect(bridge!.isModelTriggerLocked(button)).toBe(true)
      button.disabled = false
      expect(bridge!.isModelTriggerLocked(button)).toBe(false)
    } finally { picker.destroy(); card.remove(); mount.mockRestore() }
  })
  it('retains opaque provider/model/effort IDs and never commits during catalog browsing', async () => {
    const select = vi.fn(async () => ({ ok: true })), onError = vi.fn()
    const getState = () => ({ current: { provider: 'provider:/a', model: 'id:1', reasoningEffort: 'max' }, pending: null,
      groups: [{ id: 'provider:/a', name: 'A', models: [{ id: 'id:1', name: 'DeepSeek', reasoning: { defaultEffort: 'low', efforts: [{ id: 'low', name: 'Low' }, { id: 'max', name: 'Max' }] } }] },
        { id: 'provider:/b', name: 'B', models: [{ id: 'id:1', name: 'Other' }] }],
    })
    const context = periodicNativeContext({ getState, select, onError })
    expect(context.modelOptions).toHaveLength(3)
    expect(context.selectedModel?.nativeSelection).toEqual({ provider: 'provider:/a', model: 'id:1', reasoningEffort: 'max' })
    expect(select).not.toHaveBeenCalled()
    context.unwrappedSetSelectedModel(context.modelOptions[2]!)
    await vi.waitFor(() => expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'provider:/b', model: 'id:1' }))
    expect(onError).not.toHaveBeenCalled()
  })
  it('reports a native refusal and refuses options that did not come from the native catalog', async () => {
    const select = vi.fn(async () => ({ ok: false, error: { message: 'locked' } })), onError = vi.fn()
    const context = periodicNativeContext({ getState: () => ({ current: null, pending: null, groups: [{ id: 'a', name: 'A', models: [{ id: 'm', name: 'M' }] }] }), select, onError })
    context.unwrappedSetSelectedModel({ nativeSelection: { provider: 'fake', model: 'fake' } })
    expect(select).not.toHaveBeenCalled()
    context.unwrappedSetSelectedModel(context.modelOptions[0]!)
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'locked' })))
  })
})
