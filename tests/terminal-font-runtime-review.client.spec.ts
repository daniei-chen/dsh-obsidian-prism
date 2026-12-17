// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TerminalFontGlyphStyle } from '../src/theme/client/runtime/terminal-font.ts'
import { applyNativeAppearance, nativeFontPreset, NATIVE_TERMINAL_FONTS, sanitizeNativeAppearance } from '../src/theme/shared/native-appearance.ts'
import { validateImportedConfigJson } from '../src/theme/shared/schema.ts'
import { resolveTerminalFontFamily, terminalFontPreset } from '../src/theme/shared/terminal-font.ts'

const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const requireFixture = process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE !== undefined || process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const pin = '6a8919dd41ee5db907692d79cbf7094f18787456'
const upstreamFile = 'vendor/custom-assets/terminal-font-sync.js'

describe('Harness terminal font preferences', () => {
  it.skipIf(!existsSync(resolve(fixture, upstreamFile)) && !requireFixture)(
    'matches all terminal preset literals in the pinned source, including the order of fallbacks', () => {
      const blob = execFileSync('git', ['-C', fixture, 'show', `${pin}:${upstreamFile}`])
      expect(createHash('sha256').update(blob).digest('hex')).toBe('1efc470cf0e328fe92e4c7e6d38e57e381cff8f259efe0fa0e2d02d52e21f7fc')
      const lines = blob.toString('utf8').split('\n')
      const presets = lines.slice(25, 31).join('\n')
      const upstream = Object.fromEntries(Array.from(presets.matchAll(/'?(\w[\w-]*)'?:\s*(?:''|"([^"]+)")/g),
        ([, key, list]) => [key, list ?? '']))
      expect(NATIVE_TERMINAL_FONTS).toEqual({ ...upstream, custom: '' })
    },
  )

  it('round trips each explicit choice through the native appearance backup and only writes the terminal role', () => {
    const runtime = { getTheme: vi.fn(), setTheme: vi.fn(), setFontFamily: vi.fn(), setFontSize: vi.fn() }
    for (const [key, stack] of Object.entries(NATIVE_TERMINAL_FONTS)) {
      const imported = validateImportedConfigJson(JSON.stringify({ settings: {
        terminalFont: ` ${key} `, terminalFontCustom: '"Maple Mono", maple mono, 霞鹜文楷',
      } }))
      if (!imported.ok) throw new Error(`Terminal preset ${key} failed to import (${imported.error})`)
      expect(imported.nativeAppearance).toEqual({ fontFamilies: { terminal: key === 'custom' ? 'Maple Mono, 霞鹜文楷' : stack } })
      const backup = sanitizeNativeAppearance(imported.nativeAppearance)!
      const restored = backup.fontFamilies!.terminal!
      expect(nativeFontPreset(restored, NATIVE_TERMINAL_FONTS)).toBe(key)
      applyNativeAppearance(runtime, backup)
      expect(runtime.setFontFamily).toHaveBeenCalledExactlyOnceWith('terminal', restored)
      runtime.setFontFamily.mockClear()
    }
    expect(runtime.setTheme).not.toHaveBeenCalled()
    expect(runtime.setFontSize).not.toHaveBeenCalled()
  })

  it('preserves an independent interface choice when an invalid terminal import is ignored', () => {
    const imported = validateImportedConfigJson(JSON.stringify({
      uiFont: 'custom', uiFontCustom: 'Inter', terminalFont: 'custom', terminalFontCustom: 'Maple Mono, url(evil)',
    }))
    expect(imported).toEqual({ ok: true, settings: {}, nativeAppearance: { fontFamilies: { text: 'Inter' } } })
  })

  it('preserves old code-derived presets and host quoting without rewriting a similar custom stack', () => {
    const tail = '"Consolas", "Liberation Mono", "Menlo", ui-monospace, monospace'
    expect(nativeFontPreset(`"SF Mono", "SFMono-Regular", "Menlo", "Monaco", ${tail}`, NATIVE_TERMINAL_FONTS)).toBe('sfmono')
    expect(terminalFontPreset(`JetBrains Mono,Cascadia Code,Fira Code,${tail}`)).toBe('jetbrains')
    expect(terminalFontPreset(`Cascadia Code,Cascadia Mono,Fira Code,${tail}`)).toBe('cascadia')
    expect(terminalFontPreset('"SF Mono", "SFMono-Regular", "Menlo", "Monaco", "Consolas", ui-monospace, monospace')).toBe('sfmono')
    expect(terminalFontPreset('SF Mono, Monaco, Menlo, Consolas, monospace')).toBe('custom')
    expect(terminalFontPreset('Cascadia Code')).toBe('custom')
  })

  it('keeps the custom list editable and distinguishes an explicit reset from an invalid import', () => {
    expect(resolveTerminalFontFamily('custom', '"Maple  Mono", maple mono, 霞鹜文楷')).toBe('Maple Mono, 霞鹜文楷')
    expect(resolveTerminalFontFamily('custom', 'A,B,C,D,E,F,G,H')).toBe('A, B, C, D, E, F, G, H')
    expect(resolveTerminalFontFamily('default')).toBe('')
    expect(resolveTerminalFontFamily('custom', '')).toBe('')
    for (const mode of [null, false, 'unknown', '', '__proto__', 'constructor', 'toString']) {
      expect(resolveTerminalFontFamily(mode)).toBeUndefined()
    }
    for (const value of [undefined, 2, [], 'Arial, inherit', 'A,B,C,D,E,F,G,H,I', 'A'.repeat(65),
      'A' + ' '.repeat(160), 'bad"quote', 'A\nB', 'Mono, url(evil)', 'Mono; color:red']) {
      expect(resolveTerminalFontFamily('custom', value)).toBeUndefined()
    }
  })
})

describe('Native sidebar terminal glyph stacking', () => {
  const selector = 'style[data-prism-terminal-font]'
  afterEach(() => {
    document.documentElement.removeAttribute('data-ag-cs-style')
    document.body.replaceChildren()
    document.head.querySelectorAll(selector).forEach(style => style.remove())
  })

  it('covers late rows and both negative spacing formats without changing the terminal, focus or grid', () => {
    const style = new TerminalFontGlyphStyle(document)
    style.configure(true, 'Maple Mono')
    document.body.innerHTML = `<section data-sidebar-terminal><div style="width: 780px"><div class="xterm">
      <textarea class="xterm-helper-textarea"></textarea>
      <div class="xterm-rows"><span style="letter-spacing:-0.5px">x</span><span style="letter-spacing: -1px">y</span>
      <span style="letter-spacing: 1px">z</span></div><span style="letter-spacing:-1px">other</span>
      </div></div></section><div class="xterm-rows"><span style="letter-spacing:-1px">outside</span></div>`
    const original = document.body.innerHTML
    const textarea = document.querySelector('textarea')!
    textarea.focus()
    const glyphs = [...document.querySelectorAll('span')]
    const stacked = () => glyphs.filter(node => getComputedStyle(node).zIndex === '1').map(node => node.textContent)
    expect(stacked()).toEqual([])
    document.documentElement.setAttribute('data-ag-cs-style', '1')
    expect(stacked()).toEqual(['x', 'y'])
    expect(getComputedStyle(glyphs[0]!).position).toBe('relative')
    style.configure(true, 'Another Mono')
    expect(document.head.querySelector(selector)?.textContent).not.toMatch(/font|width|height|Another Mono/)
    style.configure(true, '')
    expect(stacked()).toEqual([])
    expect(document.activeElement).toBe(textarea)
    expect(document.body.innerHTML).toBe(original)
  })

  it('reuses a single owned rule and releases only that rule on disable, reset and teardown', () => {
    const owner = new TerminalFontGlyphStyle(document)
    for (const family of [undefined, '', '  ']) owner.configure(true, family)
    expect(document.head.querySelector(selector)).toBeNull()
    owner.configure(true, 'A')
    const first = document.head.querySelector(selector)!
    const originalText = first.firstChild
    owner.configure(true, 'B')
    expect(document.head.querySelector(selector)?.firstChild).toBe(originalText)
    first.remove()
    owner.configure(true, 'B')
    expect(first.isConnected).toBe(true)
    owner.configure(false, 'B')
    expect(first.isConnected).toBe(false)
    const other = new TerminalFontGlyphStyle(document)
    other.configure(true, 'C')
    const retained = document.head.querySelector(selector)!
    owner.configure(true, 'D')
    owner.destroy()
    owner.destroy()
    owner.configure(true, 'E')
    expect([...document.head.querySelectorAll(selector)]).toEqual([retained])
    other.destroy()
    expect(document.head.querySelector(selector)).toBeNull()
  })

  it('tracks active state and falls back to documentElement when no head exists', () => {
    const doc = document.implementation.createHTMLDocument('headless terminal')
    doc.head.remove()
    const owner = new TerminalFontGlyphStyle(doc)
    expect(owner.active).toBe(false)
    expect(owner.configure(true, 'Maple Mono')).toBe(true)
    expect(owner.active).toBe(true)
    expect(doc.querySelector(selector)?.parentNode).toBe(doc.documentElement)
    expect(owner.configure(false, 'Maple Mono')).toBe(false)
    expect(owner.active).toBe(false)
    expect(doc.querySelector(selector)).toBeNull()
    expect(owner.configure(true, 'Maple Mono')).toBe(true)
    owner.destroy()
    expect(owner.active).toBe(false)
    expect(owner.configure(true, 'Maple Mono')).toBe(false)
    expect(doc.querySelector(selector)).toBeNull()
  })
})
