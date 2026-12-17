// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InlineDiffController, type InlineDiffPayload } from '../src/theme/client/runtime/inline-diff-client.ts'
import {
  INLINE_DIFF_MAX_CLIENT_LINES,
  INLINE_DIFF_PREVIEW_LINES,
  createInlineDiffWindow,
} from '../src/theme/client/runtime/inline-diff-presentation.ts'

function targetRow(): HTMLButtonElement {
  const row = document.createElement('div')
  row.dataset.variant = 'edit'
  row.dataset.filePath = 'src/bounded.ts'
  const trigger = document.createElement('button')
  trigger.dataset.testid = 'diff-line-count'
  trigger.textContent = '+130 -0'
  row.appendChild(trigger)
  document.body.appendChild(row)
  return trigger
}

describe('inline diff bounded presentation', () => {
  let controller: InlineDiffController
  let requests: unknown[]
  let payload: InlineDiffPayload

  beforeEach(() => {
    vi.useFakeTimers()
    requests = []
    payload = { ok: true, mode: 'git-diff', source: 'worktree', fileName: 'bounded.ts', additions: 130, deletions: 0 }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
      requests.push(JSON.parse(String(init?.body)))
      return Response.json(payload)
    })
    controller = new InlineDiffController({
      enabled: true,
      localeCode: 'en',
      getWorkspaceRoot: () => 'C:\\project',
    })
  })

  afterEach(() => {
    controller.destroy()
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('windows the first 120 delivered rows and reveals only rows already returned', async () => {
    payload.lines = Array.from({ length: 130 }, (_, index) => ({
      kind: 'add' as const,
      ln: String(index + 1),
      sign: '+',
      text: `line ${index + 1}`,
    }))
    payload.totalLines = 130
    const trigger = targetRow()
    trigger.click()
    await vi.advanceTimersByTimeAsync(0)

    const card = trigger.parentElement!.nextElementSibling as HTMLElement
    const content = card.querySelector<HTMLElement>('.ag-cs-inline-diff-content')!
    expect(content.dataset.diffPreview).toBe('bounded')
    expect(card.querySelectorAll('.ag-cs-inline-diff-line')).toHaveLength(INLINE_DIFF_PREVIEW_LINES)
    const more = card.querySelector<HTMLButtonElement>('[data-prism-diff-show-all]')!
    expect(more.textContent).toBe('Show 10 more lines')

    more.click()
    expect(content.dataset.diffPreview).toBe('all')
    expect(card.querySelectorAll('.ag-cs-inline-diff-line')).toHaveLength(130)
    expect(card.querySelector('[data-prism-diff-show-all]')).toBeNull()
    expect(requests).toHaveLength(1)
  })

  it('never renders beyond the client ceiling and reports the undelivered remainder', () => {
    const rows = Array.from({ length: INLINE_DIFF_MAX_CLIENT_LINES + 25 }, (_, index) => index)
    const initial = createInlineDiffWindow(rows, false, 2_000)
    const expanded = createInlineDiffWindow(rows, true, 2_000)
    expect(initial.lines).toHaveLength(INLINE_DIFF_PREVIEW_LINES)
    expect(initial.hiddenDelivered).toBe(INLINE_DIFF_MAX_CLIENT_LINES - INLINE_DIFF_PREVIEW_LINES)
    expect(initial.remainingTotal).toBe(2_000 - INLINE_DIFF_PREVIEW_LINES)
    expect(expanded.lines).toHaveLength(INLINE_DIFF_MAX_CLIENT_LINES)
    expect(expanded.hiddenDelivered).toBe(0)
    expect(expanded.remainingTotal).toBe(800)
  })
})
