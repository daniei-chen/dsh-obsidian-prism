// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CONFLICT_WINDOW_MS,
  HostI18nRuntime,
  NODE_CONFLICT_THRESHOLD,
} from '../src/theme/client/runtime/host-i18n.ts'
import { createPrismDomTasks } from '../src/theme/client/runtime/dom-tasks.ts'
const lifetimeFixtures: HostI18nRuntime[] = []

describe('ui-prism non-invasive host UI zh-CN localization', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    delete (globalThis as Record<string, unknown>).__agHostI18nExternal
    delete (globalThis as Record<string, unknown>).__antigravityChineseLoaded
  })

  afterEach(() => {
    for (const runtime of lifetimeFixtures.splice(0)) runtime.destroy()
    vi.restoreAllMocks()
    vi.useRealTimers()
    delete (globalThis as Record<string, unknown>).__agHostI18nExternal
    delete (globalThis as Record<string, unknown>).__antigravityChineseLoaded
  })

  it('yields bulk native insertions and cancels remaining translation on disable', async () => {
    const owner = createPrismDomTasks(null)
    let tick = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (tick += 4))
    const runtime = new HostI18nRuntime(document, undefined, owner)
    lifetimeFixtures.push(runtime)
    runtime.configure('on')
    try {
      const fragment = document.createDocumentFragment()
      const buttons = Array.from({ length: 30 }, () => {
        const button = document.createElement('button')
        button.textContent = 'Settings'
        fragment.append(button)
        return button
      })
      document.body.append(fragment)
      await Promise.resolve()
      expect(buttons[0]?.textContent).toBe('设置')
      expect(buttons.at(-1)?.textContent).toBe('Settings')
      runtime.deactivate()
      await vi.runAllTimersAsync()
      expect(buttons.every(button => button.textContent === 'Settings')).toBe(true)
    } finally { owner.dispose() }
  })

  it('adapts the beta.10 Turkish chrome labels, follows host locale priority, and restores a replaced dictionary', () => {
    const previousLanguage = Object.getOwnPropertyDescriptor(navigator, 'language')
    const previousLanguages = Object.getOwnPropertyDescriptor(navigator, 'languages')
    const previousHtmlLang = document.documentElement.lang
    const previousDataLang = document.documentElement.getAttribute('data-ag-cs-lang')
    try {
      Object.defineProperty(navigator, 'language', { value: 'tr-TR', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: ['tr-TR'], configurable: true })
      document.documentElement.lang = 'en-US'
      document.documentElement.setAttribute('data-ag-cs-lang', 'tr-TR')
      const button = document.createElement('button')
      button.textContent = 'Settings'
      button.title = 'Open Settings'
      const prose = document.createElement('article')
      prose.setAttribute('data-assistant-markdown', '')
      prose.textContent = 'Settings'
      document.body.append(button, prose)

      const runtime = new HostI18nRuntime(document)
      lifetimeFixtures.push(runtime)
      runtime.configure('auto')
      expect(runtime.isActive()).toBe(true)
      expect(button.textContent).toBe('Ayarlar')
      expect(button.title).toBe('Ayarları Aç')
      expect(prose.textContent).toBe('Settings')

      runtime.configure('on', 'en-US')
      expect(button.textContent).toBe('设置')
      expect(button.title).toBe('打开设置')
      runtime.destroy()
      expect(button.textContent).toBe('Settings')
      expect(button.title).toBe('Open Settings')
    } finally {
      if (previousLanguage) Object.defineProperty(navigator, 'language', previousLanguage)
      if (previousLanguages) Object.defineProperty(navigator, 'languages', previousLanguages)
      document.documentElement.lang = previousHtmlLang
      if (previousDataLang === null) document.documentElement.removeAttribute('data-ag-cs-lang')
      else document.documentElement.setAttribute('data-ag-cs-lang', previousDataLang)
    }
  })

  it('prunes a large code subtree from its chrome translation pass', () => {
    const code = document.createElement('pre')
    for (let line = 0; line < 1200; line++) {
      const span = document.createElement('span'); span.textContent = 'Settings'; code.append(span)
    }
    const button = document.createElement('button'); button.textContent = 'Settings'
    document.body.append(code, button)
    const closest = vi.spyOn(Element.prototype, 'closest')
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')
    expect(button.textContent).toBe('设置')
    expect(closest.mock.calls.length).toBeLessThan(100)
    expect(code.firstElementChild?.textContent).toBe('Settings')
    runtime.destroy()
  })

  it('preserves a newer native label and title when localization is disabled', async () => {
    const button = document.createElement('button'); button.textContent = 'Settings'; button.title = 'Open Settings'
    document.body.append(button)
    const runtime = new HostI18nRuntime(document); runtime.configure('on', 'en')
    lifetimeFixtures.push(runtime)
    const text = button.firstChild as Text
    text.data = 'A newer native label'; button.title = 'A newer native title'
    await Promise.resolve()
    runtime.destroy()
    expect(text.data).toBe('A newer native label')
    expect(button.title).toBe('A newer native title')
  })

  it('leaves native message bubbles and file content untouched even with forced localization', () => {
    document.body.innerHTML = '<div data-message-bubble title="Settings">Settings</div><article data-testid="commentable-content" title="Close"><span>Cancel</span></article><button>Save</button>'
    const runtime = new HostI18nRuntime(document); lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')
    expect(document.querySelector('[data-message-bubble]')?.textContent).toBe('Settings')
    expect(document.querySelector('[data-message-bubble]')?.getAttribute('title')).toBe('Settings')
    expect(document.querySelector('article')?.textContent).toBe('Cancel')
    expect(document.querySelector('article')?.getAttribute('title')).toBe('Close')
    expect(document.querySelector('button')?.textContent).toBe('保存')
  })

  it('releases detached chrome and restores the latest native snapshot after a cached node returns', async () => {
    const button = document.createElement('button'); button.textContent = 'Settings'; button.title = 'Open Settings'
    document.body.append(button)
    const runtime = new HostI18nRuntime(document); runtime.configure('on', 'en')
    lifetimeFixtures.push(runtime)
    button.remove(); await Promise.resolve(); await Promise.resolve()
    expect(button.textContent).toBe('Settings'); expect(button.title).toBe('Open Settings')
    button.textContent = 'Retry'; button.title = 'Close'; document.body.append(button)
    await Promise.resolve(); await Promise.resolve()
    expect(button.textContent).toBe('重试'); expect(button.title).toBe('关闭')
    runtime.destroy()
    expect(button.textContent).toBe('Retry'); expect(button.title).toBe('Close')
  })

  it('translates chrome text/attrs, skips prose/code/prism subtrees, and restores losslessly via WeakMap', () => {
    const btn = document.createElement('button')
    btn.textContent = 'New Session'
    btn.setAttribute('title', 'Open Settings')

    const prose = document.createElement('div')
    prose.setAttribute('data-assistant-markdown', '')
    prose.textContent = 'Settings'

    const code = document.createElement('pre')
    code.textContent = 'Cancel'

    const prismOwn = document.createElement('div')
    prismOwn.setAttribute('data-ag-prism-root', 'settings')
    prismOwn.textContent = 'Save'

    document.body.append(btn, prose, code, prismOwn)

    const rt = new HostI18nRuntime(document)
    rt.configure('on', 'en')
    expect(rt.isActive()).toBe(true)
    expect(btn.textContent).toBe('新建会话')
    expect(btn.getAttribute('title')).toBe('打开设置')
    expect(prose.textContent).toBe('Settings')
    expect(code.textContent).toBe('Cancel')
    expect(prismOwn.textContent).toBe('Save')

    // Dynamically added chrome node is translated via MutationObserver
    const dynamicBtn = document.createElement('button')
    dynamicBtn.textContent = 'Retry'
    document.body.appendChild(dynamicBtn)
    // Flush MutationObserver microtasks
    return Promise.resolve().then(() => {
      expect(dynamicBtn.textContent).toBe('重试')

      // destroy() restores exact original strings
      rt.destroy()
      expect(rt.isActive()).toBe(false)
      expect(btn.textContent).toBe('New Session')
      expect(btn.getAttribute('title')).toBe('Open Settings')
      expect(dynamicBtn.textContent).toBe('Retry')
    })
  })

  it('yields via Layer 1 external markers, Layer 2a existing zh anchors, and Layer 2b delayed checks', () => {
    // Layer 1 external global marker
    ;(globalThis as Record<string, unknown>).__agHostI18nExternal = true
    const rt1 = new HostI18nRuntime(document)
    rt1.configure('auto', 'zh-CN')
    expect(rt1.isActive()).toBe(false)
    expect(rt1.getYieldReason()).toBe('external-plugin-marker')
    rt1.destroy()
    delete (globalThis as Record<string, unknown>).__agHostI18nExternal

    // Layer 2a existing zh anchor in auto mode
    const trigger = document.createElement('button')
    trigger.setAttribute('data-settings-trigger', '')
    trigger.textContent = '设置'
    document.body.appendChild(trigger)

    const rt2 = new HostI18nRuntime(document)
    rt2.configure('auto', 'zh-CN')
    expect(rt2.isActive()).toBe(false)
    expect(rt2.getYieldReason()).toBe('host-already-localized')
    rt2.destroy()
    trigger.remove()

    // Layer 2b delayed external plugin marker at 450ms
    const btn = document.createElement('button')
    btn.textContent = 'Settings'
    document.body.appendChild(btn)
    const rt3 = new HostI18nRuntime(document)
    rt3.configure('on', 'en')
    expect(btn.textContent).toBe('设置')
    ;(globalThis as Record<string, unknown>).__antigravityChineseLoaded = true
    vi.advanceTimersByTime(500)
    expect(rt3.isActive()).toBe(false)
    expect(rt3.getYieldReason()).toBe('delayed-external-450ms')
    expect(btn.textContent).toBe('Settings')
    rt3.destroy()
    delete (globalThis as Record<string, unknown>).__antigravityChineseLoaded

    // Layer 2b delayed external plugin marker at 1150ms + navigator fallback
    const rt4 = new HostI18nRuntime(document)
    Object.defineProperty(navigator, 'language', { value: 'zh-CN', configurable: true })
    rt4.configure('auto')
    expect(rt4.isActive()).toBe(true)
    vi.advanceTimersByTime(500)
    ;(globalThis as Record<string, unknown>).__antigravityChineseLoaded = true
    vi.advanceTimersByTime(700)
    expect(rt4.isActive()).toBe(false)
    expect(rt4.getYieldReason()).toBe('delayed-external-1150ms')
    rt4.destroy()
    Object.defineProperty(navigator, 'language', { value: 'en-US', configurable: true })
  })

  it('follows the upstream automatic locale priority and ignores auto-valued hints', () => {
    const previousLanguage = Object.getOwnPropertyDescriptor(navigator, 'language')
    const previousLanguages = Object.getOwnPropertyDescriptor(navigator, 'languages')
    const previousHtmlLang = document.documentElement.lang
    const previousDataLang = document.documentElement.getAttribute('data-ag-cs-lang')
    try {
      Object.defineProperty(navigator, 'language', { value: 'en-US', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: ['fr-FR'], configurable: true })
      document.documentElement.lang = 'en-US'
      document.documentElement.setAttribute('data-ag-cs-lang', 'zh-CN')

      const selected = new HostI18nRuntime(document)
      lifetimeFixtures.push(selected)
      selected.configure('auto', 'auto')
      expect(selected.isActive()).toBe(true)

      document.documentElement.setAttribute('data-ag-cs-lang', 'auto')
      const browserFirst = new HostI18nRuntime(document)
      lifetimeFixtures.push(browserFirst)
      browserFirst.configure('auto')
      expect(browserFirst.isActive()).toBe(false)

      Object.defineProperty(navigator, 'language', { value: '', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: ['zh-TW'], configurable: true })
      const preferred = new HostI18nRuntime(document)
      lifetimeFixtures.push(preferred)
      preferred.configure('auto')
      expect(preferred.isActive()).toBe(true)

      const explicitHostLocale = new HostI18nRuntime(document)
      lifetimeFixtures.push(explicitHostLocale)
      explicitHostLocale.configure('auto', 'en-US')
      expect(explicitHostLocale.isActive()).toBe(false)
    } finally {
      if (previousLanguage) Object.defineProperty(navigator, 'language', previousLanguage)
      if (previousLanguages) Object.defineProperty(navigator, 'languages', previousLanguages)
      document.documentElement.lang = previousHtmlLang
      if (previousDataLang === null) document.documentElement.removeAttribute('data-ag-cs-lang')
      else document.documentElement.setAttribute('data-ag-cs-lang', previousDataLang)
    }
  })

  it('handles attribute conflicts, off mode, and ignored subtrees', async () => {
    const btn = document.createElement('button')
    btn.textContent = 'Close'
    btn.setAttribute('aria-label', 'Close')
    document.body.appendChild(btn)

    const rt = new HostI18nRuntime(document)
    rt.configure('on', 'en')
    expect(btn.getAttribute('aria-label')).toBe('关闭')

    // External attribute overwrite triggers recordConflict
    btn.setAttribute('aria-label', 'Close')
    await Promise.resolve()

    // Dynamic text node appended directly
    const span = document.createElement('span')
    document.body.appendChild(span)
    const tn = document.createTextNode('Copy')
    span.appendChild(tn)
    await Promise.resolve()
    expect(tn.data).toBe('复制')

    // Ignored subtree returns 0
    const pre = document.createElement('pre')
    pre.textContent = 'Save'
    document.body.appendChild(pre)
    expect(rt.translateSubtree(pre)).toBe(0)

    rt.configure('off', 'en')
    expect(rt.isActive()).toBe(false)
    expect(btn.getAttribute('aria-label')).toBe('Close')
    rt.destroy()
  })

  it('trips the 3000ms ping-pong circuit breaker on repeated external mutations', async () => {
    const nodes: HTMLButtonElement[] = []
    for (let i = 0; i < 6; i += 1) {
      const b = document.createElement('button')
      b.textContent = 'Save'
      document.body.appendChild(b)
      nodes.push(b)
    }

    const rt = new HostI18nRuntime(document)
    rt.configure('on', 'en')
    expect(nodes[0]?.textContent).toBe('保存')

    // Trigger >= NODE_CONFLICT_THRESHOLD on node 0 first, then conflicts across 5 nodes
    for (let round = 0; round < NODE_CONFLICT_THRESHOLD; round += 1) {
      for (let i = 0; i < 5; i += 1) {
        const tn = nodes[i]?.firstChild as Text | null
        if (tn !== null) tn.data = 'Save'
      }
      await Promise.resolve()
    }

    expect(rt.isActive()).toBe(false)
    expect(rt.getYieldReason()).toBe('conflict-breaker')
    vi.advanceTimersByTime(CONFLICT_WINDOW_MS + 10)
    rt.destroy()
  })

  it('covers DOM external markers, whitespace text, exempt/non-matching nodes, and missing-DOM guards', async () => {
    // Missing document / destroyed guards
    const headless = new HostI18nRuntime(undefined)
    headless.configure('on', 'en')
    expect(headless.translateSubtree()).toBe(0)
    headless.destroy()

    // DOM [data-host-i18n-external] yields immediately
    const ext = document.createElement('div')
    ext.setAttribute('data-host-i18n-external', '1')
    document.body.appendChild(ext)
    const rtExt = new HostI18nRuntime(document)
    rtExt.configure('on', 'en')
    expect(rtExt.getYieldReason()).toBe('external-plugin-marker')
    rtExt.destroy()
    ext.remove()

    // Whitespace-padded text, unmatched text, already-translated text, exempt attribute & childList mutations
    const div = document.createElement('div')
    const padded = document.createTextNode('  Settings  ')
    const plain = document.createTextNode('UnchangedPhrase')
    const empty = document.createTextNode('   ')
    const btn = document.createElement('button')
    btn.setAttribute('title', 'Copy')
    btn.setAttribute('aria-label', 'UnchangedAttr')
    div.append(padded, plain, empty, btn)
    document.body.appendChild(div)

    const rt = new HostI18nRuntime(document)
    rt.configure('on', 'en')
    expect(padded.data).toBe('  设置  ')
    expect(btn.getAttribute('title')).toBe('复制')
    expect(rt.translateSubtree(div)).toBe(0)

    // Already-active configure() is idempotent
    rt.configure('on', 'en')

    // Conflict threshold on a single attribute node exempts it without tripping global breaker
    for (let i = 0; i < NODE_CONFLICT_THRESHOLD + 1; i += 1) {
      btn.setAttribute('title', 'Copy')
      await Promise.resolve()
    }
    expect(rt.isActive()).toBe(true)

    // Expiring globalConflictNodes entries after CONFLICT_WINDOW_MS
    const btn2 = document.createElement('button')
    btn2.textContent = 'Save'
    document.body.appendChild(btn2)
    await Promise.resolve()
    const tnBtn2 = btn2.firstChild as Text
    tnBtn2.data = 'Save'
    await Promise.resolve()
    tnBtn2.data = 'Save'
    await Promise.resolve()
    vi.advanceTimersByTime(CONFLICT_WINDOW_MS + 50)
    const btn3 = document.createElement('button')
    btn3.textContent = 'Close'
    document.body.appendChild(btn3)
    await Promise.resolve()
    const tnBtn3 = btn3.firstChild as Text
    tnBtn3.data = 'Close'
    await Promise.resolve()
    tnBtn3.data = 'Close'
    await Promise.resolve()

    // Dynamic element childList + text node inside ignored <pre> + characterData unchanged
    const dynBox = document.createElement('div')
    dynBox.textContent = 'Close'
    document.body.appendChild(dynBox)
    const pre = document.createElement('pre')
    document.body.appendChild(pre)
    const preTxt = document.createTextNode('Copy')
    pre.appendChild(preTxt)
    padded.data = '  设置  '
    await Promise.resolve()
    expect(dynBox.textContent).toBe('关闭')
    expect(preTxt.data).toBe('Copy')

    // Missing MutationObserver / navigator graceful fallback
    const origMO = globalThis.MutationObserver
    const origNav = globalThis.navigator
    ;(globalThis as Record<string, unknown>).MutationObserver = undefined
    Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true })
    const rtNoMo = new HostI18nRuntime(document)
    rtNoMo.configure('auto')
    rtNoMo.configure('on', 'en')
    expect(rtNoMo.isActive()).toBe(true)
    rtNoMo.destroy()
    globalThis.MutationObserver = origMO
    Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true })

    rt.destroy()
    rt.configure('on', 'en')
    expect(rt.translateSubtree()).toBe(0)
  })
})
