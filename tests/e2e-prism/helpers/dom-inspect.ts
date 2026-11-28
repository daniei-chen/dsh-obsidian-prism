import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from './browser.ts'

export interface PrismRootState {
  readonly styleAttr: string | null
  readonly theme: string | null
  readonly palette: string | null
  readonly lightPreset: string | null
  readonly accent: string | null
  readonly sidebar: string | null
  readonly winBlur: string | null
  readonly cjk: string | null
  readonly colorScheme: string
  readonly bodyDarkTheme: boolean
  readonly metaThemeColor: string | null
}

export async function readPrismRootState(page: Page): Promise<PrismRootState> {
  return await page.evaluate(() => {
    const html = document.documentElement
    const meta = document.querySelector('meta[name="theme-color"]')
    return {
      styleAttr: html.getAttribute('data-ag-cs-style'),
      theme: html.getAttribute('data-ag-cs-theme'),
      palette: html.getAttribute('data-ag-cs-palette'),
      lightPreset: html.getAttribute('data-ag-cs-light-preset'),
      accent: html.getAttribute('data-ag-cs-accent'),
      sidebar: html.getAttribute('data-ag-cs-sidebar'),
      winBlur: html.getAttribute('data-ag-cs-win-blur'),
      cjk: html.getAttribute('data-ag-cs-cjk'),
      colorScheme: html.style.colorScheme,
      bodyDarkTheme: document.body.hasAttribute('data-ds-dark-theme'),
      metaThemeColor: meta?.getAttribute('content') ?? null,
    }
  })
}

const DSH_TOKEN_ALIASES: Readonly<Record<string, readonly string[]>> = {
  '--background': ['--background', '--dsw-alias-bg-base'],
  '--sidebar': ['--sidebar', '--dsw-specific-sidebar-fill'],
  '--card': ['--card', '--dsw-alias-bg-layer-1'],
  '--primary': ['--primary', '--dsw-alias-brand-primary'],
  '--foreground': ['--foreground', '--dsw-alias-label-primary'],
  '--primary-foreground': ['--primary-foreground', '--dsw-alias-label-primary-foreground'],
  '--secondary-foreground': ['--secondary-foreground', '--dsw-alias-label-secondary'],
  '--link': ['--link', '--dsw-alias-label-primary-bluish'],
}

export async function readCssVars(
  page: Page,
  vars: readonly string[],
  selector = 'body',
): Promise<Record<string, string>> {
  return await page.evaluate(
    ({ varNames, targetSelector, aliases }) => {
      const target = document.querySelector(targetSelector) ?? document.documentElement
      const computedTarget = getComputedStyle(target)
      const computedRoot = getComputedStyle(document.documentElement)
      const result: Record<string, string> = {}
      for (const name of varNames) {
        const candidates = aliases[name] ?? [name]
        let val = ''
        for (const candidate of candidates) {
          val = computedTarget.getPropertyValue(candidate).trim() || computedRoot.getPropertyValue(candidate).trim()
          if (val !== '') break
        }
        result[name] = val
      }
      return result
    },
    { varNames: [...vars], targetSelector: selector, aliases: DSH_TOKEN_ALIASES },
  )
}

export interface RgbColor {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

export function parseCssColor(input: string): RgbColor | null {
  const trimmed = input.trim().toLowerCase()
  if (trimmed === '' || trimmed === 'transparent') return null

  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(trimmed)
  if (hexMatch?.[1] !== undefined) {
    const hex = hexMatch[1]
    if (hex.length === 3) {
      return {
        r: Number.parseInt(hex[0]! + hex[0]!, 16),
        g: Number.parseInt(hex[1]! + hex[1]!, 16),
        b: Number.parseInt(hex[2]! + hex[2]!, 16),
        a: 1,
      }
    }
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
      a: hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1,
    }
  }

  const rgbMatch = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(trimmed)
  if (rgbMatch?.[1] !== undefined && rgbMatch[2] !== undefined && rgbMatch[3] !== undefined) {
    let alpha = 1
    if (rgbMatch[4] !== undefined) {
      alpha = rgbMatch[4].endsWith('%')
        ? Number.parseFloat(rgbMatch[4]) / 100
        : Number.parseFloat(rgbMatch[4])
    }
    return {
      r: Number.parseFloat(rgbMatch[1]),
      g: Number.parseFloat(rgbMatch[2]),
      b: Number.parseFloat(rgbMatch[3]),
      a: alpha,
    }
  }

  return null
}

function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  const linearize = (channel: number): number => {
    const srgb = channel / 255
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linearize(rgb.r) + 0.7152 * linearize(rgb.g) + 0.0722 * linearize(rgb.b)
}

export function contrastRatio(fgCss: string, bgCss: string): number {
  const fg = parseCssColor(fgCss)
  const bg = parseCssColor(bgCss)
  if (fg === null || bg === null) {
    throw new Error(`Unable to parse colors for contrastRatio: fg="${fgCss}", bg="${bgCss}"`)
  }
  const compositeFg = fg.a < 1
    ? {
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
      }
    : fg
  const l1 = relativeLuminance(compositeFg)
  const l2 = relativeLuminance(bg)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

export async function resolveColorInPage(page: Page, cssColorOrVar: string): Promise<string> {
  return await page.evaluate(({ value, aliases }) => {
    let resolvedExpr = value
    if (value.startsWith('--')) {
      const candidates = aliases[value] ?? [value]
      const computedBody = getComputedStyle(document.body)
      const computedRoot = getComputedStyle(document.documentElement)
      let matchedVar: string | null = null
      for (const candidate of candidates) {
        const raw = computedBody.getPropertyValue(candidate).trim() || computedRoot.getPropertyValue(candidate).trim()
        if (raw !== '') {
          matchedVar = candidate
          break
        }
      }
      if (matchedVar === null) {
        return ''
      }
      resolvedExpr = `var(${matchedVar})`
    }
    const probe = document.createElement('div')
    probe.style.position = 'fixed'
    probe.style.visibility = 'hidden'
    probe.style.pointerEvents = 'none'
    probe.style.color = resolvedExpr
    document.body.appendChild(probe)
    const resolved = getComputedStyle(probe).color
    probe.remove()
    return resolved
  }, { value: cssColorOrVar, aliases: DSH_TOKEN_ALIASES })
}

export async function assertWcagAA(
  page: Page,
  fgCssOrVar: string,
  bgCssOrVar: string,
  minRatio = 4.5,
): Promise<number> {
  const fg = await resolveColorInPage(page, fgCssOrVar)
  const bg = await resolveColorInPage(page, bgCssOrVar)
  const ratio = contrastRatio(fg, bg)
  if (ratio < minRatio) {
    throw new Error(
      `WCAG AA contrast violation: ${fgCssOrVar} (${fg}) on ${bgCssOrVar} (${bg}) = ${ratio.toFixed(2)} < ${String(minRatio)}`,
    )
  }
  return ratio
}

export async function checkLayoutIntegrity(
  page: Page,
  options: { readonly interactiveSelector?: string } = {},
): Promise<void> {
  const issues = await page.evaluate((interactiveSel) => {
    const problems: string[] = []
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      problems.push(
        `Horizontal overflow: scrollWidth=${String(document.documentElement.scrollWidth)} > innerWidth=${String(window.innerWidth)}`,
      )
    }
    const sel = interactiveSel ?? 'button, [role="tab"], [role="menuitem"], input, textarea'
    const nodes = Array.from(document.querySelectorAll(sel))
    for (const node of nodes) {
      if (node.closest('[inert], [data-details-collapsed] [data-details-col]') !== null) continue
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue
      const rect = node.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      // Skip elements deliberately inside scrolled containers that are scrolled out vertically
      if (rect.bottom < 0 || rect.top > window.innerHeight) continue
      if (rect.left < -2 || rect.right > window.innerWidth + 2) {
        const label = (node.textContent ?? '').trim().slice(0, 40) || node.getAttribute('aria-label') || node.tagName
        problems.push(
          `Clipped control "${label}": left=${String(Math.round(rect.left))}, right=${String(Math.round(rect.right))}, innerWidth=${String(window.innerWidth)}`,
        )
      }
    }
    return problems
  }, options.interactiveSelector)

  if (issues.length > 0) {
    throw new Error(`Layout integrity issues:\n${issues.join('\n')}`)
  }
}

export async function assertNoOverlap(
  page: Page,
  selectorA: string,
  selectorB: string,
): Promise<void> {
  const overlap = await page.evaluate(
    ({ selA, selB }) => {
      const elA = document.querySelector(selA)
      const elB = document.querySelector(selB)
      if (elA === null || elB === null) return null
      const rA = elA.getBoundingClientRect()
      const rB = elB.getBoundingClientRect()
      if (rA.width === 0 || rA.height === 0 || rB.width === 0 || rB.height === 0) return null
      const intersects = !(rA.right <= rB.left || rB.right <= rA.left || rA.bottom <= rB.top || rB.bottom <= rA.top)
      if (!intersects) return null
      return {
        a: { left: rA.left, top: rA.top, right: rA.right, bottom: rA.bottom },
        b: { left: rB.left, top: rB.top, right: rB.right, bottom: rB.bottom },
      }
    },
    { selA: selectorA, selB: selectorB },
  )
  if (overlap !== null) {
    throw new Error(
      `Elements "${selectorA}" and "${selectorB}" overlap: ${JSON.stringify(overlap)}`,
    )
  }
}

export interface ZeroCrabAuditResult {
  readonly violations: string[]
}

const FORBIDDEN_CRAB_SELECTOR_LIST = [
  '.ag-cs-crab',
  '.ag-v2-mini-crab-canvas',
  '.ag-v2-mini-pile',
  '[data-ag-cs-has-crab]',
  '[data-ag-cs-crab-anchor]',
  '[data-brand="claude"]',
  '[data-ag-cs-pane-camp="claude"]',
  '[data-ag-cs-fiber-camp="claude"]',
]

const FORBIDDEN_CRAB_TEXT_RE = /\bclawd\b|mini-crab|minicrab|ag-cs-crab|data-ag-cs-has-crab|\bClaude\b|克劳德|螃蟹/i
const FORBIDDEN_CRAB_ATTR_RE = /\bclawd\b|mini-crab|minicrab|ag-cs-crab|data-ag-cs-has-crab|\bClaude\b|\bcrab\b|克劳德|螃蟹/i
const FORBIDDEN_CRAB_COLOR_RE = /#d97757|217,\s*119,\s*87|#cc785c|#e0896b/i

export async function auditZeroCrabDom(page: Page): Promise<ZeroCrabAuditResult> {
  const violations = await page.evaluate(
    ({ selectors, textPattern, attrPattern, colorPattern }) => {
      const found: string[] = []
      const textRe = new RegExp(textPattern, 'i')
      const attrRe = new RegExp(attrPattern, 'i')
      const colorRe = new RegExp(colorPattern, 'i')

      for (const sel of selectors) {
        const count = document.querySelectorAll(sel).length
        if (count > 0) {
          found.push(`Forbidden selector "${sel}" matched ${String(count)} node(s)`)
        }
      }

      const bodyText = document.body?.innerText ?? ''
      const textMatch = textRe.exec(bodyText)
      if (textMatch !== null) {
        found.push(`Forbidden visible text matched: "${textMatch[0]}"`)
      }

      const labeledNodes = document.querySelectorAll('[aria-label], [title], [alt], [data-brand], [data-mascot]')
      for (const node of Array.from(labeledNodes)) {
        for (const attr of ['aria-label', 'title', 'alt', 'data-brand', 'data-mascot']) {
          const val = node.getAttribute(attr)
          if (val !== null && attrRe.test(val)) {
            found.push(`Forbidden attribute ${attr}="${val}" on <${node.tagName.toLowerCase()}>`)
          }
        }
      }

      // Check mascot/sprite/brand/crab contexts specifically for Claude crab orange (#d97757 etc.)
      // Explicitly exempt Warm Charcoal's UI palette --primary / --link tokens.
      const mascotOrBrandNodes = document.querySelectorAll(
        '[class*="mascot"], [class*="crab"], [class*="sprite"], [data-brand], [class*="model-glyph"], [class*="brand"]',
      )
      for (const node of Array.from(mascotOrBrandNodes)) {
        const serialized = node.outerHTML.slice(0, 2000)
        if (colorRe.test(serialized)) {
          found.push(`Forbidden crab orange color inside mascot/brand node: <${node.tagName.toLowerCase()} class="${node.className}">`)
        }
        const cs = getComputedStyle(node)
        for (const prop of ['color', 'backgroundColor', 'fill', 'stroke'] as const) {
          const val = cs[prop]
          if (typeof val === 'string' && colorRe.test(val)) {
            found.push(`Forbidden crab orange computed ${prop}="${val}" inside mascot/brand node: <${node.tagName.toLowerCase()} class="${node.className}">`)
          }
        }
      }

      // Check CSS stylesheets for forbidden crab/claude selectors
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules)) {
            const cssText = rule.cssText
            if (
              /\.ag-cs-crab|\.ag-v2-mini-crab|data-ag-cs-has-crab|data-brand\s*=\s*["']claude|data-ag-cs-(?:pane|fiber)-camp\s*=\s*["']claude/i.test(
                cssText,
              )
            ) {
              found.push(`Forbidden CSS rule found: ${cssText.slice(0, 120)}`)
            }
          }
        } catch {
          // Ignore cross-origin sheets if any.
        }
      }

      return found
    },
    {
      selectors: FORBIDDEN_CRAB_SELECTOR_LIST,
      textPattern: FORBIDDEN_CRAB_TEXT_RE.source,
      attrPattern: FORBIDDEN_CRAB_ATTR_RE.source,
      colorPattern: FORBIDDEN_CRAB_COLOR_RE.source,
    },
  )

  return { violations }
}

export function auditZeroCrabStatic(rootDirs: readonly string[]): string[] {
  const violations: string[] = []
  const staticForbiddenRe = /clawd|mini-crab|minicrab|ag-cs-crab|data-ag-cs-has-crab|data-brand=["']claude["']|data-ag-cs-(?:pane|fiber)-camp=["']claude["']|\b(?:mascot-crab|crab-mascot|crab-sprite)\b|data-mascot=["']crab["']|<(?:svg|div|span|path|canvas|g|circle|rect)[^>]*\b(?:mascot|crab|sprite)\b[^>]*>[\s\S]{0,600}?(?:#d97757|217,\s*119,\s*87|#cc785c|#e0896b)|(?:mascot|crab|sprite)[^{]{0,80}\{[^}]{0,400}(?:#d97757|217,\s*119,\s*87|#cc785c|#e0896b)/i
  const skipDirs = new Set(['node_modules', '.git', '.artifacts', '.dsh-build', '.dsh-mock'])
  const allowedExts = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.css', '.html', '.svg', '.json', '.md', '.yml', '.yaml'])

  const walk = (dir: string): void => {
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const entry of entries) {
      if (skipDirs.has(entry)) continue
      const full = join(dir, entry)
      const st = statSync(full)
      if (st.isDirectory()) {
        walk(full)
        continue
      }
      const dot = entry.lastIndexOf('.')
      const ext = dot >= 0 ? entry.slice(dot).toLowerCase() : ''
      if (!allowedExts.has(ext)) continue
      const content = readFileSync(full, 'utf8')
      const match = staticForbiddenRe.exec(content)
      if (match !== null) {
        violations.push(`${full}: matched "${match[0]}"`)
      }
    }
  }

  for (const dir of rootDirs) {
    walk(dir)
  }
  return violations
}
