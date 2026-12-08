// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThoughtTranslatorController, type ThoughtTranslatorConfig } from '../src/theme/client/runtime/thought-translator.ts'
import { HostI18nRuntime } from '../src/theme/client/runtime/host-i18n.ts'

interface Request {
  body: { kind: string; text: string; mode: string; targetLang: string }
  signal: AbortSignal
  resolve: (translatedText: string) => void
}

const controllers: ThoughtTranslatorController[] = []
const localizers: HostI18nRuntime[] = []

function start(config: Partial<ThoughtTranslatorConfig> = {}): ThoughtTranslatorController {
  const controller = new ThoughtTranslatorController({
    mode: 'machine', localeCode: 'zh-CN', trigger: 'preload', view: 'immersive',
    translateTitles: true, translateToolSummaries: true, ...config,
  })
  controllers.push(controller)
  return controller
}

function thought(source: string): HTMLElement {
  const block = document.createElement('section')
  block.dataset.variant = 'think'
  const body = document.createElement('div')
  body.dataset.reasoningContent = ''
  body.textContent = source
  block.append(body)
  document.body.append(block)
  return block
}

function label(kind: 'title' | 'toolSummary', source: string): HTMLElement {
  const row = document.createElement('div')
  if (kind === 'title') row.dataset.sessionRow = ''
  else row.dataset.variant = 'read'
  const el = document.createElement('span')
  el.dataset.testid = kind === 'title' ? 'session-title' : 'tool-summary'
  el.textContent = source
  row.append(el)
  document.body.append(row)
  return el
}

function output(block: HTMLElement): string | null {
  return block.querySelector('.ag-prism-thought-text')?.textContent ?? null
}

function immediateTranslations() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as Request['body']
    return new Response(JSON.stringify({ ok: true, translatedText: `${body.targetLang}:${body.kind}:${body.text}`, engine: body.mode }))
  })
}

// Ignore abort deliberately, so the writer fence is checked even with a late transport.
function deferredTranslations(): Request[] {
  const requests: Request[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise<Response>((resolve) => {
    requests.push({
      body: JSON.parse(String(init?.body)) as Request['body'], signal: init!.signal!,
      resolve: translatedText => { resolve(new Response(JSON.stringify({ ok: true, translatedText }))) },
    })
  }))
  return requests
}

async function observers(): Promise<void> {
  for (let tick = 0; tick < 5; tick++) await Promise.resolve()
}

beforeEach(() => {
  vi.useFakeTimers()
  document.head.replaceChildren()
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-prism-thought-view')
  // Use a deterministic clock for the 1.5ms fast-pass budget in this non-rendering DOM.
  vi.spyOn(window.performance, 'now').mockReturnValue(0)
})

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy()
  for (const localizer of localizers.splice(0)) localizer.destroy()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('beta.10 native cached translation before paint', () => {
  it('backfills thoughts, tool summaries and titles in observer microtasks with no RPC or layout read', async () => {
    const fetch = immediateTranslations()
    const oldThought = thought('Reasoning cache')
    const oldTool = label('toolSummary', 'Summary cache')
    const oldTitle = label('title', 'Title cache')
    start()
    await vi.advanceTimersByTimeAsync(150)
    expect(fetch).toHaveBeenCalledTimes(3)
    oldThought.remove(); oldTool.parentElement!.remove(); oldTitle.parentElement!.remove()
    await observers()
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect')
    const nextThought = thought('Reasoning cache')
    const nextTool = label('toolSummary', 'Summary cache')
    const nextTitle = label('title', 'Title cache')
    await observers() // No timeout or animation frame advances.
    expect(output(nextThought)).toBe('zh-CN:thought:Reasoning cache')
    expect(nextTool.textContent).toBe('zh-CN:toolSummary:Summary cache')
    expect(nextTitle.textContent).toBe('zh-CN:title:Title cache')
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(rect).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(150)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('repairs reused label Text nodes from cache and preserves native icons, handlers and whitespace on restore', async () => {
    const fetch = immediateTranslations()
    const title = label('title', '  Native title  ')
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const nativeClick = vi.fn()
    icon.addEventListener('click', nativeClick)
    title.prepend(icon)
    const sourceNode = title.lastChild as Text
    const controller = start()
    await vi.advanceTimersByTimeAsync(150)
    expect(title.firstChild).toBe(icon)
    expect(title.lastChild).toBe(sourceNode)
    sourceNode.data = '  Native title  '
    await observers()
    expect(sourceNode.data).toBe('  zh-CN:title:Native title  ')
    expect(fetch).toHaveBeenCalledOnce()
    icon.dispatchEvent(new Event('click'))
    expect(nativeClick).toHaveBeenCalledOnce()
    controller.configure({ mode: 'off' })
    expect(title.firstChild).toBe(icon)
    expect(sourceNode.data).toBe('  Native title  ')
  })

  it('settles duplicate-source hydration and repeated scans without self-observation loops or DOM writes', async () => {
    const fetch = immediateTranslations()
    const blocks = [thought('Shared reasoning'), thought('Shared reasoning')]
    const titles = [label('title', 'Shared title'), label('title', 'Shared title')]
    const controller = start()
    await vi.advanceTimersByTimeAsync(200)
    expect(blocks.map(output)).toEqual(['zh-CN:thought:Shared reasoning', 'zh-CN:thought:Shared reasoning'])
    expect(titles.map(el => el.textContent)).toEqual(['zh-CN:title:Shared title', 'zh-CN:title:Shared title'])
    expect(fetch).toHaveBeenCalledTimes(2)
    const mutations = new MutationObserver(() => {})
    mutations.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
    const scans = vi.spyOn(controller, 'scanNow')
    controller.scanNow()
    expect(mutations.takeRecords()).toEqual([])
    await vi.advanceTimersByTimeAsync(1000)
    expect(scans).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
    mutations.disconnect()
  })

  it('caps synchronous backfill and leaves cold translations on the normal queue', async () => {
    const fetch = immediateTranslations()
    thought('Warm')
    start()
    await vi.advanceTimersByTimeAsync(150)
    const blocks = Array.from({ length: 40 }, () => thought('Warm'))
    const cold = thought('Cold')
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect')
    await observers()
    const translated = blocks.filter(block => output(block) !== null).length
    expect(translated).toBeGreaterThan(0)
    expect(translated).toBeLessThanOrEqual(32)
    expect(output(cold)).toBeNull()
    expect(fetch).toHaveBeenCalledOnce()
    expect(rect).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(150)
    expect(blocks.every(block => output(block) !== null)).toBe(true)
    expect(output(cold)).toBe('zh-CN:thought:Cold')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not replay an overlay after native source/body replacement, running state, or a collapsed request', async () => {
    const requests = deferredTranslations()
    const block = thought('Old source')
    const controller = start()
    const oldBody = block.firstElementChild!
    const newBody = oldBody.cloneNode() as HTMLElement
    newBody.textContent = 'New source'
    oldBody.replaceWith(newBody)
    requests[0]!.resolve('Stale source result')
    await vi.advanceTimersByTimeAsync(0)
    expect(output(block)).toBeNull()
    controller.scanNow()
    expect(requests[1]!.body.text).toBe('New source')
    requests[1]!.resolve('Fresh source result')
    await vi.advanceTimersByTimeAsync(150)
    expect(output(block)).toBe('Fresh source result')
    newBody.textContent = 'Running source'
    block.dataset.state = 'running'
    await observers()
    expect(output(block)).toBeNull()
    block.dataset.state = 'ok'
    controller.configure({ trigger: 'expand' })
    controller.scanNow()
    block.setAttribute('aria-expanded', 'false')
    requests[2]!.resolve('Now collapsed')
    await vi.advanceTimersByTimeAsync(150)
    expect(output(block)).toBeNull()
    expect(newBody.textContent).toBe('Running source')
  })

  it('cleans up sibling overlays for a direct reasoning body and restores detached native nodes', async () => {
    immediateTranslations()
    const direct = document.createElement('div')
    direct.dataset.reasoningContent = ''
    direct.textContent = 'Direct source'
    document.body.append(direct)
    const controller = start()
    await vi.advanceTimersByTimeAsync(150)
    const overlay = direct.nextElementSibling
    expect(overlay?.textContent).toContain('zh-CN:thought:Direct source')
    direct.remove()
    controller.scanNow()
    expect(overlay?.isConnected).toBe(false)
    expect(direct.hasAttribute('data-ag-prism-thought-source')).toBe(false)
    controller.destroy()
    expect(document.querySelector('.ag-prism-thought-translated')).toBeNull()
  })

  it('keeps cold sources visible and repairs native overlay removal from cache before timers', async () => {
    const requests = deferredTranslations()
    const direct = document.createElement('div')
    direct.dataset.reasoningContent = ''
    direct.textContent = 'Visible while pending'
    document.body.append(direct)
    start()
    expect(direct.hasAttribute('data-ag-prism-thought-source')).toBe(false)
    requests[0]!.resolve('Ready translation')
    await vi.advanceTimersByTimeAsync(150)
    expect(direct.getAttribute('data-ag-prism-thought-source')).toBe('Visible while pending')
    direct.nextElementSibling!.remove()
    await observers()
    expect(direct.nextElementSibling?.textContent).toContain('Ready translation')
    expect(requests).toHaveLength(1)
  })

  it('rejects results for reused thought/label Text nodes whose native sources changed during the request', async () => {
    const requests = deferredTranslations()
    const block = thought('Old reasoning')
    const title = label('title', 'Old title')
    const tool = label('toolSummary', 'Old summary')
    const controller = start()
    ;(block.firstElementChild!.firstChild as Text).data = 'New reasoning'
    ;(title.firstChild as Text).data = 'New title'
    tool.replaceChildren(document.createTextNode('New summary'))
    for (const request of requests) request.resolve(`Retired ${request.body.kind}`)
    await vi.advanceTimersByTimeAsync(0)
    expect(output(block)).toBeNull()
    expect(title.textContent).toBe('New title')
    expect(tool.textContent).toBe('New summary')
    controller.scanNow()
    for (const request of requests.slice(3)) request.resolve(`Fresh ${request.body.text}`)
    await vi.advanceTimersByTimeAsync(150)
    expect(output(block)).toBe('Fresh New reasoning')
    expect(title.textContent).toBe('Fresh New title')
    expect(tool.textContent).toBe('Fresh New summary')
  })

  it('preserves complex labels with multiple native fragments and nested controls', async () => {
    const fetch = immediateTranslations()
    const title = label('title', '')
    title.innerHTML = '<span>Native title</span><span>2</span>'
    const tool = label('toolSummary', 'Native summary')
    const action = document.createElement('button')
    action.textContent = 'Native action'
    tool.append(action)
    const nativeTitle = title.firstChild
    const nativeCount = title.lastChild
    start()
    await vi.advanceTimersByTimeAsync(150)
    expect(title.firstChild).toBe(nativeTitle)
    expect(title.lastChild).toBe(nativeCount)
    expect(title.textContent).toBe('Native title2')
    expect(tool.textContent).toBe('zh-CN:toolSummary:Native summaryNative action')
    expect(tool.lastChild).toBe(action)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('rechecks native text boundaries when an in-flight title Text node is moved into code', async () => {
    const requests = deferredTranslations()
    const title = label('title', 'Native code title')
    const text = title.firstChild as Text
    start()
    const code = document.createElement('code')
    code.append(text)
    title.append(code)
    requests[0]!.resolve('Must not overwrite native code')
    await vi.advanceTimersByTimeAsync(150)
    expect(title.firstChild).toBe(code)
    expect(code.firstChild).toBe(text)
    expect(text.data).toBe('Native code title')
    expect(title.hasAttribute('data-ag-prism-label-key')).toBe(false)
  })

  it.each(['locale', 'mode', 'endpoint revision', 'disable'] as const)('rejects old tasks and cached output across %s changes', async (change) => {
    const requests = deferredTranslations()
    const block = thought('Original')
    const title = label('title', 'Title')
    const controller = start()
    if (change === 'locale') controller.configure({ localeCode: 'ja' })
    if (change === 'mode') controller.configure({ mode: 'ai' })
    // Existing service-runtime revision synchronization calls this method.
    if (change === 'endpoint revision') controller.clearClientCache()
    if (change === 'disable') { controller.configure({ mode: 'off' }); controller.configure({ mode: 'machine' }) }
    controller.scanNow()
    expect(requests.slice(0, 2).every(request => request.signal.aborted)).toBe(true)
    requests[2]!.resolve('Current thought'); requests[3]!.resolve('Current title')
    await vi.advanceTimersByTimeAsync(0)
    requests[0]!.resolve('Retired thought'); requests[1]!.resolve('Retired title')
    await vi.advanceTimersByTimeAsync(150)
    expect(output(block)).toBe('Current thought')
    expect(title.textContent).toBe('Current title')
    const replacement = thought('Original')
    await observers()
    expect(output(replacement)).toBe('Current thought')
    expect(requests).toHaveLength(4)
    controller.configure({ mode: 'off' })
    expect(title.textContent).toBe('Title')
    expect(block.querySelector('[data-reasoning-content]')?.textContent).toBe('Original')
  })

  it('keeps thought and title entries warm through tool churn, with bounded tool LRU eviction', async () => {
    const fetch = immediateTranslations()
    const block = thought('Retained thought')
    const title = label('title', 'Retained title')
    const firstTool = label('toolSummary', 'Tool 0')
    start()
    await vi.advanceTimersByTimeAsync(150)
    firstTool.parentElement!.remove()
    const tools = Array.from({ length: 605 }, (_, index) => label('toolSummary', `Tool ${index + 1}`))
    await vi.advanceTimersByTimeAsync(250)
    expect(tools.every(el => el.textContent?.startsWith('zh-CN:toolSummary:'))).toBe(true)
    block.remove(); title.parentElement!.remove()
    const replacement = thought('Retained thought')
    const nextTitle = label('title', 'Retained title')
    const evictedTool = label('toolSummary', 'Tool 0')
    const calls = fetch.mock.calls.length
    await observers()
    expect(output(replacement)).toBe('zh-CN:thought:Retained thought')
    expect(nextTitle.textContent).toBe('zh-CN:title:Retained title')
    expect(evictedTool.textContent).toBe('Tool 0')
    expect(fetch).toHaveBeenCalledTimes(calls)
    await vi.advanceTimersByTimeAsync(150)
    expect(evictedTool.textContent).toBe('zh-CN:toolSummary:Tool 0')
    expect(fetch).toHaveBeenCalledTimes(calls + 1)
  })
})

describe('beta.10 host localization with native boundaries', () => {
  it('repairs reused chrome text/attributes before timers and treats its own localized anchors as idempotent', async () => {
    const button = document.createElement('button')
    button.dataset.settingsTrigger = ''
    button.textContent = ' Settings '
    button.title = 'Open Settings'
    document.body.append(button)
    const text = button.firstChild as Text
    const runtime = new HostI18nRuntime(document)
    localizers.push(runtime)
    runtime.configure('auto', 'zh-CN')
    runtime.configure('auto', 'zh-CN')
    expect(runtime.isActive()).toBe(true)
    expect(runtime.getYieldReason()).toBeNull()
    text.data = ' Retry '
    button.title = 'Close'
    await observers()
    expect(text.data).toBe(' 重试 ')
    expect(button.title).toBe('关闭')
    const mutations = new MutationObserver(() => {})
    mutations.observe(button, { subtree: true, characterData: true, attributes: true })
    expect(runtime.translateSubtree(button)).toBe(0)
    expect(mutations.takeRecords()).toEqual([])
    mutations.disconnect()
    runtime.configure('off')
    expect(button.firstChild).toBe(text)
    expect(text.data).toBe(' Retry ')
    expect(button.title).toBe('Close')
  })

  it('leaves reasoning, overlays, editor contents and dictionary prototype names under native ownership', () => {
    document.body.innerHTML = '<section data-variant="think">Settings</section>'
      + '<div class="ag-prism-thought-translated">Save</div><div contenteditable="true">Copy</div>'
      + '<span title="constructor">constructor</span><button>Settings</button>'
    const runtime = new HostI18nRuntime(document)
    localizers.push(runtime)
    runtime.configure('on')
    expect(document.querySelector('section')?.textContent).toBe('Settings')
    expect(document.querySelector('.ag-prism-thought-translated')?.textContent).toBe('Save')
    expect(document.querySelector('[contenteditable]')?.textContent).toBe('Copy')
    expect(document.querySelector('span')?.outerHTML).toBe('<span title="constructor">constructor</span>')
    expect(document.querySelector('button')?.textContent).toBe('设置')
  })
})
