// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism (upstream behavior).
// Added 2026-12-12: native icon regression and pinned beta.10 runtime comparison.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  ANIMATED_ICON_NAMES, ICON_ALIASES, ICON_SPECS, createAnimatedIconSvg,
  resolveAnimatedIconName, type IconMotionSpec,
} from '../src/theme/client/runtime/animated-icons.ts'
import { AnimatedIcon } from '../src/theme/client/ui/AnimatedIcon.tsx'
import { triggerIcon } from '../src/theme/client/runtime/motion-engine.ts'
import {
  ModelGlyphController, createModelGlyphSvgElement, parseModelBrandAndTier,
  type ModelTier,
} from '../src/theme/client/runtime/model-glyphs.ts'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SOURCES = [
  { file: 'animated-icons.js', bytes: 27981, lines: 471, sha256: '31397e1d78318163c4dc53735d2d1bdc28c90eb956a1b54dea67e10a44501973' },
  { file: 'model-glyph-crystal.js', bytes: 10919, lines: 198, sha256: '5e4bf5c075be7e5897550b6ee93e04cb78f7a0e23c8e40c03d1ac2991da4fc71' },
] as const
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const sourcePresent = SOURCES.every(source => existsSync(resolve(fixture, source.file)))
const requireSource = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'

afterEach(() => { cleanup(); document.body.replaceChildren() })

// Canonicalize parsed SVG, retaining geometry, styles, attributes and tree order.
// Attribute order and XML serialization are not rendering differences.
function tree(element: Element): unknown {
  return {
    tag: element.localName,
    attrs: Object.fromEntries([...element.attributes].map(attr => [attr.name,
      attr.name === 'style' ? (element as SVGElement).style.cssText : attr.value,
    ]).sort(([a], [b]) => a!.localeCompare(b!))),
    children: [...element.children].map(tree),
  }
}

function parseSvg(source: string): SVGSVGElement {
  // Upstream emits HTML boolean attributes without values, so use its HTML context.
  const svg = new DOMParser().parseFromString(source, 'text/html').querySelector('svg')
  expect(svg).not.toBeNull()
  return svg!
}

describe('native animated icon rendering', () => {
  it('renders all 22 line icons through both existing consumers with alias and active-state behavior', () => {
    expect(ANIMATED_ICON_NAMES).toHaveLength(22)
    for (const [alias, name] of Object.entries(ICON_ALIASES)) expect(resolveAnimatedIconName(alias)).toBe(name)
    for (const name of ANIMATED_ICON_NAMES) {
      const svg = createAnimatedIconSvg(document, name, { size: 18, active: true })!
      expect(svg.getAttribute('data-anim-icon')).toBe(name)
      expect(svg.getAttribute('width')).toBe('18')
      expect(svg.querySelector('[class^="ai-part-"]')).not.toBeNull()
    }
    const { container } = render(<>{ANIMATED_ICON_NAMES.map(name => <AnimatedIcon key={name} name={name} active />)}</>)
    expect(container.querySelectorAll('svg.ag-anim-icon')).toHaveLength(22)
    expect(container.querySelector('[data-anim-icon="copy-check"]')!.getAttribute('data-icon-state')).toBe('check')
  })

  it('renders the right panel frame and mirrored rail in the existing DOM and React paths', () => {
    const left = createAnimatedIconSvg(document, 'panel-left')!
    const right = createAnimatedIconSvg(document, 'panel-right')
    expect(right).not.toBeNull()
    expect(tree(right!.querySelector('.ai-part-frame')!)).toEqual(tree(left.querySelector('.ai-part-frame')!))
    expect(right!.querySelector('.ai-part-rail')!.getAttribute('d')).toBe('M14.8 4v16')
    const { container, rerender } = render(<AnimatedIcon name="panel-right" />)
    expect(tree(container.querySelector('svg')!)).toEqual(tree(right!))
    rerender(<AnimatedIcon name="panel-right" motionLevel="off" />)
    expect(container.querySelector('svg')!.hasAttribute('data-anim-icon')).toBe(false)
    expect(container.querySelector('.ai-part-rail')!.getAttribute('d')).toBe('M14.8 4v16')
  })

  it('rejects inherited object-property names through the existing DOM and React consumers', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'toLocaleString', '', 'unknown']) {
      expect(resolveAnimatedIconName(name), name).toBeNull()
      expect(createAnimatedIconSvg(document, name), name).toBeNull()
      const rendered = render(<AnimatedIcon name={name} />)
      expect(rendered.container.childNodes, name).toHaveLength(0)
      rendered.unmount()
    }
    expect(resolveAnimatedIconName('  sidebar  ')).toBe('panel-left')
  })

  it('drives the mirrored rail through the existing motion engine and respects motion off', async () => {
    const svg = createAnimatedIconSvg(document, 'panel-right')!
    const rail = svg.querySelector<SVGElement>('.ai-part-rail')!
    const frames: unknown[] = []
    rail.animate = keyframes => {
      frames.push(keyframes)
      return { cancel() {}, finished: Promise.resolve() } as unknown as Animation
    }
    for (const state of ['hover', 'collapse', 'expand']) {
      const handle = triggerIcon(svg, state, { motionTier: 'standard', reducedMotion: false })
      expect(handle.iconName).toBe('panel-right')
      expect(handle.handles).toHaveLength(1)
      await handle.finished
      handle.cancel()
    }
    expect(frames).toEqual([
      [{ transform: 'translateX(0px)' }, { transform: 'translateX(-1.9px)' }, { transform: 'translateX(0px)' }],
      [{ transform: 'translateX(0px)' }, { transform: 'translateX(2.2px)' }, { transform: 'translateX(0px)' }],
      [{ transform: 'translateX(2px)' }, { transform: 'translateX(-2.2px)' }, { transform: 'translateX(0px)' }],
    ])
    expect(rail.style.transformOrigin).toBe('14.8px 12px')
    await triggerIcon(svg, 'hover', { motionTier: 'off' }).finished
    expect(frames).toHaveLength(3)
  })

  it('omits absent/false attributes while preserving zero, true and literal attribute text', () => {
    const svg = createAnimatedIconSvg(document, 'copy', { attrs: {
      'data-absent': null, 'data-undefined': undefined, 'data-false': false,
      'data-zero': 0, 'data-true': true, 'data-text': '<tag "quoted"> & text',
    } })!
    for (const attr of ['data-absent', 'data-undefined', 'data-false']) expect(svg.hasAttribute(attr)).toBe(false)
    expect(svg.getAttribute('data-zero')).toBe('0')
    expect(svg.getAttribute('data-true')).toBe('')
    expect(svg.getAttribute('data-text')).toBe('<tag "quoted"> & text')
    expect(svg.querySelector('tag')).toBeNull()
  })

  it('keeps native catalog marks, effort text nodes, focus and handlers through sync/disable/destroy', () => {
    const seat = document.createElement('div')
    seat.setAttribute('data-slot', 'conversation.input.model')
    const button = document.createElement('button')
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    mark.setAttribute('data-model-brand-icon', '')
    const model = document.createElement('span')
    model.setAttribute('data-model-label', '')
    model.textContent = 'GPT High'
    const caption = document.createElement('span')
    caption.setAttribute('data-model-effort', '')
    caption.textContent = 'Low'
    button.append(mark, model, caption)
    seat.append(button); document.body.append(seat)
    const nodes = [...button.childNodes]
    const text = caption.firstChild
    let clicks = 0
    button.addEventListener('click', () => { clicks++ })
    button.focus()
    const controller = new ModelGlyphController(document)
    try {
      controller.attach(); controller.syncAll()
      expect(button.querySelector('.ag-cs-model-glyph')).toBeNull()
      expect(caption.getAttribute('data-prism-effort-tier')).toBe('low')
      controller.configure({ enabled: false, composerRestyle: true, accentTone: 'follow', reduceMotion: true })
      expect(caption.hasAttribute('data-prism-effort-tier')).toBe(false)
      expect([...button.childNodes]).toEqual(nodes)
      expect(caption.firstChild).toBe(text)
      expect(document.activeElement).toBe(button)
      button.click(); expect(clicks).toBe(1)
    } finally { controller.destroy() }
    expect([...button.childNodes]).toEqual(nodes)
    expect(caption.firstChild).toBe(text)
  })

  it('classifies fallback trigger text without periodic keycap or model icon text', () => {
    const root = document.createElement('div'); root.setAttribute('data-model-selector-root', '')
    const button = document.createElement('button'); button.setAttribute('data-testid', 'model-selector-trigger')
    const badge = document.createElement('span'); badge.className = 'ag-pp-mini-keycap'; badge.textContent = 'o3 high'
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('data-testid', 'model-selector-icon')
    const title = document.createElementNS(icon.namespaceURI, 'title'); title.textContent = 'GPT high'; icon.append(title)
    const label = document.createElement('span'); label.textContent = 'Gemini (低思考)'
    button.append(badge, icon, label); root.append(button); document.body.append(root)
    const originalNodes = [...button.childNodes]
    const controller = new ModelGlyphController(document)
    try {
      controller.attach()
      const glyph = button.querySelector('.ag-cs-model-glyph')!
      expect(glyph.getAttribute('data-brand')).toBe('gemini')
      expect(glyph.getAttribute('data-tier')).toBe('low')
      // Explicit native metadata still wins over the fallback visible label.
      button.setAttribute('data-model-id', 'deepseek-chat'); button.setAttribute('data-effort-id', 'xhigh')
      controller.syncAll()
      expect(glyph.getAttribute('data-brand')).toBe('deepseek')
      expect(glyph.getAttribute('data-tier')).toBe('xhigh')
    } finally { controller.destroy() }
    expect([...button.childNodes]).toEqual(originalNodes)
  })

  it('observes fallback model-label/locked aria metadata when decorative descendants contain all text', async () => {
    const root = document.createElement('div'); root.setAttribute('data-model-selector-root', '')
    const button = document.createElement('button'); button.setAttribute('data-testid', 'model-selector-trigger')
    const badge = document.createElement('span'); badge.className = 'ag-pp-mini-keycap'; badge.textContent = 'o3 high'
    button.append(badge)
    button.setAttribute('data-model-label', 'GLM4 (低思考)')
    button.setAttribute('aria-label', 'Gemini (中等), model cannot be changed while running GPT high')
    root.append(button); document.body.append(root)
    const controller = new ModelGlyphController(document)
    try {
      controller.attach()
      const glyph = button.querySelector('.ag-cs-model-glyph')!
      expect(glyph.getAttribute('data-brand')).toBe('zcode')
      expect(glyph.getAttribute('data-tier')).toBe('low')
      button.removeAttribute('data-model-label')
      await new Promise(resolve => setTimeout(resolve, 30))
      expect(glyph.getAttribute('data-brand')).toBe('gemini')
      expect(glyph.getAttribute('data-tier')).toBe('medium')
      expect(button.getAttribute('aria-label')).toBe('Gemini (中等), model cannot be changed while running GPT high')
      button.setAttribute('aria-label', 'GLM4 (低思考), model cannot be changed while running GPT high')
      await new Promise(resolve => setTimeout(resolve, 30))
      expect(glyph.getAttribute('data-brand')).toBe('zcode')
      expect(glyph.getAttribute('data-tier')).toBe('low')
      expect(badge.textContent).toBe('o3 high')
    } finally { controller.destroy() }
  })

  it('retires effort decoration when a connected native caption empties or leaves its model seat', () => {
    const seat = document.createElement('div'); seat.setAttribute('data-slot', 'conversation.input.model')
    const button = document.createElement('button')
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); mark.setAttribute('data-model-brand-icon', '')
    const caption = document.createElement('span'); caption.setAttribute('data-model-effort', ''); caption.textContent = 'High'
    button.append(mark, caption); seat.append(button); document.body.append(seat)
    const controller = new ModelGlyphController(document)
    try {
      controller.attach()
      expect(caption.getAttribute('data-prism-effort-tier')).toBe('high')
      const text = caption.firstChild!; text.nodeValue = ''; controller.syncAll()
      expect(caption.hasAttribute('data-prism-effort-tier')).toBe(false)
      expect(caption.firstChild).toBe(text)
      text.nodeValue = 'Low'; controller.syncAll()
      expect(caption.getAttribute('data-prism-effort-tier')).toBe('low')
      document.body.append(caption); controller.syncAll()
      expect(caption.isConnected).toBe(true)
      expect(caption.hasAttribute('data-prism-effort-tier')).toBe(false)
      expect(caption.firstChild).toBe(text)
    } finally { controller.destroy() }
  })
})

interface UpstreamIcons {
  ICON_NAMES: string[]
  ICON_ALIASES: Record<string, string>
  ICON_SPECS: Record<string, IconMotionSpec>
  renderIcon: (name: string, opts?: Record<string, unknown>) => string
  renderGoogleSparkOrbitSvg: (opts?: Record<string, unknown>) => string
  createHostIconController: (deps: Record<string, unknown>) => { detectHostIconTarget: (button: Element) => string }
}
interface UpstreamModel {
  readButtonLabelWithoutGlyph: (element: Element) => string
  parseModelLabelInfo: (label: string) => { brand: string; tier: string; isOrchestrator: boolean }
  createModelGlyphCrystalController: (opts: Record<string, unknown>) => {
    syncModelGlyphOnButton: (button: Element) => unknown
    syncPanelRowGlyphs: (panel: Element) => void
  }
}

describe.skipIf(!sourcePresent && !requireSource)('pinned beta.10 animated icon and model glyph comparison', () => {
  let upstream: UpstreamIcons
  let model: UpstreamModel
  beforeAll(() => {
    if (!sourcePresent) throw new Error('Both pinned beta.10 icon/model source fixtures are required')
    const apis = SOURCES.map(source => {
      const raw = readFileSync(resolve(fixture, source.file))
      expect(raw.byteLength).toBe(source.bytes)
      expect(createHash('sha256').update(raw).digest('hex')).toBe(source.sha256)
      const module = { exports: {} }
      runInNewContext(raw.toString('utf8'), { module, document }, { timeout: 1000 })
      return module.exports
    })
    upstream = apis[0] as UpstreamIcons
    model = apis[1] as UpstreamModel
  })

  it('matches all 22 template names, aliases and hover/state motion specifications', () => {
    expect(ANIMATED_ICON_NAMES).toEqual(upstream.ICON_NAMES)
    expect(ICON_ALIASES).toEqual(upstream.ICON_ALIASES)
    for (const name of upstream.ICON_NAMES) expect(ICON_SPECS[name as keyof typeof ICON_SPECS], name).toEqual(upstream.ICON_SPECS[name])
    // Spark motion is a separate upstream registry entry, not a 23rd line-icon template.
    expect(upstream.ICON_SPECS['google-spark-orbit']).toBeDefined()
    expect(Object.hasOwn(ICON_SPECS, 'google-spark-orbit')).toBe(false)
  })

  it('matches every parsed SVG template in active and inactive states with the native surface fill difference', () => {
    for (const name of upstream.ICON_NAMES) for (const active of [false, true]) {
      const actual = createAnimatedIconSvg(document, name, { active, size: 18, strokeWidth: 2, className: 'comparison' })!
      const expected = parseSvg(upstream.renderIcon(name, { active, size: 18, strokeWidth: 2, className: 'comparison' }))
      if (name === 'sliders-tune') for (const knob of expected.querySelectorAll('circle')) {
        expect(knob.getAttribute('fill')).toBe('var(--card,var(--bg-elevated,#141518))')
        knob.setAttribute('fill', 'var(--dsw-alias-bg-layer-1, var(--card, #141518))')
      }
      expect(tree(actual), `${name}:${active}`).toEqual(tree(expected))
    }
  })

  it('matches upstream extra-attribute omission and literal text via DOM construction', () => {
    const attrs = { 'data-null': null, 'data-undefined': undefined, 'data-false': false, 'data-true': true, 'data-zero': 0, 'data-literal': '<x> & "quoted"' }
    expect(tree(createAnimatedIconSvg(document, 'search', { attrs })!)).toEqual(tree(parseSvg(upstream.renderIcon('search', { attrs }))))
  })

  it('verifies the existing native spark artwork at every tier and mono setting without adding a duplicate renderer', () => {
    for (const tier of ['auto', 'low', 'medium', 'high', 'xhigh', 'fixed'] as ModelTier[]) for (const monochrome of [false, true]) {
      const actual = createModelGlyphSvgElement(document, 'antigravity', tier, { isMono: monochrome })
      const expected = parseSvg(upstream.renderGoogleSparkOrbitSvg({ tier, monochrome, size: 16, className: 'ag-cs-model-glyph-svg', animIcon: false }))
      // The native renderer explicitly writes the default opaque fill; upstream inherits it.
      if (tier !== 'fixed' && !monochrome) expected.querySelector('.ai-part-spark-core > path')!.setAttribute('fill-opacity', '1')
      expect(tree(actual), `${tier}:${monochrome}`).toEqual(tree(expected))
    }
  })

  it('compares model classification and records native explicit-effort/default/brand differences', () => {
    for (const label of ['GPT (超高)', 'GLM4 (中思考)', 'DeepSeek (低思考)', 'Gemini (深度思考)', 'Orchestrator', 'gpt-oss fixed']) {
      const { brand, tier, isOrchestrator } = model.parseModelLabelInfo(label)
      expect(parseModelBrandAndTier(label), label).toEqual({ brand, tier, isOrchestrator })
    }
    for (const [label, nativeBrand, upstreamBrand, nativeTier, upstreamTier] of [
      ['Unlisted', 'deepseek', 'gemini', 'medium', 'medium'],
      ['Claude', 'deepseek', 'claude', 'medium', 'medium'],
      ['GPT max', 'openai', 'openai', 'xhigh', 'high'],
      ['GPT auto', 'openai', 'openai', 'auto', 'medium'],
      ['Antigravity Gemini', 'antigravity', 'gemini', 'medium', 'medium'],
    ]) {
      expect(parseModelBrandAndTier(label!).brand).toBe(nativeBrand)
      expect(model.parseModelLabelInfo(label!).brand).toBe(upstreamBrand)
      expect(parseModelBrandAndTier(label!).tier).toBe(nativeTier)
      expect(model.parseModelLabelInfo(label!).tier).toBe(upstreamTier)
    }
    expect(parseModelBrandAndTier('GPT high', 'low').tier).toBe('low')
    expect(model.parseModelLabelInfo('GPT high').tier).toBe('high')
  })

  it('matches the upstream decoration-free label reader through the live native fallback controller', () => {
    const root = document.createElement('div'); root.setAttribute('data-model-selector-root', '')
    const button = document.createElement('button'); button.setAttribute('data-testid', 'model-selector-trigger')
    const badge = document.createElement('span'); badge.className = 'ag-pp-mini-keycap'; badge.textContent = 'o3 high'
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('data-testid', 'model-selector-icon')
    const title = document.createElementNS(icon.namespaceURI, 'title'); title.textContent = 'GPT high'; icon.append(title)
    const label = document.createElement('span'); label.textContent = 'Gemini (低思考)'
    button.append(badge, icon, label); root.append(button); document.body.append(root)
    const controller = new ModelGlyphController(document)
    try {
      controller.attach()
      const raw = model.readButtonLabelWithoutGlyph(button)
      expect(raw).toBe('Gemini (低思考)')
      const expected = model.parseModelLabelInfo(raw)
      expect(button.querySelector('.ag-cs-model-glyph')!.getAttribute('data-brand')).toBe(expected.brand)
      expect(button.querySelector('.ag-cs-model-glyph')!.getAttribute('data-tier')).toBe(expected.tier)
    } finally { controller.destroy() }
  })

  it('confirms upstream excludes model/stop controls and retires legacy trigger/row glyphs', () => {
    const host = upstream.createHostIconController({ doc: document })
    for (const id of ['model-selector-trigger', 'input-cancel-button', 'stop-button']) {
      const button = document.createElement('button')
      button.setAttribute('data-testid', id)
      expect(host.detectHostIconTarget(button), id).toBe('')
    }
    const right = document.createElement('button')
    right.setAttribute('data-testid', 'toggle-aux-sidebar')
    expect(host.detectHostIconTarget(right)).toBe('panel-right')
    const ctl = model.createModelGlyphCrystalController({})
    const button = document.createElement('button')
    button.append('GPT (高)')
    const glyph = document.createElement('span'); glyph.className = 'ag-cs-model-glyph'; button.append(glyph)
    const badge = document.createElement('span'); badge.className = 'ag-cs-effort-badge'; badge.setAttribute('data-ag-cs-effort', 'high'); button.append(badge)
    expect(ctl.syncModelGlyphOnButton(button)).toMatchObject({ brand: 'openai', tier: 'high' })
    expect(glyph.parentNode).toBeNull()
    expect(badge.hasAttribute('data-ag-cs-effort')).toBe(false)
    expect(badge.classList.contains('ag-cs-effort-badge')).toBe(false)
    const panel = document.createElement('div')
    const rowGlyph = document.createElement('span'); rowGlyph.className = 'ag-cs-panel-row-glyph'; panel.append(rowGlyph)
    ctl.syncPanelRowGlyphs(panel)
    expect(panel.childNodes).toHaveLength(0)
  })

  it('verifies exact raw hashes and the continuous review partition of all 669 pinned source lines', () => {
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/animated-icons-runtime-review.json'), 'utf8'))
    expect(review.upstreamCommit).toBe(PIN)
    expect(review.completeParity).toBe(false)
    expect(review.sourceFiles).toHaveLength(SOURCES.length)
    for (const source of SOURCES) {
      const record = review.sourceFiles.find((entry: { file: string }) => entry.file === source.file)
      expect(record).toMatchObject(source)
      const raw = readFileSync(resolve(fixture, source.file))
      expect(createHash('sha256').update(raw).digest('hex')).toBe(record.sha256)
      const lines = raw.toString('utf8').split('\n')
      if (lines.at(-1) === '') lines.pop()
      expect(lines).toHaveLength(source.lines)
      let next = 1
      for (const segment of record.segments) {
        expect(segment.startLine).toBe(next)
        expect(segment.endLine).toBeGreaterThanOrEqual(next)
        expect(segment.endLine).toBeLessThanOrEqual(source.lines)
        expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
        expect(['adapted', 'adapted-with-differences', 'native-owned', 'no-active-consumer', 'partial']).toContain(segment.status)
        expect(segment.behavior.length).toBeGreaterThan(15)
        expect(segment.mapping.length).toBeGreaterThan(50)
        for (const file of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(file)), file).toBe(true)
        next = segment.endLine + 1
      }
      expect(next).toBe(source.lines + 1)
    }
  })
})
