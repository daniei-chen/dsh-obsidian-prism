import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { transform } from 'lightningcss'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(import.meta.dirname, '../src/theme/client/styles/prism-workbench.css'), 'utf8')
const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')

interface CssRule {
  selector: string
  body: string
}

function parseRules(source: string): CssRule[] {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  const stack: Array<{ kind: 'at' } | { kind: 'rule'; rule: CssRule }> = []
  let buffer = ''
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index]!
    if (char === '{') {
      const prelude = buffer.trim().replace(/\s+/g, ' ')
      buffer = ''
      if (prelude.startsWith('@')) {
        stack.push({ kind: 'at' })
      } else {
        const rule: CssRule = { selector: prelude, body: '' }
        rules.push(rule)
        stack.push({ kind: 'rule', rule })
      }
      continue
    }
    if (char === '}') {
      buffer = ''
      stack.pop()
      continue
    }
    const current = stack.at(-1)
    if (current?.kind === 'rule') current.rule.body += char
    else buffer += char
  }
  return rules
}

function declarations(rule: CssRule) {
  return rule.body
    .split(';')
    .map(part => part.trim())
    .filter(Boolean)
    .map((part) => {
      const colon = part.indexOf(':')
      return {
        property: part.slice(0, colon).trim().toLowerCase(),
        value: part.slice(colon + 1).trim(),
      }
    })
}

const rules = parseRules(css)
const responseRules = rules.filter(rule => rule.selector.includes('[data-chat-group-part="response"]'))
const tableRules = rules.filter(rule => rule.selector.includes('table'))
const blockquoteRule = responseRules.find(rule => rule.selector.includes('blockquote:not(.markdown-alert)'))!

describe('Prism workbench stylesheet', () => {
  it('is valid modern CSS and keeps table scrolling, focus, padding, width and keyboard behavior native', () => {
    expect(() => transform({ filename: 'prism-workbench.css', code: Buffer.from(css) })).not.toThrow()
    expect(cssWithoutComments).not.toContain('.md-table-wide')
    expect(cssWithoutComments).not.toContain('overflow-x')
    expect(cssWithoutComments).not.toMatch(/\[tabindex|keydown/)
    expect(tableRules.length).toBeGreaterThanOrEqual(4)

    const allowedTableProperties = new Set([
      'font-variant-numeric',
      'border-radius',
      'box-shadow',
      'border-bottom-color',
      'background-color',
    ])
    for (const rule of tableRules) {
      expect(rule.selector).toContain('[data-assistant-markdown]')
      expect(rule.selector).toContain('[data-chat-group-part="response"]')
      expect(rule.selector).not.toMatch(/:focus|:focus-visible|:focus-within/)
      for (const declaration of declarations(rule)) {
        expect(allowedTableProperties.has(declaration.property), `${rule.selector}: ${declaration.property}`).toBe(true)
      }
    }
  })

  it('repairs tabular nums, table framing, numeric rules and hover wash at both response scopes', () => {
    const numeric = tableRules.find(rule => declarations(rule).some(declaration => declaration.property === 'font-variant-numeric'))
    expect(numeric?.selector).toContain('table td')
    expect(numeric?.selector).toContain('table th')
    expect(declarations(numeric!).find(declaration => declaration.property === 'font-variant-numeric')?.value).toBe('tabular-nums')

    const framing = tableRules.find(rule => declarations(rule).some(declaration => declaration.property === 'border-radius'))
    expect(framing?.selector.endsWith(' table')).toBe(true)
    expect(declarations(framing!).find(declaration => declaration.property === 'border-radius')?.value).toBe('var(--ag-cs-r-sm, 4px)')
    expect(declarations(framing!).find(declaration => declaration.property === 'box-shadow')?.value)
      .toContain('inset 0 0 0 1px var(--dsw-alias-border-l2')

    const dividers = tableRules.find(rule => declarations(rule).some(declaration => declaration.property === 'border-bottom-color'))
    expect(dividers?.selector).toContain('table th')
    expect(dividers?.selector).toContain('table td')
    expect(declarations(dividers!).find(declaration => declaration.property === 'box-shadow')?.value)
      .toContain('inset -1px 0 0 var(--dsw-alias-border-l1')

    const hover = tableRules.find(rule => rule.selector.includes(':hover'))
    expect(hover?.selector).toContain('table tbody tr:hover > td')
    const wash = declarations(hover!).find(declaration => declaration.property === 'background-color')?.value
    expect(wash).toContain('color-mix')
    expect(wash).toContain('var(--dsw-alias-label-primary')
    expect(wash).toContain('5%')
  })

  it('applies muted italic blockquote typography without overriding layout metrics', () => {
    expect(blockquoteRule).toBeDefined()
    const blockquoteProperties = new Set(declarations(blockquoteRule).map(declaration => declaration.property))
    expect(blockquoteProperties).toEqual(new Set(['border-left-color', 'background', 'color', 'font-style']))
    expect(declarations(blockquoteRule).find(declaration => declaration.property === 'font-style')?.value).toBe('italic')
    expect(declarations(blockquoteRule).find(declaration => declaration.property === 'color')?.value)
      .toContain('var(--dsw-alias-label-secondary')
    expect(declarations(blockquoteRule).find(declaration => declaration.property === 'border-left-color')?.value)
      .toContain('var(--ag-cs-thought-rule')
  })

  it('clamps collapsed prompts while preserving measurable overflow and the expanded natural height', () => {
    const base = rules.find(rule => rule.selector === 'html[data-ag-cs-style] [data-ag-prism-prompt-state]')!
    const collapsed = rules.find(rule => rule.selector.endsWith('[data-ag-prism-prompt-state="collapsed"]'))!
    const expanded = rules.find(rule => rule.selector.endsWith('[data-ag-prism-prompt-state="expanded"]'))!

    expect(declarations(base).find(declaration => declaration.property === 'overflow')?.value).toBe('hidden')
    expect(declarations(base).some(declaration => declaration.property === 'display' && declaration.value === 'none')).toBe(false)
    expect(declarations(collapsed).find(declaration => declaration.property === 'max-height')?.value).toBe('108px')
    expect(declarations(expanded).find(declaration => declaration.property === 'max-height')?.value)
      .toBe('var(--ag-prism-prompt-height, 9999px)')
  })

  it('gates collapse and toggle motion behind Prism motion, performance and reduced-motion settings', () => {
    const stateTransition = rules.find(rule => rule.selector.includes('[data-ag-prism-prompt-state]')
      && declarations(rule).some(declaration => declaration.property === 'transition'))!
    expect(stateTransition.selector).toContain(':not([data-ag-cs-motion="off"])')
    expect(stateTransition.selector).toContain(':not([data-ag-cs-perf-mode="performance"])')
    expect(declarations(stateTransition).find(declaration => declaration.property === 'transition')?.value)
      .toContain('max-height 220ms')

    const toggleTransition = rules.find(rule => rule.selector.includes('.ag-prism-prompt-toggle')
      && declarations(rule).some(declaration => declaration.property === 'transition' && declaration.value.includes('transform')))!
    expect(toggleTransition.selector).toContain(':not([data-ag-cs-motion="off"])')
    expect(toggleTransition.selector).toContain(':not([data-ag-cs-perf-mode="performance"])')

    const reducedMotion = rules.filter(rule => rule.selector.includes(':not([data-ag-cs-ignore-rm="1"])'))
    expect(reducedMotion.length).toBeGreaterThanOrEqual(2)
    expect(reducedMotion.some(rule => declarations(rule).some(declaration => declaration.property === 'transition'
      && declaration.value === 'none !important'))).toBe(true)
    expect(reducedMotion.some(rule => rule.selector.includes('.ag-prism-prompt-toggle:active')
      && declarations(rule).some(declaration => declaration.property === 'transform' && declaration.value === 'none'))).toBe(true)
  })

  it('styles the theme-owned portal and real button with an offscreen focus-safe state', () => {
    const portal = rules.find(rule => rule.selector === '.ag-prism-prompt-controls')!
    const button = rules.find(rule => rule.selector === '.ag-prism-prompt-toggle')!
    const offscreen = rules.find(rule => rule.selector === '.ag-prism-prompt-toggle[data-ag-prism-prompt-offscreen="1"]')!
    const focus = rules.find(rule => rule.selector === '.ag-prism-prompt-toggle:focus-visible')!

    expect(declarations(portal).find(declaration => declaration.property === 'pointer-events')?.value).toBe('none')
    expect(declarations(button).find(declaration => declaration.property === 'pointer-events')?.value).toBe('auto')
    expect(declarations(button).some(declaration => declaration.property === 'position' && declaration.value === 'fixed')).toBe(true)
    expect(declarations(offscreen).find(declaration => declaration.property === 'visibility')?.value).toBe('hidden')
    expect(declarations(offscreen).find(declaration => declaration.property === 'pointer-events')?.value).toBe('none')
    expect(declarations(focus).find(declaration => declaration.property === 'outline')?.value)
      .toContain('var(--dsw-alias-brand-primary')
  })
})
