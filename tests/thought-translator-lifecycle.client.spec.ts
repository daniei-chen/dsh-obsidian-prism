// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThoughtTranslatorController, type ThoughtTranslatorConfig } from '../src/theme/client/runtime/thought-translator.ts'

interface TranslationRequest {
  signal: AbortSignal
  body: { text: string; kind: string; mode: string; targetLang: string }
  succeed: (text: string) => void
  fail: (error: Error) => void
}

// Deliberately ignore abort so response fencing is tested independently of fetch cancellation.
function deferredTranslations(): TranslationRequest[] {
  const requests: TranslationRequest[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise<Response>((resolve, reject) => {
    if (!init?.signal) throw new Error('Translation request must own an AbortSignal')
    if (typeof init.body !== 'string') throw new Error('Translation request must send JSON')
    requests.push({
      signal: init.signal,
      body: JSON.parse(init.body) as TranslationRequest['body'],
      succeed: (text) => { resolve(new Response(JSON.stringify({ ok: true, translatedText: text }), { status: 200 })) },
      fail: reject,
    })
  }))
  return requests
}

function thought(text: string, collapsed = false): HTMLElement {
  const block = document.createElement('div')
  block.setAttribute('data-variant', 'think')
  block.setAttribute('data-state', collapsed ? 'collapsed' : 'ok')
  const body = document.createElement('div')
  body.setAttribute('data-reasoning-content', '')
  body.textContent = text
  block.appendChild(body)
  document.body.appendChild(block)
  return block
}

function translated(block: HTMLElement): string | null {
  return block.querySelector('.ag-prism-thought-text')?.textContent ?? null
}

describe('ThoughtTranslatorController request lifetimes', () => {
  it('uses bounded Markdown/source digests and invalidates structure or source edits', async () => {
    const requests = deferredTranslations()
    const sourceMarker = 'unique-thinking-source-marker-7f4c92'
    const reasoning = 'Trace translation cache identity and Markdown structure. '.repeat(96)
    const source = `${sourceMarker} ${reasoning}\n\n\`\`\`ts\nconst marker = 'one'\n\`\`\``
    const block = thought(source)
    const ctrl = start()

    expect(requests).toHaveLength(1)
    requests[0]!.succeed('first translation')
    await vi.advanceTimersByTimeAsync(0)
    const firstKey = block.getAttribute('data-ag-prism-thought-rendered')
    expect(firstKey).not.toBeNull()
    expect(firstKey).not.toContain(sourceMarker)
    expect(firstKey!.length).toBeLessThan(160)
    expect(translated(block)).toBe('first translation')

    const duplicate = thought(source)
    ctrl.scanNow()
    expect(translated(duplicate)).toBe('first translation')
    expect(requests).toHaveLength(1)

    const body = block.querySelector('[data-reasoning-content]')!
    body.textContent = source.replace("'one'", "'two'")
    ctrl.scanNow()
    expect(translated(block)).toBeNull()
    expect(requests).toHaveLength(2)
    requests[1]!.succeed('code translation')
    await vi.advanceTimersByTimeAsync(0)
    const sourceChangedKey = block.getAttribute('data-ag-prism-thought-rendered')
    expect(sourceChangedKey).not.toBe(firstKey)
    expect(sourceChangedKey).not.toContain(sourceMarker)

    body.textContent = `- ${sourceMarker} ${reasoning}\n- compares the result.\n\n\`\`\`ts\nconst marker = 'two'\n\`\`\``
    ctrl.scanNow()
    expect(translated(block)).toBeNull()
    expect(requests).toHaveLength(3)
    requests[2]!.succeed('structure translation')
    await vi.advanceTimersByTimeAsync(0)
    const structureChangedKey = block.getAttribute('data-ag-prism-thought-rendered')
    expect(structureChangedKey).not.toBe(sourceChangedKey)
    expect(structureChangedKey).not.toContain(sourceMarker)
    expect(translated(block)).toBe('structure translation')
  })

  it('keeps the readable overlay during a revision refresh and cannot reuse an older model/style cache', async () => {
    const requests = deferredTranslations()
    const block = thought('original source')
    const ctrl = start({ settingsRevision: 'profile-one' })
    requests[0]!.succeed('first profile translation')
    await vi.advanceTimersByTimeAsync(0)
    const overlay = block.querySelector('.ag-prism-thought-translated')
    expect(translated(block)).toBe('first profile translation')
    ctrl.configure({ settingsRevision: 'profile-two' })
    expect(translated(block)).toBe('first profile translation')
    expect(block.querySelector('.ag-prism-thought-translated')).toBe(overlay)
    await vi.advanceTimersByTimeAsync(100)
    expect(requests).toHaveLength(2)
    ctrl.configure({ settingsRevision: 'profile-three' })
    await vi.advanceTimersByTimeAsync(100)
    expect(requests[1]!.signal.aborted).toBe(true)
    requests[1]!.succeed('stale second profile')
    await vi.advanceTimersByTimeAsync(0)
    expect(translated(block)).toBe('first profile translation')
    requests[2]!.succeed('latest profile translation')
    await vi.advanceTimersByTimeAsync(100)
    expect(translated(block)).toBe('latest profile translation')
    expect(block.querySelector('.ag-prism-thought-translated')).toBe(overlay)
    ctrl.configure({ settingsRevision: 'profile-three' })
    await vi.advanceTimersByTimeAsync(100)
    expect(requests).toHaveLength(3)
  })
  it('releases detached title nodes and cancels queued translations for removed conversations', async () => {
    const requests = deferredTranslations()
    const row = document.createElement('div')
    row.setAttribute('data-row-key', 'session:old')
    row.innerHTML = '<span></span><span>Original title</span><span>1H</span>'
    document.body.appendChild(row)
    const ctrl = start({ translateTitles: true })
    requests[0]!.succeed('Translated title')
    await vi.advanceTimersByTimeAsync(0)
    const title = row.children[1]!
    expect(title.textContent).toBe('Translated title')
    row.remove(); ctrl.scanNow()
    expect(title.textContent).toBe('Original title')
    expect(title.hasAttribute('data-ag-prism-label-key')).toBe(false)

    const blocks = ['first', 'second', 'third', 'removed-while-queued'].map(text => thought(text))
    ctrl.scanNow()
    expect(requests).toHaveLength(4)
    blocks[3]!.remove(); ctrl.scanNow()
    for (const request of requests.slice(1)) request.succeed(`Translated ${request.body.text}`)
    await vi.advanceTimersByTimeAsync(100)
    expect(requests.some(request => request.body.text === 'removed-while-queued')).toBe(false)
  })
  let controller: ThoughtTranslatorController | undefined

  function start(config: Partial<ThoughtTranslatorConfig> = {}): ThoughtTranslatorController {
    controller = new ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'immersive',
      translateToolSummaries: false, translateTitles: false, localeCode: 'zh-CN', ...config,
    })
    return controller
  }

  beforeEach(() => {
    vi.useFakeTimers()
    document.head.replaceChildren()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-prism-thought-view')
  })

  afterEach(() => {
    controller?.destroy()
    controller = undefined
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each(['disable', 'destroy'] as const)('%s aborts every concurrent request, drops queued work and stays inactive', async (method) => {
    const requests = deferredTranslations()
    const blocks = ['one', 'two', 'three', 'queued'].map(text => thought(text))
    const ctrl = start()
    expect(requests).toHaveLength(3)
    expect(new Set(requests.map(request => request.signal)).size).toBe(3)
    const aborted = requests.map((request) => {
      const listener = vi.fn()
      request.signal.addEventListener('abort', listener)
      return listener
    })

    if (method === 'disable') ctrl.configure({ mode: 'off' })
    else ctrl.destroy()
    ctrl.destroy()
    expect(requests.every(request => request.signal.aborted)).toBe(true)
    expect(aborted.every(listener => listener.mock.calls.length === 1)).toBe(true)

    requests[0]!.fail(new DOMException('Aborted', 'AbortError'))
    requests[1]!.succeed('stale two')
    requests[2]!.succeed('stale three')
    await vi.advanceTimersByTimeAsync(100)
    ctrl.attach()
    ctrl.scanNow()
    ctrl.clearClientCache()
    document.body.click()
    thought('added while off')
    await vi.advanceTimersByTimeAsync(100)

    expect(requests).toHaveLength(3)
    expect(blocks.map(translated)).toEqual([null, null, null, null])
    expect(document.documentElement.hasAttribute('data-ag-prism-thought-view')).toBe(false)
  })

  it('retired finalizers cannot free new concurrency slots or remove new deduplication keys', async () => {
    const requests = deferredTranslations()
    const blocks = ['one', 'two', 'three', 'four'].map(text => thought(text))
    const ctrl = start()
    ctrl.configure({ mode: 'off' })
    ctrl.configure({ mode: 'machine' })
    expect(requests).toHaveLength(6)
    expect(requests.slice(0, 3).every(request => request.signal.aborted)).toBe(true)
    expect(requests.slice(3).every(request => !request.signal.aborted)).toBe(true)

    for (const request of requests.slice(0, 3)) request.succeed(`stale ${request.body.text}`)
    await vi.advanceTimersByTimeAsync(100)
    ctrl.scanNow()
    expect(requests).toHaveLength(6)
    expect(blocks.map(translated)).toEqual([null, null, null, null])

    requests[3]!.succeed('current one')
    await vi.advanceTimersByTimeAsync(0)
    expect(requests).toHaveLength(7)
    expect(requests[6]!.body.text).toBe('four')
    ctrl.scanNow()
    expect(requests).toHaveLength(7)
    expect(translated(blocks[0]!)).toBe('current one')
    expect(requests.slice(4).every(request => !request.signal.aborted)).toBe(true)
  })

  it('keeps requests for equivalent and view-only settings but retires old mode/locale output', async () => {
    const requests = deferredTranslations()
    const block = thought('reasoning')
    const ctrl = start()
    ctrl.configure({
      mode: 'machine', trigger: 'preload', view: 'bilingual', localeCode: 'zh-CN',
      translateToolSummaries: false, translateTitles: false, onOpenOmni: vi.fn(),
    })
    await vi.advanceTimersByTimeAsync(100)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.signal.aborted).toBe(false)
    expect(document.documentElement.getAttribute('data-ag-prism-thought-view')).toBe('bilingual')

    ctrl.configure({ localeCode: 'en' })
    ctrl.scanNow()
    expect(requests[0]!.signal.aborted).toBe(true)
    expect(requests[1]!.body.targetLang).toBe('en')
    requests[1]!.succeed('English result')
    await vi.advanceTimersByTimeAsync(0)
    expect(translated(block)).toBe('English result')

    ctrl.configure({ mode: 'ai', localeCode: 'zh-CN' })
    ctrl.scanNow()
    expect(translated(block)).toBeNull()
    expect(requests[2]!.body).toMatchObject({ mode: 'ai', targetLang: 'zh-CN' })
    requests[2]!.succeed('current Chinese result')
    await vi.advanceTimersByTimeAsync(0)
    requests[0]!.succeed('retired Chinese result')
    await vi.advanceTimersByTimeAsync(100)
    expect(translated(block)).toBe('current Chinese result')
    expect(requests).toHaveLength(3)
  })

  it('cancels ineligible label and collapsed thought requests when translation controls change', async () => {
    const requests = deferredTranslations()
    const block = thought('collapsed reasoning', true)
    const row = document.createElement('div')
    row.innerHTML = '<div data-session-row><span data-testid="session-title">Original title</span></div>'
      + '<div data-variant="read"><span data-testid="tool-summary">Original summary</span></div>'
    document.body.appendChild(row)
    const title = row.querySelector('[data-testid="session-title"]')!
    const summary = row.querySelector('[data-testid="tool-summary"]')!
    const ctrl = start({ translateTitles: true, translateToolSummaries: true })
    expect(requests).toHaveLength(3)

    ctrl.configure({ trigger: 'expand', translateTitles: false, translateToolSummaries: false })
    expect(requests.every(request => request.signal.aborted)).toBe(true)
    for (const request of requests) request.succeed('retired output')
    await vi.advanceTimersByTimeAsync(100)
    expect(translated(block)).toBeNull()
    expect(title.textContent).toBe('Original title')
    expect(summary.textContent).toBe('Original summary')
    expect(requests).toHaveLength(3)

    ctrl.configure({ translateTitles: true })
    ctrl.scanNow()
    expect(requests).toHaveLength(4)
    expect(requests[3]!.body.kind).toBe('title')
    requests[3]!.succeed('current title')
    await vi.advanceTimersByTimeAsync(100)
    expect(title.textContent).toBe('current title')
    expect(summary.textContent).toBe('Original summary')
  })

  it('cache clear aborts pending writers and late completions cannot poison replacement cache entries', async () => {
    const requests = deferredTranslations()
    const block = thought('same source')
    const ctrl = start()
    ctrl.clearClientCache()
    expect(requests).toHaveLength(2)
    expect(requests[0]!.signal.aborted).toBe(true)
    requests[1]!.succeed('fresh translation')
    await vi.advanceTimersByTimeAsync(0)
    requests[0]!.succeed('stale translation')
    await vi.advanceTimersByTimeAsync(100)
    expect(translated(block)).toBe('fresh translation')

    block.remove()
    const replacement = thought('same source')
    ctrl.scanNow()
    expect(translated(replacement)).toBe('fresh translation')
    expect(requests).toHaveLength(2)
  })

  it('ordinary network failures retain the retry action and allow a subsequent successful translation', async () => {
    const requests = deferredTranslations()
    const block = thought('original source')
    start()
    requests[0]!.fail(new Error('provider unavailable'))
    await vi.advanceTimersByTimeAsync(0)
    expect(translated(block)).toBe('original source')
    block.querySelector<HTMLButtonElement>('[data-testid="prism-thought-retry-btn"]')!.click()
    expect(requests).toHaveLength(2)
    expect(requests[1]!.signal.aborted).toBe(false)
    requests[1]!.succeed('recovered translation')
    await vi.advanceTimersByTimeAsync(100)
    expect(translated(block)).toBe('recovered translation')
  })

  it('late title responses cannot overwrite new translations after disable/re-enable', async () => {
    const requests = deferredTranslations()
    document.body.innerHTML = '<div data-session-row><span data-testid="session-title">Original title</span></div>'
    const title = document.querySelector('[data-testid="session-title"]')!
    const ctrl = start({ translateTitles: true })
    ctrl.configure({ mode: 'off' })
    ctrl.configure({ mode: 'machine' })
    requests[1]!.succeed('fresh title')
    await vi.advanceTimersByTimeAsync(0)
    requests[0]!.succeed('retired title')
    await vi.advanceTimersByTimeAsync(100)
    expect(title.textContent).toBe('fresh title')
    expect(requests).toHaveLength(2)
    ctrl.destroy()
    expect(title.textContent).toBe('Original title')
  })

  it('retains cancellation ownership while fetch has resolved and JSON decoding is still pending', async () => {
    let finishJson!: (value: { translatedText: string }) => void
    const response = new Response('{}', { status: 200 })
    const json = vi.spyOn(response, 'json').mockReturnValue(new Promise((resolve) => { finishJson = resolve }))
    let signal: AbortSignal | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      signal = init?.signal ?? undefined
      return response
    })
    const block = thought('decoding source')
    const ctrl = start()
    await vi.advanceTimersByTimeAsync(0)
    expect(json).toHaveBeenCalledOnce()
    expect(signal?.aborted).toBe(false)
    ctrl.destroy()
    expect(signal?.aborted).toBe(true)
    finishJson({ translatedText: 'late decoded text' })
    await vi.advanceTimersByTimeAsync(100)
    expect(translated(block)).toBeNull()
  })
})
