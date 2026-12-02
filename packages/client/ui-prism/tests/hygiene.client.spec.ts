import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const PKG_ROOT = resolve(import.meta.dirname, '..')
const CSS_HAS_RE = /:has\(/
const NON_ASCII_RE = /[^\x00-\x7F]/
const INNER_HTML_RE = /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/
describe('ui-prism static hygiene', () => {
  it('contains zero innerHTML/outerHTML/insertAdjacentHTML in src/** runtime code', () => {
    const files = globSync('src/**/*.{ts,tsx}', { cwd: PKG_ROOT }).sort()
    expect(files.length).toBeGreaterThan(0)
    for (const rel of files) {
      const text = readFileSync(resolve(PKG_ROOT, rel), 'utf8')
      expect(INNER_HTML_RE.test(text), `${rel} must not use innerHTML/outerHTML/insertAdjacentHTML`).toBe(false)
    }
  })

  it('keeps all CSS sheets 100% pure ASCII and zero :has()', () => {
    const cssFiles = globSync('src/**/*.css', { cwd: PKG_ROOT }).sort()
    expect(cssFiles.length).toBeGreaterThanOrEqual(2)
    for (const rel of cssFiles) {
      const text = readFileSync(resolve(PKG_ROOT, rel), 'utf8')
      expect(CSS_HAS_RE.test(text), `${rel} must not contain :has(`).toBe(false)
      expect(NON_ASCII_RE.test(text), `${rel} must be 100% ASCII`).toBe(false)
    }

    const prismCss = readFileSync(resolve(PKG_ROOT, 'src/client/styles/prism-core.css'), 'utf8')
    expect(prismCss).toContain('color: var(--dsw-alias-label-primary-foreground);')
    expect(/\[data-t(?:\s|[~|^$*]?=|\])/.test(prismCss)).toBe(false)
    expect(prismCss).not.toContain('data-ag-cs-cjk')

    const modelSelectSrc = readFileSync(resolve(PKG_ROOT, '../ui-model-selection/src/client/ModelSelect.tsx'), 'utf8')
    const permissionSelectSrc = readFileSync(resolve(PKG_ROOT, '../ui-conversation/src/client/skeleton/PermissionSelect.tsx'), 'utf8')
    expect(modelSelectSrc).toContain('data-model-label=""')
    expect(permissionSelectSrc).toContain('data-permission-label=""')
  })
})
