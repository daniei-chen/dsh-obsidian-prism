// @vitest-environment jsdom
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { ThoughtTranslatorController } from '../src/theme/client/runtime/thought-translator.ts'
import { ThoughtProxyService, type FetchLike } from '../src/theme/host/thought-proxy.ts'

it('bypasses a warm Host cache once on explicit retranslation and shares the fresh result with identical blocks', async () => {
  vi.useFakeTimers()
  const upstream = vi.fn<FetchLike>()
    .mockResolvedValueOnce(Response.json([[['第一份译文']]]))
    .mockResolvedValueOnce(Response.json([[['第二份译文']]]))
  const service = new ThoughtProxyService({ configPath: join(tmpdir(), `${randomUUID()}.json`), fetchImpl: upstream })
  // Exercise the actual translation cache in process, with no HTTP listener or external calls.
  const rpc = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { action, ...params } = JSON.parse(String(init?.body))
    return Response.json(await service.handleAction(action, params, init?.signal ?? undefined))
  })
  const block = '<div data-variant="think"><div data-reasoning-content>Shared source</div></div>'
  document.body.innerHTML = block.repeat(2)
  const translations = () => Array.from(document.querySelectorAll('.ag-prism-thought-text'), node => node.textContent)
  const controller = new ThoughtTranslatorController({
    mode: 'machine', trigger: 'preload', view: 'immersive', localeCode: 'zh-CN',
    translateToolSummaries: false, translateTitles: false,
  })
  try {
    await vi.advanceTimersByTimeAsync(200)
    expect(translations()).toEqual(['第一份译文', '第一份译文'])
    expect(upstream).toHaveBeenCalledTimes(1)

    controller.clearClientCache()
    await vi.advanceTimersByTimeAsync(200)
    expect(translations()).toEqual(['第一份译文', '第一份译文'])
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(upstream).toHaveBeenCalledTimes(1)

    document.querySelector<HTMLButtonElement>('[data-testid="prism-thought-retry-btn"]')!.click()
    await vi.advanceTimersByTimeAsync(200)
    expect(upstream).toHaveBeenCalledTimes(2)
    expect(translations()).toEqual(['第二份译文', '第二份译文'])

    controller.clearClientCache()
    await vi.advanceTimersByTimeAsync(200)
    expect(translations()).toEqual(['第二份译文', '第二份译文'])
    expect(upstream).toHaveBeenCalledTimes(2)
    expect(rpc.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).noCache)).toEqual([undefined, undefined, true, undefined])
  } finally {
    controller.destroy()
    document.body.replaceChildren()
    rpc.mockRestore()
    vi.useRealTimers()
  }
})
