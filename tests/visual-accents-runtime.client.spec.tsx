// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Oracle: RMvdesi/obsidian-prism beta.10, visual-accents.js at 6a8919dd.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NativePrismLayout } from '../src/native-layout.ts'
import { createDuotonePermSvg } from '../src/theme/client/runtime/upstream-permission-artwork.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { syncPrismRootAttributes } from '../src/theme/client/theme-tokens.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import review from '../docs/upstream-evidence/visual-accents-runtime-review.json'

const bubbles = readFileSync(resolve('src/theme/client/styles/prism-user-bubbles.css'), 'utf8')
const permissions = readFileSync(resolve('src/theme/client/styles/prism-permission-icons.css'), 'utf8')
const commit = '6a8919dd41ee5db907692d79cbf7094f18787456'
const upstreamFile = 'src/runtime/visual-accents.js'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const hasFixture = existsSync(resolve(fixture, '.git'))
const lanes: ReturnType<typeof createPrismSettingsMutationLane>[] = []
const layouts: NativePrismLayout[] = []
const digest = (source: string | Buffer) => createHash('sha256').update(source).digest('hex')

afterEach(() => {
  cleanup()
  layouts.splice(0).forEach(layout => layout.destroy())
  lanes.splice(0).forEach(lane => lane.dispose())
  document.body.replaceChildren()
  for (const attr of [...document.documentElement.attributes]) document.documentElement.removeAttribute(attr.name)
  vi.restoreAllMocks()
})

// Split selector lists at their top level, retaining commas inside :is/:not.
function selectors(text: string): string[] {
  let depth = 0, start = 0
  const parts: string[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(' || text[i] === '[') depth++
    if (text[i] === ')' || text[i] === ']') depth--
    if (text[i] === ',' && depth === 0) { parts.push(text.slice(start, i).trim()); start = i + 1 }
  }
  return [...parts, text.slice(start).trim()]
}

function rules(css: string, reduced = false): CSSStyleRule[] {
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  const flatten = (list: CSSRuleList): CSSStyleRule[] => [...list].flatMap(rule => {
    if (rule.type === CSSRule.MEDIA_RULE) return reduced ? flatten((rule as CSSMediaRule).cssRules) : []
    return rule.type === CSSRule.STYLE_RULE ? [rule as CSSStyleRule] : []
  })
  const result = flatten(style.sheet!.cssRules)
  style.remove()
  return result
}

function matches(rule: CSSStyleRule, element: Element, pseudo = ''): boolean {
  return selectors(rule.selectorText).some(selector => {
    const suffix = selector.match(/::(before|after)$/)?.[1] ?? ''
    return suffix === pseudo && element.matches(selector.replace(/::(?:before|after)$/, ''))
  })
}

function important(css: string, element: Element, property: string, pseudo = '', reduced = false): string | undefined {
  return rules(css, reduced).filter(rule => matches(rule, element, pseudo)
    && rule.style.getPropertyPriority(property) === 'important').at(-1)?.style.getPropertyValue(property)
}

function setup() {
  const root = document.documentElement
  root.setAttribute('data-ag-prism-native', '1')
  syncPrismRootAttributes(root, { ...DEFAULT_PRISM_SETTINGS, enabled: true, userBubbleStyle: 'prism', permissionIconTone: 'duotone' }, 'dark')
  document.body.innerHTML = '<div data-chat-flow-kind="user" data-chat-turn><div id="user" data-message-bubble></div></div><div data-chat-flow-kind="assistant"><div id="assistant" data-message-bubble></div></div><aside data-sidebar-root></aside><main data-prism-conversation-surface></main><div role="menu" data-anchor-side="top"><button role="menuitem" data-prism-permission-option data-ag-prism-perm-preset="auto" aria-checked="true"><svg class="ag-prism-va-svg" data-kind="auto"></svg></button></div>'
  const layout = new NativePrismLayout(document)
  layouts.push(layout)
  layout.configure(true)
  return { root, user: document.querySelector('#user')!, assistant: document.querySelector('#assistant')!,
    option: document.querySelector('[role="menuitem"]')!, svg: document.querySelector('.ag-prism-va-svg')! }
}

describe('native visual accents runtime and styles', () => {
  it.each(['prism', 'aura'] as const)('scopes %s to user bubbles, preserving assistant messages, pale sidebar and white chat', style => {
    const { root, user, assistant } = setup()
    root.setAttribute('data-ag-prism-bubble-style', style)
    const backgrounds = rules(bubbles).filter(rule => rule.style.getPropertyValue('background-image'))
    expect(backgrounds.some(rule => matches(rule, user))).toBe(true)
    // Also check the native fallback if the layout marker has not yet been stamped.
    user.removeAttribute('data-user-bubble')
    expect(backgrounds.some(rule => matches(rule, user))).toBe(true)
    for (const untouched of [assistant, document.querySelector('aside')!, document.querySelector('main')!]) {
      expect(backgrounds.some(rule => matches(rule, untouched))).toBe(false)
    }
    root.setAttribute('data-ag-prism-bubble-style', 'classic')
    expect(backgrounds.some(rule => matches(rule, user))).toBe(false)
    root.setAttribute('data-ag-prism-bubble-style', style)
    root.removeAttribute('data-ag-cs-style')
    expect(backgrounds.some(rule => matches(rule, user))).toBe(false)
  })

  it.each(['data-ag-cs-motion', 'data-ag-cs-perf-mode'])('removes icon glow and all owned transitions under %s', attribute => {
    const { root, user, option, svg } = setup()
    root.setAttribute(attribute, attribute === 'data-ag-cs-motion' ? 'off' : 'performance')
    root.setAttribute('data-ag-cs-ignore-rm', '1')
    expect(important(permissions, svg, 'filter')).toBe('none')
    expect(important(permissions, svg, 'transition-duration')).toBe('0ms')
    expect(important(permissions, option, 'transition-duration', 'after')).toBe('0ms')
    for (const pseudo of ['before', 'after']) expect(important(bubbles, user, 'transition-duration', pseudo)).toBe('0ms')
  })

  it('honors reduced motion and its explicit override for both icons and bubble/menu overlays', () => {
    const { root, user, option, svg } = setup()
    expect(important(permissions, svg, 'filter', '', true)).toBe('none')
    expect(important(permissions, svg, 'transition', '', true)).toBe('none')
    expect(important(permissions, option, 'transition', 'after', true)).toBe('none')
    for (const pseudo of ['before', 'after']) expect(important(bubbles, user, 'transition', pseudo, true)).toBe('none')
    root.setAttribute('data-ag-cs-ignore-rm', '1')
    expect(important(permissions, svg, 'filter', '', true)).toBeUndefined()
    expect(important(permissions, svg, 'transition', '', true)).toBeUndefined()
    expect(important(permissions, option, 'transition', 'after', true)).toBeUndefined()
    for (const pseudo of ['before', 'after']) expect(important(bubbles, user, 'transition', pseudo, true)).toBeUndefined()
  })

  it.each(['request_review', 'default', 'auto', 'turbo'])('uses native selection and hover markers for %s without inferring permission state', kind => {
    const { root, option, svg } = setup()
    option.setAttribute('data-ag-prism-perm-preset', kind)
    svg.setAttribute('data-kind', kind)
    const gradient = () => rules(permissions).filter(rule => matches(rule, svg)).at(-1)!.style.getPropertyValue('--ag-prism-va-ga')
    const token = kind === 'request_review' ? 'review' : kind
    expect(gradient()).toBe(`var(--ag-prism-va-df-${token}-wa)`)
    option.removeAttribute('aria-checked')
    option.setAttribute('data-highlighted', '')
    expect(gradient()).toBe(`var(--ag-prism-va-df-${token}-ha)`)
    for (const selected of ['aria-checked', 'aria-selected', 'data-selected']) {
      option.setAttribute(selected, 'true')
      expect(gradient()).toBe(`var(--ag-prism-va-df-${token}-wa)`)
      option.removeAttribute(selected)
    }
    option.removeAttribute('data-highlighted')
    expect(gradient()).toBe(`var(--ag-prism-va-df-${token}-da)`)
    root.setAttribute('data-ag-prism-perm-tone', 'off')
    expect(rules(permissions).some(rule => matches(rule, svg) && rule.style.getPropertyValue('--ag-prism-va-ga'))).toBe(false)
  })

  it('dispatches all visual choices and reflects confirmed native settings in the UI and root attributes', () => {
    const lane = createPrismSettingsMutationLane()
    lanes.push(lane)
    const instance = createReadyPrismTestStore()
    instance.actions.syncEnvironment('en', 'dark')
    instance.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 1)
    const props = {
      runSettingsOperation: lane.run, ...lane.revisions,
      useStore: (select: (state: ReturnType<typeof instance.store.getSnapshot>) => unknown) => select(instance.store.getSnapshot()),
      useSessions: () => undefined, useWorkspaces: () => undefined, actions: instance.actions,
      close: vi.fn(), setField: vi.fn(), applyPreset: vi.fn(), exportConfig: () => '{}',
      importConfig: async () => ({ ok: true as const, settings: {} }), resetDefaults: async () => {}, loadLocalFonts: async () => [],
    }
    const view = render(<PrismSettingsSection {...props as ComponentProps<typeof PrismSettingsSection>} />)
    fireEvent.click(screen.getByRole('tab', { name: 'All' }))
    let settings = { ...DEFAULT_PRISM_SETTINGS, enabled: true }
    let revision = 1
    for (const [field, values, attribute] of [
      ['userBubbleStyle', ['classic', 'prism', 'aura'], 'data-ag-prism-bubble-style'],
      ['permissionIconTone', ['off', 'duotone'], 'data-ag-prism-perm-tone'],
    ] as const) for (const value of values) {
      const selector = `[data-prism-setting="${field}"][data-prism-setting-value="${value}"]`
      fireEvent.click(document.querySelector(selector)!)
      expect(props.setField).toHaveBeenLastCalledWith(field, value)
      settings = { ...settings, [field]: value }
      instance.actions.syncSettings(settings, 'memory', ++revision)
      view.rerender(<PrismSettingsSection {...props as ComponentProps<typeof PrismSettingsSection>} />)
      expect(document.querySelector(selector)!.getAttribute('aria-pressed')).toBe('true')
      syncPrismRootAttributes(document.documentElement, settings, 'light')
      expect(document.documentElement.getAttribute(attribute)).toBe(value)
    }
    syncPrismRootAttributes(document.documentElement, { ...settings, enabled: false }, 'light')
    expect(document.documentElement.hasAttribute('data-ag-prism-bubble-style')).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-prism-perm-tone')).toBe(false)
  })
})

describe('pinned beta.10 visual accents source oracle', () => {
  it('records every one of the 499 source lines exactly once with explicit native ownership', () => {
    expect(review.upstreamCommit).toBe(commit)
    expect(review.completeParity).toBe(false)
    expect(review.sourceFiles).toHaveLength(1)
    const source = review.sourceFiles[0]!
    expect(source).toMatchObject({ file: upstreamFile, bytes: 40914, lines: 499,
      sha256: '43602086562eb6e6bd72299c45305418096acd222d24e35ea836307f1b6d67b0' })
    const statuses = ['adapted', 'adapted-with-differences', 'native-owned', 'host-specific', 'no-active-consumer', 'retained', 'partial']
    let nextLine = 1
    for (const segment of source.segments) {
      expect(segment.startLine).toBe(nextLine)
      expect(segment.endLine).toBeGreaterThanOrEqual(nextLine)
      expect(segment.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(statuses).toContain(segment.status)
      expect(segment.mapping.length).toBeGreaterThan(80)
      expect(segment.nativeFiles.length).toBeGreaterThan(0)
      for (const file of segment.nativeFiles) expect(existsSync(resolve(file)), file).toBe(true)
      nextLine = segment.endLine + 1
    }
    expect(nextLine).toBe(500)
    expect(review.ownership.sharedCallChangesRequired).toBe(false)
  })

  it('makes an explicitly required local fixture mandatory', () => {
    if (process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1') expect(hasFixture).toBe(true)
  })

  const oracle = () => {
    const blob = execFileSync('git', ['-C', fixture, 'show', `${commit}:${upstreamFile}`])
    const module = { exports: {} as {
      buildVisualAccentsCss: () => string
      createDuotonePermSvg: typeof createDuotonePermSvg
    } }
    runInNewContext(blob.toString('utf8'), { module })
    return { blob, api: module.exports }
  }

  it.skipIf(!hasFixture)('verifies whole-file and every segment SHA-256 directly from the pinned Git blob', () => {
    const { blob } = oracle()
    const source = review.sourceFiles[0]!
    expect(digest(blob)).toBe(source.sha256)
    expect(blob.length).toBe(source.bytes)
    const sourceLines = blob.toString('utf8').split('\n')
    if (sourceLines.at(-1) === '') sourceLines.pop()
    expect(sourceLines).toHaveLength(source.lines)
    for (const segment of source.segments) {
      const text = sourceLines.slice(segment.startLine - 1, segment.endLine).join('\n')
      expect(digest(text), `${segment.startLine}-${segment.endLine}`).toBe(segment.sha256)
    }
  })

  it.skipIf(!hasFixture)('retains the complete six-theme and six-accent token matrix from the actual pinned source', () => {
    const { api } = oracle()
    const expectedRules = rules(api.buildVisualAccentsCss())
    const nativeRules = rules(bubbles + '\n' + permissions)
    const root = document.documentElement
    root.setAttribute('data-ag-cs-style', '1')
    root.setAttribute('data-ag-prism-native', '1')
    const tokens = (list: CSSStyleRule[]) => {
      const result: Record<string, string> = {}
      for (const rule of list.filter(rule => matches(rule, root))) for (const property of [...rule.style]) {
        if (property.startsWith('--ag-prism-va-') && !property.startsWith('--ag-prism-va-run-')) result[property] = rule.style.getPropertyValue(property)
      }
      return result
    }
    for (const theme of ['dark', 'light']) for (const palette of ['obsidian', 'warm', 'host'])
      for (const preset of ['crystal', 'alabaster']) for (const accent of ['follow', 'mono', 'cobalt', 'iris', 'amber']) {
        for (const [key, value] of Object.entries({ theme, palette, 'light-preset': preset, accent })) root.setAttribute(`data-ag-cs-${key}`, value)
        expect(tokens(nativeRules), [theme, palette, preset, accent].join('/')).toEqual(tokens(expectedRules))
      }
  })

  it.skipIf(!hasFixture)('retains all five SVG drawings, masks, gradients, sizing and decorative accessibility', () => {
    const { api } = oracle()
    const canonical = (node: Element): unknown => ({
      tag: node.tagName,
      attrs: Object.fromEntries([...node.attributes].map(attr => [attr.name, attr.value.replace(/agp-sf-\d+/g, 'agp-sf-ID')]).sort()),
      children: [...node.children].map(canonical),
    })
    for (const kind of ['request_review', 'default', 'auto', 'turbo', 'globe', 'unknown']) for (const size of [0, 15, 16, 19]) {
      expect(canonical(createDuotonePermSvg(document, kind, size)), `${kind}/${size}`).toEqual(canonical(api.createDuotonePermSvg(document, kind, size)))
    }
    const icons = ['request_review', 'default', 'auto', 'turbo', 'globe'].map(kind => createDuotonePermSvg(document, kind))
    expect(new Set(icons.flatMap(svg => [...svg.querySelectorAll('[id]')].map(node => node.id))).size).toBe(7)
  })
})
