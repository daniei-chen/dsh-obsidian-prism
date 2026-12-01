// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OmniController } from '../src/client/runtime/omni-client.ts'

describe('Omni fallback scanning with the native MutationObserver', () => {
  let controller: OmniController | undefined

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('Highlight', undefined)
    document.body.replaceChildren()
  })

  afterEach(() => {
    controller?.destroy()
    controller = undefined
    document.body.replaceChildren()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function start(text: string) {
    const prose = document.createElement('div')
    prose.setAttribute('data-message-id', 'live')
    prose.textContent = text
    document.body.append(prose)
    const opened = vi.fn()
    const scans = vi.spyOn(OmniController.prototype, 'scanDocument')
    controller = new OmniController({
      enabled: true, linkTarget: 'builtin', localeCode: 'en',
      getWorkspaceRoot: () => '/workspace', onOpenPane: opened,
    })
    return { prose, opened, scans }
  }

  it('retains unchanged links and leaves no recurring scan or timer after idle settles', async () => {
    const f = start('See https://first.example/docs and /workspace/src/file.ts')
    const links = [...f.prose.querySelectorAll('.ag-omni-autolink')]
    expect(links).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(180)
    const settled = f.scans.mock.calls.length
    expect(settled).toBeLessThanOrEqual(2)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(f.scans).toHaveBeenCalledTimes(settled)
    const afterIdle = [...f.prose.querySelectorAll('.ag-omni-autolink')]
    expect(afterIdle).toHaveLength(2)
    for (const [index, link] of afterIdle.entries()) expect(link).toBe(links[index])
    controller!.scanDocument()
    await vi.advanceTimersByTimeAsync(180)
    expect(f.scans).toHaveBeenCalledTimes(settled + 1)
    expect(vi.getTimerCount()).toBe(0)
    const afterScan = [...f.prose.querySelectorAll('.ag-omni-autolink')]
    expect(afterScan).toHaveLength(2)
    for (const [index, link] of afterScan.entries()) expect(link).toBe(links[index])
  })

  it('rescans changed character data, removes obsolete targets and detects newly streamed text', async () => {
    const f = start('See https://first.example/docs')
    await vi.advanceTimersByTimeAsync(180)
    const original = f.prose.querySelector<HTMLElement>('.ag-omni-autolink')!
    const text = original.firstChild as Text
    text.data = 'https://second.example/new'
    await vi.advanceTimersByTimeAsync(180)
    const updated = f.prose.querySelector<HTMLElement>('.ag-omni-autolink')!
    expect(updated).not.toBe(original)
    expect(updated.getAttribute('data-omni-target')).toBe('https://second.example/new')
    updated.click()
    expect(f.opened).toHaveBeenCalledWith(expect.objectContaining({ target: 'https://second.example/new' }))

    ;(updated.firstChild as Text).data = 'plain replacement'
    await vi.advanceTimersByTimeAsync(180)
    expect(f.prose.querySelector('.ag-omni-autolink')).toBeNull()
    expect(f.prose.textContent).toBe('See plain replacement')
    const appended = document.createTextNode(' more text')
    f.prose.append(appended)
    await vi.advanceTimersByTimeAsync(180)
    appended.data = ' /workspace/streamed.ts'
    await vi.advanceTimersByTimeAsync(180)
    expect(f.prose.querySelector('.ag-omni-autolink')?.getAttribute('data-omni-target')).toBe('/workspace/streamed.ts')
    expect(vi.getTimerCount()).toBe(0)
    const settled = f.scans.mock.calls.length
    await vi.advanceTimersByTimeAsync(600)
    expect(f.scans).toHaveBeenCalledTimes(settled)
  })

  it('unwraps owned links moved into excluded controls without rebuilding eligible siblings', async () => {
    const f = start('https://first.example/ and https://second.example/')
    await vi.advanceTimersByTimeAsync(180)
    const links = [...f.prose.querySelectorAll<HTMLElement>('.ag-omni-autolink')]
    const button = document.createElement('button')
    f.prose.append(button)
    button.append(links[0]!)
    await vi.advanceTimersByTimeAsync(180)
    expect(button.textContent).toBe('https://first.example/')
    expect(button.querySelector('.ag-omni-autolink')).toBeNull()
    expect(f.prose.querySelector('.ag-omni-autolink')).toBe(links[1])
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['disable', 'destroy'] as const)('%s restores current text, cancels pending scans and rejects further scanning', async (action) => {
    const f = start('See https://first.example/docs')
    const link = f.prose.querySelector<HTMLElement>('.ag-omni-autolink')!
    ;(link.firstChild as Text).data = 'https://changed.example/'
    if (action === 'disable') controller!.configure({ enabled: false })
    else controller!.destroy()
    expect(f.prose.textContent).toBe('See https://changed.example/')
    expect(f.prose.querySelector('.ag-omni-autolink')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    const settled = f.scans.mock.calls.length
    f.prose.append(' /workspace/while-off.ts')
    await vi.advanceTimersByTimeAsync(600)
    expect(f.scans).toHaveBeenCalledTimes(settled)
    controller!.scanDocument()
    expect(f.prose.querySelector('.ag-omni-autolink')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })
})
