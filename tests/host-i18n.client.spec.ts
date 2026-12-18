// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CONFLICT_WINDOW_MS,
  HostI18nRuntime,
  NODE_CONFLICT_THRESHOLD,
} from '../src/theme/client/runtime/host-i18n.ts'
import { createPrismDomTasks } from '../src/theme/client/runtime/dom-tasks.ts'
const lifetimeFixtures: HostI18nRuntime[] = []

async function flushDom(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

/** Captures the real Harness markers used in the captured chat and sidebar snapshots. */
const HARNESS_CHAT_FIXTURE = `
  <main data-chat-flow>
    <div data-chat-flow-kind="user" data-chat-turn="1" data-user-message="">
      <div data-slot="conversation.chat.node" style="display: contents;">
        <div class="LOmM4q_userRow">
          <div class="LOmM4q_userStack">
            <div data-message-bubble="" class="_bubble_1sgyj_1">
              <span data-slot="conversation.user.text.node" style="display: contents;">
                <span id="user-prose" class="_plainRun_fbulu_6">Settings</span>
              </span>
            </div>
          </div>
          <span id="user-noncontrol">Save</span>
          <div class="_1KfHza_actions" data-clock="start">
            <span>08:57</span>
            <button id="user-copy" type="button" class="_1KfHza_action" aria-label="Copy">
              <svg width="14" height="14" aria-hidden="true"><use href="#copy"></use></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
    <div data-chat-flow-kind="turn-process" data-chat-turn="1">
      <div data-slot="conversation.chat.node" style="display: contents;">
        <button id="turn-process" type="button" data-turn-process="1" aria-expanded="true">
          <span class="hE4tRW_label">Retry</span>
        </button>
      </div>
    </div>
    <div class="BE0jCW_root">
      <div id="step-body" class="BE0jCW_body" data-step-process-body="true">
        <div id="step-content" class="BE0jCW_content" data-step-process-content="true" data-chat-flow="">
          <span id="step-text">Settings</span>
          <button id="step-button" type="button">Copy</button>
          <pre><code id="step-code">Save</code></pre>
        </div>
      </div>
    </div>
    <div data-chat-flow-kind="assistant-step" data-chat-turn="1" data-chat-group-part="reasoning">
      <div class="xMeOpW_root">
        <div class="xMeOpW_body">
          <div class="VJlF5q_root" data-variant="think" data-state="ok">
            <button id="reasoning-trigger" type="button">Close</button>
            <p id="reasoning-prose">Settings</p>
          </div>
        </div>
      </div>
    </div>
    <div data-chat-flow-kind="assistant-step" data-chat-turn="1" data-chat-group-part="response">
      <div data-slot="conversation.chat.node" style="display: contents;">
        <div class="xMeOpW_root">
          <div class="xMeOpW_body">
            <div class="_markdown_13jw0_5" data-text-interaction-source="">
              <p id="settled-response">Settings</p>
              <p id="settled-response-search">Search</p>
              <p id="settled-response-close">Close</p>
              <pre><code id="response-code">Save</code></pre>
              <span id="response-uri" data-uri="file:///tmp/Search">Search</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div data-chat-flow-kind="assistant-step" data-chat-turn="1" data-chat-group-part="response" data-streaming="true">
      <div class="_markdown_13jw0_5"><p id="streaming-response">Cancel</p></div>
    </div>
    <div data-chat-flow-kind="turn-tail" data-chat-turn="1">
      <div class="cVfUIq_root" data-turn-tail="1" data-actions-reveal="always">
        <div class="_1KfHza_actions" data-clock="end">
          <button id="turn-tail-copy" type="button" aria-label="Copy"><svg aria-hidden="true"></svg></button>
          <button id="turn-tail-search" type="button"><span>Search</span></button>
        </div>
      </div>
    </div>
  </main>
  <aside data-sidebar-root>
    <button id="sidebar-new" type="button" data-sidebar-new-session="">New Session</button>
    <span id="chrome-path" data-file-path="src/Settings.ts">Settings</span>
    <span id="chrome-uri" data-uri="file:///tmp/Settings.ts">Settings</span>
    <pre id="chrome-code">Cancel</pre>
  </aside>
  <div id="composer" contenteditable="true" data-composer-input="true">Copy</div>
  <section id="prism-root" data-ag-prism-root="settings">
    <button type="button">Save</button>
    <span>Settings</span>
  </section>
`

describe('ui-prism non-invasive host UI zh-CN localization', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
  })

  afterEach(() => {
    for (const runtime of lifetimeFixtures.splice(0)) runtime.destroy()
    vi.restoreAllMocks()
    vi.useRealTimers()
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
    try {
      Object.defineProperty(navigator, 'language', { value: 'tr-TR', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: ['tr-TR'], configurable: true })
      document.documentElement.lang = 'en-US'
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

  it('protects Harness content regions while translating real turn, user-action, and sidebar controls', () => {
    document.body.innerHTML = HARNESS_CHAT_FIXTURE
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(document.querySelector('#user-prose')?.textContent).toBe('Settings')
    expect(document.querySelector('#user-noncontrol')?.textContent).toBe('Save')
    expect(document.querySelector('#user-copy')?.getAttribute('aria-label')).toBe('复制')
    expect(document.querySelector('#turn-process')?.textContent?.trim()).toBe('重试')
    expect(document.querySelector('#turn-tail-copy')?.getAttribute('aria-label')).toBe('复制')
    expect(document.querySelector('#turn-tail-search')?.textContent).toBe('搜索')
    expect(document.querySelector('#sidebar-new')?.textContent).toBe('新建会话')

    for (const selector of [
      '#step-text',
      '#step-code',
      '#reasoning-trigger',
      '#reasoning-prose',
      '#settled-response',
      '#settled-response-search',
      '#settled-response-close',
      '#response-code',
      '#response-uri',
      '#streaming-response',
      '#chrome-path',
      '#chrome-uri',
      '#chrome-code',
      '#composer',
      '#prism-root button',
      '#prism-root span',
    ]) {
      expect(document.querySelector(selector)?.textContent, selector).not.toMatch(/设置|搜索|关闭|复制|取消|保存/)
    }
    expect(document.querySelector('#step-text')?.textContent).toBe('Settings')
    expect(document.querySelector('#step-button')?.textContent).toBe('复制')
    expect(document.querySelector('#reasoning-trigger')?.textContent).toBe('Close')
    expect(document.querySelector('#settled-response')?.textContent).toBe('Settings')
    expect(document.querySelector('#settled-response-search')?.textContent).toBe('Search')
    expect(document.querySelector('#streaming-response')?.textContent).toBe('Cancel')
    expect(document.querySelector('#chrome-path')?.textContent).toBe('Settings')
    expect(document.querySelector('#chrome-uri')?.textContent).toBe('Settings')
    expect(document.querySelector('#chrome-code')?.textContent).toBe('Cancel')
    expect(document.querySelector('#composer')?.textContent).toBe('Copy')
    expect(document.querySelector('#prism-root button')?.textContent).toBe('Save')
    expect(document.querySelector('#prism-root span')?.textContent).toBe('Settings')

    for (const selector of [
      '#step-body',
      '#step-content',
      '#reasoning-prose',
      '#settled-response',
      '#streaming-response',
      '#composer',
      '#prism-root',
    ]) {
      expect(runtime.translateSubtree(document.querySelector(selector) as Element), selector).toBe(0)
    }

    runtime.destroy()
    expect(document.querySelector('#user-copy')?.getAttribute('aria-label')).toBe('Copy')
    expect(document.querySelector('#turn-process')?.textContent?.trim()).toBe('Retry')
    expect(document.querySelector('#turn-tail-copy')?.getAttribute('aria-label')).toBe('Copy')
    expect(document.querySelector('#turn-tail-search')?.textContent).toBe('Search')
    expect(document.querySelector('#sidebar-new')?.textContent).toBe('New Session')
    expect(document.querySelector('#step-button')?.textContent).toBe('Copy')
  })

  it('applies Harness boundary classification to dynamic insertions and nodes moved into protected regions', async () => {
    const chat = document.createElement('main')
    chat.setAttribute('data-chat-flow', '')
    const user = document.createElement('div')
    user.setAttribute('data-chat-flow-kind', 'user')
    user.setAttribute('data-user-message', '')
    const bubble = document.createElement('div')
    bubble.setAttribute('data-message-bubble', '')
    const bubbleText = document.createElement('span')
    bubbleText.textContent = 'Settings'
    bubble.append(bubbleText)
    user.append(bubble)
    const tail = document.createElement('div')
    tail.setAttribute('data-turn-tail', '1')
    chat.append(user, tail)
    document.body.append(chat)

    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    const response = document.createElement('div')
    response.setAttribute('data-chat-group-part', 'response')
    response.innerHTML = '<div class="_markdown_13jw0_5"><p id="dynamic-response">Settings</p><button id="dynamic-response-control">Copy</button></div>'
    chat.append(response)
    const process = document.createElement('button')
    process.setAttribute('data-turn-process', '1')
    process.textContent = 'Retry'
    chat.append(process)
    const tailButton = document.createElement('button')
    tailButton.setAttribute('aria-label', 'Copy')
    tail.append(tailButton)
    const userButton = document.createElement('button')
    userButton.setAttribute('aria-label', 'Close')
    user.append(userButton)
    const userNonControl = document.createElement('span')
    userNonControl.textContent = 'Save'
    user.append(userNonControl)
    await flushDom()

    expect(document.querySelector('#dynamic-response')?.textContent).toBe('Settings')
    expect(document.querySelector('#dynamic-response-control')?.textContent).toBe('Copy')
    expect(process.textContent).toBe('重试')
    expect(tailButton.getAttribute('aria-label')).toBe('复制')
    expect(userButton.getAttribute('aria-label')).toBe('关闭')
    expect(userNonControl.textContent).toBe('Save')

    const responseText = document.createTextNode('Search')
    response.firstElementChild?.append(responseText)
    const stepBody = document.createElement('div')
    stepBody.setAttribute('data-step-process-body', 'true')
    stepBody.innerHTML = '<span id="dynamic-step-text">Save</span><button id="dynamic-step-button">Copy</button>'
    chat.append(stepBody)
    const reasoning = document.createElement('div')
    reasoning.setAttribute('data-chat-group-part', 'reasoning')
    reasoning.innerHTML = '<span id="dynamic-reasoning-text">Close</span><button id="dynamic-reasoning-button">Settings</button>'
    chat.append(reasoning)
    await flushDom()

    expect(responseText.data).toBe('Search')
    expect(document.querySelector('#dynamic-step-text')?.textContent).toBe('Save')
    expect(document.querySelector('#dynamic-step-button')?.textContent).toBe('复制')
    expect(document.querySelector('#dynamic-reasoning-text')?.textContent).toBe('Close')
    expect(document.querySelector('#dynamic-reasoning-button')?.textContent).toBe('Settings')

    const movable = document.createElement('button')
    movable.textContent = 'Copy'
    tail.append(movable)
    await flushDom()
    expect(movable.textContent).toBe('复制')
    response.append(movable)
    await flushDom()
    expect(movable.textContent).toBe('Copy')

    runtime.destroy()
    expect(process.textContent).toBe('Retry')
    expect(tailButton.getAttribute('aria-label')).toBe('Copy')
    expect(userButton.getAttribute('aria-label')).toBe('Close')
  })

  it('translates only placeholders on safe Harness inputs/textareas and localizes aria-description on chrome controls', () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <div data-search-seat>
          <input id="sidebar-search" type="search" placeholder="Search" value="Settings"
            title="Save" aria-label="Search" aria-description="Settings" data-tooltip="Close">
        </div>
        <button id="search-close" type="button" title="Search" aria-label="Search"
          aria-description="Open Settings" data-tooltip="Copy">Close</button>
        <img id="sidebar-icon" alt="Settings">
      </aside>
      <dialog data-settings-panel open>
        <textarea id="settings-note" placeholder="Search" title="Settings" aria-label="Save"
          aria-description="Settings">Settings</textarea>
        <button id="settings-copy" type="button" aria-description="Save">Copy</button>
        <div id="settings-toolbar" role="toolbar" aria-description="Close" title="Open Settings">Settings</div>
      </dialog>
    `
    const search = document.querySelector<HTMLInputElement>('#sidebar-search')!
    search.value = 'Draft Settings'
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(search.getAttribute('placeholder')).toBe('搜索')
    expect(search.value).toBe('Draft Settings')
    expect(search.getAttribute('value')).toBe('Settings')
    expect(search.getAttribute('title')).toBe('Save')
    expect(search.getAttribute('aria-label')).toBe('Search')
    expect(search.getAttribute('aria-description')).toBe('Settings')
    expect(search.getAttribute('data-tooltip')).toBe('Close')

    const note = document.querySelector<HTMLTextAreaElement>('#settings-note')!
    expect(note.getAttribute('placeholder')).toBe('搜索')
    expect(note.value).toBe('Settings')
    expect(note.defaultValue).toBe('Settings')
    expect(note.textContent).toBe('Settings')
    expect(note.getAttribute('title')).toBe('Settings')
    expect(note.getAttribute('aria-label')).toBe('Save')
    expect(note.getAttribute('aria-description')).toBe('Settings')

    expect(document.querySelector('#search-close')?.textContent).toBe('关闭')
    expect(document.querySelector('#search-close')?.getAttribute('title')).toBe('搜索')
    expect(document.querySelector('#search-close')?.getAttribute('aria-label')).toBe('搜索')
    expect(document.querySelector('#search-close')?.getAttribute('aria-description')).toBe('打开设置')
    expect(document.querySelector('#search-close')?.getAttribute('data-tooltip')).toBe('复制')
    expect(document.querySelector('#settings-copy')?.textContent).toBe('复制')
    expect(document.querySelector('#settings-copy')?.getAttribute('aria-description')).toBe('保存')
    expect(document.querySelector('#settings-toolbar')?.textContent).toBe('设置')
    expect(document.querySelector('#settings-toolbar')?.getAttribute('aria-description')).toBe('关闭')
    expect(document.querySelector('#settings-toolbar')?.getAttribute('title')).toBe('打开设置')
    expect(document.querySelector('#sidebar-icon')?.getAttribute('alt')).toBe('设置')

    runtime.destroy()
    expect(search.getAttribute('placeholder')).toBe('Search')
    expect(search.value).toBe('Draft Settings')
    expect(search.getAttribute('value')).toBe('Settings')
    expect(note.getAttribute('placeholder')).toBe('Search')
    expect(note.textContent).toBe('Settings')
    expect(document.querySelector('#search-close')?.textContent).toBe('Close')
    expect(document.querySelector('#search-close')?.getAttribute('aria-description')).toBe('Open Settings')
    expect(document.querySelector('#settings-copy')?.getAttribute('aria-description')).toBe('Save')
    expect(document.querySelector('#settings-toolbar')?.getAttribute('aria-description')).toBe('Close')
    expect(document.querySelector('#sidebar-icon')?.getAttribute('alt')).toBe('Settings')
  })

  it('keeps composer, contenteditable, protected conversation, Prism, and external boundaries intact for placeholders and attributes', async () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <button id="sidebar-settings" type="button" aria-description="Open Settings">Settings</button>
      </aside>
      <div data-composer-card>
        <input id="composer-input" placeholder="Search" value="Settings" title="Save" aria-description="Settings">
        <textarea id="composer-textarea" placeholder="Search" aria-description="Settings">Settings</textarea>
        <button id="composer-send" type="button" aria-description="Open Settings">Send</button>
      </div>
      <div id="editable-root" contenteditable="true" aria-description="Settings" title="Save">
        <input id="editable-input" placeholder="Search" aria-description="Settings">
        <span>Copy</span>
      </div>
      <div data-chat-group-part="response">
        <input id="response-input" placeholder="Search" aria-description="Save">
        <button id="response-button" type="button" aria-description="Close">Copy</button>
      </div>
      <div data-chat-group-part="response" data-streaming="true">
        <textarea id="streaming-input" placeholder="Search" aria-description="Save"></textarea>
      </div>
      <div data-step-process-body>
        <div data-step-process-content>
          <input id="step-input" placeholder="Search" aria-description="Save">
          <button id="step-button" type="button" aria-description="Close">Copy</button>
        </div>
      </div>
      <div data-chat-group-part="reasoning">
        <textarea id="reasoning-input" placeholder="Search" aria-description="Settings"></textarea>
        <span>Settings</span>
      </div>
      <div data-user-message>
        <span id="user-text">Settings</span>
        <input id="user-input" placeholder="Search" aria-description="Settings">
        <button id="user-copy" type="button" aria-label="Copy" aria-description="Close">Copy</button>
      </div>
      <section data-ag-prism-root="settings">
        <input id="prism-input" placeholder="Search" aria-description="Settings">
        <button id="prism-button" type="button" aria-description="Save">Copy</button>
      </section>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    // Real chrome controls remain translatable.
    expect(document.querySelector('#sidebar-settings')?.textContent).toBe('设置')
    expect(document.querySelector('#sidebar-settings')?.getAttribute('aria-description')).toBe('打开设置')
    expect(document.querySelector('#composer-send')?.textContent).toBe('发送')
    expect(document.querySelector('#composer-send')?.getAttribute('aria-description')).toBe('打开设置')
    expect(document.querySelector('#user-copy')?.textContent).toBe('复制')
    expect(document.querySelector('#user-copy')?.getAttribute('aria-label')).toBe('复制')
    expect(document.querySelector('#user-copy')?.getAttribute('aria-description')).toBe('关闭')

    for (const selector of [
      '#composer-input',
      '#composer-textarea',
      '#editable-input',
      '#response-input',
      '#streaming-input',
      '#step-input',
      '#reasoning-input',
      '#user-input',
      '#prism-input',
    ]) {
      expect(document.querySelector(selector)?.getAttribute('placeholder'), selector).toBe('Search')
    }
    for (const [selector, expected] of [
      ['#composer-input', 'Settings'],
      ['#composer-textarea', 'Settings'],
      ['#editable-root', 'Settings'],
      ['#editable-input', 'Settings'],
      ['#response-input', 'Save'],
      ['#response-button', 'Close'],
      ['#streaming-input', 'Save'],
      ['#step-input', 'Save'],
      ['#step-button', '关闭'],
      ['#reasoning-input', 'Settings'],
      ['#user-input', 'Settings'],
      ['#prism-input', 'Settings'],
      ['#prism-button', 'Save'],
    ] as const) {
      expect(document.querySelector(selector)?.getAttribute('aria-description'), selector).toBe(expected)
    }
    expect(document.querySelector('#composer-input')?.getAttribute('title')).toBe('Save')
    expect(document.querySelector('#composer-input')?.getAttribute('value')).toBe('Settings')
    expect(document.querySelector('#composer-textarea')?.textContent).toBe('Settings')
    expect(document.querySelector('#editable-root')?.textContent?.trim()).toBe('Copy')
    expect(document.querySelector('#response-button')?.textContent).toBe('Copy')
    expect(document.querySelector('#step-button')?.textContent).toBe('复制')
    expect(document.querySelector('#user-text')?.textContent).toBe('Settings')
    expect(document.querySelector('#prism-button')?.textContent).toBe('Copy')

    // Externally-owned subtrees are skipped even before the delayed marker recheck yields.
    const external = document.createElement('div')
    external.setAttribute('data-host-i18n-external', '1')
    external.innerHTML = `
      <input id="external-input" placeholder="Search" aria-description="Settings">
      <button id="external-button" type="button" aria-description="Open Settings">Copy</button>
    `
    document.body.append(external)
    await flushDom()
    expect(document.querySelector('#external-input')?.getAttribute('placeholder')).toBe('Search')
    expect(document.querySelector('#external-input')?.getAttribute('aria-description')).toBe('Settings')
    expect(document.querySelector('#external-button')?.getAttribute('aria-description')).toBe('Open Settings')
    expect(document.querySelector('#external-button')?.textContent).toBe('Copy')

    vi.advanceTimersByTime(450)
    expect(runtime.isActive()).toBe(false)
    expect(runtime.getYieldReason()).toBe('delayed-external-450ms')
    expect(document.querySelector('#sidebar-settings')?.textContent).toBe('Settings')
  })

  it('tracks dynamically inserted placeholders, placeholder updates, and non-placeholder native input mutations', async () => {
    document.body.innerHTML = '<aside data-sidebar-root></aside>'
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    const seat = document.createElement('div')
    seat.setAttribute('data-search-seat', '')
    seat.innerHTML = `
      <input id="dyn-input" placeholder="Search" value="Settings"
        title="Save" aria-label="Search" aria-description="Settings" data-tooltip="Close">
      <textarea id="dyn-textarea" placeholder="Search"
        title="Settings" aria-label="Save" aria-description="Settings">Settings</textarea>
    `
    document.querySelector('aside')?.append(seat)
    await flushDom()

    const input = document.querySelector<HTMLInputElement>('#dyn-input')!
    const textarea = document.querySelector<HTMLTextAreaElement>('#dyn-textarea')!
    expect(input.getAttribute('placeholder')).toBe('搜索')
    expect(input.value).toBe('Settings')
    expect(input.getAttribute('title')).toBe('Save')
    expect(input.getAttribute('aria-label')).toBe('Search')
    expect(input.getAttribute('aria-description')).toBe('Settings')
    expect(input.getAttribute('data-tooltip')).toBe('Close')
    expect(textarea.getAttribute('placeholder')).toBe('搜索')
    expect(textarea.textContent).toBe('Settings')
    expect(textarea.getAttribute('title')).toBe('Settings')
    expect(textarea.getAttribute('aria-label')).toBe('Save')
    expect(textarea.getAttribute('aria-description')).toBe('Settings')

    input.setAttribute('placeholder', 'Settings')
    textarea.setAttribute('placeholder', 'Save')
    await flushDom()
    expect(input.getAttribute('placeholder')).toBe('设置')
    expect(textarea.getAttribute('placeholder')).toBe('保存')

    input.setAttribute('placeholder', 'Type here')
    await flushDom()
    expect(input.getAttribute('placeholder')).toBe('Type here')
    input.setAttribute('placeholder', 'Copy')
    await flushDom()
    expect(input.getAttribute('placeholder')).toBe('复制')

    input.value = 'Draft Settings'
    input.setAttribute('title', 'Close')
    input.setAttribute('aria-label', 'Settings')
    input.setAttribute('aria-description', 'Save')
    input.setAttribute('data-tooltip', 'Copy')
    textarea.value = 'Draft Note'
    textarea.setAttribute('title', 'Search')
    textarea.setAttribute('aria-label', 'Close')
    textarea.setAttribute('aria-description', 'Settings')
    await flushDom()
    expect(input.value).toBe('Draft Settings')
    expect(input.getAttribute('value')).toBe('Settings')
    expect(input.getAttribute('title')).toBe('Close')
    expect(input.getAttribute('aria-label')).toBe('Settings')
    expect(input.getAttribute('aria-description')).toBe('Save')
    expect(input.getAttribute('data-tooltip')).toBe('Copy')
    expect(input.getAttribute('placeholder')).toBe('复制')
    expect(textarea.value).toBe('Draft Note')
    expect(textarea.textContent).toBe('Settings')
    expect(textarea.getAttribute('title')).toBe('Search')
    expect(textarea.getAttribute('aria-label')).toBe('Close')
    expect(textarea.getAttribute('aria-description')).toBe('Settings')
    expect(textarea.getAttribute('placeholder')).toBe('保存')

    const chromeButton = document.createElement('button')
    chromeButton.id = 'dyn-chrome'
    chromeButton.setAttribute('aria-description', 'Open Settings')
    chromeButton.textContent = 'Copy'
    seat.append(chromeButton)
    await flushDom()
    expect(chromeButton.getAttribute('aria-description')).toBe('打开设置')
    expect(chromeButton.textContent).toBe('复制')
    chromeButton.setAttribute('aria-description', 'Close')
    await flushDom()
    expect(chromeButton.getAttribute('aria-description')).toBe('关闭')

    runtime.destroy()
    expect(input.getAttribute('placeholder')).toBe('Copy')
    expect(input.value).toBe('Draft Settings')
    expect(input.getAttribute('title')).toBe('Close')
    expect(input.getAttribute('aria-description')).toBe('Save')
    expect(textarea.getAttribute('placeholder')).toBe('Save')
    expect(textarea.textContent).toBe('Settings')
    expect(textarea.getAttribute('aria-description')).toBe('Settings')
    expect(chromeButton.getAttribute('aria-description')).toBe('Close')
    expect(chromeButton.textContent).toBe('Copy')
  })

  it('restores translated placeholders when controls move into protected or composer regions', async () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <div id="search-seat" data-search-seat>
          <input id="movable-input" placeholder="Search" value="Settings">
          <textarea id="movable-textarea" placeholder="Save">Settings</textarea>
        </div>
      </aside>
      <div id="response-region" data-chat-group-part="response"></div>
      <div id="composer-region" data-composer-card></div>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')
    const input = document.querySelector<HTMLInputElement>('#movable-input')!
    const textarea = document.querySelector<HTMLTextAreaElement>('#movable-textarea')!
    expect(input.getAttribute('placeholder')).toBe('搜索')
    expect(textarea.getAttribute('placeholder')).toBe('保存')

    document.querySelector('#response-region')!.append(input)
    document.querySelector('#composer-region')!.append(textarea)
    await flushDom()
    expect(input.getAttribute('placeholder')).toBe('Search')
    expect(input.value).toBe('Settings')
    expect(textarea.getAttribute('placeholder')).toBe('Save')
    expect(textarea.textContent).toBe('Settings')

    document.querySelector('#search-seat')!.append(input, textarea)
    await flushDom()
    expect(input.getAttribute('placeholder')).toBe('搜索')
    expect(textarea.getAttribute('placeholder')).toBe('保存')

    runtime.destroy()
    expect(input.getAttribute('placeholder')).toBe('Search')
    expect(textarea.getAttribute('placeholder')).toBe('Save')
  })

  it('translates anchored zh-CN chrome patterns and preserves surrounding whitespace', () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <span id="pattern-thought">Thought for 23s</span>
        <div data-turn-process><span id="pattern-worked">Worked for 12s</span></div>
        <span id="pattern-worked-m">Worked for 1m 2s</span>
        <span id="pattern-files">3 files changed</span>
        <span id="pattern-step">Step 2 of 5</span>
        <span id="pattern-subagents">3 active subagents</span>
        <span id="pattern-minutes">5 minutes ago</span>
        <span id="pattern-padded">  Worked for 12s  </span>
        <span id="pattern-unrelated">3 files open</span>
      </aside>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(document.querySelector('#pattern-thought')?.textContent).toBe('已思考 23 秒')
    expect(document.querySelector('#pattern-worked')?.textContent).toBe('已运行 12 秒')
    expect(document.querySelector('#pattern-worked-m')?.textContent).toBe('已运行 1 分 2 秒')
    expect(document.querySelector('#pattern-files')?.textContent).toBe('3 个文件已修改')
    expect(document.querySelector('#pattern-step')?.textContent).toBe('第 2 步（共 5 步）')
    expect(document.querySelector('#pattern-subagents')?.textContent).toBe('3 个运行中的子智能体')
    expect(document.querySelector('#pattern-minutes')?.textContent).toBe('5 分钟前')
    expect(document.querySelector('#pattern-padded')?.textContent).toBe('  已运行 12 秒  ')
    expect(document.querySelector('#pattern-unrelated')?.textContent).toBe('3 files open')

    runtime.destroy()
    expect(document.querySelector('#pattern-thought')?.textContent).toBe('Thought for 23s')
    expect(document.querySelector('#pattern-worked-m')?.textContent).toBe('Worked for 1m 2s')
    expect(document.querySelector('#pattern-padded')?.textContent).toBe('  Worked for 12s  ')
  })

  it('updates anchored timer chrome in place and restores the latest native value', async () => {
    document.body.innerHTML = '<div data-turn-process><button id="worked-timer" type="button">Worked for 12s</button></div>'
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')
    const timer = document.querySelector('#worked-timer')!
    const text = timer.firstChild as Text
    expect(timer.textContent).toBe('已运行 12 秒')

    text.data = 'Worked for 13s'
    await flushDom()
    expect(timer.textContent).toBe('已运行 13 秒')

    text.data = 'Worked for 1m 2s'
    await flushDom()
    expect(timer.textContent).toBe('已运行 1 分 2 秒')
    vi.advanceTimersByTime(1200)
    expect(runtime.isActive()).toBe(true)
    expect(runtime.getYieldReason()).toBeNull()

    runtime.destroy()
    expect(timer.textContent).toBe('Worked for 1m 2s')
  })

  it('leaves anchored patterns untouched inside protected regions and selects Turkish patterns', () => {
    document.body.innerHTML = `
      <main data-chat-flow>
        <div data-chat-group-part="response" title="Thought for 23s">
          <span id="response-pattern">Worked for 12s</span>
          <button id="response-pattern-button" type="button">3 files changed</button>
        </div>
        <div data-chat-group-part="response" data-streaming="true"><span id="streaming-pattern">Worked for 12s</span></div>
        <div data-step-process-body><span id="step-pattern">Step 2 of 5</span></div>
        <div data-chat-group-part="reasoning"><span id="reasoning-pattern">5 minutes ago</span></div>
        <div data-user-message><span id="user-pattern">3 active subagents</span></div>
      </main>
      <aside data-sidebar-root>
        <button id="chrome-pattern" type="button">Worked for 12s</button>
        <button id="tr-worked" type="button">Worked for 12s</button>
        <button id="tr-thought" type="button">Thought for 1m 2s</button>
      </aside>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')
    expect(document.querySelector('#response-pattern')?.textContent).toBe('Worked for 12s')
    expect(document.querySelector('#response-pattern-button')?.textContent).toBe('3 files changed')
    expect(document.querySelector('#streaming-pattern')?.textContent).toBe('Worked for 12s')
    expect(document.querySelector('#step-pattern')?.textContent).toBe('Step 2 of 5')
    expect(document.querySelector('#reasoning-pattern')?.textContent).toBe('5 minutes ago')
    expect(document.querySelector('#user-pattern')?.textContent).toBe('3 active subagents')
    expect(document.querySelector('[data-chat-group-part="response"]')?.getAttribute('title')).toBe('Thought for 23s')
    expect(document.querySelector('#chrome-pattern')?.textContent).toBe('已运行 12 秒')
    runtime.destroy()

    const turkish = new HostI18nRuntime(document)
    lifetimeFixtures.push(turkish)
    turkish.configure('auto', 'tr_TR@legacy')
    expect(turkish.isActive()).toBe(true)
    expect(document.querySelector('#tr-worked')?.textContent).toBe('12 sn çalıştı')
    expect(document.querySelector('#tr-thought')?.textContent).toBe('1 dk 2 sn düşündü')
    turkish.destroy()
    expect(document.querySelector('#tr-worked')?.textContent).toBe('Worked for 12s')
    expect(document.querySelector('#tr-thought')?.textContent).toBe('Thought for 1m 2s')
  })

  it('translates beta.10 time, status, countdown, and exact-label punctuation chrome', () => {
    document.body.innerHTML = `
      <main data-chat-flow>
        <div data-chat-flow-kind="turn-process" data-chat-turn="1">
          <button data-turn-process="1" type="button">
            <span id="thought-short">Thought for less than a second</span>
            <span id="worked-days">Worked for 1d 2h 3m</span>
            <span id="stopped-days">Stopped after 2d 3h 4m</span>
            <span id="stopped-hms">Stopped after 1h 2m 3.5s</span>
            <span id="stopped-seconds">Stopped after 12s</span>
            <span id="timed-seconds">Timed 30 seconds</span>
            <span id="timed-minutes">Timed 5 minutes</span>
          </button>
        </div>
        <div data-turn-tail="1">
          <span id="just-now">Just now</span>
          <span id="weeks-ago">2 weeks ago</span>
          <span id="months-ago">3 months ago</span>
          <span id="years-ago">1 year ago</span>
          <span id="compact-ago">5m ago</span>
          <span id="compact-hours-ago">2h ago</span>
        </div>
        <div data-chat-running>
          <span id="resets-dhm">Resets in 5d 23h 12m</span>
          <span id="resets-hm-dot">Resets in 2h 35m.</span>
          <span id="resets-h">Resets in 4h</span>
          <span id="refreshes-m">Refreshes in 10m</span>
          <span id="resets-soon">Resets soon</span>
          <span id="refreshes-soon">Refreshes soon.</span>
          <span id="resets-lt">Resets in < 1m</span>
          <span id="resets-less">Resets in less than a minute</span>
          <span id="resets-few">Resets in a few seconds</span>
          <span id="timer-expired">Timer has expired</span>
        </div>
      </main>
      <aside data-sidebar-root>
        <span id="padded-reset">  Resets in 2h 35m  </span>
        <span id="unanchored-reset">Prefix Resets in 2h 35m</span>
        <span id="unrelated-status">Stopped after soon</span>
        <button id="punct-colon" type="button">Settings:</button>
        <button id="punct-ellipsis" type="button">Settings...</button>
        <button id="punct-question" type="button">Cancel?</button>
        <button id="punct-bang" type="button">Save!</button>
        <button id="hotkey-unsupported" type="button">Open Settings (Ctrl+,)</button>
      </aside>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(document.querySelector('#thought-short')?.textContent).toBe('已思考不足 1 秒')
    expect(document.querySelector('#worked-days')?.textContent).toBe('已工作 1 天 2 小时 3 分钟')
    expect(document.querySelector('#stopped-days')?.textContent).toBe('在 2 天 3 小时 4 分钟后停止')
    expect(document.querySelector('#stopped-hms')?.textContent).toBe('在 1 小时 2 分 3.5 秒后停止')
    expect(document.querySelector('#stopped-seconds')?.textContent).toBe('在 12 秒后停止')
    expect(document.querySelector('#timed-seconds')?.textContent).toBe('已计时 30 秒')
    expect(document.querySelector('#timed-minutes')?.textContent).toBe('已计时 5 分钟')
    expect(document.querySelector('#just-now')?.textContent).toBe('刚刚')
    expect(document.querySelector('#weeks-ago')?.textContent).toBe('2 周前')
    expect(document.querySelector('#months-ago')?.textContent).toBe('3 个月前')
    expect(document.querySelector('#years-ago')?.textContent).toBe('1 年前')
    expect(document.querySelector('#compact-ago')?.textContent).toBe('5 分钟前')
    expect(document.querySelector('#compact-hours-ago')?.textContent).toBe('2 小时前')
    expect(document.querySelector('#resets-dhm')?.textContent).toBe('5 天 23 小时 12 分钟后重置')
    expect(document.querySelector('#resets-hm-dot')?.textContent).toBe('2 小时 35 分钟后重置.')
    expect(document.querySelector('#resets-h')?.textContent).toBe('4 小时后重置')
    expect(document.querySelector('#refreshes-m')?.textContent).toBe('10 分钟后重置刷新')
    expect(document.querySelector('#resets-soon')?.textContent).toBe('即将重置')
    expect(document.querySelector('#refreshes-soon')?.textContent).toBe('即将重置刷新.')
    expect(document.querySelector('#resets-lt')?.textContent).toBe('不到 1 分钟后重置')
    expect(document.querySelector('#resets-less')?.textContent).toBe('不到 1 分钟后重置')
    expect(document.querySelector('#resets-few')?.textContent).toBe('几秒后重置')
    expect(document.querySelector('#timer-expired')?.textContent).toBe('定时器已到期')
    expect(document.querySelector('#padded-reset')?.textContent).toBe('  2 小时 35 分钟后重置  ')
    expect(document.querySelector('#unanchored-reset')?.textContent).toBe('Prefix Resets in 2h 35m')
    expect(document.querySelector('#unrelated-status')?.textContent).toBe('Stopped after soon')
    expect(document.querySelector('#punct-colon')?.textContent).toBe('设置：')
    expect(document.querySelector('#punct-ellipsis')?.textContent).toBe('设置...')
    expect(document.querySelector('#punct-question')?.textContent).toBe('取消?')
    expect(document.querySelector('#punct-bang')?.textContent).toBe('保存!')
    expect(document.querySelector('#hotkey-unsupported')?.textContent).toBe('打开设置 (Ctrl+,)')

    runtime.destroy()
    expect(document.querySelector('#stopped-days')?.textContent).toBe('Stopped after 2d 3h 4m')
    expect(document.querySelector('#resets-hm-dot')?.textContent).toBe('Resets in 2h 35m.')
    expect(document.querySelector('#padded-reset')?.textContent).toBe('  Resets in 2h 35m  ')
    expect(document.querySelector('#punct-colon')?.textContent).toBe('Settings:')
    expect(document.querySelector('#refreshes-soon')?.textContent).toBe('Refreshes soon.')
    expect(document.querySelector('#hotkey-unsupported')?.textContent).toBe('Open Settings (Ctrl+,)')
  })

  it('translates beta.10 plural, count, and running-status chrome patterns', () => {
    document.body.innerHTML = `
      <main data-chat-flow>
        <div data-turn-process>
          <span id="insertion-one">1 insertion(+)</span>
          <span id="insertions-many">12 insertions(+)</span>
          <span id="deletion-one">1 deletion(-)</span>
          <span id="deletions-many">4 deletions(-)</span>
          <span id="created-files">Created 2 files</span>
          <span id="modified-file">Modified 1 file</span>
          <span id="explored-files">Explored 4 files</span>
          <span id="ran-command">Ran 1 command</span>
          <span id="task-running">Task 1 running</span>
          <span id="tasks-running">2 tasks running</span>
          <span id="agents-running">3 agents running</span>
          <span id="subagent-running">1 subagent running</span>
          <span id="subagents-running">2 subagents running</span>
          <span id="active-conversation">1 active conversation</span>
          <span id="active-conversations">4 active conversations</span>
          <span id="subagent-paren">(2 subagents)</span>
          <span id="subagent-count">3 subagents</span>
          <span id="turn-of">Turn 2 of 5</span>
          <span id="turn-single">Turn 3</span>
          <span id="turns">4 turns</span>
          <span id="models-selected">3 models selected</span>
          <span id="selected">2 selected</span>
          <span id="commits-push">2 commits to push</span>
          <span id="commit-pull">1 commit to pull</span>
          <span id="tools-enabled">4 tools enabled</span>
          <span id="tool-disabled">1 tool disabled</span>
          <span id="see-all-paren">See all (12)</span>
          <span id="see-all-plain">See all 5</span>
          <span id="unchanged-files">3 files open</span>
          <span id="unchanged-tools">3 tools</span>
        </div>
      </main>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(document.querySelector('#insertion-one')?.textContent).toBe('1 行新增(+)')
    expect(document.querySelector('#insertions-many')?.textContent).toBe('12 行新增(+)')
    expect(document.querySelector('#deletion-one')?.textContent).toBe('1 行删除(-)')
    expect(document.querySelector('#deletions-many')?.textContent).toBe('4 行删除(-)')
    expect(document.querySelector('#created-files')?.textContent).toBe('已创建 2 个文件')
    expect(document.querySelector('#modified-file')?.textContent).toBe('已修改 1 个文件')
    expect(document.querySelector('#explored-files')?.textContent).toBe('已探索 4 个文件')
    expect(document.querySelector('#ran-command')?.textContent).toBe('已运行 1 个命令')
    expect(document.querySelector('#task-running')?.textContent).toBe('正在运行任务 1')
    expect(document.querySelector('#tasks-running')?.textContent).toBe('2 个运行中的任务')
    expect(document.querySelector('#agents-running')?.textContent).toBe('3 个运行中的智能体')
    expect(document.querySelector('#subagent-running')?.textContent).toBe('1 个运行中的子智能体')
    expect(document.querySelector('#subagents-running')?.textContent).toBe('2 个运行中的子智能体')
    expect(document.querySelector('#active-conversation')?.textContent).toBe('1 个活跃会话')
    expect(document.querySelector('#active-conversations')?.textContent).toBe('4 个活跃会话')
    expect(document.querySelector('#subagent-paren')?.textContent).toBe('(2 个子智能体)')
    expect(document.querySelector('#subagent-count')?.textContent).toBe('3 个子智能体')
    expect(document.querySelector('#turn-of')?.textContent).toBe('第 2 轮（共 5 轮）')
    expect(document.querySelector('#turn-single')?.textContent).toBe('第 3 轮')
    expect(document.querySelector('#turns')?.textContent).toBe('4 个轮次')
    expect(document.querySelector('#models-selected')?.textContent).toBe('已选择 3 个模型')
    expect(document.querySelector('#selected')?.textContent).toBe('已选 2 项')
    expect(document.querySelector('#commits-push')?.textContent).toBe('2 个待推送的提交')
    expect(document.querySelector('#commit-pull')?.textContent).toBe('1 个待拉取的提交')
    expect(document.querySelector('#tools-enabled')?.textContent).toBe('已启用 4 个工具')
    expect(document.querySelector('#tool-disabled')?.textContent).toBe('已禁用 1 个工具')
    expect(document.querySelector('#see-all-paren')?.textContent).toBe('查看全部 (12)')
    expect(document.querySelector('#see-all-plain')?.textContent).toBe('查看全部 5 项')
    expect(document.querySelector('#unchanged-files')?.textContent).toBe('3 files open')
    expect(document.querySelector('#unchanged-tools')?.textContent).toBe('3 个工具')

    runtime.destroy()
    expect(document.querySelector('#insertions-many')?.textContent).toBe('12 insertions(+)')
    expect(document.querySelector('#turn-of')?.textContent).toBe('Turn 2 of 5')
    expect(document.querySelector('#subagent-paren')?.textContent).toBe('(2 subagents)')
    expect(document.querySelector('#unchanged-tools')?.textContent).toBe('3 tools')
  })

  it('localizes pattern-bearing aria-description, tooltips, and labels on chrome only', () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <button id="pattern-attrs" type="button"
          aria-description="Resets in 2h 35m"
          data-tooltip="Stopped after 12s"
          title="3 files changed"
          aria-label="Turn 2 of 5">Copy</button>
        <img id="pattern-alt" alt="2 weeks ago">
        <div data-search-seat>
          <input id="pattern-input" type="search" placeholder="Search" value="2 weeks ago"
            aria-description="Resets in 2h 35m" data-tooltip="Stopped after 12s">
        </div>
      </aside>
      <main data-chat-flow>
        <div data-chat-group-part="response">
          <button id="response-pattern-attrs" type="button"
            aria-description="Resets in 2h 35m"
            data-tooltip="Stopped after 12s"
            title="3 files changed">Copy</button>
          <span id="response-punct">Settings:</span>
        </div>
        <div data-chat-group-part="response" data-streaming="true">
          <span id="streaming-pattern-text">Stopped after 12s</span>
        </div>
        <div data-step-process-body>
          <span id="step-pattern-text">Timed 30 seconds</span>
          <button id="step-pattern-button" type="button" aria-description="Resets in 2h 35m">Copy</button>
        </div>
        <div data-chat-group-part="reasoning">
          <span id="reasoning-pattern-text">Turn 2 of 5</span>
        </div>
        <div data-user-message>
          <span id="user-pattern-text">Resets in 2h 35m</span>
          <input id="user-pattern-input" placeholder="Search" aria-description="Resets in 2h 35m">
          <button id="user-pattern-button" type="button" aria-description="Resets in 2h 35m">2 weeks ago</button>
        </div>
        <div id="composer-pattern" contenteditable="true" data-composer-input="true" aria-description="Resets in 2h 35m">
          <span>Stopped after 12s</span>
          <input id="composer-pattern-input" placeholder="Search" aria-description="Resets in 2h 35m">
        </div>
        <section id="prism-pattern-root" data-ag-prism-root="settings">
          <button type="button" aria-description="Resets in 2h 35m">Timed 30 seconds</button>
        </section>
      </main>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    const patternButton = document.querySelector('#pattern-attrs')!
    expect(patternButton.textContent).toBe('复制')
    expect(patternButton.getAttribute('aria-description')).toBe('2 小时 35 分钟后重置')
    expect(patternButton.getAttribute('data-tooltip')).toBe('在 12 秒后停止')
    expect(patternButton.getAttribute('title')).toBe('3 个文件已修改')
    expect(patternButton.getAttribute('aria-label')).toBe('第 2 轮（共 5 轮）')
    expect(document.querySelector('#pattern-alt')?.getAttribute('alt')).toBe('2 周前')

    const patternInput = document.querySelector<HTMLInputElement>('#pattern-input')!
    expect(patternInput.getAttribute('placeholder')).toBe('搜索')
    expect(patternInput.value).toBe('2 weeks ago')
    expect(patternInput.getAttribute('aria-description')).toBe('Resets in 2h 35m')
    expect(patternInput.getAttribute('data-tooltip')).toBe('Stopped after 12s')

    expect(document.querySelector('#user-pattern-button')?.textContent).toBe('2 周前')
    expect(document.querySelector('#user-pattern-button')?.getAttribute('aria-description')).toBe('2 小时 35 分钟后重置')

    const protectedTexts: ReadonlyArray<readonly [string, string]> = [
      ['#response-punct', 'Settings:'],
      ['#streaming-pattern-text', 'Stopped after 12s'],
      ['#step-pattern-text', 'Timed 30 seconds'],
      ['#reasoning-pattern-text', 'Turn 2 of 5'],
      ['#user-pattern-text', 'Resets in 2h 35m'],
      ['#composer-pattern span', 'Stopped after 12s'],
      ['#prism-pattern-root button', 'Timed 30 seconds'],
    ]
    for (const [selector, expected] of protectedTexts) {
      expect(document.querySelector(selector)?.textContent, selector).toBe(expected)
    }
    expect(document.querySelector('#response-pattern-attrs')?.getAttribute('aria-description')).toBe('Resets in 2h 35m')
    expect(document.querySelector('#response-pattern-attrs')?.getAttribute('data-tooltip')).toBe('Stopped after 12s')
    expect(document.querySelector('#response-pattern-attrs')?.getAttribute('title')).toBe('3 files changed')
    expect(document.querySelector('#step-pattern-button')?.getAttribute('aria-description')).toBe('2 小时 35 分钟后重置')
    expect(document.querySelector('#user-pattern-input')?.getAttribute('placeholder')).toBe('Search')
    expect(document.querySelector('#user-pattern-input')?.getAttribute('aria-description')).toBe('Resets in 2h 35m')
    expect(document.querySelector('#composer-pattern')?.getAttribute('aria-description')).toBe('Resets in 2h 35m')
    expect(document.querySelector('#composer-pattern-input')?.getAttribute('placeholder')).toBe('Search')
    expect(document.querySelector('#composer-pattern-input')?.getAttribute('aria-description')).toBe('Resets in 2h 35m')
    expect(document.querySelector('#prism-pattern-root button')?.getAttribute('aria-description')).toBe('Resets in 2h 35m')

    runtime.destroy()
    expect(patternButton.textContent).toBe('Copy')
    expect(patternButton.getAttribute('aria-description')).toBe('Resets in 2h 35m')
    expect(patternButton.getAttribute('data-tooltip')).toBe('Stopped after 12s')
    expect(patternButton.getAttribute('title')).toBe('3 files changed')
    expect(patternButton.getAttribute('aria-label')).toBe('Turn 2 of 5')
    expect(patternInput.getAttribute('placeholder')).toBe('Search')
    expect(patternInput.value).toBe('2 weeks ago')
    expect(document.querySelector('#pattern-alt')?.getAttribute('alt')).toBe('2 weeks ago')
    expect(document.querySelector('#user-pattern-button')?.textContent).toBe('2 weeks ago')
    expect(document.querySelector('#step-pattern-button')?.getAttribute('aria-description')).toBe('Resets in 2h 35m')
  })

  it('tracks dynamic pattern insertions, updates, moves, and protected-region isolation', async () => {
    document.body.innerHTML = `
      <main data-chat-flow>
        <div data-turn-tail="1"></div>
        <div id="protected-response" data-chat-group-part="response"></div>
        <div id="protected-step" data-step-process-body></div>
        <div id="protected-reasoning" data-chat-group-part="reasoning"></div>
        <div id="protected-user" data-user-message></div>
        <div id="protected-composer" data-composer-card>
          <div id="protected-composer-editable" contenteditable="true"></div>
        </div>
        <section id="protected-prism" data-ag-prism-root="settings"></section>
      </main>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    const status = document.createElement('button')
    status.id = 'dynamic-status'
    status.setAttribute('type', 'button')
    status.setAttribute('aria-description', 'Resets in 2h 35m')
    status.textContent = 'Stopped after 12s'
    document.querySelector('[data-turn-tail]')?.append(status)
    await flushDom()

    const statusText = status.firstChild as Text
    expect(status.textContent).toBe('在 12 秒后停止')
    expect(status.getAttribute('aria-description')).toBe('2 小时 35 分钟后重置')

    statusText.data = 'Stopped after 1m 2s'
    await flushDom()
    expect(status.textContent).toBe('在 1 分 2 秒后停止')

    statusText.data = 'Paused'
    await flushDom()
    expect(status.textContent).toBe('Paused')

    statusText.data = 'Stopped after 2d 3h 4m'
    await flushDom()
    expect(status.textContent).toBe('在 2 天 3 小时 4 分钟后停止')

    status.setAttribute('aria-description', 'Resets in 5d 23h')
    await flushDom()
    expect(status.getAttribute('aria-description')).toBe('5 天 23 小时后重置')

    status.setAttribute('aria-description', 'Type here')
    await flushDom()
    expect(status.getAttribute('aria-description')).toBe('Type here')

    const count = document.createElement('span')
    count.id = 'dynamic-count'
    count.textContent = '12 insertions(+)'
    document.querySelector('[data-turn-tail]')?.append(count)
    await flushDom()
    expect(count.textContent).toBe('12 行新增(+)')

    document.querySelector('#protected-response')?.append(count)
    await flushDom()
    expect(count.textContent).toBe('12 insertions(+)')

    document.querySelector('[data-turn-tail]')?.append(count)
    await flushDom()
    expect(count.textContent).toBe('12 行新增(+)')

    const protectedFixtures: ReadonlyArray<readonly [string, string, string]> = [
      ['#protected-response', 'span', 'Resets in 2h 35m'],
      ['#protected-response', 'span', 'Settings:'],
      ['#protected-step', 'span', 'Stopped after 12s'],
      ['#protected-reasoning', 'span', '2 weeks ago'],
      ['#protected-user', 'span', 'Timed 30 seconds'],
      ['#protected-composer-editable', 'span', 'Resets soon'],
      ['#protected-prism', 'button', 'Turn 2 of 5'],
    ]
    const protectedNodes: Element[] = []
    for (const [container, tag, text] of protectedFixtures) {
      const node = document.createElement(tag)
      node.textContent = text
      document.querySelector(container)?.append(node)
      protectedNodes.push(node)
    }
    const protectedInput = document.createElement('input')
    protectedInput.setAttribute('placeholder', 'Search')
    protectedInput.setAttribute('aria-description', 'Resets in 2h 35m')
    document.querySelector('#protected-composer')?.append(protectedInput)
    await flushDom()

    for (let i = 0; i < protectedFixtures.length; i += 1) {
      expect(protectedNodes[i]?.textContent, protectedFixtures[i]?.[2]).toBe(protectedFixtures[i]?.[2])
    }
    expect(protectedInput.getAttribute('placeholder')).toBe('Search')
    expect(protectedInput.getAttribute('aria-description')).toBe('Resets in 2h 35m')

    runtime.destroy()
    expect(status.textContent).toBe('Stopped after 2d 3h 4m')
    expect(status.getAttribute('aria-description')).toBe('Type here')
    expect(count.textContent).toBe('12 insertions(+)')
    for (let i = 0; i < protectedFixtures.length; i += 1) {
      expect(protectedNodes[i]?.textContent, protectedFixtures[i]?.[2]).toBe(protectedFixtures[i]?.[2])
    }
  })

  it('selects Turkish pattern chrome and keeps zh-Hant auto fail-closed with explicit on fallback', () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <span id="locale-stopped">Stopped after 2d 3h 4m</span>
        <span id="locale-reset">Resets in 5d 23h</span>
        <span id="locale-weeks">2 weeks ago</span>
        <span id="locale-insertions">12 insertions(+)</span>
        <span id="locale-turn">Turn 2 of 5</span>
        <span id="locale-just">Just now</span>
        <span id="locale-thought-short">Thought for less than a second</span>
        <button id="locale-colon" type="button">Settings:</button>
      </aside>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)

    runtime.configure('auto', 'zh-Hant-TW')
    expect(runtime.isActive()).toBe(false)
    expect(document.querySelector('#locale-stopped')?.textContent).toBe('Stopped after 2d 3h 4m')
    expect(document.querySelector('#locale-reset')?.textContent).toBe('Resets in 5d 23h')
    expect(document.querySelector('#locale-insertions')?.textContent).toBe('12 insertions(+)')

    runtime.configure('on', 'zh-Hant-TW')
    expect(runtime.isActive()).toBe(true)
    expect(document.querySelector('#locale-stopped')?.textContent).toBe('在 2 天 3 小时 4 分钟后停止')
    expect(document.querySelector('#locale-reset')?.textContent).toBe('5 天 23 小时后重置')
    expect(document.querySelector('#locale-weeks')?.textContent).toBe('2 周前')
    expect(document.querySelector('#locale-insertions')?.textContent).toBe('12 行新增(+)')
    expect(document.querySelector('#locale-turn')?.textContent).toBe('第 2 轮（共 5 轮）')
    expect(document.querySelector('#locale-just')?.textContent).toBe('刚刚')
    expect(document.querySelector('#locale-thought-short')?.textContent).toBe('已思考不足 1 秒')
    expect(document.querySelector('#locale-colon')?.textContent).toBe('设置：')

    runtime.configure('auto', 'zh-Hant-TW')
    expect(runtime.isActive()).toBe(false)
    expect(document.querySelector('#locale-stopped')?.textContent).toBe('Stopped after 2d 3h 4m')
    expect(document.querySelector('#locale-reset')?.textContent).toBe('Resets in 5d 23h')
    expect(document.querySelector('#locale-insertions')?.textContent).toBe('12 insertions(+)')
    runtime.destroy()

    const turkish = new HostI18nRuntime(document)
    lifetimeFixtures.push(turkish)
    turkish.configure('auto', 'tr_TR@legacy')
    expect(turkish.isActive()).toBe(true)
    expect(document.querySelector('#locale-stopped')?.textContent).toBe('2 gün 3 sa 4 dk sonra durdu')
    expect(document.querySelector('#locale-reset')?.textContent).toBe('5 gün 23 sa sonra sıfırlanır')
    expect(document.querySelector('#locale-weeks')?.textContent).toBe('2 hafta önce')
    expect(document.querySelector('#locale-insertions')?.textContent).toBe('12 ekleme (+)')
    expect(document.querySelector('#locale-turn')?.textContent).toBe('Tur 2 / 5')
    expect(document.querySelector('#locale-just')?.textContent).toBe('Az önce')
    expect(document.querySelector('#locale-thought-short')?.textContent).toBe('1 saniyeden az düşündü')
    expect(document.querySelector('#locale-colon')?.textContent).toBe('Ayarlar:')

    turkish.destroy()
    expect(document.querySelector('#locale-stopped')?.textContent).toBe('Stopped after 2d 3h 4m')
    expect(document.querySelector('#locale-reset')?.textContent).toBe('Resets in 5d 23h')
    expect(document.querySelector('#locale-weeks')?.textContent).toBe('2 weeks ago')
    expect(document.querySelector('#locale-insertions')?.textContent).toBe('12 insertions(+)')
    expect(document.querySelector('#locale-turn')?.textContent).toBe('Turn 2 of 5')
    expect(document.querySelector('#locale-just')?.textContent).toBe('Just now')
    expect(document.querySelector('#locale-thought-short')?.textContent).toBe('Thought for less than a second')
    expect(document.querySelector('#locale-colon')?.textContent).toBe('Settings:')
  })

  it('does not tear sibling numeric text nodes during interpolated countdowns', async () => {
    const countdown = document.createElement('div')
    countdown.setAttribute('data-turn-tail', '1')
    const lead = document.createTextNode('Resets in ')
    const value = document.createTextNode('5')
    const tail = document.createTextNode(' minutes')
    countdown.append(lead, value, tail)
    document.body.append(countdown)

    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(lead.data).toBe('Resets in ')
    expect(value.data).toBe('5')
    expect(tail.data).toBe(' minutes')
    expect(countdown.textContent).toBe('Resets in 5 minutes')

    value.data = '4'
    await flushDom()
    expect(value.data).toBe('4')
    expect(lead.data).toBe('Resets in ')
    expect(tail.data).toBe(' minutes')
    expect(countdown.textContent).toBe('Resets in 4 minutes')

    runtime.destroy()
    expect(lead.data).toBe('Resets in ')
    expect(value.data).toBe('4')
    expect(tail.data).toBe(' minutes')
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

  it('yields to generic external markers and realistic native Chinese chrome in auto mode', () => {
    const external = document.createElement('div')
    external.setAttribute('data-host-i18n-external', '1')
    document.body.append(external)
    const rt1 = new HostI18nRuntime(document)
    lifetimeFixtures.push(rt1)
    rt1.configure('auto', 'zh-CN')
    expect(rt1.isActive()).toBe(false)
    expect(rt1.getYieldReason()).toBe('external-plugin-marker')
    rt1.destroy()
    external.remove()

    // A single anchor is below the upstream threshold; a realistic pair yields.
    document.body.innerHTML = '<aside data-sidebar-root><button data-settings-trigger>设置</button><button id="single-english">Settings</button></aside>'
    const rtSingle = new HostI18nRuntime(document)
    lifetimeFixtures.push(rtSingle)
    rtSingle.configure('auto', 'zh-CN')
    expect(rtSingle.isActive()).toBe(true)
    expect(document.querySelector('#single-english')?.textContent).toBe('设置')
    rtSingle.destroy()
    expect(document.querySelector('#single-english')?.textContent).toBe('Settings')

    document.body.innerHTML = '<aside data-sidebar-root><button data-settings-trigger>设置</button><button data-sidebar-new-session>新建会话</button></aside>'
    const rt2 = new HostI18nRuntime(document)
    lifetimeFixtures.push(rt2)
    rt2.configure('auto', 'zh-CN')
    expect(rt2.isActive()).toBe(false)
    expect(rt2.getYieldReason()).toBe('host-already-localized')
    rt2.destroy()

    // Explicit `on` ignores native chrome detection and forces the narrow dictionary.
    const english = document.createElement('button')
    english.textContent = 'Settings'
    document.querySelector('aside')?.append(english)
    const rt3 = new HostI18nRuntime(document)
    lifetimeFixtures.push(rt3)
    rt3.configure('on', 'zh-CN')
    expect(rt3.isActive()).toBe(true)
    expect(rt3.getYieldReason()).toBeNull()
    expect(english.textContent).toBe('设置')
    rt3.destroy()
    expect(english.textContent).toBe('Settings')
  })

  it('rechecks generic external markers at 450ms and 1150ms', () => {
    const first = document.createElement('button')
    first.textContent = 'Settings'
    document.body.append(first)
    const rt450 = new HostI18nRuntime(document)
    lifetimeFixtures.push(rt450)
    rt450.configure('on', 'en')
    expect(first.textContent).toBe('设置')
    const marker450 = document.createElement('div')
    marker450.setAttribute('data-host-i18n-external', '1')
    document.body.append(marker450)
    vi.advanceTimersByTime(450)
    expect(rt450.isActive()).toBe(false)
    expect(rt450.getYieldReason()).toBe('delayed-external-450ms')
    expect(first.textContent).toBe('Settings')
    rt450.destroy()
    document.body.replaceChildren()

    const second = document.createElement('button')
    second.textContent = 'Settings'
    document.body.append(second)
    const rt1150 = new HostI18nRuntime(document)
    lifetimeFixtures.push(rt1150)
    rt1150.configure('on', 'en')
    vi.advanceTimersByTime(500)
    expect(rt1150.isActive()).toBe(true)
    const marker1150 = document.createElement('div')
    marker1150.setAttribute('data-host-i18n-external', '1')
    document.body.append(marker1150)
    vi.advanceTimersByTime(700)
    expect(rt1150.isActive()).toBe(false)
    expect(rt1150.getYieldReason()).toBe('delayed-external-1150ms')
    expect(second.textContent).toBe('Settings')
    rt1150.destroy()
  })

  it('delayed auto-yield rolls back when native Chinese chrome appears at 450ms or 1150ms', () => {
    document.body.innerHTML = '<aside data-sidebar-root><button id="delayed-settings" data-settings-trigger>Settings</button></aside>'
    const rt450 = new HostI18nRuntime(document)
    lifetimeFixtures.push(rt450)
    rt450.configure('auto', 'zh-CN')
    expect(rt450.isActive()).toBe(true)
    expect(document.querySelector('#delayed-settings')?.textContent).toBe('设置')
    document.querySelector('aside')?.insertAdjacentHTML('beforeend', '<button>新建会话</button><button>工作区</button>')
    vi.advanceTimersByTime(450)
    expect(rt450.isActive()).toBe(false)
    expect(rt450.getYieldReason()).toBe('delayed-host-localized-450ms')
    expect(document.querySelector('#delayed-settings')?.textContent).toBe('Settings')
    rt450.destroy()

    document.body.innerHTML = '<aside data-sidebar-root><button id="delayed-settings" data-settings-trigger>Settings</button></aside>'
    const rt1150 = new HostI18nRuntime(document)
    lifetimeFixtures.push(rt1150)
    rt1150.configure('auto', 'zh-CN')
    vi.advanceTimersByTime(500)
    expect(rt1150.isActive()).toBe(true)
    document.querySelector('aside')?.insertAdjacentHTML('beforeend', '<button>新建会话</button><button>工作区</button>')
    vi.advanceTimersByTime(700)
    expect(rt1150.isActive()).toBe(false)
    expect(rt1150.getYieldReason()).toBe('delayed-host-localized-1150ms')
    expect(document.querySelector('#delayed-settings')?.textContent).toBe('Settings')
    rt1150.destroy()
  })

  it('does not auto-yield for Chinese protected content, session rows, or its own translations', () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <button id="auto-settings" type="button" data-settings-trigger>Settings</button>
        <button id="auto-new" type="button" data-sidebar-new-session>New Session</button>
        <button id="auto-workspaces" type="button" aria-description="Open Settings">Workspaces</button>
        <div data-search-seat><input id="auto-search" placeholder="Search"></div>
        <div role="tree">
          <div role="treeitem" data-row-key="session:one">设置 新建会话 工作区 模型 插件 外观</div>
          <div role="treeitem" data-row-key="session:two" aria-label="设置">偏好设置 全局面板 搜索会话 打开侧边栏</div>
          <div role="treeitem" data-row-key="workspace:one" data-prism-org-session>我的工作区 模型 通用</div>
        </div>
        <div data-sidebar-right-guide>
          <div data-assistant-markdown><span>设置 新建会话 工作区</span></div>
          <div data-step-process-body><span>偏好设置 全局面板 模型</span></div>
          <div data-chat-group-part="reasoning"><span>搜索 关闭 取消</span></div>
        </div>
      </aside>
      <main data-chat-flow>
        <div data-chat-flow-kind="user" data-user-message>
          <div data-user-bubble><span>设置 新建会话 工作区</span></div>
          <button id="auto-user-copy" type="button" aria-label="Copy">Copy</button>
        </div>
        <div data-chat-group-part="reasoning" data-variant="think"><span>设置 新建会话 工作区 模型</span></div>
        <div data-step-process-body><div data-step-process-content><span>设置 新建会话 工作区</span><button type="button">Copy</button></div></div>
        <div data-chat-group-part="response"><span>设置 新建会话 工作区 模型</span></div>
        <div data-chat-group-part="response" data-streaming="true"><span>搜索 关闭 取消</span></div>
        <div data-turn-process><span id="auto-worked">Worked for 12s</span></div>
        <div data-turn-tail><span id="auto-step">Step 2 of 5</span></div>
        <div data-chat-running><span id="auto-ago">5 minutes ago</span></div>
      </main>
      <dialog open data-settings-panel>
        <div data-user-message><span id="dialog-user-text">设置 新建会话 工作区</span><button type="button" aria-label="Copy">Copy</button></div>
      </dialog>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('auto', 'zh-CN')
    expect(runtime.isActive()).toBe(true)
    expect(runtime.getYieldReason()).toBeNull()
    expect(document.querySelector('#auto-settings')?.textContent).toBe('设置')
    expect(document.querySelector('#auto-new')?.textContent).toBe('新建会话')
    expect(document.querySelector('#auto-workspaces')?.textContent).toBe('工作区')
    expect(document.querySelector('#auto-workspaces')?.getAttribute('aria-description')).toBe('打开设置')
    expect(document.querySelector('#auto-search')?.getAttribute('placeholder')).toBe('搜索')
    expect(document.querySelector('#auto-worked')?.textContent).toBe('已运行 12 秒')
    expect(document.querySelector('#auto-step')?.textContent).toBe('第 2 步（共 5 步）')
    expect(document.querySelector('#auto-ago')?.textContent).toBe('5 分钟前')

    vi.advanceTimersByTime(450)
    expect(runtime.isActive()).toBe(true)
    expect(runtime.getYieldReason()).toBeNull()
    vi.advanceTimersByTime(700)
    expect(runtime.isActive()).toBe(true)
    expect(runtime.getYieldReason()).toBeNull()
    runtime.destroy()
  })

  it('protects session and workspace identities while localizing controls inside those rows', () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <div role="treeitem" data-row-key="session:one">
          <span id="session-name">Settings</span>
          <button id="session-menu" type="button" aria-label="Open Settings"
            title="C:\\repo\\Settings.ts">Copy</button>
        </div>
        <div data-testid="workspace-switcher">
          <span id="workspace-name">Model</span>
          <button id="workspace-action" type="button" aria-description="Search">Copy</button>
        </div>
        <span id="project-path" data-file-path="D:\\repo\\Settings.ts" title="/repo/Settings.ts">Settings</span>
      </aside>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(document.querySelector('#session-name')?.textContent).toBe('Settings')
    expect(document.querySelector('#workspace-name')?.textContent).toBe('Model')
    expect(document.querySelector('#project-path')?.textContent).toBe('Settings')
    expect(document.querySelector('#project-path')?.getAttribute('title')).toBe('/repo/Settings.ts')
    expect(document.querySelector('#session-menu')?.textContent).toBe('复制')
    expect(document.querySelector('#session-menu')?.getAttribute('aria-label')).toBe('打开设置')
    expect(document.querySelector('#session-menu')?.getAttribute('title')).toBe('C:\\repo\\Settings.ts')
    expect(document.querySelector('#workspace-action')?.textContent).toBe('复制')
    expect(document.querySelector('#workspace-action')?.getAttribute('aria-description')).toBe('搜索')

    runtime.destroy()
    expect(document.querySelector('#session-menu')?.textContent).toBe('Copy')
    expect(document.querySelector('#workspace-action')?.getAttribute('aria-description')).toBe('Search')
  })

  it('follows host locale priority, ignores auto-valued hints, and fails closed on an explicit zh-TW hint', () => {
    const previousLanguage = Object.getOwnPropertyDescriptor(navigator, 'language')
    const previousLanguages = Object.getOwnPropertyDescriptor(navigator, 'languages')
    const previousHtmlLang = document.documentElement.lang
    try {
      Object.defineProperty(navigator, 'language', { value: 'en-US', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: ['fr-FR'], configurable: true })
      document.documentElement.lang = 'en-US'

      const selected = new HostI18nRuntime(document)
      lifetimeFixtures.push(selected)
      selected.configure('auto', 'zh_Hans_CN@legacy')
      expect(selected.isActive()).toBe(true)

      const browserFirst = new HostI18nRuntime(document)
      lifetimeFixtures.push(browserFirst)
      browserFirst.configure('auto', 'auto')
      expect(browserFirst.isActive()).toBe(false)

      Object.defineProperty(navigator, 'language', { value: '', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: [], configurable: true })
      document.documentElement.lang = 'zh-CN'
      const htmlFallback = new HostI18nRuntime(document)
      lifetimeFixtures.push(htmlFallback)
      htmlFallback.configure('auto')
      expect(htmlFallback.isActive()).toBe(true)

      Object.defineProperty(navigator, 'language', { value: '', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: ['zh-TW'], configurable: true })
      document.documentElement.lang = 'en-US'
      const preferred = new HostI18nRuntime(document)
      lifetimeFixtures.push(preferred)
      preferred.configure('auto')
      expect(preferred.isActive()).toBe(false)

      const explicitHostLocale = new HostI18nRuntime(document)
      lifetimeFixtures.push(explicitHostLocale)
      explicitHostLocale.configure('auto', 'en-US')
      expect(explicitHostLocale.isActive()).toBe(false)
    } finally {
      if (previousLanguage) Object.defineProperty(navigator, 'language', previousLanguage)
      if (previousLanguages) Object.defineProperty(navigator, 'languages', previousLanguages)
      document.documentElement.lang = previousHtmlLang
    }
  })

  it('maps normalized Simplified, Cantonese, and Turkish aliases to the narrow dictionaries', () => {
    const button = document.createElement('button')
    button.textContent = 'Settings'
    document.body.append(button)

    for (const locale of [
      'zh', 'zh_CN.UTF-8', 'zh-cn-x-private', 'zh-Hans', 'zh-Hans-CN', 'zh-SG',
      'yue', 'yue_Hant_HK', 'zh-yue', 'zh-yue-HK', 'Cantonese', 'traditional-cantonese',
    ]) {
      const runtime = new HostI18nRuntime(document)
      lifetimeFixtures.push(runtime)
      runtime.configure('auto', locale)
      expect(runtime.isActive(), locale).toBe(true)
      expect(button.textContent, locale).toBe('设置')
      runtime.destroy()
      expect(button.textContent, locale).toBe('Settings')
    }

    for (const locale of ['tr', 'tr_TR@legacy', 'turkish', 'türkçe', 'TÜRKÇE', 'turkce']) {
      const runtime = new HostI18nRuntime(document)
      lifetimeFixtures.push(runtime)
      runtime.configure('auto', locale)
      expect(runtime.isActive(), locale).toBe(true)
      expect(button.textContent, locale).toBe('Ayarlar')
      runtime.destroy()
      expect(button.textContent, locale).toBe('Settings')
    }
  })

  it('fails closed for Traditional Chinese in auto while preserving explicit on fallback', () => {
    const previousLanguage = Object.getOwnPropertyDescriptor(navigator, 'language')
    const previousLanguages = Object.getOwnPropertyDescriptor(navigator, 'languages')
    const previousHtmlLang = document.documentElement.lang
    const previousDataLang = document.documentElement.getAttribute('data-ag-cs-lang')
    try {
      Object.defineProperty(navigator, 'language', { value: '', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: [], configurable: true })
      document.documentElement.lang = ''
      document.documentElement.setAttribute('data-ag-cs-lang', 'zh-CN')
      const attributeOnly = new HostI18nRuntime(document)
      lifetimeFixtures.push(attributeOnly)
      attributeOnly.configure('auto')
      expect(attributeOnly.isActive()).toBe(false)

      document.documentElement.removeAttribute('data-ag-cs-lang')
      Object.defineProperty(navigator, 'language', { value: 'en-US', configurable: true })
      Object.defineProperty(navigator, 'languages', { value: ['en-US'], configurable: true })
      document.documentElement.lang = 'en-US'
      const button = document.createElement('button')
      button.textContent = 'Settings'
      document.body.append(button)

      for (const locale of [
        'zh-TW', 'zh_TW.UTF-8', 'zh-HK', 'zh-HK-x-private', 'zh-MO', 'zh-MO-x-private',
        'zh-Hant', 'zh-Hant-TW', 'zh-Hant-HK',
      ]) {
        const runtime = new HostI18nRuntime(document)
        lifetimeFixtures.push(runtime)
        runtime.configure('auto', locale)
        expect(runtime.isActive(), locale).toBe(false)
        expect(button.textContent, locale).toBe('Settings')
        runtime.destroy()
      }

      const forced = new HostI18nRuntime(document)
      lifetimeFixtures.push(forced)
      forced.configure('on', 'zh-TW')
      expect(forced.isActive()).toBe(true)
      expect(button.textContent).toBe('设置')
      forced.configure('auto', 'zh-TW')
      expect(forced.isActive()).toBe(false)
      expect(button.textContent).toBe('Settings')
      forced.configure('on', 'zh-TW')
      expect(forced.isActive()).toBe(true)
      forced.destroy()
      expect(button.textContent).toBe('Settings')
    } finally {
      if (previousLanguage) Object.defineProperty(navigator, 'language', previousLanguage)
      if (previousLanguages) Object.defineProperty(navigator, 'languages', previousLanguages)
      document.documentElement.lang = previousHtmlLang
      if (previousDataLang === null) document.documentElement.removeAttribute('data-ag-cs-lang')
      else document.documentElement.setAttribute('data-ag-cs-lang', previousDataLang)
    }
  })

  it('restores external Chinese chrome to English in off mode, including reverse patterns and cross-node templates', () => {
    const root = document.createElement('section')
    root.innerHTML = [
      '<button id="reverse-settings">设置</button>',
      '<span id="reverse-duration">已思考 1 分 2 秒</span>',
      '<div data-testid="plan-command-fyi-alert"><span>输入 </span><code>/plan</code></div>',
      '<p id="reverse-sandwich">在此项目中工作时，也包含 <a>Docs</a>。</p>',
      '<p id="reverse-period">Open <code>File</code>。</p>',
    ].join('')
    document.body.appendChild(root)

    const rt = new HostI18nRuntime(document)
    lifetimeFixtures.push(rt)
    rt.configure('off', 'en')

    expect(document.querySelector('#reverse-settings')?.textContent).toBe('Settings')
    expect(document.querySelector('#reverse-duration')?.textContent).toBe('Thought for 1m 2s')
    expect(document.querySelector('[data-testid="plan-command-fyi-alert"] span')?.textContent).toBe('Type ')
    expect(document.querySelector('#reverse-sandwich')?.firstChild?.textContent).toBe('Also includes ')
    expect(document.querySelector('#reverse-sandwich')?.lastChild?.textContent).toBe(' when working in this project.')
    expect(document.querySelector('#reverse-period')?.lastChild?.textContent).toBe('.')

    rt.destroy()
    expect(document.querySelector('#reverse-settings')?.textContent).toBe('设置')
    expect(document.querySelector('#reverse-duration')?.textContent).toBe('已思考 1 分 2 秒')
    expect(document.querySelector('[data-testid="plan-command-fyi-alert"] span')?.textContent).toBe('输入 ')
    expect(document.querySelector('#reverse-sandwich')?.firstChild?.textContent).toBe('在此项目中工作时，也包含 ')
    expect(document.querySelector('#reverse-sandwich')?.lastChild?.textContent).toBe('。')
    expect(document.querySelector('#reverse-period')?.lastChild?.textContent).toBe('。')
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
    expect(rt.isActive()).toBe(true)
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

  it('applies the pinned reverse pattern table in exactly two replacement passes', () => {
    const date = document.createElement('span')
    date.textContent = '2026年11月30日'
    const range = document.createElement('span')
    range.textContent = '12月31日 - 1月2日'
    const timestamp = document.createElement('span')
    timestamp.textContent = '2026年11月30日 下午 3:04'
    document.body.append(date, range, timestamp)

    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('off', 'en')

    expect(date.textContent).toBe('Nov 30, 2026')
    expect(range.textContent).toBe('Dec 31 - Jan 2')
    expect(timestamp.textContent).toBe('Nov 30, 2026, 3:04 PM')

    runtime.destroy()
    expect(date.textContent).toBe('2026年11月30日')
    expect(range.textContent).toBe('12月31日 - 1月2日')
    expect(timestamp.textContent).toBe('2026年11月30日 下午 3:04')
  })

  it('enforces the raw 512-unit limit and upstream whitespace normalization', () => {
    const atLimit = document.createElement('span')
    atLimit.textContent = `${' '.repeat(504)}Settings`
    const overLimit = document.createElement('span')
    overLimit.textContent = `${' '.repeat(505)}Settings`
    const normalized = document.createElement('span')
    normalized.textContent = '  New   Session  '

    const atLimitButton = document.createElement('button')
    atLimitButton.setAttribute('title', `${' '.repeat(508)}Copy`)
    const overLimitButton = document.createElement('button')
    overLimitButton.setAttribute('title', `${' '.repeat(509)}Copy`)
    document.body.append(atLimit, overLimit, normalized, atLimitButton, overLimitButton)

    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(atLimit.textContent).toBe(`${' '.repeat(504)}设置`)
    expect(overLimit.textContent).toBe(`${' '.repeat(505)}Settings`)
    expect(normalized.textContent).toBe('  新建会话  ')
    expect(atLimitButton.getAttribute('title')).toBe('复制')
    expect(overLimitButton.getAttribute('title')).toBe(`${' '.repeat(509)}Copy`)
  })

  it('prunes editor and code subtrees before traversing their descendants', () => {
    const editorClasses = ['monaco-editor', 'cm-editor', 'hljs', 'xterm']
    const subtrees: HTMLElement[] = []
    for (const className of editorClasses) {
      const root = document.createElement('div')
      root.className = className
      for (let index = 0; index < 300; index += 1) {
        const span = document.createElement('span')
        span.textContent = 'Settings'
        root.append(span)
      }
      document.body.append(root)
      subtrees.push(root)
    }
    const shortcut = document.createElement('kbd')
    shortcut.textContent = 'Save'
    const button = document.createElement('button')
    button.textContent = 'Settings'
    const inlineDiff = document.createElement('div')
    inlineDiff.setAttribute('data-ag-cs-inline-diff', '')
    inlineDiff.textContent = 'Settings'
    const codeViewer = document.createElement('div')
    codeViewer.setAttribute('data-testid', 'code-viewer-pane')
    codeViewer.textContent = 'Settings'
    const commandOutput = document.createElement('div')
    commandOutput.setAttribute('data-testid', 'command-output-panel')
    commandOutput.textContent = 'Settings'
    const overviewRow = document.createElement('div')
    overviewRow.setAttribute('data-testid', 'overview-panel-row-summary')
    overviewRow.textContent = 'Settings'
    document.body.append(shortcut, button, inlineDiff, codeViewer, commandOutput, overviewRow)

    const closest = vi.spyOn(Element.prototype, 'closest')
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(button.textContent).toBe('设置')
    expect(shortcut.textContent).toBe('Save')
    expect(inlineDiff.textContent).toBe('Settings')
    expect(codeViewer.textContent).toBe('Settings')
    expect(commandOutput.textContent).toBe('Settings')
    expect(overviewRow.textContent).toBe('设置')
    for (const subtree of subtrees) {
      expect(subtree.textContent).toBe('Settings'.repeat(300))
    }
    expect(closest.mock.calls.length).toBeLessThan(100)
  })

  it('protects row identities, tabs, resources, model identities, and tool arguments while localizing row actions', () => {
    document.body.innerHTML = `
      <aside data-sidebar-root>
        <div data-testid="conversation-list-sidebar">
          <h2 id="sidebar-heading">Settings</h2>
          <div data-testid="conversation-row-sidebar" data-row-key="session:one">
            <span id="session-name">Settings</span>
            <button id="session-menu" type="button" aria-label="Open Settings">Copy</button>
          </div>
          <button id="sidebar-search" type="button">Search</button>
        </div>
        <div data-testid="project-header">
          <span id="project-name">Settings</span>
          <button id="project-menu" type="button" aria-label="Search">Close</button>
        </div>
        <div data-testid="workspace-switcher"><span id="workspace-name">Model</span></div>
        <div data-testid="file-tabs">
          <button id="file-tab" data-testid="file-tab" class="tab-label" type="button">Settings</button>
        </div>
        <div data-testid="editor-tabs">
          <button id="editor-tab" class="tab-label" type="button">Close</button>
        </div>
        <div data-testid="home-greeting"><span id="greeting">Settings</span></div>
      </aside>
      <div id="identity-fixtures">
        <span data-resource-name>Settings</span>
        <span data-file-path>Settings</span>
        <span data-file-uri>Settings</span>
        <span data-uri>Settings</span>
        <span data-model-id="model-settings">Settings</span>
        <span data-provider-id="provider-save">Save</span>
        <div data-tool-call><span>Copy</span></div>
        <span class="font-mono">Save</span>
        <span data-command="settings-command">Close</span>
        <span id="path">D:\\repo\\Settings.ts</span>
        <span id="uri">file:///tmp/Settings.ts</span>
      </div>
      <button id="outside" type="button">Search</button>
    `
    const runtime = new HostI18nRuntime(document)
    lifetimeFixtures.push(runtime)
    runtime.configure('on', 'en')

    expect(document.querySelector('#sidebar-heading')?.textContent).toBe('Settings')
    expect(document.querySelector('#session-name')?.textContent).toBe('Settings')
    expect(document.querySelector('#project-name')?.textContent).toBe('Settings')
    expect(document.querySelector('#workspace-name')?.textContent).toBe('Model')
    expect(document.querySelector('#greeting')?.textContent).toBe('Settings')
    expect(document.querySelector('#session-menu')?.textContent).toBe('复制')
    expect(document.querySelector('#session-menu')?.getAttribute('aria-label')).toBe('打开设置')
    expect(document.querySelector('#sidebar-search')?.textContent).toBe('搜索')
    expect(document.querySelector('#project-menu')?.textContent).toBe('关闭')
    expect(document.querySelector('#project-menu')?.getAttribute('aria-label')).toBe('搜索')
    expect(document.querySelector('#file-tab')?.textContent).toBe('Settings')
    expect(document.querySelector('#editor-tab')?.textContent).toBe('Close')

    for (const selector of [
      '#identity-fixtures [data-resource-name]',
      '#identity-fixtures [data-file-path]',
      '#identity-fixtures [data-file-uri]',
      '#identity-fixtures [data-uri]',
      '#identity-fixtures [data-model-id]',
      '#identity-fixtures [data-provider-id]',
      '#identity-fixtures [data-tool-call] span',
      '#identity-fixtures .font-mono',
      '#identity-fixtures [data-command]',
      '#path',
      '#uri',
    ]) {
      expect(document.querySelector(selector)?.textContent, selector).not.toMatch(/设置|保存|复制|关闭|搜索/)
    }
    expect(document.querySelector('#outside')?.textContent).toBe('搜索')

    runtime.destroy()
    expect(document.querySelector('#session-menu')?.getAttribute('aria-label')).toBe('Open Settings')
    expect(document.querySelector('#project-menu')?.textContent).toBe('Close')
    expect(document.querySelector('#outside')?.textContent).toBe('Search')
  })
})
