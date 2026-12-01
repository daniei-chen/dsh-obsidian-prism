// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '../../ui-model-selection/src/client/index.ts'
import type { ModelDirectoryState } from '../../ui-model-selection/src/client/directory.ts'
import { ModelSelect } from '../../ui-model-selection/src/client/ModelSelect.tsx'
import {
  BRAND_SVG_PATHS,
  createModelGlyphSvgElement,
  ModelGlyphController,
  parseModelBrandAndTier,
} from '../src/client/runtime/model-glyphs.ts'

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('native model glyph identity and reasoning effort', () => {
  it.each([
    ['DeepSeek Thinking', 'off', 'low'],
    ['DeepSeek Thinking', 'low', 'low'],
    ['DeepSeek Max', 'medium', 'medium'],
    ['GPT fixed', 'high', 'high'],
    ['Gemini Low', 'max', 'xhigh'],
    ['Orchestrator High', 'auto', 'auto'],
    ['DeepSeek Thinking', ' NONE ', 'low'],
    ['DeepSeek Thinking', 'standard', 'medium'],
    ['DeepSeek Thinking', 'extra-high', 'xhigh'],
    ['DeepSeek Thinking', 'fixed', 'fixed'],
  ])('uses explicit %s / %s instead of effort words in the name', (label, effort, tier) => {
    expect(parseModelBrandAndTier(label, effort).tier).toBe(tier)
  })

  it.each(['Zhipu GLM4.7', 'chatglm-4', 'z.ai', '智谱 GLM'])('recognizes the native model alias %s', (label) => {
    expect(parseModelBrandAndTier(label).brand).toBe('zcode')
  })

  it('keeps display-label effort fallback for missing or unrecognized adapter ids', () => {
    expect(parseModelBrandAndTier('DeepSeek (超高)', 'custom-budget').tier).toBe('xhigh')
    expect(parseModelBrandAndTier('Orchestrator').tier).toBe('auto')
    expect(parseModelBrandAndTier('gpt-oss').tier).toBe('fixed')
    expect(parseModelBrandAndTier('Private Pro').brand).toBe('deepseek')
  })

  it('uses real ModelSelect model/provider identity, excludes descriptions, and preserves the native check seat', async () => {
    const state: ModelDirectoryState = {
      current: { provider: 'gemini-provider', model: 'gemini-2.5-pro', reasoningEffort: 'low' },
      groups: [
        {
          id: 'gemini-provider', name: 'Gemini', models: [{
            id: 'gemini-2.5-pro', name: 'OpenAI Thinking compatibility model',
            description: 'DeepSeek Max and OpenAI-compatible endpoint',
            reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
          }],
        },
        { id: 'zhipu-provider', name: 'Private', models: [
          { id: 'private-model', name: 'Private Pro' }, { id: 'private-glm-model', name: 'GLM Private' },
        ] },
      ],
      failures: [], status: 'ready', error: null, routable: true,
    }
    const directory = createSnapshotStore<ModelDirectoryState>(state)
    render(<ModelSelect locked={false} available directory={directory} load={vi.fn()} select={vi.fn(async () => true)} t={key => key} />)
    const controller = new ModelGlyphController(document)
    try {
      controller.configure({ enabled: true, composerRestyle: true, accentTone: 'follow', reduceMotion: true })
      controller.attach()
      const trigger = screen.getByTestId('model-selector-trigger')
      const glyph = trigger.querySelector('[data-model-brand-icon]')!
      expect(glyph.getAttribute('data-model-brand-icon')).toBe('gemini')
      expect(trigger.querySelector('.ag-cs-model-glyph')).toBeNull()
      fireEvent.click(trigger)
      await act(async () => { await Promise.resolve() })
      const selectedRow = document.querySelector<HTMLElement>('[data-model-option]')!
      const indicator = selectedRow.querySelector('[data-model-indicator]')!
      const nativeCheck = indicator.querySelector(':scope > svg')!
      const rowChildren = [...selectedRow.children]
      expect(nativeCheck).not.toBeNull()
      expect(selectedRow.querySelector('[data-model-brand-icon]')?.getAttribute('data-model-brand-icon')).toBe('gemini')
      expect(indicator.querySelector('.ag-cs-panel-row-glyph')).toBeNull()
      controller.syncAll()
      expect([...selectedRow.children]).toEqual(rowChildren)
      expect(indicator.querySelector(':scope > svg')).toBe(nativeCheck)
      act(() => { directory.set({ ...state, current: { provider: 'zhipu-provider', model: 'private-model' } }) })
      expect(glyph.getAttribute('data-model-brand-icon')).toBe('generic')
      act(() => { directory.set({ ...state, current: { provider: 'zhipu-provider', model: 'private-glm-model' } }) })
      expect(glyph.getAttribute('data-model-brand-icon')).toBe('zai')
      controller.configure({ enabled: false, composerRestyle: true, accentTone: 'follow', reduceMotion: true })
      expect(document.querySelector('.ag-cs-model-glyph')).toBeNull()
      expect(trigger.querySelector('[data-model-brand-icon]')).toBe(glyph)

    } finally {
      controller.destroy()
    }
  })
})

describe('upstream model glyph SVG assets', () => {
  it('constructs the clipped four-color spark mesh without shared ids or raw HTML', () => {
    const svg = createModelGlyphSvgElement(document, 'antigravity', 'high')
    expect(svg.getAttribute('width')).toBe('16')
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(svg.querySelector('.ai-part-spark-core > path')?.getAttribute('fill')).toBe('#4285F4')
    expect([...svg.querySelectorAll('ellipse')].map(node => node.getAttribute('fill')))
      .toEqual(['#EA4335', '#FBBC04', '#34A853', '#3B82F6'])
    expect(svg.querySelector('[style*="clip-path"]')?.getAttribute('style')).toContain("clip-path:path('M12 1.2")
    expect(svg.querySelector('[style*="blur"]')?.getAttribute('style')).toBe('filter:blur(2.7px)')
    expect(svg.querySelector('[id], script, foreignObject, .ag-cs-glyph-body')).toBeNull()
    expect([...svg.querySelectorAll('*')].every(node => node.namespaceURI === 'http://www.w3.org/2000/svg')).toBe(true)
    expect(svg.querySelector('.ai-part-orbit-outer')).toBeNull()
  })

  it('retains xhigh outline, fixed lock, and monochrome/row tier semantics at their original sizes', () => {
    const extra = createModelGlyphSvgElement(document, 'antigravity', 'xhigh')
    expect(extra.querySelector('.ai-part-orbit-outer')?.getAttribute('transform')).toBe('scale(1.06)')
    expect(extra.querySelectorAll('ellipse')).toHaveLength(4)
    const fixed = createModelGlyphSvgElement(document, 'antigravity', 'fixed')
    expect(fixed.getAttribute('data-monochrome')).toBe('true')
    expect(fixed.querySelector('.ai-part-lock rect')?.getAttribute('width')).toBe('6.4')
    expect(fixed.querySelector('.ai-part-lock path')?.getAttribute('d')).toBe('M17.4 16.4V15a1.6 1.6 0 0 1 3.2 0v1.4')
    expect(fixed.querySelector('ellipse')).toBeNull()
    const mono = createModelGlyphSvgElement(document, 'antigravity', 'low', { isMono: true })
    expect(mono.querySelector('.ai-part-spark-core path')?.getAttribute('fill-opacity')).toBe('0.45')
    const row = createModelGlyphSvgElement(document, 'antigravity', 'xhigh', { isRow: true })
    expect(row.getAttribute('width')).toBe('15')
    expect(row.getAttribute('data-tier')).toBe('low')
    expect(row.getAttribute('data-monochrome')).toBe('true')
    expect(row.querySelector('ellipse, .ai-part-orbit-outer')).toBeNull()
  })

  it('uses the upstream three-piece slanted Zcode path', () => {
    expect(BRAND_SVG_PATHS.zcode).toBe('M12.082 4.2L10.383 6.503H3.149L4.847 4.2zM20.778 17.497L19.081 19.8H11.872L13.568 17.497zM21.36 4.2L9.866 19.8H2.64L14.134 4.2z')
    expect(createModelGlyphSvgElement(document, 'zcode', 'medium', { isRow: true }).querySelector('path')?.getAttribute('d')).toBe(BRAND_SVG_PATHS.zcode)
  })
})
