// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import rootCss from '../../ui-conversation/src/client/skeleton/ConversationRoot.module.css'
import inputCss from '../../ui-conversation/src/client/skeleton/InputBar.module.css'
import approvalCss from '../../ui-conversation/src/client/skeleton/ApprovalPanel.module.css'
import messageCss from '../../ui-conversation/src/client/chat/MessageItem.module.css'
import assistantCss from '../../ui-conversation/src/client/chat/AssistantMarkdown.module.css'
import markdownCss from '../../ui-primitives/src/markdown/MarkdownText.module.css'
import codeCss from '../../ui-primitives/src/markdown/CodeBlock.module.css'
import disclosureCss from '../../ui-primitives/src/DisclosureRow.module.css'
import settingsCss from '../../ui-settings-general/src/client/SettingsRoot.module.css'
import modelCss from '../../ui-model-selection/src/client/ModelSelect.module.css'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'
import { clearPrismRootAttributes, syncPrismRootAttributes } from '../src/client/theme-tokens.ts'
import { WorkbenchEnhancer } from '../src/client/runtime/workbench-enhancer.ts'

const clientRoot = resolve(import.meta.dirname, '../..')
const coreSource = readFileSync(resolve(clientRoot, 'ui-prism/src/client/styles/prism-core.css'), 'utf8')
const nativeSources: Array<[string, Record<string, string>]> = [
  ['ui-conversation/src/client/skeleton/ConversationRoot.module.css', rootCss],
  ['ui-conversation/src/client/skeleton/InputBar.module.css', inputCss],
  ['ui-conversation/src/client/skeleton/ApprovalPanel.module.css', approvalCss],
  ['ui-conversation/src/client/chat/MessageItem.module.css', messageCss],
  ['ui-conversation/src/client/chat/AssistantMarkdown.module.css', assistantCss],
  ['ui-primitives/src/markdown/MarkdownText.module.css', markdownCss],
  ['ui-primitives/src/markdown/CodeBlock.module.css', codeCss],
  ['ui-primitives/src/DisclosureRow.module.css', disclosureCss],
  ['ui-settings-general/src/client/SettingsRoot.module.css', settingsCss],
  ['ui-model-selection/src/client/ModelSelect.module.css', modelCss],
]
const nativeStyles = nativeSources.map(([file, names]) => readFileSync(resolve(clientRoot, file), 'utf8')
  .replace(/:global\(([^)]+)\)/g, '$1')
  .replace(/\.([_a-zA-Z][\w-]*)/g, (selector, name: string) => names[name] === undefined ? selector : `.${names[name]}`),
).join('\n')
const styles: HTMLStyleElement[] = []
let coreSheet: CSSStyleSheet

function addStyle(text: string): CSSStyleSheet {
  const element = document.createElement('style')
  element.textContent = text
  document.head.appendChild(element)
  styles.push(element)
  if (element.sheet === null) throw new Error('Expected a parsed production stylesheet')
  return element.sheet
}

function fixture() {
  document.body.innerHTML = `
    <main class="${rootCss.root}" data-phase="active">
      <div class="${rootCss.scrollBody}" data-conversation-scroll>
        <div data-slot="conversation.session"><div class="${rootCss.viewArea}" data-view>
          <div class="${messageCss.bubble}" data-user-bubble>Native question</div>
          <div class="${assistantCss.root}" data-assistant-markdown><div class="${markdownCss.markdown}">
            <p data-paragraph>Mixed English and 中文 content</p><ul><li>Native list item</li></ul>
            <blockquote data-quote>Native quote</blockquote>
            <blockquote class="markdown-alert markdown-alert-note"><p class="markdown-alert-title">Note</p><p>Alert body</p></blockquote>
            <div class="${markdownCss.tableScroll}"><table><thead><tr><th>A</th><th>B</th><th>C</th></tr></thead>
              <tbody><tr><td>First</td><td>Middle</td><td>Last</td></tr></tbody></table></div>
            <div class="${codeCss.block} md-code-block"><div class="${codeCss.bannerWrap}" data-ag-cs-code-sticky="1">
              <div class="${codeCss.banner}" data-code-banner><div class="${codeCss.infostring}">typescript</div><div class="${codeCss.action}" data-code-actions><button class="${codeCss.copyButton}">Copy</button></div></div></div><pre><code>const value = 1</code></pre></div>
          </div></div>
          <div data-variant="think" data-state="running"><div class="${disclosureCss.row}" data-disclosure-row>Thinking</div></div>
        </div></div>
        <div class="${rootCss.composerSeat}" data-composer-seat>
          <div class="${rootCss.composerStack}" data-composer-stack><div class="${inputCss.card}" data-composer-card>
            <textarea placeholder="Native placeholder"></textarea><div class="${inputCss.row}" data-composer-toolbar>
              <span data-model-label>Native model</span><span data-permission-label>Read Only</span>
              <div class="${modelCss.root}" data-model-selector-root>
                <button class="${modelCss.trigger}" data-testid="model-selector-trigger">Native model</button>
                <div class="${modelCss.menu}" data-model-selector-panel>
                  <button class="${modelCss.cell}" role="menuitem">Models</button>
                  <button class="${modelCss.option}" data-model-option role="menuitemradio"><span class="${modelCss.optionCopy}"><span class="${modelCss.modelName}">Native model</span></span><span class="${modelCss.check}" data-model-indicator></span></button>
                </div>
              </div></div>
          </div></div>
          <div class="${approvalCss.root}" data-approval-key="pending"><div class="${approvalCss.card}">
            <div class="${approvalCss.strip}">Approval</div><div class="${approvalCss.body}" data-approval-scroll>
              <div class="${approvalCss.headline}">Allow this operation?</div></div><div class="${approvalCss.actionRow}"><button>Allow once</button></div>
          </div></div>
        </div>
      </div>
    </main>
    <section class="${settingsCss.panel}" data-settings-panel><nav class="${settingsCss.nav}"></nav><div class="${settingsCss.options}"></div></section>`
}

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector)
  if (found === null) throw new Error(`Missing native fixture: ${selector}`)
  return found
}

function metrics(selector: string, properties: readonly string[]): Record<string, string> {
  const style = getComputedStyle(element(selector))
  return Object.fromEntries(properties.map(property => [property, style.getPropertyValue(property)]))
}

function styleRules(rules: CSSRuleList): CSSStyleRule[] {
  return [...rules].flatMap((rule) => {
    if (rule instanceof CSSStyleRule) return [rule]
    if ('cssRules' in rule) return styleRules((rule as CSSGroupingRule).cssRules)
    return []
  })
}

// Scope checks complement jsdom's computed values without claiming physical browser layout.
function assertNoMetricOverrides(selector: string, permittedProperties: readonly string[] = []): void {
  const target = element(selector)
  const metric = new RegExp([
    '^(?:position|z-index|display|(?:min-|max-)?(?:width|height)|inset(?:-.+)?|top|right|bottom|left',
    '|padding(?:-.+)?|margin(?:-.+)?|(?:row-|column-)?gap|font|font-size|line-height|letter-spacing',
    '|border(?:-(?:top|right|bottom|left))?(?:-width|-style)?|overflow(?:-.+)?)$',
  ].join(''))
  for (const rule of styleRules(coreSheet.cssRules)) {
    // Element.matches cannot query generated boxes or Custom Highlight ranges.
    if (rule.selectorText.includes('::')) continue
    if (!target.matches(rule.selectorText)) continue
    for (let index = 0; index < rule.style.length; index++) {
      const property = rule.style.item(index)
      if (permittedProperties.includes(property)) continue
      expect(metric.test(property), `${rule.selectorText} overrides ${selector}: ${property}`).toBe(false)
    }
  }
}

beforeEach(() => {
  clearPrismRootAttributes(document.documentElement)
  addStyle(readFileSync(resolve(clientRoot, 'ui-theme/src/styles/base.css'), 'utf8'))
  addStyle(readFileSync(resolve(clientRoot, 'ui-theme/src/styles/design-platform.css'), 'utf8'))
  addStyle(readFileSync(resolve(clientRoot, 'ui-theme/src/styles/gradient-shadow-text.css'), 'utf8'))
  addStyle(nativeStyles)
  coreSheet = addStyle(coreSource)
  fixture()
})

afterEach(() => {
  for (const style of styles.splice(0)) style.remove()
  document.body.replaceChildren()
  clearPrismRootAttributes(document.documentElement)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Prism preserving native layout rules', () => {
  it('lifts an open native model menu above transcript controls and restores its resting layer', () => {
    expect(metrics('[data-composer-seat]', ['z-index'])['z-index']).toBe('9')
    element('[data-model-selector-panel]').remove()
    expect(metrics('[data-composer-seat]', ['z-index'])['z-index']).toBe('7')
  })
  it.each([false, true])('retains native composer/approval positioning with overlay=%s', (overlay) => {
    if (overlay) element('[data-view]').setAttribute('data-conversation-composer-overlay', '')
    const properties = ['position', 'z-index', 'bottom', 'left', 'right']
    const off = metrics('[data-composer-seat]', properties)
    expect(off.position).toBe(overlay ? 'absolute' : 'sticky')
    expect(off['z-index']).toBe('9')
    syncPrismRootAttributes(document.documentElement, DEFAULT_PRISM_SETTINGS, 'dark')
    expect(metrics('[data-composer-seat]', properties)).toEqual(off)
    assertNoMetricOverrides('[data-composer-seat]')
    assertNoMetricOverrides('[data-approval-key]')
    assertNoMetricOverrides('[data-approval-scroll]')
  })

  it.each(['light', 'dark'] as const)('retains transcript and settings metrics in %s with legacy CJK/compact markers', (scheme) => {
    const properties = [
      'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-bottom',
      'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
      'font-size', 'line-height', 'letter-spacing', 'width', 'height', 'position', 'z-index', 'display', 'gap', 'overflow',
    ]
    const selectors = [
      '[data-user-bubble]', '[data-paragraph]', '[data-assistant-markdown] li', '[data-quote]',
      '.markdown-alert', '.markdown-alert-title', 'th:first-child', 'th:nth-child(2)', 'td:first-child', 'td:nth-child(2)', 'td:last-child',
      'table', '.md-code-block', '[data-ag-cs-code-sticky]', '[data-disclosure-row]',
      '[data-composer-toolbar]', '[data-model-label]', '[data-permission-label]', '[data-settings-panel]', `.${settingsCss.nav}`, `.${settingsCss.options}`,
    ]
    expect(metrics('[data-user-bubble]', ['padding-left', 'line-height'])).toEqual({ 'padding-left': '16px', 'line-height': '24px' })
    expect(metrics('td:nth-child(2)', ['padding-top', 'padding-left'])).toEqual({ 'padding-top': '10px', 'padding-left': '16px' })
    const off = selectors.map(selector => metrics(selector, properties))
    document.documentElement.setAttribute('data-ag-cs-cjk', '1')
    element('[data-composer-card]').setAttribute('data-t', '1 2 5')
    syncPrismRootAttributes(document.documentElement, DEFAULT_PRISM_SETTINGS, scheme)
    for (const [index, selector] of selectors.entries()) {
      expect(metrics(selector, properties), selector).toEqual(off[index])
      assertNoMetricOverrides(selector)
    }
    expect(getComputedStyle(element('[data-user-bubble]')).boxShadow).toContain('inset')
    expect(getComputedStyle(element('.md-code-block')).boxShadow).toContain('inset')
  })

  it('retains native nested model-menu row sizes inside the composer toolbar', () => {
    const selectors = ['[data-testid="model-selector-trigger"]', '[data-model-selector-panel]', '[role="menuitem"]', '[data-model-option]']
    const properties = ['height', 'min-height', 'max-height', 'padding-top', 'padding-bottom', 'font-size', 'line-height', 'gap']
    const off = selectors.map(selector => metrics(selector, properties))
    expect(metrics('[data-model-option]', ['min-height'])).toEqual({ 'min-height': '38px' })
    expect(metrics('[role="menuitem"]', ['height'])).toEqual({ height: '40px' })
    for (const scheme of ['light', 'dark'] as const) {
      syncPrismRootAttributes(document.documentElement, DEFAULT_PRISM_SETTINGS, scheme)
      for (const [index, selector] of selectors.entries()) {
        expect(metrics(selector, properties), selector).toEqual(off[index])
        assertNoMetricOverrides(selector, selector === '[data-testid="model-selector-trigger"]' ? ['position'] : [])
      }
      expect(metrics('[data-testid="model-selector-trigger"]', ['position'])).toEqual({ position: 'relative' })
    }
  })

  it('keeps manual code folding outside native header flow and removes its owned markers', () => {
    vi.useFakeTimers()
    const pre = element('.md-code-block pre')
    pre.textContent = Array.from({ length: 54 }, (_, index) => `const value${index} = ${index}`).join('\n')
    const header = element('[data-code-banner]')
    const actions = element('[data-code-actions]')
    const copy = actions.firstElementChild
    const properties = ['padding-top', 'padding-bottom', 'font-size', 'line-height', 'height', 'min-height', 'gap']
    const off = metrics('[data-code-banner]', properties)
    const controller = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
    try {
      syncPrismRootAttributes(document.documentElement, DEFAULT_PRISM_SETTINGS, 'dark')
      controller.attach()
      const fold = element('.ag-cs-code-fold-btn')
      expect(fold.parentElement).toBe(actions)
      expect(header.children).toHaveLength(2)
      expect(actions.firstElementChild).toBe(copy)
      expect(getComputedStyle(fold).position).toBe('absolute')
      expect(getComputedStyle(actions).position).toBe('relative')
      expect(metrics('[data-code-banner]', properties)).toEqual(off)
      assertNoMetricOverrides('[data-code-banner]')
      expect(fold.getAttribute('aria-expanded')).toBe('true')
      fold.click()
      expect(fold.getAttribute('aria-expanded')).toBe('false')
      expect(getComputedStyle(pre).maxHeight).toBe('156px')
      expect(metrics('[data-code-banner]', properties)).toEqual(off)
      fold.click()
      expect(fold.getAttribute('aria-expanded')).toBe('true')
      expect(pre.textContent.split('\n')).toHaveLength(54)
      controller.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
      expect(document.querySelector('.ag-cs-code-fold-btn')).toBeNull()
      expect(actions.hasAttribute('data-ag-cs-code-actions')).toBe(false)
      expect(actions.firstElementChild).toBe(copy)
      expect(header.children).toHaveLength(2)
    } finally {
      controller.destroy()
    }
  })

  it('leaves native labels and typography untouched across widths, locale changes, mutation delivery and teardown', async () => {
    vi.useFakeTimers()
    const resize = vi.fn()
    vi.stubGlobal('ResizeObserver', class { constructor() { resize() } observe() {} disconnect() {} })
    const card = element('[data-composer-card]')
    const bounds = vi.spyOn(card, 'getBoundingClientRect')
    const controller = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'zh-CN', document, window)
    try {
      controller.attach()
      const sync = vi.spyOn(controller, 'syncAll')
      for (const width of [320, 400, 480, 800]) {
        bounds.mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: 94, width, height: 94, toJSON: () => ({}) })
        controller.syncAll()
        expect(card.hasAttribute('data-t')).toBe(false)
      }
      for (const locale of ['en', 'ja', 'ko', 'zh-TW'] as const) {
        controller.update(DEFAULT_PRISM_SETTINGS, locale)
        expect(document.documentElement.hasAttribute('data-ag-cs-cjk')).toBe(false)
      }
      sync.mockClear()
      element('[data-paragraph]').firstChild!.textContent = '新的中文内容'
      await vi.advanceTimersByTimeAsync(60)
      expect(sync).toHaveBeenCalledOnce()
      expect(document.documentElement.hasAttribute('data-ag-cs-cjk')).toBe(false)
      expect(card.hasAttribute('data-t')).toBe(false)
      expect(resize).not.toHaveBeenCalled()
      expect(bounds).not.toHaveBeenCalled()
      card.setAttribute('data-t', 'native-owner')
      controller.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
      controller.destroy()
      expect(card.getAttribute('data-t')).toBe('native-owner')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      controller.destroy()
    }
  })
})
