// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InlineDiffController } from '../src/client/runtime/inline-diff-client.ts'

describe('InlineDiffController', () => {
  let ctrl: InlineDiffController | null = null

  beforeEach(() => {
    document.head.replaceChildren()
    document.body.replaceChildren()
    const meta = document.createElement('meta')
    meta.name = 'dsh-prism-api-token'
    meta.content = 'tok-test'
    document.head.appendChild(meta)
  })

  afterEach(() => {
    ctrl?.destroy()
    ctrl = null
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('prefetches on 110ms hover, toggles inline diff card on click, expands to 540px, and caches via LRU', async () => {
    vi.useFakeTimers()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      ok: true,
      mode: 'git-diff',
      fileName: 'src/demo.ts',
      additions: 1,
      deletions: 1,
      truncated: false,
      lines: [
        { kind: 'hunk', ln: '', sign: '', text: '@@ -1,2 +1,2 @@' },
        { kind: 'del', ln: '1: ', sign: '-', text: 'const a = 1' },
        { kind: 'add', ln: ' :1', sign: '+', text: 'const a = 2' },
      ],
    }), { status: 200 }))

    const opened: string[] = []
    const row = document.createElement('div')
    row.setAttribute('data-variant', 'edit')
    row.setAttribute('data-file-path', 'src/demo.ts')
    const countBtn = document.createElement('button')
    countBtn.setAttribute('data-testid', 'diff-line-count')
    countBtn.textContent = '+1 -1'
    row.appendChild(countBtn)
    document.body.appendChild(row)

    ctrl = new InlineDiffController({
      enabled: true,
      localeCode: 'en',
      getWorkspaceRoot: () => '/repo',
      onOpenInSidebar: (p: string) => { opened.push(p) },
    })

    countBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(120)
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Second click uses cached response & mounts .ag-cs-inline-diff-card
    countBtn.click()
    await vi.advanceTimersByTimeAsync(0)
    const card = document.querySelector<HTMLElement>('.ag-cs-inline-diff-card')
    expect(card).not.toBeNull()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(card?.querySelector('.ag-cs-inline-diff-ln')).not.toBeNull()

    // Expand height toggle + sidebar open + context menu
    const btns = card?.querySelectorAll<HTMLButtonElement>('.ag-cs-inline-diff-btn') ?? []
    btns[0]?.click()
    expect(opened).toEqual(['src/demo.ts'])
    btns[1]?.click()
    btns[2]?.click()
    expect(card?.getAttribute('data-expanded')).toBe('true')
    btns[2]?.click()
    expect(card?.getAttribute('data-expanded')).toBe('false')

    // Hunk fold/expand toggle
    const hunkBtn = card?.querySelector<HTMLButtonElement>('.ag-cs-inline-diff-hunk-header')
    hunkBtn?.click()
    hunkBtn?.click()

    card?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
    const ctxItems = document.querySelectorAll<HTMLButtonElement>('.ag-cs-diff-ctx-menu .ag-cs-ctx-menu-item')
    ctxItems[0]?.click()
    card?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
    document.querySelectorAll<HTMLButtonElement>('.ag-cs-diff-ctx-menu .ag-cs-ctx-menu-item')[3]?.click()
    card?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
    document.querySelectorAll<HTMLButtonElement>('.ag-cs-diff-ctx-menu .ag-cs-ctx-menu-item')[4]?.click()

    // Close via X button
    btns[3]?.click()
    expect(document.querySelector('.ag-cs-inline-diff-card')).toBeNull()

    // Hover then mouseout cancels prefetch
    countBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    countBtn.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
    await vi.advanceTimersByTimeAsync(120)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('handles produced-files rows, binary/large/untracked/error notices, and cleans up on disable', async () => {
    let modeIdx = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      modeIdx += 1
      if (modeIdx === 1) {
        return new Response(JSON.stringify({
          ok: true,
          mode: 'binary',
          fileName: 'logo.png',
          additions: 0,
          deletions: 0,
          truncated: false,
          lines: [],
        }), { status: 200 })
      }
      if (modeIdx === 2) {
        return new Response(JSON.stringify({
          ok: true,
          mode: 'new-file',
          fileName: 'new.ts',
          additions: 1,
          deletions: 0,
          truncated: true,
          lines: [{ kind: 'add', ln: '1', sign: '+', text: 'export const x = 1' }],
        }), { status: 200 })
      }
      if (modeIdx === 3) {
        return new Response(JSON.stringify({ ok: false, reason: 'no-changes' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'Diff boom' }), { status: 500 })
    })

    const pfRow = document.createElement('div')
    pfRow.setAttribute('data-produced-files-row', '1')
    const btn = document.createElement('button')
    btn.setAttribute('title', 'assets/logo.png')
    btn.textContent = 'logo.png'
    pfRow.appendChild(btn)

    const pf2 = document.createElement('div')
    pf2.setAttribute('data-produced-files-row', '2')
    const b2 = document.createElement('button')
    b2.setAttribute('title', 'new.ts')
    pf2.appendChild(b2)

    const pf3 = document.createElement('div')
    pf3.setAttribute('data-produced-files-row', '3')
    const b3 = document.createElement('button')
    b3.setAttribute('title', 'clean.ts')
    pf3.appendChild(b3)

    const pf4 = document.createElement('div')
    pf4.setAttribute('data-produced-files-row', '4')
    const b4 = document.createElement('button')
    b4.setAttribute('title', 'err.ts')
    pf4.appendChild(b4)

    document.body.append(pfRow, pf2, pf3, pf4)

    ctrl = new InlineDiffController({
      enabled: true,
      localeCode: 'en',
      getWorkspaceRoot: () => '/repo',
    })

    btn.click()
    await vi.waitFor(() => {
      expect(document.querySelector('.ag-cs-inline-diff-notice')?.textContent).toContain('Binary')
    })

    b2.click()
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('inline threshold')
    })

    b3.click()
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('No text changes')
    })

    b4.click()
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Diff boom')
    })

    ctrl.configure({ enabled: false })
    expect(document.querySelector('.ag-cs-inline-diff-card')).toBeNull()

    // Cover LRU eviction (>48), error fetch, card toggle collapse, menu Copy Path / Open Sidebar event, and fallback path
    vi.useFakeTimers()
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('no clipboard')) },
    })
    let throwFetch = false
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (throwFetch) throw new Error('network boom')
      const rawBody = typeof init?.body === 'string' ? init.body : '{}'
      const b = JSON.parse(rawBody) as { uri?: string }
      return new Response(JSON.stringify({
        ok: true,
        mode: 'git-diff',
        filePath: b.uri,
        additions: 1,
        deletions: 0,
        truncated: false,
        lines: [{ kind: 'add', ln: '1', sign: '+', text: 'line' }],
      }), { status: 200 })
    })
    ctrl.configure({ enabled: true, localeCode: 'en' })

    for (let i = 0; i < 49; i++) {
      const r = document.createElement('div')
      r.setAttribute('data-variant', 'edit')
      const code = document.createElement('code')
      code.textContent = `src/f${i}.ts`
      const cbtn = document.createElement('button')
      cbtn.setAttribute('data-testid', 'diff-line-count')
      cbtn.textContent = '+1'
      r.append(code, cbtn)
      document.body.appendChild(r)
      cbtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(115)
    }

    // Re-hover while pending & click inside card ignored & second click collapses card
    const lastRow = document.body.lastElementChild as HTMLElement
    const lastBtn = lastRow.querySelector<HTMLButtonElement>('[data-testid="diff-line-count"]')!
    lastBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    lastBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    lastBtn.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: lastBtn }))
    lastBtn.click()
    await vi.advanceTimersByTimeAsync(0)
    const openedCard = document.querySelector<HTMLElement>('.ag-cs-inline-diff-card')!
    openedCard.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    let fallbackSidebarPath = ''
    window.addEventListener('dsh:prism:omni-open', (ev: Event) => {
      fallbackSidebarPath = (ev as CustomEvent<{ target: string }>).detail.target
    }, { once: true })
    openedCard.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    const ctxMenu = document.querySelector<HTMLElement>('.ag-cs-diff-ctx-menu')!
    ctxMenu.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    document.querySelectorAll<HTMLButtonElement>('.ag-cs-diff-ctx-menu .ag-cs-ctx-menu-item')[1]?.click()
    openedCard.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelectorAll<HTMLButtonElement>('.ag-cs-diff-ctx-menu .ag-cs-ctx-menu-item')[2]?.click()
    expect(fallbackSidebarPath).toBe('/repo/src/f48.ts')

    // Escape & outside pointerdown close menu
    openedCard.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    openedCard.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))

    // Collapse existing card via second click & test fetch rejection
    lastBtn.click()
    expect(document.querySelector('.ag-cs-inline-diff-card')).toBeNull()
    throwFetch = true
    const errRow = document.createElement('div')
    errRow.setAttribute('data-variant', 'write')
    const noPathBtn = document.createElement('button')
    noPathBtn.setAttribute('data-testid', 'diff-line-count')
    errRow.appendChild(noPathBtn)
    document.body.appendChild(errRow)
    noPathBtn.click() // no filePath -> ignored

    const code2 = document.createElement('code')
    code2.textContent = 'src/throw.ts'
    errRow.appendChild(code2)
    noPathBtn.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(document.body.textContent).toContain('network boom')

    // Cover non-Error throw, empty payload path/lines, mouseout without trigger, non-target hover/click, mid-flight disable
    document.body.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce('string diff err')
    const rStr = document.createElement('div')
    rStr.setAttribute('data-variant', 'edit')
    const pSpan = document.createElement('span')
    pSpan.setAttribute('data-testid', 'tool-file-path')
    pSpan.textContent = 'src/str-err.ts'
    const bStr = document.createElement('button')
    bStr.setAttribute('data-testid', 'diff-line-count')
    rStr.append(pSpan, bStr)
    document.body.appendChild(rStr)
    bStr.click()
    await vi.advanceTimersByTimeAsync(0)

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const rEmpty = document.createElement('div')
    rEmpty.setAttribute('data-variant', 'edit')
    rEmpty.setAttribute('data-file-path', 'src/empty.ts')
    const bEmpty = document.createElement('button')
    bEmpty.setAttribute('data-testid', 'diff-line-count')
    rEmpty.appendChild(bEmpty)
    document.body.appendChild(rEmpty)
    bEmpty.click()
    await vi.advanceTimersByTimeAsync(0)
    const emptyCard = document.querySelectorAll<HTMLElement>('.ag-cs-inline-diff-card')[1]
    emptyCard?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelectorAll<HTMLButtonElement>('.ag-cs-diff-ctx-menu .ag-cs-ctx-menu-item')[0]?.click()

    let resolveMid!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((res) => { resolveMid = res }))
    const rMid = document.createElement('div')
    rMid.setAttribute('data-variant', 'edit')
    rMid.setAttribute('data-file-path', 'src/mid.ts')
    const bMid = document.createElement('button')
    bMid.setAttribute('data-testid', 'diff-line-count')
    rMid.appendChild(bMid)
    document.body.appendChild(rMid)
    bMid.click()
    ctrl.configure({ enabled: false })
    resolveMid(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)

    // Cover configure({ localeCode }) without enabled, mouseout without trigger, and null innerWidth menu clamping
    ctrl.configure({ enabled: true, localeCode: 'en' })
    ctrl.configure({ localeCode: 'zh-CN' })
    document.body.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 0 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 0 })
    const rMenu = document.createElement('div')
    rMenu.setAttribute('data-variant', 'edit')
    rMenu.setAttribute('data-file-path', 'src/m.ts')
    const bMenu = document.createElement('button')
    bMenu.setAttribute('data-testid', 'diff-line-count')
    rMenu.appendChild(bMenu)
    document.body.appendChild(rMenu)
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, reason: 'other', error: '' }), { status: 200 }))
    bMenu.click()
    await vi.advanceTimersByTimeAsync(0)
    const cMenu = document.querySelectorAll<HTMLElement>('.ag-cs-inline-diff-card')
    cMenu[cMenu.length - 1]?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    // Cover pointerdown with closed menu, undefined workspaceRoot, missing error fallback, Text node target, parentElement host
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) // closes menu
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) // menu already null
    ctrl.configure({ getWorkspaceRoot: () => undefined })
    const plainHost = document.createElement('div')
    plainHost.setAttribute('data-file-path', 'src/plain.ts')
    const plainBtn = document.createElement('button')
    plainBtn.setAttribute('data-testid', 'diff-line-count')
    const txtChild = document.createTextNode('+1 -0')
    plainBtn.appendChild(txtChild)
    plainHost.appendChild(plainBtn)
    document.body.appendChild(plainHost)
    txtChild.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    txtChild.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, mode: 'new-file', filePath: 'src/plain.ts', lines: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, reason: 'no-changes', filePath: 'src/unchanged.ts' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, reason: 'other', filePath: 'src/noerr.ts' }), { status: 200 }))
    plainBtn.click()
    await vi.advanceTimersByTimeAsync(0)

    const nochgHost = document.createElement('div')
    nochgHost.setAttribute('data-file-path', 'src/unchanged.ts')
    const nochgBtn = document.createElement('button')
    nochgBtn.setAttribute('data-testid', 'diff-line-count')
    nochgHost.appendChild(nochgBtn)
    document.body.appendChild(nochgHost)
    nochgBtn.click()
    await vi.advanceTimersByTimeAsync(0)

    const noErrHost = document.createElement('div')
    noErrHost.setAttribute('data-file-path', 'src/noerr.ts')
    const noErrBtn = document.createElement('button')
    noErrBtn.setAttribute('data-testid', 'diff-line-count')
    noErrHost.appendChild(noErrBtn)
    document.body.appendChild(noErrHost)
    noErrBtn.click()
    await vi.advanceTimersByTimeAsync(0)

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
    vi.useRealTimers()
  })

  it('extracts paths from DSH ToolRow button.fileLink & ProducedFiles, resolves relative paths against workspaceRoot, and mounts outside button', async () => {
    const requestedUris: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { uri?: string }
      requestedUris.push(body.uri ?? '')
      return new Response(JSON.stringify({
        ok: true,
        mode: 'git-diff',
        fileName: 'main.ts',
        additions: 1,
        deletions: 0,
        lines: [{ kind: 'add', ln: '1', sign: '+', text: 'const x = 1' }],
      }), { status: 200 })
    })

    const toolRow = document.createElement('div')
    toolRow.setAttribute('data-variant', 'edit')
    const discRow = document.createElement('div')
    discRow.setAttribute('data-disclosure-row', '')
    const fileLinkBtn = document.createElement('button')
    fileLinkBtn.type = 'button'
    fileLinkBtn.className = '_fileLink_xyz123'
    fileLinkBtn.textContent = './packages/app/main.ts'
    discRow.appendChild(fileLinkBtn)
    toolRow.appendChild(discRow)

    const pfRow = document.createElement('div')
    pfRow.setAttribute('data-produced-files-row', '')
    const pfBtn = document.createElement('button')
    pfBtn.setAttribute('title', 'src/out.ts')
    pfBtn.textContent = 'out.ts'
    pfRow.appendChild(pfBtn)
    document.body.append(toolRow, pfRow)

    ctrl = new InlineDiffController({
      enabled: true,
      localeCode: 'en',
      getWorkspaceRoot: () => 'C:\\repo\\',
    })

    fileLinkBtn.click()
    await vi.waitFor(() => {
      expect(requestedUris).toContain('C:\\repo\\packages\\app\\main.ts')
      expect(document.querySelector('.ag-cs-inline-diff-box')).not.toBeNull()
    })
    const diffBox = document.querySelector('.ag-cs-inline-diff-box')
    expect(diffBox).not.toBeNull()
    expect(toolRow.contains(diffBox)).toBe(false)
    expect(fileLinkBtn.contains(diffBox)).toBe(false)

    // ProducedFiles relative path resolution & standalone button trigger outside [data-variant]
    pfBtn.click()
    await vi.waitFor(() => {
      expect(requestedUris).toContain('C:\\repo\\src\\out.ts')
    })

    const standaloneBtn = document.createElement('button')
    standaloneBtn.setAttribute('data-testid', 'diff-line-count')
    standaloneBtn.setAttribute('data-file-path', 'C:/abs/file.ts')
    document.body.appendChild(standaloneBtn)
    standaloneBtn.click()
    await vi.waitFor(() => {
      expect(requestedUris).toContain('C:/abs/file.ts')
    })

    // M3C polish #8: clicking chip B in shared [data-produced-files-row] swaps directly from chip A to chip B
    const sharedPfRow = document.createElement('div')
    sharedPfRow.setAttribute('data-produced-files-row', '')
    const chipA = document.createElement('button')
    chipA.setAttribute('title', 'src/chip-a.ts')
    chipA.textContent = 'chip-a.ts'
    const chipB = document.createElement('button')
    chipB.setAttribute('title', 'src/chip-b.ts')
    chipB.textContent = 'chip-b.ts'
    sharedPfRow.append(chipA, chipB)
    document.body.appendChild(sharedPfRow)

    chipA.click()
    await vi.waitFor(() => {
      expect(requestedUris).toContain('C:\\repo\\src\\chip-a.ts')
      expect(sharedPfRow.nextElementSibling?.getAttribute('data-ag-cs-inline-diff')).toBe('1')
    })
    const cardA = sharedPfRow.nextElementSibling

    // Click chip B directly while chip A card is open -> swaps straight to chip B
    chipB.click()
    await vi.waitFor(() => {
      expect(requestedUris).toContain('C:\\repo\\src\\chip-b.ts')
      expect(sharedPfRow.nextElementSibling).not.toBe(cardA)
      expect(sharedPfRow.nextElementSibling?.getAttribute('data-ag-cs-inline-diff')).toBe('1')
    })
    // Clicking chip B again collapses the card
    chipB.click()
    await vi.waitFor(() => {
      expect(sharedPfRow.nextElementSibling).toBeNull()
    })
  })
})
