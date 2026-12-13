// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InlineDiffController, type InlineDiffPayload } from '../src/theme/client/runtime/inline-diff-client.ts'

// Harness 0.2.2-rc.5 ToolRow and DisclosureRow, with synthetic CSS module prefixes.
function toolRow() {
  const row = document.createElement('div')
  row.dataset.variant = 'edit'
  row.dataset.tool = 'apply_patch'
  row.dataset.state = 'ok'
  row.innerHTML = `
    <div data-disclosure-header><div data-disclosure-row role="button" tabindex="0" aria-expanded="true">
      <span class="x_title">Edit</span>
      <button class="x_fileLink"><span>src/test-9.ts</span></button>
      <span class="x_summarySuffix">2 KB</span>
      <span class="x_summarySuffix x_diffStat"><span class="x_diffAdded">+11</span> <span class="x_diffRemoved">-3</span></span>
    </div></div>
    <div class="x_bodyWrap"><div data-diff><button title="Copy">Copy</button><code>+100 -500</code></div>
    <button class="x_inspectButton">Inspect</button></div>`
  document.body.append(row)
  return {
    row, totals: row.querySelector<HTMLElement>('.x_diffStat')!, link: row.querySelector<HTMLButtonElement>('.x_fileLink')!,
    disclosure: row.querySelector<HTMLElement>('[data-disclosure-row]')!,
  }
}

function context(target: Element, shiftKey = false) {
  const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, shiftKey })
  target.dispatchEvent(ev)
  return ev.defaultPrevented
}

const menuItems = () => [...document.querySelectorAll<HTMLButtonElement>('.ag-cs-diff-ctx-menu [role="menuitem"]')]

describe('Inline diff on settled Harness tools', () => {
  let ctrl: InlineDiffController
  let payload: InlineDiffPayload
  const requests: unknown[] = []
  const clipboard = vi.fn(async (_text: string) => {})

  beforeEach(() => {
    vi.useFakeTimers()
    requests.length = 0
    payload = {
      ok: true, mode: 'git-diff', source: 'worktree', fileName: 'test-9.ts', additions: 12, deletions: 6,
      lines: [
        { kind: 'hunk', ln: '', sign: '@@', text: '@@ -1 +1,2 @@' },
        { kind: 'del', ln: '1', sign: '-', text: '<old>' },
        { kind: 'add', ln: '1', sign: '+', text: 'literal…' },
        { kind: 'add', ln: '2', sign: '+', text: 'shortened…', clipped: true },
      ],
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
      requests.push(JSON.parse(String(init?.body)))
      return Response.json(payload)
    })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } })
    ctrl = new InlineDiffController({ enabled: true, localeCode: 'en', getWorkspaceRoot: () => 'C:\\project' })
  })

  afterEach(() => {
    ctrl.destroy()
    window.getSelection()?.removeAllRanges()
    document.body.replaceChildren()
    Reflect.deleteProperty(navigator, 'clipboard')
    clipboard.mockClear()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('preserves disclosure, file, inspect, copy and modified clicks, and reads only the totals with the correct path and hints', async () => {
    const { row, link, totals, disclosure } = toolRow()
    const original = row.innerHTML
    const nativeClick = vi.fn()
    row.addEventListener('click', nativeClick)
    for (const el of [link, disclosure, row.querySelector<HTMLElement>('.x_title')!, ...row.querySelectorAll<HTMLButtonElement>('button:not(.x_fileLink)')]) {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(111)
      el.click()
      expect(context(el)).toBe(false)
    }
    totals.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    expect(nativeClick).toHaveBeenCalledTimes(6)
    expect(requests).toEqual([])
    const child = totals.querySelector<HTMLElement>('.x_diffRemoved')!
    child.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(110)
    child.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(nativeClick).toHaveBeenCalledTimes(6)
    expect(requests).toEqual([{ uri: 'C:\\project\\src\\test-9.ts', hints: { additions: 11, deletions: 3 } }])
    const card = row.nextElementSibling!
    expect(card.textContent).toContain('Working tree vs HEAD')
    expect(card.textContent).toContain('+12 -6')
    expect(card.querySelectorAll('.ag-cs-inline-diff-wrap-tag')).toHaveLength(1)
    expect(card.querySelector('old')).toBeNull()
    expect(totals.dataset.agInlineDiffOpen).toBe('1')
    expect(disclosure.getAttribute('aria-expanded')).toBe('true')
    card.querySelector<HTMLButtonElement>('.ag-cs-inline-diff-btn')!.click()
    expect(clipboard).toHaveBeenCalledWith('C:\\project\\src\\test-9.ts')
    context(card)
    menuItems()[0]!.click()
    expect(clipboard).toHaveBeenCalledWith('@@ -1 +1,2 @@\n-<old>\n+literal…\n+shortened…')
    const fold = card.querySelector<HTMLButtonElement>('.ag-cs-inline-diff-hunk-header')!
    fold.click()
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    context(card)
    menuItems()[2]!.click()
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    ctrl.destroy()
    expect(row.innerHTML).toBe(original)
    expect(row.nextElementSibling).toBeNull()
    expect(document.querySelector('style[data-prism-inline-diff]')).toBeNull()
  })

  it('leaves aggregate patches, non-settled rows, abbreviated home paths and deliverable reviews to Harness', async () => {
    const { row, link, totals } = toolRow()
    const bypass = () => {
      expect(context(totals)).toBe(false)
      totals.click()
      totals.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    }
    for (const state of ['preparing', 'running', 'stopped', 'error']) {
      row.dataset.state = state
      bypass()
    }
    row.dataset.state = 'ok'
    for (const attr of ['data-changed-files', 'data-changes-review', 'data-presented-files-row']) {
      row.setAttribute(attr, '')
      bypass()
      row.removeAttribute(attr)
    }
    link.textContent = '~/src/file.ts'
    bypass()
    link.outerHTML = '<span class="x_fileLinks"><button class="x_fileTargetLink">a.ts</button>, <button class="x_fileTargetLink">b.ts</button></span>'
    bypass()
    row.querySelector<HTMLButtonElement>('.x_fileTargetLink')!.click()
    await vi.advanceTimersByTimeAsync(200)
    expect(requests).toEqual([])
  })

  it('supports a menu on the totals, respects native selection and Shift, and releases menu listeners and stale actions', async () => {
    const { totals, row, link } = toolRow()
    expect(context(totals)).toBe(true)
    expect(menuItems().map(btn => btn.textContent)).toEqual(['Expand inline diff', 'Copy Path'])
    menuItems()[0]!.click()
    await vi.advanceTimersByTimeAsync(0)
    const card = row.nextElementSibling!
    expect(context(card, true)).toBe(false)
    window.getSelection()!.selectAllChildren(card.querySelector('.ag-cs-inline-diff-code')!)
    expect(context(card)).toBe(false)
    window.getSelection()!.removeAllRanges()
    for (const event of ['scroll', 'resize', 'blur']) {
      expect(context(card)).toBe(true)
      window.dispatchEvent(new Event(event))
      expect(menuItems()).toEqual([])
    }
    context(totals)
    expect(menuItems()[0]!.textContent).toBe('Collapse inline diff')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    expect(document.activeElement).toBe(menuItems()[1])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(menuItems()).toEqual([])
    context(totals)
    menuItems()[0]!.click()
    expect(card.isConnected).toBe(false)
    context(totals)
    link.textContent = 'next.ts'
    menuItems()[1]!.click()
    expect(clipboard).not.toHaveBeenCalled()
    expect(requests).toHaveLength(1)
  })

  it.each([
    [{ ok: true, source: 'last-commit', mode: 'git-diff' }, '此文件上次提交的改动'],
    [{ ok: true, source: 'staged', mode: 'git-diff' }, '已暂存的改动'],
    [{ ok: true, source: 'snapshot', mode: 'new-file', truncated: true }, '当前文件快照 · 仅展示部分差异'],
    [{ ok: false, error: 'blocked_sensitive' }, '隐私保护已阻止预览'],
  ] as const)('identifies the actual preview source or restriction for %j', async (response, expected) => {
    payload = response
    ctrl.configure({ localeCode: 'zh-CN' })
    const { totals, row } = toolRow()
    totals.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(row.nextElementSibling!.querySelector('[role="status"]')?.textContent).toBe(expected)
  })
})
