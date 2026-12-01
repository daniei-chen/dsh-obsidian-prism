// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import { ModelBrandIcon, resolveModelBrand, resolveProviderBrand } from '../src/client/ModelBrandIcon.tsx'
import { ModelSelect } from '../src/client/ModelSelect.tsx'
import type { ModelDirectoryState } from '../src/client/directory.ts'

afterEach(cleanup)

describe('native catalog brand identity', () => {
  it.each([
    ['deepseek-v4-pro', 'deepseek'], ['anthropic/claude-sonnet-5.5', 'claude'],
    ['google/gemini-4-pro', 'gemini'], ['Gemini 4.1 Pro', 'gemini'], ['gpt-5', 'openai'], ['o3', 'openai'], ['codex-mini', 'openai'],
    ['qwen3-235b', 'qwen'], ['qwq-32b', 'qwen'], ['glm-4.7', 'zai'], ['chatglm4', 'zai'],
    ['kimi-k2', 'kimi'], ['moonshot-v1', 'moonshot'], ['minimax-m2', 'minimax'],
    ['codestral-latest', 'mistral'], ['llama-4', 'meta'], ['doubao-seed-1.6', 'doubao'],
    ['grok-4', 'grok'], ['Claude Opus 5.5', 'claude'], ['claude-sonnet-5.5', 'claude'],
  ])('recognizes %s behind an unrelated gateway', (id, brand) => {
    expect(resolveModelBrand({ id, name: 'Private alias' }, { id: 'openrouter', name: 'OpenRouter' })).toBe(brand)
  })

  it('uses model IDs before aliases and provider IDs, and supports named private aliases', () => {
    expect(resolveModelBrand({ id: 'gemini-pro', name: 'OpenAI Thinking' }, { id: 'deepseek', name: 'DeepSeek' })).toBe('gemini')
    expect(resolveModelBrand({ id: 'private', name: '通义千问' })).toBe('qwen')
    expect(resolveModelBrand({ id: 'private', name: 'Private' }, { id: 'zhipu-official', name: 'Custom' })).toBeUndefined()
    expect(resolveModelBrand({ id: 'gemini-4-pro', name: 'latest' }, { id: 'my-custom-route', name: 'My Google route' })).toBe('gemini')
  })

  it('does not use a custom provider label as a model brand and derives provider marks from its live model names', () => {
    expect(resolveProviderBrand({ id: 'my-team-route', name: 'Google compatible', models: [
      { id: 'gemini-4-pro', name: 'Gemini 4 Pro' }, { id: 'gemini-4-flash', name: 'Gemini 4 Flash' },
      { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
    ] })).toBe('gemini')
    expect(resolveProviderBrand({ id: 'my-team-route', name: 'Google compatible', models: [
      { id: 'gemini-4-pro', name: 'Gemini 4 Pro' }, { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
    ] })).toBeUndefined()
    expect(resolveProviderBrand({ id: 'my-team-route', name: 'Google compatible', models: [{ id: 'private', name: 'Private' }] })).toBeUndefined()
    expect(resolveProviderBrand({ id: 'mixed-gateway', name: 'Gateway', models: [
      { id: 'gpt-5', name: 'GPT 5' }, { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
    ] })).toBeUndefined()
  })

  it.each(['openrouter', 'siliconflow', 'azure-openai', 'ollama'])('keeps unknown models and gateway marks neutral for %s', (id) => {
    expect(resolveModelBrand({ id: 'private', name: 'Private' }, { id, name: 'Gateway' })).toBeUndefined()
    expect(resolveModelBrand(undefined, { id, name: 'Gateway' })).toBeUndefined()
    const { container } = render(<ModelBrandIcon provider={{ id, name: 'Gateway' }} />)
    expect(container.querySelector('[data-model-brand-icon="generic"] svg')).not.toBeNull()
    expect(container.querySelector('[style*="undefined"]')).toBeNull()
  })

  it('renders a neutral native mark for unrecognized identities without fetching a remote logo', () => {
    const { container } = render(<ModelBrandIcon model={{ id: 'private', name: 'Private' }} />)
    expect(container.querySelector('[data-model-brand-icon="generic"] svg')).not.toBeNull()
    expect(container.querySelector('img')).toBeNull()
  })

  it('renders the pinned full-color model logo as a local data asset', () => {
    const { container } = render(<ModelBrandIcon model={{ id: 'gemini-4.1-pro', name: 'Gemini 4.1 Pro' }} />)
    const icon = container.querySelector('[data-model-brand-icon="gemini"]')!
    expect(icon.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/)
  })
})

describe('provider browsing in the composer model menu', () => {
  function fixture() {
    const initial: ModelDirectoryState = {
      current: { provider: 'deepseek', model: 'deepseek-pro' }, routable: true,
      groups: [
        { id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-pro', name: 'DeepSeek Pro' }] },
        { id: 'openrouter', name: 'OpenRouter', models: [
          { id: 'gpt-5', name: 'GPT 5' },
          { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
        ] },
        { id: 'empty', name: 'Empty', models: [] },
      ],
      status: 'ready', failures: [], error: null,
    }
    const directory = createSnapshotStore(initial)
    const select = vi.fn(async (current: ModelSelection) => {
      directory.set({ ...initial, current })
      return true
    })
    render(<ModelSelect locked={false} available directory={directory} load={vi.fn()} select={select} t={key => key} />)
    const trigger = screen.getByTestId('model-selector-trigger')
    fireEvent.click(trigger)
    return { directory, initial, trigger, select }
  }

  it('changes the browsed provider before submitting an exact model/provider pair', async () => {
    const { trigger, select } = fixture()
    expect(document.querySelectorAll('[data-model-option]')).toHaveLength(1)
    fireEvent.click(screen.getByRole('menuitem', { name: /menu.provider/ }))
    expect(document.querySelectorAll('[data-provider-option]')).toHaveLength(3)
    expect(document.querySelector('[data-model-option]')).toBeNull()
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^OpenRouter/ }))
    expect(select).not.toHaveBeenCalled()
    expect(document.querySelectorAll('[data-model-option]')).toHaveLength(2)
    expect(trigger.getAttribute('data-provider-id')).toBe('deepseek')
    expect(screen.getByRole('menuitemradio', { name: 'GPT 5' }).querySelector('[data-model-brand-icon="openai"]')).not.toBeNull()
    expect(screen.getByRole('menuitemradio', { name: 'Claude Sonnet 5.5' }).querySelector('[data-model-brand-icon="claude"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'GPT 5' }))
    await waitFor(() => { expect(select).toHaveBeenCalledWith({ provider: 'openrouter', model: 'gpt-5' }) })
    expect(trigger.getAttribute('data-model-id')).toBe('gpt-5')
    fireEvent.click(trigger)
    expect(document.querySelectorAll('[data-model-option]')).toHaveLength(2)
    expect(screen.getByRole('menuitemradio', { name: 'GPT 5' }).getAttribute('aria-checked')).toBe('true')
  })

  it('reports an empty provider and resets browsing to the current route after closing', () => {
    const { trigger, select } = fixture()
    fireEvent.click(screen.getByRole('menuitem', { name: /menu.provider/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Empty/ }))
    expect(screen.getByText('empty.models')).toBeTruthy()
    expect(select).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.click(trigger)
    expect(screen.getByRole('menuitemradio', { name: 'DeepSeek Pro' })).toBeTruthy()
  })

  it('falls back to a still-advertised provider when a catalog refresh removes the browsed group', () => {
    const { directory, initial } = fixture()
    fireEvent.click(screen.getByRole('menuitem', { name: /menu.provider/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^OpenRouter/ }))
    act(() => { directory.set({ ...initial, groups: initial.groups.slice(0, 1) }) })
    expect(screen.getByRole('menuitemradio', { name: 'DeepSeek Pro' })).toBeTruthy()
  })
})
