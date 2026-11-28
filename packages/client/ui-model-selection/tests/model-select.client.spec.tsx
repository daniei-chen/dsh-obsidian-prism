// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ComponentProps } from 'react'
import type { ModelDirectoryState } from '../src/client/directory.ts'
import { ModelSelect } from '../src/client/ModelSelect.tsx'
import { zh } from '../src/client/locales.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'

// The seat's key domain is model ∪ common; the stub mirrors the real lookup
// chain: package dictionary, then common vocabulary, then the key.
const t: ComponentProps<typeof ModelSelect>['t'] = (key, params) => {
  const template = (zh as Record<string, string>)[key]
    ?? (commonZh as Record<string, string>)[key]
    ?? key
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (match, name: string) => name in params ? String(params[name]) : match)
}

const reasoning = {
  efforts: [
    { id: 'off', name: 'Off' },
    { id: 'high', name: 'High' },
    { id: 'max', name: 'Max', description: 'Largest budget' },
  ],
  defaultEffort: 'high',
}

function state(overrides: Partial<ModelDirectoryState> = {}): ModelDirectoryState {
  return {
    current: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    routable: true,
    groups: [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [{ id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning }],
    }],
    failures: [],
    status: 'ready',
    error: null,
    ...overrides,
  }
}

afterEach(cleanup)

describe('ModelSelect reasoning effort', () => {
  it('renders adapter metadata and submits the effort as part of the session selection', async () => {
    const directory = createSnapshotStore<ModelDirectoryState>(state())
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.set(state({ current: selection }))
      return true
    })
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    const trigger = screen.getByRole('button', {
      name: '选择模型，当前 DeepSeek-V4-Flash，推理等级 High',
    })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: /推理等级/ }))
    expect(screen.getAllByRole('menuitemradio').map(item => item.textContent))
      .toEqual(['Off', 'High', 'MaxLargest budget'])

    fireEvent.click(screen.getByRole('menuitemradio', { name: /Max/ }))
    await waitFor(() => {
      expect(select).toHaveBeenCalledWith({
        provider: 'deepseek-official',
        model: 'deepseek-v4-flash',
        reasoningEffort: 'max',
      })
      expect(trigger.getAttribute('aria-label')).toBe('选择模型，当前 DeepSeek-V4-Flash，推理等级 Max')
    })
  })

  it('offers provider default only when the adapter does not configure a model default', () => {
    const directory = createSnapshotStore(state({
      groups: [{
        id: 'provider',
        name: 'Provider',
        models: [{
          id: 'model',
          name: 'Model',
          reasoning: { efforts: [{ id: 'standard', name: 'Standard' }] },
        }],
      }],
      current: { provider: 'provider', model: 'model' },
    }))
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={vi.fn().mockResolvedValue(true)}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', {
      name: '选择模型，当前 Model，推理等级 Default',
    }))
    fireEvent.click(screen.getByRole('menuitem', { name: /推理等级/ }))
    expect(screen.getAllByRole('menuitemradio').map(item => item.textContent))
      .toEqual(['Default', 'Standard'])
  })

  it('prompts for a selection when the current model is no longer advertised', () => {
    const directory = createSnapshotStore(state({
      current: { provider: 'deepseek-official', model: 'removed-model' },
    }))
    const select = vi.fn().mockResolvedValue(true)
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    const trigger = screen.getByRole('button', { name: '选择模型' })
    expect(trigger.textContent).toContain('选择模型')
    fireEvent.click(trigger)
    expect(screen.queryByRole('menuitem', { name: /推理等级/ })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: /模型/ }))
    expect(screen.queryByText('removed-model')).toBeNull()
    expect(screen.getByRole('menuitemradio', { name: 'DeepSeek-V4-Flash' })).toBeTruthy()
  })

  it('announces a rejected selection as a transient toast and keeps the in-menu strip for loads', async () => {
    const groups = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }]
    const directory = createSnapshotStore<ModelDirectoryState>(state({ groups }))
    const select = vi.fn(async () => {
      directory.set(state({ groups, status: 'error', error: 'model-unavailable: session already contains images' }))
      return false
    })
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', { name: /选择模型|当前/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /模型/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /DeepSeek-V4-Pro/ }))
    const toast = await screen.findByRole('alert')
    expect(toast.textContent).toContain('模型操作失败：model-unavailable: session already contains images')
    // The selection failure does not render the in-menu load strip (no Retry).
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('renders no Agent-bound control for an addressed subagent session', () => {
    const load = vi.fn()
    render(<ModelSelect
      locked={false}
      available={false}
      directory={createSnapshotStore(state())}
      load={load}
      select={vi.fn().mockResolvedValue(false)}
      t={t}
    />)

    expect(screen.queryByRole('button')).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })

  it('exposes semantic data-* attributes and CustomEvent state/selection bridge for Prism', async () => {
    const groups = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }]
    const directory = createSnapshotStore<ModelDirectoryState>(state({ groups }))
    const select = vi.fn(async (selection: ModelSelection) => {
      if (selection.model === 'reject-me') {
        directory.set(state({ groups, status: 'error', error: 'bridge-rejected' }))
        return false
      }
      if (selection.model === 'reject-silent') {
        return false
      }
      directory.set(state({ groups, current: selection }))
      return true
    })
    const events: unknown[] = []
    const onState = (ev: Event) => {
      events.push((ev as CustomEvent).detail)
    }
    document.addEventListener('dsh:prism:model-state', onState)

    const { rerender } = render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    const root = document.querySelector('[data-model-selector-root]')!
    const trigger = document.querySelector('[data-testid="model-selector-trigger"]')!
    expect(trigger.getAttribute('data-provider-id')).toBe('deepseek-official')
    expect(trigger.getAttribute('data-model-id')).toBe('deepseek-v4-flash')
    expect(trigger.getAttribute('data-effort-id')).toBe('high')
    expect(trigger.getAttribute('data-locked')).toBe('0')

    // Query state event
    root.dispatchEvent(new CustomEvent('dsh:prism:query-model-state'))
    expect(events.length).toBeGreaterThanOrEqual(2)

    // Invalid payload / duplicate selection are ignored
    root.dispatchEvent(new CustomEvent('dsh:prism:select-model', { detail: { provider: 123 } }))
    root.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      detail: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' },
    }))
    expect(select).not.toHaveBeenCalled()

    // Select model without explicit reasoningEffort
    root.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      detail: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    }))
    await waitFor(() => {
      expect(select).toHaveBeenCalledWith({ provider: 'deepseek-official', model: 'deepseek-v4-pro' })
    })

    // Select model with reasoningEffort
    root.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      detail: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'max' },
    }))
    await waitFor(() => {
      expect(select).toHaveBeenCalledWith({
        provider: 'deepseek-official',
        model: 'deepseek-v4-flash',
        reasoningEffort: 'max',
      })
    })

    // Rejected selection shows toast; silent rejection without error skips toast
    root.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      detail: { provider: 'deepseek-official', model: 'reject-silent' },
    }))
    root.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      detail: { provider: 'deepseek-official', model: 'reject-me' },
    }))
    const toast = await screen.findByRole('alert')
    expect(toast.textContent).toContain('bridge-rejected')

    // Open menu to inspect panel, model option, and effort option data attributes
    fireEvent.click(trigger)
    const panel = document.querySelector('[data-model-selector-panel]')!
    expect(panel.getAttribute('data-model-selector-pane')).toBe('root')
    fireEvent.click(screen.getByRole('menuitem', { name: /模型/ }))
    expect(panel.getAttribute('data-model-selector-pane')).toBe('model')
    const modelOpt = document.querySelector('[data-model-option][data-model-id="deepseek-v4-flash"]')!
    expect(modelOpt.getAttribute('data-selected')).toBe('true')

    fireEvent.keyDown(root, { key: 'Escape' })
    fireEvent.click(screen.getByRole('menuitem', { name: /推理等级/ }))
    const effortOpt = document.querySelector('[data-effort-option][data-effort-id="high"]')!
    expect(effortOpt.getAttribute('data-selected')).toBe('true')

    // Locked selector ignores bridge selection
    rerender(<ModelSelect
      locked
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)
    expect(trigger.getAttribute('data-locked')).toBe('1')
    const callsBefore = select.mock.calls.length
    root.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      detail: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    }))
    expect(select.mock.calls.length).toBe(callsBefore)

    // Null current state sets empty trigger data attributes
    directory.set(state({ current: null, groups }))
    rerender(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)
    expect(trigger.getAttribute('data-provider-id')).toBe('')
    expect(trigger.getAttribute('data-model-id')).toBe('')
    expect(trigger.getAttribute('data-effort-id')).toBe('')

    document.removeEventListener('dsh:prism:model-state', onState)
  })
})
