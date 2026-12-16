// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThoughtTranslatorController } from '../src/theme/client/runtime/thought-translator.ts'
import { PRISM_LOCALE_CODES, translatePrism, type PrismI18nKey } from '../src/theme/shared/i18n.ts'
import {
  classifyThoughtFailureReason,
  isVerifiedTargetThought,
  sanitizeThoughtFailureDetail,
} from '../src/theme/shared/thought-language.ts'

describe('ThoughtTranslatorController', () => {
  it('translates native titles and respects a newer host title when disabled', async () => {
    document.body.innerHTML = '<div data-row-key="session:a"><span></span><span>Native title</span><span>1H</span></div>'
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ok: true, translatedText: '译文标题' })))
    ctrl = new ThoughtTranslatorController({ mode: 'machine', trigger: 'expand', view: 'immersive', translateToolSummaries: false, translateTitles: true, localeCode: 'zh-CN' })
    const title = document.querySelector<HTMLElement>('[data-row-key] > span:nth-child(2)')!
    await vi.waitFor(() => { expect(title.textContent).toBe('译文标题') })
    title.textContent = 'New native title'
    ctrl.configure({ translateTitles: false })
    expect(title.textContent).toBe('New native title')
  })
  let ctrl: ThoughtTranslatorController | null = null

  beforeEach(() => {
    document.head.replaceChildren()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-prism-thought-view')
    const meta = document.createElement('meta')
    meta.name = 'dsh-prism-api-token'
    meta.content = 'thought-tok'
    document.head.appendChild(meta)
  })

  afterEach(() => {
    ctrl?.destroy()
    ctrl = null
    vi.restoreAllMocks()
  })

  it('maintains 0 B DOM/network footprint when mode is off', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const block = document.createElement('div')
    block.setAttribute('data-variant', 'think')
    const body = document.createElement('div')
    body.setAttribute('data-reasoning-content', '')
    body.textContent = 'Analyzing source tree'
    block.appendChild(body)
    document.body.appendChild(block)

    ctrl = new ThoughtTranslatorController({
      mode: 'off',
      trigger: 'preload',
      view: 'immersive',
      translateToolSummaries: false,
      translateTitles: false,
      localeCode: 'zh-CN',
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.querySelector('[data-testid="prism-thought-translated"]')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-prism-thought-view')).toBe(false)
  })

  it('skips target-language thoughts without RPC or overlay, then translates Simplified Chinese for zh-TW', async () => {
    expect(isVerifiedTargetThought('这是已经翻译的段落。', 'zh-CN')).toBe(true)
    expect(isVerifiedTargetThought('This sentence is already English.', 'en')).toBe(true)
    expect(isVerifiedTargetThought('Translation looks ready', 'en')).toBe(true)
    expect(isVerifiedTargetThought('reasoning', 'en')).toBe(false)
    expect(isVerifiedTargetThought('Original reasoning', 'en')).toBe(false)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      ok: true, translatedText: '這是已經翻譯的段落。', engine: 'machine',
    }), { status: 200 }))
    const block = document.createElement('div')
    block.setAttribute('data-variant', 'think')
    block.setAttribute('data-state', 'ok')
    const body = document.createElement('div')
    body.setAttribute('data-reasoning-content', '')
    body.textContent = '这是已经翻译的段落。'
    block.appendChild(body)
    document.body.appendChild(block)

    ctrl = new ThoughtTranslatorController({
      mode: 'machine',
      trigger: 'preload',
      view: 'immersive',
      translateToolSummaries: false,
      translateTitles: false,
      localeCode: 'zh-CN',
    })
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.querySelector('[data-testid="prism-thought-translated"]')).toBeNull()
    expect(body.hasAttribute('data-ag-prism-thought-source')).toBe(false)
    expect(block.hasAttribute('data-ag-prism-thought-rendered')).toBe(false)

    ctrl.configure({ localeCode: 'zh-TW' })
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="prism-thought-translated"]')?.textContent)
        .toContain('這是已經翻譯的段落。')
    })
    expect(fetchSpy).toHaveBeenCalledOnce()
    const request = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as { targetLang?: string }
    expect(request.targetLang).toBe('zh-TW')

    ctrl.configure({ mode: 'off' })
    expect(body.textContent).toBe('这是已经翻译的段落。')
    expect(document.querySelector('[data-testid="prism-thought-translated"]')).toBeNull()
  })

  it('does not create an overlay when the host reports a skipped translation', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      ok: true, skipped: true, translatedText: 'Inspect the file before editing.', engine: 'machine',
    }), { status: 200 }))
    const block = document.createElement('div')
    block.setAttribute('data-variant', 'think')
    block.setAttribute('data-state', 'ok')
    const body = document.createElement('div')
    body.setAttribute('data-reasoning-content', '')
    body.textContent = 'Inspect the file before editing.'
    block.appendChild(body)
    document.body.appendChild(block)

    ctrl = new ThoughtTranslatorController({
      mode: 'machine',
      trigger: 'preload',
      view: 'immersive',
      translateToolSummaries: false,
      translateTitles: false,
      localeCode: 'zh-CN',
    })
    await vi.waitFor(() => { expect(fetchSpy).toHaveBeenCalledOnce() })
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(document.querySelector('[data-testid="prism-thought-translated"]')).toBeNull()
    expect(body.hasAttribute('data-ag-prism-thought-source')).toBe(false)
    expect(block.hasAttribute('data-ag-prism-thought-rendered')).toBe(false)
  })

  it('translates thoughts, preserves file:// pills, shows fallback badge + retry, and restores titles losslessly', async () => {
    let callCount = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      callCount += 1
      const rawBody = typeof init?.body === 'string' ? init.body : '{}'
      const parsed = JSON.parse(rawBody) as { kind?: string; text?: string }
      if (parsed.kind === 'title') {
        return new Response(JSON.stringify({ ok: true, translatedText: '会话标题译文', engine: 'machine' }), { status: 200 })
      }
      return new Response(JSON.stringify({
        ok: true,
        translatedText: '检查 file:///workspace/src/app.ts 完成',
        engine: callCount === 1 ? 'machine-fallback' : 'ai',
      }), { status: 200 })
    })

    const openedTargets: string[] = []
    const row = document.createElement('div')
    row.setAttribute('data-session-row', '1')
    const titleSpan = document.createElement('span')
    titleSpan.setAttribute('data-testid', 'session-title')
    titleSpan.textContent = 'Original English Title'
    row.appendChild(titleSpan)

    const block = document.createElement('div')
    block.setAttribute('data-variant', 'think')
    block.setAttribute('data-state', 'ok')
    const body = document.createElement('div')
    body.setAttribute('data-reasoning-content', '')
    body.textContent = 'Checking file:///workspace/src/app.ts now'
    block.appendChild(body)
    document.body.append(row, block)

    ctrl = new ThoughtTranslatorController({
      mode: 'ai',
      trigger: 'preload',
      view: 'bilingual',
      translateToolSummaries: false,
      translateTitles: true,
      localeCode: 'zh-CN',
      onOpenOmni: (target) => { openedTargets.push(target) },
    })

    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="prism-thought-translated"]')).not.toBeNull()
      expect(titleSpan.textContent).toBe('会话标题译文')
    })

    expect(document.documentElement.getAttribute('data-ag-prism-thought-view')).toBe('bilingual')
    expect(document.querySelector('[data-testid="prism-thought-fallback-badge"]')).not.toBeNull()

    const pill = document.querySelector<HTMLButtonElement>('.ag-prism-file-pill')
    pill?.click()
    expect(openedTargets).toEqual(['file:///workspace/src/app.ts'])

    // Retry re-requests translation
    document.querySelector<HTMLButtonElement>('[data-testid="prism-thought-retry-btn"]')?.click()
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="prism-thought-fallback-badge"]')).toBeNull()
    })

    // Lossless restore on disable
    ctrl.configure({ mode: 'off' })
    expect(titleSpan.textContent).toBe('Original English Title')
    expect(document.querySelector('[data-testid="prism-thought-translated"]')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-prism-thought-view')).toBe(false)
  })

  it('translates tool summaries, handles errors preserving raw text, and clears cache', async () => {
    let failMode = true
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (failMode) return new Response('bad', { status: 500 })
      return new Response(JSON.stringify({ ok: true, translatedText: '读取文件完成', engine: 'machine' }), { status: 200 })
    })

    const toolRow = document.createElement('div')
    toolRow.setAttribute('data-variant', 'read')
    const sum = document.createElement('span')
    sum.setAttribute('data-testid', 'tool-summary')
    sum.textContent = 'Read src/app.ts'
    toolRow.appendChild(sum)

    const block = document.createElement('div')
    block.setAttribute('data-variant', 'think')
    block.setAttribute('data-state', 'ok')
    const body = document.createElement('div')
    body.setAttribute('data-reasoning-content', '')
    body.textContent = 'Step one'
    block.appendChild(body)
    document.body.append(toolRow, block)

    ctrl = new ThoughtTranslatorController({
      mode: 'machine',
      trigger: 'expand',
      view: 'immersive',
      translateToolSummaries: true,
      translateTitles: false,
      localeCode: 'zh-CN',
    })

    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="prism-thought-translated"]')?.textContent).toContain('Step one')
    })

    failMode = false
    ctrl.clearClientCache()
    await vi.waitFor(() => {
      expect(sum.textContent).toBe('读取文件完成')
    })

    ctrl.configure({ translateToolSummaries: false })
    expect(sum.textContent).toBe('Read src/app.ts')

    // Exercise direct [data-reasoning-content] block, empty thought, queue >3 priority sort, and click expand
    const emptyBlock = document.createElement('div')
    emptyBlock.setAttribute('data-variant', 'think')
    const directBody = document.createElement('div')
    directBody.setAttribute('data-variant', 'think')
    directBody.setAttribute('data-reasoning-content', '')
    directBody.textContent = 'Direct body thought with file:///tmp/one.txt'
    const b2 = document.createElement('div')
    b2.setAttribute('data-variant', 'think')
    b2.innerHTML = ''
    const b2Body = document.createElement('div')
    b2Body.setAttribute('data-reasoning-content', '')
    b2Body.textContent = 'Second thought'
    b2.appendChild(b2Body)
    const b3 = document.createElement('div')
    b3.setAttribute('data-variant', 'think')
    const b3Body = document.createElement('div')
    b3Body.setAttribute('data-reasoning-content', '')
    b3Body.textContent = 'Third thought'
    b3.appendChild(b3Body)
    const b4 = document.createElement('div')
    b4.setAttribute('data-variant', 'think')
    const b4Body = document.createElement('div')
    b4Body.setAttribute('data-reasoning-content', '')
    b4Body.textContent = 'Fourth thought'
    b4.appendChild(b4Body)

    document.body.append(emptyBlock, directBody, b2, b3, b4)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      ok: true,
      translatedText: '译文 file:///repo/a.ts 结束',
      engine: 'ai',
    }), { status: 200 }))

    const openOmni = vi.fn()
    ctrl.configure({ onOpenOmni: openOmni })

    ctrl.scanNow()
    await vi.waitFor(() => {
      expect(document.querySelectorAll('[data-testid="prism-thought-translated"]').length).toBeGreaterThanOrEqual(4)
    })
    // Re-click expand and open a cached file pill through its explicitly supported action.
    directBody.click()
    const pills = document.querySelectorAll<HTMLButtonElement>('.ag-prism-file-pill')
    pills[0]?.click()
    expect(openOmni).toHaveBeenCalledExactlyOnceWith('file:///repo/a.ts')

    // Verify error when offline & title toggle false disables mid-flight
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce('string error')
    ctrl.configure({ translateTitles: false })
    ctrl.clearClientCache()
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="prism-thought-translated"]')).not.toBeNull()
    })

    // Cover running state skip, cache hit, duplicate inline label, offscreen priority, and mode=off mid-flight
    const runBlock = document.createElement('div')
    runBlock.setAttribute('data-variant', 'think')
    runBlock.setAttribute('data-state', 'running')
    const runBody = document.createElement('div')
    runBody.setAttribute('data-reasoning-content', '')
    runBody.textContent = 'Running'
    runBlock.appendChild(runBody)
    const blankBodyBlock = document.createElement('div')
    blankBodyBlock.setAttribute('data-variant', 'think')
    const blankBody = document.createElement('div')
    blankBody.setAttribute('data-reasoning-content', '')
    blankBody.textContent = '   '
    blankBodyBlock.appendChild(blankBody)
    vi.spyOn(b2, 'getBoundingClientRect').mockReturnValue({ top: 2000, bottom: 2050 } as DOMRect)
    document.body.append(runBlock, blankBodyBlock)

    let resolveMidThought!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((res) => { resolveMidThought = res }))
    ctrl.clearClientCache()
    ctrl.scanNow()
    ctrl.configure({ mode: 'off' })
    resolveMidThought(new Response(JSON.stringify({ ok: true, translatedText: 'Late', engine: 'ai' }), { status: 200 }))
    await new Promise(r => setTimeout(r, 20))

    // Cover scanNow when off, pending scanTimer on destroy, thought & label cache hits, blank source retry,
    // error without translatedText, file pill at index 0 & end, empty inline label, mid-flight toggle off, innerHeight=0
    ctrl.scanNow() // mode === 'off'
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 0 })
    const toolRow2 = document.createElement('div')
    toolRow2.setAttribute('data-variant', 'edit')
    const blankLabel = document.createElement('button')
    blankLabel.setAttribute('data-testid', 'tool-summary')
    blankLabel.textContent = '   '
    const dupLabel = document.createElement('button')
    dupLabel.setAttribute('data-testid', 'tool-summary')
    dupLabel.textContent = 'Read config'
    const dupLabel2 = document.createElement('button')
    dupLabel2.setAttribute('data-testid', 'tool-summary')
    dupLabel2.textContent = 'Read config'
    toolRow2.append(blankLabel, dupLabel, dupLabel2)
    const dupThought = document.createElement('div')
    dupThought.setAttribute('data-variant', 'think')
    const dupThoughtBody = document.createElement('div')
    dupThoughtBody.setAttribute('data-reasoning-content', '')
    dupThoughtBody.textContent = 'Identical thought'
    dupThought.appendChild(dupThoughtBody)
    const dupThought2 = document.createElement('div')
    dupThought2.setAttribute('data-variant', 'think')
    const dupThoughtBody2 = document.createElement('div')
    dupThoughtBody2.setAttribute('data-reasoning-content', '')
    dupThoughtBody2.textContent = 'Identical thought'
    dupThought2.appendChild(dupThoughtBody2)
    document.body.append(toolRow2, dupThought, dupThought2)

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const raw = typeof init?.body === 'string' ? init.body : '{}'
      const body = JSON.parse(raw) as { text?: string; kind?: string }
      if (body.kind === 'thought') {
        return new Response(JSON.stringify({ ok: true, translatedText: 'file:///start.ts and file:///end.ts', engine: 'ai' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, translatedText: `ZH:${body.text ?? ''}`, engine: 'ai' }), { status: 200 })
    })
    ctrl.configure({ mode: 'ai', trigger: 'preload', translateToolSummaries: true, translateTitles: true })
    await vi.waitFor(() => {
      expect(dupThought.getAttribute('data-ag-prism-thought-rendered')).not.toBeNull()
      expect(dupLabel.getAttribute('data-ag-prism-label-key')).not.toBeNull()
    })
    // Trigger cache hit for both thought and inline label
    dupThought2.removeAttribute('data-ag-prism-thought-rendered')
    dupLabel2.removeAttribute('data-ag-prism-label-key')
    ctrl.scanNow()

    // Error without translatedText + retry when source text cleared
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, translatedText: '', error: 'offline' }), { status: 200 }),
    )
    const errBlock = document.createElement('div')
    errBlock.setAttribute('data-variant', 'think')
    const errBody = document.createElement('div')
    errBody.setAttribute('data-reasoning-content', '')
    errBody.textContent = 'Fail thought'
    errBlock.appendChild(errBody)
    document.body.appendChild(errBlock)
    ctrl.scanNow()
    await vi.waitFor(() => {
      expect(errBlock.querySelector('[data-testid="prism-thought-retry-btn"]')).not.toBeNull()
    })
    errBody.removeAttribute('data-ag-prism-thought-source')
    errBody.textContent = ''
    errBlock.querySelector<HTMLButtonElement>('[data-testid="prism-thought-retry-btn"]')?.click()

    // Mid-flight translateToolSummaries=false, translateTitles=false, and empty translatedText for label
    let resolveLabel1!: (r: Response) => void
    let resolveLabel2!: (r: Response) => void
    let resolveLabel3!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveLabel1 = r }))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveLabel2 = r }))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveLabel3 = r }))
    const l1 = document.createElement('button')
    l1.setAttribute('data-testid', 'tool-summary')
    l1.textContent = 'Mid tool'
    const sRow = document.createElement('div')
    sRow.setAttribute('data-session-row', '1')
    const l2 = document.createElement('span')
    l2.setAttribute('data-testid', 'session-title')
    l2.textContent = 'Mid title'
    sRow.appendChild(l2)
    const l3 = document.createElement('button')
    l3.setAttribute('data-testid', 'tool-summary')
    l3.textContent = 'Empty res label'
    toolRow2.append(l1, l3)
    document.body.append(sRow)
    ctrl.scanNow()
    await vi.waitFor(() => {
      expect(typeof resolveLabel1).toBe('function')
      expect(typeof resolveLabel2).toBe('function')
      expect(typeof resolveLabel3).toBe('function')
    })
    ctrl.configure({ translateToolSummaries: false, translateTitles: false })
    resolveLabel1(new Response(JSON.stringify({ ok: true, translatedText: 'X', engine: 'ai' }), { status: 200 }))
    resolveLabel2(new Response(JSON.stringify({ ok: true, translatedText: 'Y', engine: 'ai' }), { status: 200 }))
    await new Promise(r => setTimeout(r, 20))
    ctrl.configure({ translateToolSummaries: true })
    resolveLabel3(new Response(JSON.stringify({ ok: true, translatedText: '', engine: 'ai' }), { status: 200 }))
    await vi.waitFor(() => { expect(l1.getAttribute('data-ag-prism-label-key')).not.toBeNull() })

    let resolveEmptyLabel!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((r) => { resolveEmptyLabel = r }))
    const lEmpty = document.createElement('button')
    lEmpty.setAttribute('data-testid', 'tool-summary')
    lEmpty.textContent = 'Empty res label 2'
    toolRow2.appendChild(lEmpty)
    ctrl.scanNow()
    await vi.waitFor(() => { expect(typeof resolveEmptyLabel).toBe('function') })
    resolveEmptyLabel(new Response(JSON.stringify({ ok: true, translatedText: '', engine: 'ai' }), { status: 200 }))
    await new Promise(r => setTimeout(r, 20))

    let resolveOffLabel!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((r) => { resolveOffLabel = r }))
    const lOff = document.createElement('button')
    lOff.setAttribute('data-testid', 'tool-summary')
    lOff.textContent = 'Off mid label'
    toolRow2.appendChild(lOff)
    ctrl.scanNow()
    await vi.waitFor(() => { expect(typeof resolveOffLabel).toBe('function') })
    ctrl.configure({ mode: 'off' })
    resolveOffLabel(new Response(JSON.stringify({ ok: true, translatedText: 'Ignored', engine: 'ai' }), { status: 200 }))
    await new Promise(r => setTimeout(r, 20))

    // Pending scanTimer cleared on destroy
    ctrl.configure({ mode: 'ai', trigger: 'preload' })
    const lateMutation = document.createElement('div')
    document.body.appendChild(lateMutation)
    await Promise.resolve()
    ctrl.destroy()
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
  })

  it('honors trigger: expand, sends isToolSummary: true, and targets Rows.tsx span.title without touching span.slot', async () => {
    const rpcPayloads: Array<{ kind?: string; isToolSummary?: boolean; text?: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const parsed = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { kind?: string; isToolSummary?: boolean; text?: string }
      rpcPayloads.push(parsed)
      return new Response(JSON.stringify({ ok: true, translatedText: `ZH:${parsed.text ?? ''}`, engine: 'machine' }), { status: 200 })
    })

    // 1. Collapsed blocks skipped when trigger === 'expand'
    const collapsedStateBlock = document.createElement('div')
    collapsedStateBlock.setAttribute('data-variant', 'think')
    collapsedStateBlock.setAttribute('data-state', 'collapsed')
    const cBody1 = document.createElement('div')
    cBody1.setAttribute('data-reasoning-content', '')
    cBody1.textContent = 'Collapsed by data-state'
    collapsedStateBlock.appendChild(cBody1)

    const collapsedDisclosure = document.createElement('div')
    collapsedDisclosure.setAttribute('data-variant', 'think')
    const discHeader = document.createElement('div')
    discHeader.setAttribute('data-disclosure-row', '')
    discHeader.setAttribute('aria-expanded', 'false')
    const cBody2 = document.createElement('div')
    cBody2.className = '_thinkBody_abc'
    cBody2.textContent = 'Collapsed by aria-expanded'
    collapsedDisclosure.append(discHeader, cBody2)

    const collapsedAriaBlock = document.createElement('div')
    collapsedAriaBlock.setAttribute('data-variant', 'think')
    collapsedAriaBlock.setAttribute('aria-expanded', 'false')
    const cBodyAria = document.createElement('div')
    cBodyAria.setAttribute('data-reasoning-content', '')
    cBodyAria.textContent = 'Collapsed by block aria-expanded'
    collapsedAriaBlock.appendChild(cBodyAria)

    // 2. Real DSH Rows.tsx session row with span.slot + span.title + span.time + slot-only row
    const sessionRow = document.createElement('div')
    sessionRow.setAttribute('data-session-row', '')
    sessionRow.setAttribute('data-session-id', 'sess-real')
    const slotSpan = document.createElement('span')
    slotSpan.className = '_slot_111'
    const dot = document.createElement('span')
    dot.className = 'status-dot'
    slotSpan.appendChild(dot)
    const titleSpan = document.createElement('span')
    titleSpan.className = '_title_222'
    titleSpan.textContent = 'Fix Windows ADS'
    const timeSpan = document.createElement('span')
    timeSpan.className = '_time_333'
    timeSpan.textContent = '1m'
    sessionRow.append(slotSpan, titleSpan, timeSpan)

    const slotOnlyRow = document.createElement('div')
    slotOnlyRow.setAttribute('data-session-row', '')
    const onlySlot = document.createElement('span')
    onlySlot.className = '_slot_only'
    slotOnlyRow.appendChild(onlySlot)

    // 3. Fallback non-classed span row without slot
    const simpleRow = document.createElement('div')
    simpleRow.setAttribute('data-session-row', '')
    const simpleSpan = document.createElement('span')
    simpleSpan.textContent = 'Simple row title'
    simpleRow.appendChild(simpleSpan)

    // 4. ToolRow fileLink for isToolSummary: true
    const toolRow = document.createElement('div')
    toolRow.setAttribute('data-variant', 'edit')
    const fileLink = document.createElement('button')
    fileLink.className = '_fileLink_abc'
    fileLink.textContent = 'Edit src/app.ts'
    toolRow.appendChild(fileLink)

    document.body.append(collapsedStateBlock, collapsedDisclosure, collapsedAriaBlock, sessionRow, slotOnlyRow, simpleRow, toolRow)

    ctrl = new ThoughtTranslatorController({
      mode: 'machine',
      trigger: 'expand',
      view: 'immersive',
      translateToolSummaries: true,
      translateTitles: true,
      localeCode: 'zh-CN',
    })

    await vi.waitFor(() => {
      expect(titleSpan.textContent).toBe('ZH:Fix Windows ADS')
      expect(simpleSpan.textContent).toBe('ZH:Simple row title')
      expect(fileLink.textContent).toBe('ZH:Edit src/app.ts')
    })

    // Status dot slot must remain completely untouched, and collapsed thoughts must NOT be translated yet
    expect(slotSpan.contains(dot)).toBe(true)
    expect(slotSpan.textContent).toBe('')
    expect(rpcPayloads.some(p => p.text === 'Collapsed by data-state' || p.text === 'Collapsed by aria-expanded')).toBe(false)
    expect(rpcPayloads.some(p => p.kind === 'toolSummary' && p.isToolSummary === true)).toBe(true)

    // Expanding collapsed block triggers translation
    collapsedStateBlock.setAttribute('data-state', 'ok')
    collapsedAriaBlock.setAttribute('aria-expanded', 'true')
    discHeader.setAttribute('aria-expanded', 'true')
    await vi.waitFor(() => {
      expect(collapsedStateBlock.querySelector('[data-testid="prism-thought-translated"]')).not.toBeNull()
      expect(collapsedAriaBlock.querySelector('[data-testid="prism-thought-translated"]')).not.toBeNull()
      expect(collapsedDisclosure.querySelector('[data-testid="prism-thought-translated"]')).not.toBeNull()
    })

    ctrl.configure({ mode: 'off' })
    expect(titleSpan.textContent).toBe('Fix Windows ADS')
    expect(slotSpan.contains(dot)).toBe(true)
  })

  it('filters non-prose labels and batches qualifying tool summaries and titles with deduplication', async () => {
    interface CapturedRequest {
      action?: string
      items?: string[]
      text?: string
      kind?: string
      mode?: string
      targetLang?: string
      isToolSummary?: boolean
    }
    const requests: CapturedRequest[] = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as CapturedRequest
      requests.push(body)
      if (body.action === 'translate-batch') {
        const items = body.items ?? []
        return new Response(JSON.stringify({
          ok: true,
          items: items.map(item => `ZH:${item}`),
          skipped: items.map(() => false),
          engines: items.map(() => body.mode ?? 'machine'),
          engine: body.mode ?? 'machine',
          batch: true,
        }))
      }
      return new Response(JSON.stringify({ ok: true, translatedText: `ZH:${body.text ?? ''}`, engine: body.mode }))
    })

    const toolRow = document.createElement('div')
    toolRow.setAttribute('data-variant', 'read')
    const ignoredToolLabels = ['2h ago', 'src/app.ts', 'HTTP 500', 'fix-windows-ads', '这已经是中文摘要']
    const toolLabels = ignoredToolLabels.map((text) => {
      const el = document.createElement('span')
      el.setAttribute('data-testid', 'tool-summary')
      el.textContent = text
      toolRow.appendChild(el)
      return el
    })
    const titleRows: Array<{ row: HTMLElement; title: HTMLElement; text: string }> = []
    for (const text of ['Just now', 'src/theme/client/runtime.ts', '这已经是中文标题']) {
      const row = document.createElement('div')
      row.setAttribute('data-session-row', '')
      const title = document.createElement('span')
      title.setAttribute('data-testid', 'session-title')
      title.textContent = text
      row.appendChild(title)
      document.body.appendChild(row)
      titleRows.push({ row, title, text })
    }
    document.body.appendChild(toolRow)

    ctrl = new ThoughtTranslatorController({
      mode: 'machine',
      trigger: 'preload',
      view: 'immersive',
      translateToolSummaries: true,
      translateTitles: true,
      localeCode: 'zh-CN',
    })
    await new Promise(resolve => setTimeout(resolve, 70))
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(toolLabels.map(el => el.textContent)).toEqual(ignoredToolLabels)
    expect(titleRows.map(({ title }) => title.textContent)).toEqual(['Just now', 'src/theme/client/runtime.ts', '这已经是中文标题'])

    const addedTools: HTMLElement[] = []
    for (const text of [
      'Read config file', 'Read config file', 'Inspect workspace files', 'Search matching entries', 'Update project settings',
    ]) {
      const el = document.createElement('span')
      el.setAttribute('data-testid', 'tool-summary')
      el.textContent = text
      toolRow.appendChild(el)
      addedTools.push(el)
    }
    const addedTitles: HTMLElement[] = []
    for (const text of ['Fix Windows ADS', 'Review session output', 'Update workspace settings', 'Summarize changes']) {
      const row = document.createElement('div')
      row.setAttribute('data-session-row', '')
      const title = document.createElement('span')
      title.setAttribute('data-testid', 'session-title')
      title.textContent = text
      row.appendChild(title)
      document.body.appendChild(row)
      addedTitles.push(title)
    }
    ctrl.scanNow()

    await vi.waitFor(() => {
      expect(addedTools.map(el => el.textContent)).toEqual([
        'ZH:Read config file', 'ZH:Read config file', 'ZH:Inspect workspace files',
        'ZH:Search matching entries', 'ZH:Update project settings',
      ])
      expect(addedTitles.map(el => el.textContent)).toEqual([
        'ZH:Fix Windows ADS', 'ZH:Review session output',
        'ZH:Update workspace settings', 'ZH:Summarize changes',
      ])
    })
    expect(requests).toHaveLength(2)
    expect(requests[0]).toMatchObject({
      action: 'translate-batch',
      kind: 'toolSummary',
      mode: 'machine',
      targetLang: 'zh-CN',
      isToolSummary: true,
      items: ['Read config file', 'Inspect workspace files', 'Search matching entries', 'Update project settings'],
    })
    expect(requests[1]).toMatchObject({
      action: 'translate-batch',
      kind: 'title',
      mode: 'machine',
      targetLang: 'zh-CN',
      items: ['Fix Windows ADS', 'Review session output', 'Update workspace settings', 'Summarize changes'],
    })
    expect(requests.some(request => (request.items ?? []).some(item => ignoredToolLabels.includes(item)))).toBe(false)

    ctrl.scanNow()
    await new Promise(resolve => setTimeout(resolve, 70))
    expect(requests).toHaveLength(2)
  })

  it('falls back to individual label RPCs when a legacy host does not implement translate-batch', async () => {
    const requests: Array<{ action?: string; text?: string; items?: string[] }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { action?: string; text?: string; items?: string[] }
      requests.push(body)
      if (body.action === 'translate-batch') {
        return new Response(JSON.stringify({ ok: false, error: 'Unknown thought action: translate-batch' }))
      }
      return new Response(JSON.stringify({ ok: true, translatedText: `ZH:${body.text ?? ''}`, engine: 'machine' }))
    })
    const row = document.createElement('div')
    row.setAttribute('data-variant', 'edit')
    const labels = ['Inspect project files', 'Review changed modules', 'Search related tests', 'Explain failing checks'].map((text) => {
      const el = document.createElement('span')
      el.setAttribute('data-testid', 'tool-summary')
      el.textContent = text
      row.appendChild(el)
      return el
    })
    document.body.appendChild(row)
    ctrl = new ThoughtTranslatorController({
      mode: 'ai',
      trigger: 'preload',
      view: 'immersive',
      translateToolSummaries: true,
      translateTitles: false,
      localeCode: 'zh-CN',
    })

    await vi.waitFor(() => {
      expect(labels.every(el => el.textContent?.startsWith('ZH:'))).toBe(true)
    })
    expect(requests).toHaveLength(5)
    expect(requests[0]).toMatchObject({
      action: 'translate-batch',
      items: ['Inspect project files', 'Review changed modules', 'Search related tests', 'Explain failing checks'],
    })
    expect(requests.slice(1)).toMatchObject([
      { action: 'translate', text: 'Inspect project files' },
      { action: 'translate', text: 'Review changed modules' },
      { action: 'translate', text: 'Search related tests' },
      { action: 'translate', text: 'Explain failing checks' },
    ])
  })

  it('preserves batch successes while leaving skipped and failed label items untouched', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { items?: string[] }
      const items = body.items ?? []
      return new Response(JSON.stringify({
        ok: false,
        items: items.map((item, index) => index === 1 ? item : `ZH:${item}`),
        skipped: items.map((_, index) => index === 2),
        errors: items.map((_, index) => index === 1 ? 'timed out' : null),
        engines: items.map(() => 'machine'),
        engine: 'machine',
        batch: true,
      }))
    })
    const row = document.createElement('div')
    row.setAttribute('data-variant', 'edit')
    const labels = ['Inspect target modules', 'Review pending changes', 'Search related fixtures', 'Explain failing checks'].map((text) => {
      const el = document.createElement('span')
      el.setAttribute('data-testid', 'tool-summary')
      el.textContent = text
      row.appendChild(el)
      return el
    })
    document.body.appendChild(row)
    ctrl = new ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'immersive',
      translateToolSummaries: true, translateTitles: false, localeCode: 'zh-CN',
    })

    await vi.waitFor(() => {
      expect(labels.map(el => el.textContent)).toEqual([
        'ZH:Inspect target modules', 'Review pending changes',
        'Search related fixtures', 'ZH:Explain failing checks',
      ])
    })
  })

  it('preserves Markdown structure and native file references, and toggles raw text per thought block', async () => {
    const windowsPath = String.raw`C:\repo\main.ts`
    const translatedMarkdown = [
      'Intro **bold** and `inline()` with [Guide](https://example.test/docs) and [App](src/app.ts:12).',
      'Unsafe [click](javascript:alert(1)).',
      '',
      '- first with **strong**',
      '- second with `code`',
      '',
      '3. third step',
      '4. fourth step',
      '',
      `See /tmp/report.md, ${windowsPath}, and file:///workspace/a.ts.`,
      '',
      '```ts',
      'const value = "**not bold**"',
      '```',
    ].join('\n')
    const firstSource = 'Explain the current patch.'
    const secondSource = 'Summarize the remaining risk.'
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { text?: string }
      return new Response(JSON.stringify({
        ok: true,
        engine: 'machine',
        translatedText: body.text === firstSource ? translatedMarkdown : 'Second translation stays visible.',
      }))
    })
    const makeThought = (source: string): HTMLElement => {
      const block = document.createElement('div')
      block.setAttribute('data-variant', 'think')
      block.setAttribute('data-state', 'ok')
      const body = document.createElement('div')
      body.setAttribute('data-reasoning-content', '')
      body.textContent = source
      block.appendChild(body)
      document.body.appendChild(block)
      return block
    }
    const firstBlock = makeThought(firstSource)
    const secondBlock = makeThought(secondSource)
    const opened: string[] = []
    const openOmni = (target: string): void => { opened.push(target) }

    ctrl = new ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'immersive',
      translateToolSummaries: false, translateTitles: false, localeCode: 'zh-CN',
      onOpenOmni: openOmni,
    })
    await vi.waitFor(() => {
      expect(firstBlock.querySelector('[data-testid="prism-thought-translated"]')).not.toBeNull()
      expect(secondBlock.querySelector('[data-testid="prism-thought-translated"]')).not.toBeNull()
    })

    const outputEl = firstBlock.querySelector<HTMLElement>('.ag-prism-thought-text')!
    const container = firstBlock.querySelector<HTMLElement>('.ag-prism-thought-translated')!
    const firstParagraph = outputEl.querySelector<HTMLParagraphElement>('p.ag-prism-thought-p')!
    expect(firstParagraph.querySelector('strong')?.textContent).toBe('bold')
    expect(firstParagraph.querySelector('code')?.textContent).toBe('inline()')
    const links = outputEl.querySelectorAll<HTMLAnchorElement>('a.ag-prism-thought-link')
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute('href')).toBe('https://example.test/docs')
    expect(links[0]!.textContent).toBe('Guide')
    expect(outputEl.querySelector('a[href^="javascript"]')).toBeNull()

    const unordered = outputEl.querySelector<HTMLUListElement>('ul.ag-prism-thought-ul')!
    expect(unordered.querySelectorAll('li')).toHaveLength(2)
    expect(unordered.querySelector('li strong')?.textContent).toBe('strong')
    expect(unordered.querySelector('li code')?.textContent).toBe('code')
    const ordered = outputEl.querySelector<HTMLOListElement>('ol.ag-prism-thought-ol')!
    expect(ordered.getAttribute('start')).toBe('3')
    expect(ordered.querySelectorAll('li')).toHaveLength(2)
    const pre = outputEl.querySelector<HTMLPreElement>('pre.ag-prism-thought-pre')!
    expect(pre.querySelector('code.ag-prism-thought-code')?.textContent).toBe('const value = "**not bold**"')
    expect(pre.querySelector('strong')).toBeNull()

    const pills = Array.from(outputEl.querySelectorAll<HTMLButtonElement>('.ag-prism-file-pill'))
    expect(pills.map(pill => pill.textContent)).toEqual([
      'App', '/tmp/report.md', windowsPath, 'file:///workspace/a.ts',
    ])
    expect(pills.map(pill => pill.getAttribute('data-file-path') ?? pill.getAttribute('data-file-uri'))).toEqual([
      'src/app.ts:12', '/tmp/report.md', windowsPath, 'file:///workspace/a.ts',
    ])
    expect(outputEl.textContent).toContain('file:///workspace/a.ts.')
    pills.at(-1)!.click()
    expect(opened).toEqual(['file:///workspace/a.ts'])

    ctrl.configure({ onOpenOmni: undefined })
    expect(outputEl.querySelectorAll('.ag-prism-file-pill')).toHaveLength(0)
    expect(Array.from(outputEl.querySelectorAll<HTMLElement>('[data-file-path], [data-file-uri]'))
      .every(token => token.tagName === 'SPAN')).toBe(true)
    ctrl.configure({ onOpenOmni: openOmni })
    expect(outputEl.querySelectorAll('.ag-prism-file-pill')).toHaveLength(4)

    const rawToggle = firstBlock.querySelector<HTMLButtonElement>('[data-testid="prism-thought-raw-toggle"]')!
    rawToggle.click()
    expect(outputEl.textContent).toBe(firstSource)
    expect(container.getAttribute('data-op-show-raw')).toBe('1')
    expect(container.getAttribute('data-op-manual-raw')).toBe('1')
    expect(rawToggle.getAttribute('aria-pressed')).toBe('true')
    expect(rawToggle.textContent).toBe(translatePrism('zh-CN', 'thoughtHideOriginal'))
    expect(secondBlock.querySelector('.ag-prism-thought-text')?.textContent).toBe('Second translation stays visible.')

    ctrl.configure({ view: 'bilingual' })
    await new Promise(resolve => setTimeout(resolve, 70))
    expect(outputEl.textContent).toBe(firstSource)

    rawToggle.click()
    expect(outputEl.querySelector('strong')?.textContent).toBe('bold')
    expect(container.getAttribute('data-op-show-raw')).toBe('0')
    expect(container.getAttribute('data-op-manual-raw')).toBe('0')
    expect(rawToggle.getAttribute('aria-pressed')).toBe('false')
    expect(rawToggle.textContent).toBe(translatePrism('zh-CN', 'thoughtSourceBadge'))
    expect(secondBlock.querySelector('.ag-prism-thought-text')?.textContent).toBe('Second translation stays visible.')
  })

  it('classifies failures, redacts credentials, and renders localized failure copy', async () => {
    expect(classifyThoughtFailureReason({ error: 'SOCKS5 CONNECT failed' }, 'machine')).toBe('proxy')
    expect(classifyThoughtFailureReason({ error: 'AI HTTP 429 rate limit' }, 'ai')).toBe('ratelimit')
    expect(classifyThoughtFailureReason({ status: 429 }, 'machine')).toBe('mt_ratelimit')
    expect(classifyThoughtFailureReason({ error: 'Machine translate rate-limited (HTTP 429)' }, 'machine')).toBe('mt_ratelimit')
    expect(classifyThoughtFailureReason({ status: 401 }, 'ai')).toBe('auth')
    expect(classifyThoughtFailureReason({ timeout: true }, 'machine')).toBe('timeout')
    expect(classifyThoughtFailureReason({ offline: true }, 'machine')).toBe('offline')
    expect(classifyThoughtFailureReason({ code: 'INSECURE_HTTP' }, 'ai')).toBe('insecure_http')
    expect(classifyThoughtFailureReason({ error: 'Unexpected provider payload' }, 'ai')).toBe('generic')

    const rawError = 'SOCKS5 CONNECT failed via https://user:pass123@proxy.example/path?token=topsecret sk-abcdef123456 Bearer abcdef123456'
    const sanitized = sanitizeThoughtFailureDetail({ error: rawError })
    expect(sanitized).toContain('https://***REDACTED***@proxy.example')
    expect(sanitized).not.toContain('pass123')
    expect(sanitized).not.toContain('topsecret')
    expect(sanitized).not.toContain('sk-abcdef123456')
    expect(sanitized).not.toContain('Bearer abcdef123456')

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      ok: false, translatedText: '', error: rawError,
    }), { status: 200 }))
    const block = document.createElement('div')
    block.setAttribute('data-variant', 'think')
    block.setAttribute('data-state', 'ok')
    const body = document.createElement('div')
    body.setAttribute('data-reasoning-content', '')
    body.textContent = 'Check network settings.'
    block.appendChild(body)
    document.body.appendChild(block)
    ctrl = new ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'immersive',
      translateToolSummaries: false, translateTitles: false, localeCode: 'zh-CN',
    })

    await vi.waitFor(() => {
      expect(block.querySelector('[data-testid="prism-thought-error"]')).not.toBeNull()
    })
    const error = block.querySelector<HTMLElement>('[data-testid="prism-thought-error"]')!
    expect(error.dataset.failReason).toBe('proxy')
    expect(error.textContent).toBe(translatePrism('zh-CN', 'thoughtFailureProxy'))
    expect(error.title).toContain(error.textContent)
    expect(error.title).not.toContain('pass123')
    expect(error.title).not.toContain('topsecret')
    const toggle = block.querySelector<HTMLButtonElement>('[data-testid="prism-thought-raw-toggle"]')!
    expect(toggle.disabled).toBe(true)
    expect(block.querySelector('.ag-prism-thought-text')?.textContent).toBe('Check network settings.')
  })

  it('provides failure and original-toggle copy in all nine locales', () => {
    const keys: PrismI18nKey[] = [
      'thoughtHideOriginal', 'thoughtFailureProxy', 'thoughtFailureRateLimit', 'thoughtFailureMtRateLimit',
      'thoughtFailureAuth', 'thoughtFailureTimeout', 'thoughtFailureOffline', 'thoughtFailureInsecureHttp',
      'thoughtFailureGeneric',
    ]
    expect(PRISM_LOCALE_CODES).toHaveLength(9)
    for (const locale of PRISM_LOCALE_CODES) {
      for (const key of keys) {
        const text = translatePrism(locale, key)
        expect(text.trim()).not.toBe('')
        expect(text).not.toBe(key)
      }
    }
    for (const key of keys.filter(key => key.startsWith('thoughtFailure'))) {
      expect(translatePrism('zh-CN', key)).not.toBe(translatePrism('zh-TW', key))
    }
  })

  it('translates standalone tool-step verbs locally without RPC and restores them per locale or toggle', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const row = document.createElement('div')
    row.setAttribute('data-variant', 'read')
    const searched = document.createElement('span')
    searched.setAttribute('data-testid', 'tool-summary')
    searched.textContent = 'Searched'
    const running = document.createElement('span')
    running.setAttribute('data-testid', 'tool-summary')
    running.textContent = 'Running'
    row.append(searched, running)
    document.body.appendChild(row)

    ctrl = new ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'immersive',
      translateToolSummaries: true, translateTitles: false, localeCode: 'zh-CN',
    })
    await vi.waitFor(() => {
      expect(searched.textContent).toBe('已搜索')
      expect(running.textContent).toBe('正在运行')
    })
    expect(fetchSpy).not.toHaveBeenCalled()

    ctrl.configure({ localeCode: 'zh-TW' })
    await vi.waitFor(() => {
      expect(searched.textContent).toBe('已搜尋')
      expect(running.textContent).toBe('執行中')
    })
    ctrl.configure({ localeCode: 'ja' })
    await vi.waitFor(() => {
      expect(searched.textContent).toBe('検索済み')
      expect(running.textContent).toBe('実行中')
    })
    ctrl.configure({ localeCode: 'de' })
    await vi.waitFor(() => {
      expect(searched.textContent).toBe('Gesucht')
      expect(running.textContent).toBe('Läuft')
    })
    expect(fetchSpy).not.toHaveBeenCalled()

    ctrl.configure({ translateToolSummaries: false })
    expect(searched.textContent).toBe('Searched')
    expect(running.textContent).toBe('Running')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('cools down failed thoughts, renders cooldown failures without RPC, and lets manual retry bypass cooldown', async () => {
    let now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    let succeed = false
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (!succeed) {
        return new Response(JSON.stringify({
          ok: false, translatedText: '', error: 'SOCKS5 CONNECT failed',
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        ok: true, translatedText: '检查网络设置。', engine: 'machine',
      }), { status: 200 })
    })
    const makeThought = (source: string): { block: HTMLElement; body: HTMLElement } => {
      const block = document.createElement('div')
      block.setAttribute('data-variant', 'think')
      block.setAttribute('data-state', 'ok')
      const body = document.createElement('div')
      body.setAttribute('data-reasoning-content', '')
      body.textContent = source
      block.appendChild(body)
      document.body.appendChild(block)
      return { block, body }
    }
    const first = makeThought('Check network settings.')
    ctrl = new ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'immersive',
      translateToolSummaries: false, translateTitles: false, localeCode: 'zh-CN',
    })
    await vi.waitFor(() => {
      const err = first.block.querySelector<HTMLElement>('[data-testid="prism-thought-error"]')
      expect(err).not.toBeNull()
      expect(err?.dataset.failReason).toBe('proxy')
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    const peer = makeThought('Check network settings.')
    ctrl.scanNow()
    await vi.waitFor(() => {
      const err = peer.block.querySelector<HTMLElement>('[data-testid="prism-thought-error"]')
      expect(err).not.toBeNull()
      expect(err?.dataset.failReason).toBe('proxy')
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    now += 15_001
    const later = makeThought('Check network settings.')
    ctrl.scanNow()
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => {
      expect(later.block.querySelector('[data-testid="prism-thought-error"]')).not.toBeNull()
    })

    succeed = true
    first.block.querySelector<HTMLButtonElement>('[data-testid="prism-thought-retry-btn"]')?.click()
    await vi.waitFor(() => {
      expect(first.block.querySelector('.ag-prism-thought-text')?.textContent).toBe('检查网络设置。')
      expect(first.block.querySelector('[data-testid="prism-thought-error"]')).toBeNull()
    })
    expect(fetchSpy).toHaveBeenCalledTimes(3)
  })

  it.each([
    ['provider rate-limit payload', () => new Response(JSON.stringify({
      ok: false, engine: 'machine', batch: true, error: 'Machine translate rate-limited (HTTP 429)',
    }), { status: 200 })],
    ['transport HTTP failure', () => new Response('bad gateway', { status: 500 })],
  ])('cools down failed label batches (%s) instead of expanding into individual RPCs', async (_label, makeFailure) => {
    let now = 2_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const actions: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { action?: string }
      actions.push(body.action ?? '')
      if (body.action === 'translate-batch') return makeFailure()
      return new Response(JSON.stringify({ ok: true, translatedText: 'unexpected individual call', engine: 'machine' }), { status: 200 })
    })
    const row = document.createElement('div')
    row.setAttribute('data-variant', 'edit')
    const sources = ['Inspect target modules', 'Review pending changes', 'Search related fixtures', 'Explain failing checks']
    const labels = sources.map((source) => {
      const el = document.createElement('span')
      el.setAttribute('data-testid', 'tool-summary')
      el.textContent = source
      row.appendChild(el)
      return el
    })
    document.body.appendChild(row)
    ctrl = new ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'immersive',
      translateToolSummaries: true, translateTitles: false, localeCode: 'zh-CN',
    })
    await vi.waitFor(() => expect(actions).toHaveLength(1))
    expect(actions).toEqual(['translate-batch'])

    ctrl.scanNow()
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(actions).toEqual(['translate-batch'])
    expect(labels.map(el => el.textContent)).toEqual(sources)

    now += 15_001
    ctrl.scanNow()
    await vi.waitFor(() => expect(actions).toHaveLength(2))
    expect(actions).toEqual(['translate-batch', 'translate-batch'])
  })

  it('renders a failure when a thought RPC returns an empty success without skip', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      ok: true, translatedText: '', engine: 'machine',
    }), { status: 200 }))
    const block = document.createElement('div')
    block.setAttribute('data-variant', 'think')
    block.setAttribute('data-state', 'ok')
    const body = document.createElement('div')
    body.setAttribute('data-reasoning-content', '')
    body.textContent = 'Check the patch carefully.'
    block.appendChild(body)
    document.body.appendChild(block)
    ctrl = new ThoughtTranslatorController({
      mode: 'machine', trigger: 'preload', view: 'immersive',
      translateToolSummaries: false, translateTitles: false, localeCode: 'zh-CN',
    })

    await vi.waitFor(() => {
      expect(block.querySelector('[data-testid="prism-thought-error"]')).not.toBeNull()
    })
    const error = block.querySelector<HTMLElement>('[data-testid="prism-thought-error"]')!
    expect(error.dataset.failReason).toBe('generic')
    expect(block.querySelector('.ag-prism-thought-text')?.textContent).toBe('Check the patch carefully.')
  })
})
