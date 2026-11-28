// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarStudioController } from '../src/client/runtime/sidebar-studio.ts'

describe('SidebarStudioController', () => {
  let ctrl: SidebarStudioController | null = null

  beforeEach(() => {
    document.head.replaceChildren()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-prism-mode')
    document.documentElement.removeAttribute('data-ag-prism-chat-policy')
    const meta = document.createElement('meta')
    meta.name = 'dsh-prism-api-token'
    meta.content = 'studio-tok'
    document.head.appendChild(meta)
  })

  afterEach(() => {
    ctrl?.destroy()
    ctrl = null
    vi.restoreAllMocks()
  })

  it('has 0 B DOM/attribute footprint when disabled', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    ctrl = new SidebarStudioController({ enabled: false, localeCode: 'en' })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.querySelector('.ag-prism-mode-dock')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-prism-mode')).toBe(false)
  })

  it('mounts Code|Chat+BETA dock, DeepSeek Whale landing, folders/pin/archive, and restores losslessly on off', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      mode: 'code',
      activeChatKind: 'knowledge',
      folders: [],
      assignments: {},
      sessionMeta: {},
    }), { status: 200 }))

    const sidebar = document.createElement('aside')
    sidebar.setAttribute('data-sidebar-root', '')
    const row = document.createElement('div')
    row.setAttribute('data-session-row', '1')
    row.setAttribute('data-session-id', 'sess-1')
    const titleSpan = document.createElement('span')
    titleSpan.textContent = 'Refactor Auth'
    row.appendChild(titleSpan)
    sidebar.appendChild(row)

    const hero = document.createElement('div')
    hero.setAttribute('data-phase', 'hero')
    const composer = document.createElement('textarea')
    composer.setAttribute('data-testid', 'composer-input')
    document.body.append(sidebar, hero, composer)

    ctrl = new SidebarStudioController({ enabled: true, localeCode: 'en' })
    expect(document.querySelector('[data-testid="prism-studio-mode-dock"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="prism-studio-beta-badge"]')?.textContent).toBe('BETA')

    // Switch to Chat mode
    document.querySelector<HTMLButtonElement>('[data-studio-mode="chat"]')?.click()
    expect(document.documentElement.getAttribute('data-ag-prism-mode')).toBe('chat')
    expect(document.querySelector('[data-testid="prism-studio-chat-panel"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="prism-studio-chat-landing"]')).not.toBeNull()

    // Ensure DeepSeek Whale emblem is present & zero crab/claude marks
    const landingHtml = document.querySelector('[data-testid="prism-studio-chat-landing"]')?.outerHTML ?? ''
    expect(landingHtml).toContain('ag-prism-whale-mark')
    expect(landingHtml.toLowerCase()).not.toContain('claude')
    expect(landingHtml.toLowerCase()).not.toContain('gemini')

    // Clicking starter chip inserts prompt into composer
    document.querySelector<HTMLButtonElement>('.ag-prism-starter-chip')?.click()
    expect(composer.value.length).toBeGreaterThan(0)

    // Pin & archive & rename restore losslessly when disabled
    ctrl.setChatPolicy('spark')
    expect(document.documentElement.getAttribute('data-ag-prism-chat-policy')).toBe('spark')
    ctrl.renameSession('sess-1', 'Custom Title')
    expect(titleSpan.textContent).toBe('Custom Title')
    ctrl.createFolder('My Folder')
    ctrl.assignFolder('sess-1', ctrl.getState().folders[0]?.id ?? '')
    ctrl.togglePin('sess-1')
    ctrl.toggleArchive('sess-1')

    // Search & filter controls + new folder input + row action buttons
    const search = document.querySelector<HTMLInputElement>('.ag-prism-studio-search')
    if (search) {
      search.value = 'Custom'
      search.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const filterBtns = document.querySelectorAll<HTMLButtonElement>('.ag-prism-studio-filter-btn')
    filterBtns[2]?.click() // Archived
    filterBtns[1]?.click() // Uncategorized
    filterBtns[0]?.click() // All Chats

    const fldInput = document.querySelector<HTMLInputElement>('.ag-prism-studio-folder-input')
    if (fldInput) fldInput.value = 'Added via UI'
    document.querySelector<HTMLButtonElement>('.ag-prism-studio-folder-btn')?.click()
    expect(ctrl.getState().folders.some(f => f.name === 'Added via UI')).toBe(true)

    // Switch back to Code keeps dock but restores rows
    document.querySelector<HTMLButtonElement>('[data-studio-mode="code"]')?.click()
    expect(document.documentElement.getAttribute('data-ag-prism-mode')).toBe('code')
    expect(titleSpan.textContent).toBe('Refactor Auth')

    ctrl.configure({ enabled: false })
    expect(document.querySelector('[data-testid="prism-studio-mode-dock"]')).toBeNull()
    expect(document.querySelector('[data-testid="prism-studio-chat-landing"]')).toBeNull()
    expect(titleSpan.textContent).toBe('Refactor Auth')
    expect(row.hidden).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-prism-mode')).toBe(false)
  })

  it('loads host state, exercises folder/pin/archive/unassign/greeting times, MutationObserver, and missing hero', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 27, 15, 0, 0)) // afternoon
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      ok: true,
      mode: 'chat',
      activeChatKind: 'spark',
      folders: [{ id: 'f1', name: 'Work' }],
      assignments: { 'sess-1': 'f1' },
      sessionMeta: { 'sess-1': { pinned: true, archived: true, customTitle: 'Saved Title' } },
    }), { status: 200 }))

    const sidebar = document.createElement('aside')
    sidebar.setAttribute('data-testid', 'sidebar')
    const r1 = document.createElement('div')
    r1.setAttribute('data-session-row', '1')
    r1.setAttribute('data-session-id', 'sess-1')
    const s1 = document.createElement('span')
    s1.textContent = 'Default Title'
    r1.appendChild(s1)
    sidebar.appendChild(r1)
    const hero = document.createElement('div')
    hero.setAttribute('data-phase', 'hero')
    document.body.append(sidebar, hero)

    const newClicks: number[] = []
    ctrl = new SidebarStudioController({
      enabled: true,
      localeCode: 'en',
      onNewChat: () => { newClicks.push(1) },
    })
    await vi.advanceTimersByTimeAsync(10)
    expect(ctrl.getState().mode).toBe('chat')
    expect(ctrl.getState().chatPolicy).toBe('spark')
    expect(s1.textContent).toBe('Saved Title')

    // New chat button + Pure policy click + Folder filter button + Row pin/archive action buttons
    document.querySelector<HTMLButtonElement>('.ag-prism-studio-new-btn')?.click()
    expect(newClicks).toHaveLength(1)
    document.querySelector<HTMLButtonElement>('[data-studio-policy="pure"]')?.click()

    const rowActionBtns = r1.querySelectorAll<HTMLButtonElement>('.ag-prism-row-action-btn')
    rowActionBtns[0]?.click() // unpin
    rowActionBtns[1]?.click() // unarchive
    ctrl.assignFolder('sess-1', '')
    ctrl.renameSession('sess-1', '')
    expect(s1.textContent).toBe('Default Title')
    ctrl.createFolder('   ') // empty ignored
    // Afternoon greeting + Evening greeting + MutationObserver + hero removal
    vi.setSystemTime(new Date(2026, 10, 27, 14, 0, 0))
    ctrl.configure({ localeCode: 'en' })
    vi.setSystemTime(new Date(2026, 10, 27, 21, 0, 0))
    ctrl.render()
    hero.remove()
    await vi.advanceTimersByTimeAsync(70)
    expect(document.querySelector('[data-testid="prism-studio-chat-landing"]')).toBeNull()

    // Morning greeting + configure({}) + unassigned/no-span row + folder filter click + loadStateOnce disable mid-flight
    vi.setSystemTime(new Date(2026, 10, 27, 9, 0, 0))
    ctrl.configure({ localeCode: 'en' })
    const noSpanRow = document.createElement('div')
    noSpanRow.setAttribute('data-session-row', '1')
    noSpanRow.textContent = 'No span row'
    sidebar.appendChild(noSpanRow)
    const hero2 = document.createElement('div')
    hero2.setAttribute('data-phase', 'hero')
    document.body.appendChild(hero2)
    ctrl.createFolder('Alpha')
    const fBtns = document.querySelectorAll<HTMLButtonElement>('.ag-prism-studio-filter-btn')
    fBtns[fBtns.length - 1]?.click() // custom folder filter
    fBtns[1]?.click() // uncategorized filter
    await vi.advanceTimersByTimeAsync(70)

    let resolveLateStudio!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((res) => { resolveLateStudio = res }))
    ctrl.configure({ enabled: false })
    ctrl.configure({ localeCode: 'zh-CN' }) // configure while disabled
    ctrl.render() // render while disabled
    const ctrl2 = new SidebarStudioController({ enabled: true, localeCode: 'en' })
    ctrl2.configure({ enabled: false })
    resolveLateStudio(new Response(JSON.stringify({ mode: 'chat', sessionMeta: { s1: { customTitle: 123 } } }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)

    // Cover loadStateOnce defaults (missing fields + falsy sessionMeta flags + code/knowledge mode)
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      mode: 'code',
      activeChatKind: 'knowledge',
      sessionMeta: { sEmpty: { pinned: false, archived: false, customTitle: '' } },
    }), { status: 200 }))
    const ctrl3 = new SidebarStudioController({ enabled: true, localeCode: 'en' })
    await vi.advanceTimersByTimeAsync(10)
    ctrl3.destroy()

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
    const ctrl4 = new SidebarStudioController({ enabled: true, localeCode: 'en' })
    await vi.advanceTimersByTimeAsync(10)
    ctrl4.destroy()
    ctrl2.destroy()
    vi.useRealTimers()
  })

  it('targets Rows.tsx span.title without clobbering span.slot and wires UI rename + assign-folder triggers', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const sidebar = document.createElement('aside')
    sidebar.setAttribute('data-sidebar-root', '')
    const row = document.createElement('div')
    row.setAttribute('data-session-row', '')
    row.setAttribute('data-session-id', 'sess-dsh')
    const slotSpan = document.createElement('span')
    slotSpan.className = '_slot_aaa'
    const dot = document.createElement('span')
    dot.className = 'dot'
    slotSpan.appendChild(dot)
    const titleSpan = document.createElement('span')
    titleSpan.className = '_title_bbb'
    titleSpan.textContent = 'DSH Original'
    const timeSpan = document.createElement('span')
    timeSpan.className = '_time_ccc'
    timeSpan.textContent = '5m'
    row.append(slotSpan, titleSpan, timeSpan)
    sidebar.appendChild(row)
    document.body.appendChild(sidebar)

    ctrl = new SidebarStudioController({ enabled: true, localeCode: 'en' })
    ctrl.setMode('chat')
    ctrl.createFolder('Backend')
    const folderId = ctrl.getState().folders[0]!.id

    // Rename via visible UI button + inline input (Escape cancels, Enter commits, click twice toggles)
    const renameBtn = row.querySelector<HTMLButtonElement>('[data-studio-action="rename"]')!
    renameBtn.click()
    const input1 = row.querySelector<HTMLInputElement>('.ag-prism-row-rename-input')!
    input1.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    input1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(row.querySelector('.ag-prism-row-rename-input')).toBeNull()

    renameBtn.click()
    renameBtn.click() // second click closes open input
    expect(row.querySelector('.ag-prism-row-rename-input')).toBeNull()

    renameBtn.click()
    const input2 = row.querySelector<HTMLInputElement>('.ag-prism-row-rename-input')!
    input2.value = 'Renamed via UI'
    input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(titleSpan.textContent).toBe('Renamed via UI')
    expect(slotSpan.contains(dot)).toBe(true)

    // Assign folder via visible <select> dropdown
    const folderSelect = row.querySelector<HTMLSelectElement>('[data-studio-action="assign-folder"]')!
    folderSelect.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    folderSelect.value = folderId
    folderSelect.dispatchEvent(new Event('change', { bubbles: true }))
    expect(ctrl.getState().assignments['sess-dsh']).toBe(folderId)

    ctrl.setMode('code')
    expect(titleSpan.textContent).toBe('Renamed via UI'.replace('Renamed via UI', 'DSH Original'))
    expect(slotSpan.contains(dot)).toBe(true)
  })

  it('preserves dock button identity across MutationObserver cycles without self-triggering', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))

    const sidebar = document.createElement('aside')
    sidebar.setAttribute('data-sidebar-root', '')
    const hero = document.createElement('div')
    hero.setAttribute('data-phase', 'hero')
    document.body.append(sidebar, hero)

    ctrl = new SidebarStudioController({ enabled: true, localeCode: 'en' })
    const initialChatBtn = document.querySelector<HTMLButtonElement>('[data-studio-mode="chat"]')!
    const initialCodeBtn = document.querySelector<HTMLButtonElement>('[data-studio-mode="code"]')!

    // Advance timers across multiple 60ms observer windows
    await vi.advanceTimersByTimeAsync(240)
    expect(document.querySelector('[data-studio-mode="chat"]')).toBe(initialChatBtn)
    expect(document.querySelector('[data-studio-mode="code"]')).toBe(initialCodeBtn)

    // Switch to chat, verify panel & button identity survive subsequent external mutations
    initialChatBtn.click()
    const initialPanel = document.querySelector('[data-testid="prism-studio-chat-panel"]')!
    const unrelated = document.createElement('div')
    document.body.appendChild(unrelated)
    await vi.advanceTimersByTimeAsync(240)
    expect(document.querySelector('[data-studio-mode="chat"]')).toBe(initialChatBtn)
    expect(document.querySelector('[data-testid="prism-studio-chat-panel"]')).toBe(initialPanel)
    vi.useRealTimers()
  })
})
