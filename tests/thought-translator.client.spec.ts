// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThoughtTranslatorController } from '../src/theme/client/runtime/thought-translator.ts'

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
})
