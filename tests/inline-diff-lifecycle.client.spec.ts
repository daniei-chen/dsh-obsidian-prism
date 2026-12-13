// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InlineDiffController, type InlineDiffControllerConfig } from '../src/theme/client/runtime/inline-diff-client.ts'

interface DiffRequest {
  signal: AbortSignal
  uri: string
  succeed: (text: string) => void
  fail: (error: Error) => void
}

// Late responses remain deliverable even after abort, as with a transport already parsing JSON.
function deferredDiffs(): DiffRequest[] {
  const requests: DiffRequest[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise<Response>((resolve, reject) => {
    if (!init?.signal) throw new Error('Diff request must own an AbortSignal')
    if (typeof init.body !== 'string') throw new Error('Diff request must send JSON')
    const body = JSON.parse(init.body) as { uri: string }
    requests.push({
      signal: init.signal,
      uri: body.uri,
      succeed: (text) => {
        resolve(new Response(JSON.stringify({
          ok: true, mode: 'git-diff', filePath: body.uri,
          lines: [{ kind: 'add', ln: '1', sign: '+', text }],
        }), { status: 200 }))
      },
      fail: reject,
    })
  }))
  return requests
}

function target(filePath: string): { row: HTMLElement; button: HTMLButtonElement } {
  const row = document.createElement('div')
  row.setAttribute('data-variant', 'edit')
  row.setAttribute('data-file-path', filePath)
  const button = document.createElement('button')
  button.setAttribute('data-testid', 'diff-line-count')
  button.textContent = '+1 -0'
  row.appendChild(button)
  document.body.appendChild(row)
  return { row, button }
}

function cardText(row: HTMLElement): string | null {
  const sibling = row.nextElementSibling
  return sibling?.matches('[data-testid="prism-inline-diff-card"]') ? sibling.textContent : null
}

describe('InlineDiffController request lifetimes', () => {
  let controller: InlineDiffController | undefined

  function start(config: Partial<InlineDiffControllerConfig> = {}): InlineDiffController {
    controller = new InlineDiffController({
      enabled: true, localeCode: 'en', getWorkspaceRoot: () => '/repo', ...config,
    })
    return controller
  }

  beforeEach(() => {
    vi.useFakeTimers()
    document.head.replaceChildren()
    document.body.replaceChildren()
  })

  afterEach(() => {
    controller?.destroy()
    controller = undefined
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each(['disable', 'destroy'] as const)('%s aborts concurrent HTTP requests, cancels hover and rejects late results', async (method) => {
    const requests = deferredDiffs()
    const first = target('first.ts')
    const second = target('second.ts')
    const queued = target('queued.ts')
    const ctrl = start()
    first.button.click()
    second.button.click()
    queued.button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    expect(requests).toHaveLength(2)
    expect(requests[0]!.signal).not.toBe(requests[1]!.signal)
    const aborted = requests.map((request) => {
      const listener = vi.fn()
      request.signal.addEventListener('abort', listener)
      return listener
    })

    if (method === 'disable') ctrl.configure({ enabled: false })
    else ctrl.destroy()
    ctrl.destroy()
    expect(requests.every(request => request.signal.aborted)).toBe(true)
    expect(aborted.every(listener => listener.mock.calls.length === 1)).toBe(true)
    requests[0]!.succeed('stale successful response')
    requests[1]!.fail(new DOMException('Aborted', 'AbortError'))
    await vi.advanceTimersByTimeAsync(200)
    ctrl.attach()
    first.button.click()
    queued.button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(200)
    expect(requests).toHaveLength(2)
    expect(document.querySelector('[data-testid="prism-inline-diff-card"]')).toBeNull()
  })

  it('re-enable owns fresh same-key requests and retired finalizers cannot delete their deduplication', async () => {
    const requests = deferredDiffs()
    const { row, button } = target('same.ts')
    const ctrl = start()
    button.click()
    ctrl.configure({ enabled: false })
    ctrl.configure({ enabled: true })
    button.click()
    expect(requests).toHaveLength(2)
    expect(requests[0]!.signal.aborted).toBe(true)
    requests[0]!.succeed('stale result')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toBeNull()

    button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(110)
    button.click()
    expect(requests).toHaveLength(2)
    expect(requests[1]!.signal.aborted).toBe(false)
    requests[1]!.succeed('fresh result')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('fresh result')
    expect(document.querySelectorAll('[data-testid="prism-inline-diff-card"]')).toHaveLength(1)
  })

  it('late stale responses cannot overwrite a newer rendered card or its LRU entry', async () => {
    const requests = deferredDiffs()
    const { row, button } = target('same.ts')
    const ctrl = start()
    button.click()
    ctrl.destroy()
    ctrl.configure({ enabled: true })
    button.click()
    requests[1]!.succeed('fresh cache result')
    await vi.advanceTimersByTimeAsync(0)
    requests[0]!.succeed('stale cache result')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('fresh cache result')
    button.click()
    button.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('fresh cache result')
    expect(cardText(row)).not.toContain('stale cache result')
    expect(requests).toHaveLength(2)
  })

  it('deduplicates hover/click HTTP while independent targets settle concurrently', async () => {
    const requests = deferredDiffs()
    const first = target('first.ts')
    const second = target('second.ts')
    start()
    first.button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(110)
    first.button.click()
    first.button.click()
    second.button.click()
    expect(requests).toHaveLength(2)

    requests[1]!.succeed('second diff')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(second.row)).toContain('second diff')
    expect(cardText(first.row)).toBeNull()
    expect(requests[0]!.signal.aborted).toBe(false)
    requests[0]!.succeed('first diff')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(first.row)).toContain('first diff')
    expect(document.querySelectorAll('[data-testid="prism-inline-diff-card"]')).toHaveLength(2)
  })

  it('preserves HTTP across presentation and equivalent-workspace configuration changes', async () => {
    const requests = deferredDiffs()
    const { row, button } = target('same.ts')
    const ctrl = start()
    button.click()
    ctrl.configure({ enabled: true, localeCode: 'zh-CN', getWorkspaceRoot: () => '/repo', onOpenInSidebar: vi.fn() })
    button.click()
    expect(requests).toHaveLength(1)
    expect(requests[0]!.signal.aborted).toBe(false)
    requests[0]!.succeed('current diff')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('current diff')
  })

  it('workspace changes abort all old requests and isolate new resolved paths', async () => {
    const requests = deferredDiffs()
    const first = target('same.ts')
    const second = target('other.ts')
    const ctrl = start()
    first.button.click()
    second.button.click()
    ctrl.configure({ getWorkspaceRoot: () => '/next' })
    expect(requests.every(request => request.signal.aborted)).toBe(true)
    first.button.click()
    expect(requests[2]!.uri).toBe('/next/same.ts')
    requests[2]!.succeed('new workspace diff')
    await vi.advanceTimersByTimeAsync(0)
    requests[0]!.succeed('old workspace diff')
    requests[1]!.fail(new Error('late old workspace failure'))
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(first.row)).toContain('new workspace diff')
    expect(cardText(second.row)).toBeNull()
    expect(document.body.textContent).not.toContain('old workspace')
  })

  it('rejects responses when a live workspace getter changes before another interaction', async () => {
    const requests = deferredDiffs()
    let workspace = '/old'
    const { row, button } = target('same.ts')
    start({ getWorkspaceRoot: () => workspace })
    button.click()
    workspace = '/new'
    requests[0]!.succeed('obsolete root')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toBeNull()
    button.click()
    expect(requests[1]!.uri).toBe('/new/same.ts')
    requests[1]!.succeed('current root')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('current root')
  })

  it('reports current network failures, retries them and ignores older failures after re-enable', async () => {
    const requests = deferredDiffs()
    const { row, button } = target('same.ts')
    const ctrl = start()
    button.click()
    ctrl.configure({ enabled: false })
    ctrl.configure({ enabled: true })
    button.click()
    requests[1]!.fail(new Error('current network failure'))
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('current network failure')
    requests[0]!.fail(new Error('retired failure'))
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('current network failure')
    expect(cardText(row)).not.toContain('retired failure')

    button.click()
    button.click()
    expect(requests).toHaveLength(3)
    requests[2]!.succeed('recovered diff')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('recovered diff')
  })

  it('retains cancellation ownership until JSON decoding finishes after fetch resolves', async () => {
    let finishJson!: (value: { ok: boolean; filePath: string }) => void
    const response = new Response('{}', { status: 200 })
    const json = vi.spyOn(response, 'json').mockReturnValue(new Promise((resolve) => { finishJson = resolve }))
    let signal: AbortSignal | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      signal = init?.signal ?? undefined
      return response
    })
    const { row, button } = target('decoding.ts')
    const ctrl = start()
    button.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(json).toHaveBeenCalledOnce()
    expect(signal?.aborted).toBe(false)
    ctrl.destroy()
    expect(signal?.aborted).toBe(true)
    finishJson({ ok: true, filePath: '/repo/decoding.ts' })
    await vi.advanceTimersByTimeAsync(200)
    expect(cardText(row)).toBeNull()
  })

  it('releases a stalled request at the deadline and ignores its late reply after retry', async () => {
    const requests = deferredDiffs()
    const { button, row } = target('slow.ts')
    start()
    button.click()
    await vi.advanceTimersByTimeAsync(5499)
    expect(button.hasAttribute('data-prism-diff-loading')).toBe(true)
    expect(requests[0]!.signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(requests[0]!.signal.aborted).toBe(true)
    expect(button.hasAttribute('data-prism-diff-loading')).toBe(false)
    expect(cardText(row)).toContain('timed out')
    button.click()
    button.click()
    requests[1]!.succeed('current')
    requests[0]!.succeed('obsolete')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('current')
    button.click()
    button.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toContain('current')
    expect(requests).toHaveLength(2)
  })

  it('bounds pending reads, still joins existing requests and releases all markers on disable', async () => {
    const requests = deferredDiffs()
    const ctrl = start()
    const rows = Array.from({ length: 33 }, (_, i) => target(`file${i}.ts`))
    for (const { button } of rows) button.click()
    const duplicate = target('file0.ts')
    duplicate.button.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(requests).toHaveLength(32)
    expect(cardText(rows[32]!.row)).toContain('busy')
    requests[0]!.succeed('shared')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(duplicate.row)).toContain('shared')
    expect(cardText(rows[0]!.row)).toContain('shared')
    ctrl.configure({ enabled: false })
    expect(document.querySelector('[data-prism-diff-loading], [data-ag-inline-diff-open]')).toBeNull()
    expect(requests.slice(1).every(r => r.signal.aborted)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    [{ ok: true, mode: 'git-diff', lines: [] }, 15_000],
    [{ ok: true, mode: 'binary' }, 8_000],
    [{ ok: false, error: 'blocked_sensitive' }, 8_000],
    [{ ok: false, reason: 'outside_git_repo' }, 8_000],
    [{ ok: false, error: 'busy' }, 0],
    [{ ok: false, error: 'read_failed' }, 0],
  ] as const)('bounds the cache lifetime for %j to %i ms without extending it on access', async (payload, ttl) => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(payload))
    const { button, row } = target('mutable.ts')
    start()
    const show = async () => {
      button.click()
      await vi.advanceTimersByTimeAsync(0)
      expect(cardText(row)).not.toBeNull()
      button.click()
    }
    await show()
    if (ttl) {
      await vi.advanceTimersByTimeAsync(ttl - 1)
      await show()
      expect(fetch).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1)
    }
    await show()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('rechecks recycled rows before prefetching and before publishing a response', async () => {
    const requests = deferredDiffs()
    const { row, button } = target('old.ts')
    start()
    button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    row.dataset.filePath = 'new.ts'
    await vi.advanceTimersByTimeAsync(110)
    expect(requests).toHaveLength(0)
    button.click()
    expect(requests[0]!.uri).toBe('/repo/new.ts')
    button.textContent = '+2 -0'
    requests[0]!.succeed('obsolete')
    await vi.advanceTimersByTimeAsync(0)
    expect(cardText(row)).toBeNull()
    expect(button.hasAttribute('data-prism-diff-loading')).toBe(false)
  })
})
