// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism (upstream behavior).
// Added 2026-12-12: bounded native font-runtime regression and source comparison.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { clearCustomFontsStyle, CUSTOM_FONTS_STYLE_ID, queryLocalFontsSafe, syncCustomFontsStyle } from '../src/theme/client/runtime/font-customizer.ts'
import { CHAT_FONT_STACKS, buildCustomFontsCss, resolveChatFontStack, resolveCodeFontStack, sanitizeCustomFontInput } from '../src/theme/shared/fonts.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { applyNativeAppearance, importUpstreamAppearance, NATIVE_TERMINAL_FONTS, NATIVE_UI_FONTS } from '../src/theme/shared/native-appearance.ts'
import { NativeTypographySettings } from '../src/theme/client/ui/NativeTypographySettings.tsx'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SOURCE_SHA256 = '9a237af62747d767281c3ce1412f8a39e4154ed3f51d63503b0271b56ace7aab'
const sourcePath = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit', 'src/runtime/font-customizer.js')
const sourcePresent = existsSync(sourcePath)
const requireSource = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const lanes: ReturnType<typeof createPrismSettingsMutationLane>[] = []

afterEach(() => {
  cleanup()
  for (const lane of lanes.splice(0)) lane.dispose()
  clearCustomFontsStyle(document)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('native font runtime ownership and local-font enumeration', () => {
  it('does not mutate the owned style when the effective font CSS is unchanged', () => {
    const settings = { ...DEFAULT_PRISM_SETTINGS, chatFont: 'inter' as const }
    syncCustomFontsStyle(document, settings)
    const style = document.getElementById(CUSTOM_FONTS_STYLE_ID)!
    const text = style.firstChild
    const mutations = new MutationObserver(() => {})
    mutations.observe(document.head, { subtree: true, childList: true, characterData: true, attributes: true })
    try {
      syncCustomFontsStyle(document, { ...settings, accentTone: 'amber' })
      expect(mutations.takeRecords()).toEqual([])
      expect(style.firstChild).toBe(text)
    } finally { mutations.disconnect() }
  })

  it('moves its existing style back to head and preserves native style/role ownership on cleanup', () => {
    const doc = document.implementation.createHTMLDocument('font ownership')
    const nativeStyle = doc.createElement('style')
    nativeStyle.textContent = 'body { --dsh-font-family-terminal: NativeTerminal; }'
    doc.head.append(nativeStyle)
    doc.documentElement.setAttribute('data-ag-cs-chat-font', 'native-owner')
    const settings = { ...DEFAULT_PRISM_SETTINGS, chatFont: 'harmony' as const }
    syncCustomFontsStyle(doc, settings)
    const owned = doc.getElementById(CUSTOM_FONTS_STYLE_ID)!
    doc.body.append(owned)
    syncCustomFontsStyle(doc, settings)
    expect(owned.parentNode).toBe(doc.head)
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)).toBe(owned)
    clearCustomFontsStyle(doc)
    clearCustomFontsStyle(doc)
    expect(nativeStyle.parentNode).toBe(doc.head)
    expect(doc.documentElement.getAttribute('data-ag-cs-chat-font')).toBe('native-owner')
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)).toBeNull()
  })

  it('uses documentElement if head is unavailable and retires only the font style on default/disable', () => {
    const doc = document.implementation.createHTMLDocument('headless host')
    doc.head.remove()
    const settings = { ...DEFAULT_PRISM_SETTINGS, codeFont: 'custom' as const, codeFontCustom: 'Maple Mono' }
    expect(() => syncCustomFontsStyle(doc, settings)).not.toThrow()
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)?.parentNode).toBe(doc.documentElement)
    syncCustomFontsStyle(doc, { ...settings, enabled: false })
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)).toBeNull()
    syncCustomFontsStyle(doc, settings)
    syncCustomFontsStyle(doc, DEFAULT_PRISM_SETTINGS)
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)).toBeNull()
  })

  it('treats each local family as one name, rejects unsafe names and deduplicates case-insensitively', async () => {
    const win = { queryLocalFonts: vi.fn(async () => [
      { family: ' Inter ' }, { family: 'inter' }, { family: 'INTER' }, { family: 'JetBrains Mono' },
      { family: '霞鹜文楷' }, { family: 'A,B' }, { family: 'Bad\tName' }, { family: 'bad:name' },
      { family: 'Bad"Quote' }, { family: 'Bad\u007fName' }, { family: 'Evil; } body{}' },
      { family: 42 as never }, null as never, {} as never,
    ]) }
    expect(win.queryLocalFonts).not.toHaveBeenCalled()
    expect(await queryLocalFontsSafe(win)).toEqual(['Inter', 'JetBrains Mono', '霞鹜文楷'].sort((a, b) => a.localeCompare(b)))
    expect(win.queryLocalFonts).toHaveBeenCalledOnce()
  })

  it('preserves iterable results and returns an empty list for unsupported, denied or malformed results', async () => {
    const iterable = { queryLocalFonts: vi.fn(async () => new Set([{ family: 'Arial' }, { family: 'arial' }]) as never) }
    expect(await queryLocalFontsSafe(iterable)).toEqual(['Arial'])
    expect(await queryLocalFontsSafe(undefined)).toEqual([])
    expect(await queryLocalFontsSafe({})).toEqual([])
    expect(await queryLocalFontsSafe({ queryLocalFonts: async () => { throw new Error('Permission denied') } })).toEqual([])
    expect(await queryLocalFontsSafe({ queryLocalFonts: async () => null as never })).toEqual([])
  })
})

describe('font UI and native UI/terminal mapping', () => {
  it('loads local fonts only after an explicit settings action and keeps chat/code preferences independent', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, profiles: [] }))))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const lane = createPrismSettingsMutationLane()
    lanes.push(lane)
    const instance = createReadyPrismTestStore()
    instance.actions.syncEnvironment('en', 'dark')
    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, chatFont: 'custom', codeFont: 'custom', mascot: 'off' }, 'memory', 1)
    const loadLocalFonts = vi.fn(async () => ['Maple Mono'])
    const setField = vi.fn()
    render(<PrismSettingsSection
      useStore={((select: (state: ReturnType<typeof instance.store.getSnapshot>) => unknown) => select(instance.store.getSnapshot())) as never}
      useSessions={(() => undefined) as never} useWorkspaces={(() => undefined) as never}
      actions={instance.actions as never} runSettingsOperation={lane.run} {...lane.revisions}
      close={vi.fn()} setField={setField} applyPreset={vi.fn()} exportConfig={() => '{}'}
      importConfig={async () => ({ ok: true as const, settings: {} })} resetDefaults={async () => {}}
      loadLocalFonts={loadLocalFonts}
    />)
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Workspace' })) })
    expect(loadLocalFonts).not.toHaveBeenCalled()
    const button = document.querySelector<HTMLButtonElement>('[data-prism-code-load-fonts]')!
    await act(async () => { fireEvent.click(button) })
    expect(loadLocalFonts).toHaveBeenCalledOnce()
    const picker = document.querySelector<HTMLSelectElement>('select[data-prism-setting="codeFontCustom"]')!
    await act(async () => { fireEvent.change(picker, { target: { value: 'Maple Mono' } }) })
    expect(setField).toHaveBeenLastCalledWith('codeFontCustom', 'Maple Mono')
    expect(setField).not.toHaveBeenCalledWith('chatFontCustom', expect.anything())
  })

  it('delegates UI/terminal families and content size to native callbacks without terminal CSS overrides', () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    render(<NativeTypographySettings locale="en" appearance={{ fontFamilies: { text: '', terminal: '' }, fontSizes: { text: 14 } }} actions={actions} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Native interface font' }), { target: { value: 'inter' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Terminal font' }), { target: { value: 'nerd-mono' } })
    expect(actions.setFamily.mock.calls).toEqual([['text', NATIVE_UI_FONTS.inter], ['terminal', NATIVE_TERMINAL_FONTS['nerd-mono']]])
    fireEvent.change(document.querySelector('[data-prism-native-font-size="text"]')!, { target: { value: '16' } })
    expect(actions.setSize).toHaveBeenCalledExactlyOnceWith('text', 16)
    expect(document.getElementById(CUSTOM_FONTS_STYLE_ID)).toBeNull()
    const native = { getTheme: vi.fn(), setTheme: vi.fn(), setFontFamily: vi.fn(), setFontSize: vi.fn() }
    applyNativeAppearance(native, importUpstreamAppearance({ uiFont: 'inter', terminalFont: 'cascadia', uiFontSize: '16px' })!)
    expect(native.setFontFamily.mock.calls).toEqual([['text', NATIVE_UI_FONTS.inter], ['terminal', NATIVE_TERMINAL_FONTS.cascadia]])
    expect(native.setFontSize).not.toHaveBeenCalled()
  })

  it('keeps native code presets, ligature stack selection and chat scope while preserving terminal/icon nodes', () => {
    const css = buildCustomFontsCss('custom', '霞鹜文楷', 'custom', 'Maple Mono', true)
    expect(css).toContain('[data-conversation-content],[data-composer-root],[data-chat-flow]')
    expect(css).toContain('--dsh-font-family-code:')
    expect(css).not.toMatch(/\.xterm|codicon|\.monaco|\*\s*\{|--dsh-font-family-terminal|--dsh-content-font-size/)
    expect(resolveCodeFontStack('jetbrains', '', false)).toContain('JetBrains Mono')
    expect(resolveCodeFontStack('cascadia', '', false)).toContain('Cascadia Code')
    expect(resolveCodeFontStack('sfmono', '', false)).toContain('SF Mono')
    expect(resolveCodeFontStack('default', '', true)).toContain('JetBrains Mono')
    expect(resolveCodeFontStack('default', '', false)).toContain('--editor-font-family')
    expect(buildCustomFontsCss('default', '', 'default', '', false)).toBe('')
  })
})

interface UpstreamFont {
  CHAT_FONT_PRESETS: Record<string, string>
  sanitizeFontFamilyList(raw: unknown): { families: string[]; hadRejected: boolean }
  buildCustomFontsCss(settings: Record<string, unknown>): string
  listLocalFontFamilies(win: unknown): Promise<{ families: string[] }>
  applyCustomFonts(settings: Record<string, unknown>, doc: Document): { active: boolean; css: string }
  dispose(doc: Document): void
}

describe.skipIf(!sourcePresent && !requireSource)('pinned beta.10 font source comparison', () => {
  let upstream: UpstreamFont
  let source: string
  beforeAll(() => {
    if (!sourcePresent) throw new Error('Pinned font-customizer source fixture required')
    source = readFileSync(sourcePath, 'utf8')
    expect(createHash('sha256').update(source).digest('hex')).toBe(SOURCE_SHA256)
    const module = { exports: {} as UpstreamFont }
    runInNewContext(source, { module }, { timeout: 1000 })
    upstream = module.exports
  })

  it('compares every chat preset and supported custom family list against the actual upstream functions', () => {
    for (const [preset, stack] of Object.entries(CHAT_FONT_STACKS)) {
      expect(stack.replace(/,\s*/g, ',')).toBe(upstream.CHAT_FONT_PRESETS[preset].replace(/,\s*/g, ','))
      expect(resolveChatFontStack(preset as keyof typeof CHAT_FONT_STACKS, '')).toBe(stack)
    }
    for (const raw of ['Inter, inter, 霞鹜文楷', '"Maple Mono", Noto Sans JP 2.0', 'A,B,C,D,E,F,G,H',
      'bad;injection, Arial', 'inherit, default, Inter', 'url(evil)', 'Line1\nLine2']) {
      expect(sanitizeCustomFontInput(raw).families, raw).toEqual(upstream.sanitizeFontFamilyList(raw).families)
    }
    expect(upstream.buildCustomFontsCss({ codeFont: 'jetbrains' })).toBe('')
    expect(buildCustomFontsCss('default', '', 'jetbrains', '', false)).not.toBe('')
  })

  it('matches safe single-family local enumeration, including case-insensitive duplicates and malformed records', async () => {
    const win = { queryLocalFonts: async () => [null, {}, { family: 'Inter' }, { family: 'inter' },
      { family: 'Maple Mono' }, { family: 'A,B' }, { family: 'Bad\tName' }, { family: 'A:B' }] as never }
    expect(await queryLocalFontsSafe(win)).toEqual((await upstream.listLocalFontFamilies(win)).families)
  })

  it('aligns actual native parsing with pinned upstream grammar, quote unwrapping and whitespace normalization', () => {
    for (const raw of ['Bad"Quote', "Bad'Quote", 'A:B', 'none', 'auto', 'Bad\u007fName', 'A'.repeat(65),
      'Inter  UI', '"\'Inter UI\'", INTER UI, 霞鹜文楷', 'Noto\u00a0Sans\u3000JP', 'A'.repeat(64),
      'Bad\tName, Inter', '@charset utf8, Arial', '"", Inter', 'A,B,C,D,E,F,G,H']) {
      const { families, hadRejected } = sanitizeCustomFontInput(raw)
      expect({ families, hadRejected }, raw).toEqual(upstream.sanitizeFontFamilyList(raw))
    }
  })

  it('retains native limit warnings and pre-trim control rejection as explicit safety differences', () => {
    for (const raw of ['A,B,C,D,E,F,G,H,I', `Inter${' '.repeat(160)}`]) {
      const native = sanitizeCustomFontInput(raw)
      const original = upstream.sanitizeFontFamilyList(raw)
      expect(native.families).toEqual(original.families)
      expect(native.hadRejected).toBe(true)
      expect(original.hadRejected).toBe(false)
    }
    expect(sanitizeCustomFontInput('\nArial').families).toEqual([])
    expect(upstream.sanitizeFontFamilyList('\nArial').families).toEqual(['Arial'])
  })

  it('matches upstream empty/rejected custom code behavior while retaining native ligature defaults', () => {
    for (const raw of ['', '   ', 'none', ';;;', 'Bad"Quote']) {
      expect(buildCustomFontsCss('default', '', 'custom', raw, false)).toBe(upstream.buildCustomFontsCss({ codeFont: 'custom', codeFontCustom: raw }))
      const css = buildCustomFontsCss('default', '', 'custom', raw, true)
      expect(css).toContain('JetBrains Mono')
      expect(css).not.toContain('var(--editor-font-family')
    }
  })

  it('verifies all source lines through continuous hashed review segments', () => {
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/font-runtime-review.json'), 'utf8'))
    expect(review.upstreamCommit).toBe(PIN)
    expect(review.completeParity).toBe(false)
    const record = review.sourceFiles[0]
    expect(record).toMatchObject({ file: 'src/runtime/font-customizer.js', bytes: 11029, lines: 257, sha256: SOURCE_SHA256 })
    const lines = source.split('\n')
    if (lines.at(-1) === '') lines.pop()
    let next = 1
    for (const segment of record.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
      expect(['adapted', 'adapted-with-differences', 'native-owned', 'no-active-consumer', 'partial']).toContain(segment.status)
      expect(segment.behavior.length).toBeGreaterThan(15)
      expect(segment.mapping.length).toBeGreaterThan(50)
      for (const file of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(file)), file).toBe(true)
      next = segment.endLine + 1
    }
    expect(next).toBe(258)
  })
})
