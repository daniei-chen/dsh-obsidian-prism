import { describe, expect, it, vi } from 'vitest'
import type { IApiClient, ModelSelection, SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import { ModelDirectory } from '../src/client/directory.ts'

type CatalogReply = Awaited<ReturnType<IApiClient['sessions']['models']>>
type SelectionReply = Awaited<ReturnType<IApiClient['sessions']['selectModel']>>
const MAX: ModelSelection = { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'max' }
const OFF: ModelSelection = { ...MAX, reasoningEffort: 'off' }
const GROUPS = [{ id: 'deepseek-official', name: 'DeepSeek', models: [{ id: MAX.model, name: 'Flash' }] }]
const catalogReply = (current: ModelSelection): CatalogReply => ({
  rpcId: 'catalog' as CatalogReply['rpcId'], result: { ok: true, value: { current, routable: true, groups: GROUPS, failures: [] } },
})
const selectionReply = (selected: ModelSelection): SelectionReply => ({
  rpcId: 'selection' as SelectionReply['rpcId'], result: { ok: true, value: { selected } },
})

describe('native model selection and catalog refresh ownership', () => {
  it.each(['catalog-first', 'selection-first'])('keeps the selection authoritative with %s settlement', async (order) => {
    const refresh = Promise.withResolvers<CatalogReply>()
    const mutation = Promise.withResolvers<SelectionReply>()
    const models = vi.fn<IApiClient['sessions']['models']>().mockResolvedValueOnce(catalogReply(MAX))
      .mockReturnValueOnce(refresh.promise)
    const selectModel = vi.fn<IApiClient['sessions']['selectModel']>().mockReturnValueOnce(mutation.promise)
    const directory = new ModelDirectory({ models, selectModel }, 'prism-refresh' as SessionId, () => true)
    await directory.load()
    const selection = directory.select(OFF)
    const reloading = directory.load()
    expect(directory.store.getSnapshot().status).toBe('selecting')
    if (order === 'catalog-first') {
      refresh.resolve(catalogReply(MAX))
      await reloading
      expect(directory.store.getSnapshot().status).toBe('selecting')
      mutation.resolve(selectionReply(OFF))
      await selection
    } else {
      mutation.resolve(selectionReply(OFF))
      await selection
      refresh.resolve(catalogReply(MAX))
      await reloading
    }
    expect(directory.store.getSnapshot()).toMatchObject({ current: OFF, status: 'ready', error: null })
  })

  it('preserves the final rapid selection across settings-triggered refreshes and earlier replies', async () => {
    const first = Promise.withResolvers<SelectionReply>()
    const last = Promise.withResolvers<SelectionReply>()
    const models = vi.fn<IApiClient['sessions']['models']>().mockResolvedValue(catalogReply(MAX))
    const selectModel = vi.fn<IApiClient['sessions']['selectModel']>()
      .mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise)
    const directory = new ModelDirectory({ models, selectModel }, 'prism-rapid-refresh' as SessionId, () => true)
    await directory.load()
    const off = directory.select(OFF)
    await directory.load()
    expect(directory.store.getSnapshot().status).toBe('selecting')
    const max = directory.select(MAX)
    await directory.load()
    last.resolve(selectionReply(MAX))
    await max
    first.resolve(selectionReply(OFF))
    await off
    expect(directory.store.getSnapshot()).toMatchObject({ current: MAX, status: 'ready', error: null })
    expect(selectModel.mock.calls.map(([request]) => request.reasoningEffort)).toEqual(['off', 'max'])
  })

  it('reports a rejected catalog transport and permits an explicit reload without losing the last catalog', async () => {
    const failure = new Error('catalog connection lost')
    const models = vi.fn<IApiClient['sessions']['models']>()
      .mockResolvedValueOnce(catalogReply(MAX)).mockRejectedValueOnce(failure).mockResolvedValueOnce(catalogReply(OFF))
    const directory = new ModelDirectory({ models, selectModel: vi.fn() }, 'catalog-recovery' as SessionId, () => true)
    await directory.load()

    await expect(directory.load()).rejects.toBe(failure)
    expect(directory.store.getSnapshot()).toMatchObject({
      current: MAX, groups: GROUPS, routable: true, status: 'error', error: failure.message,
    })

    await directory.load()
    expect(directory.store.getSnapshot()).toMatchObject({ current: OFF, status: 'ready', error: null })
  })

  it('reports a rejected selection transport and allows another selection', async () => {
    const failure = new Error('selection connection lost')
    const models = vi.fn<IApiClient['sessions']['models']>().mockResolvedValue(catalogReply(MAX))
    const selectModel = vi.fn<IApiClient['sessions']['selectModel']>()
      .mockRejectedValueOnce(failure).mockResolvedValueOnce(selectionReply(OFF))
    const directory = new ModelDirectory({ models, selectModel }, 'selection-recovery' as SessionId, () => true)
    await directory.load()

    await expect(directory.select(OFF)).rejects.toBe(failure)
    expect(directory.store.getSnapshot()).toMatchObject({ current: MAX, status: 'error', error: failure.message })

    await directory.select(OFF)
    expect(directory.store.getSnapshot()).toMatchObject({ current: OFF, status: 'ready', error: null })
  })

  it('keeps a pending selection authoritative when a concurrent catalog transport rejects', async () => {
    const refresh = Promise.withResolvers<CatalogReply>()
    const mutation = Promise.withResolvers<SelectionReply>()
    const models = vi.fn<IApiClient['sessions']['models']>()
      .mockResolvedValueOnce(catalogReply(MAX)).mockReturnValueOnce(refresh.promise)
    const selectModel = vi.fn<IApiClient['sessions']['selectModel']>().mockReturnValueOnce(mutation.promise)
    const directory = new ModelDirectory({ models, selectModel }, 'concurrent-recovery' as SessionId, () => true)
    await directory.load()
    const selection = directory.select(OFF)
    const failedRefresh = expect(directory.load()).rejects.toThrow('refresh lost')
    refresh.reject(new Error('refresh lost'))
    await failedRefresh
    expect(directory.store.getSnapshot()).toMatchObject({ current: MAX, status: 'selecting', error: null })

    mutation.resolve(selectionReply(OFF))
    await selection
    expect(directory.store.getSnapshot()).toMatchObject({ current: OFF, status: 'ready', error: null })
  })

  it.each(['load', 'select'] as const)('ignores a retired %s transport rejection after a newer request succeeds', async (operation) => {
    const earlier = Promise.withResolvers<never>()
    const models = vi.fn<IApiClient['sessions']['models']>().mockResolvedValue(catalogReply(MAX))
    const selectModel = vi.fn<IApiClient['sessions']['selectModel']>().mockResolvedValue(selectionReply(OFF))
    const directory = new ModelDirectory({ models, selectModel }, 'retired-rejection' as SessionId, () => true)
    await directory.load()
    if (operation === 'load') models.mockReturnValueOnce(earlier.promise)
    else selectModel.mockReturnValueOnce(earlier.promise)
    const failedRequest = expect(operation === 'load' ? directory.load() : directory.select(MAX)).rejects.toThrow('retired')
    if (operation === 'load') await directory.load()
    else await directory.select(OFF)
    const settled = directory.store.getSnapshot()

    earlier.reject(new Error('retired'))
    await failedRequest
    expect(directory.store.getSnapshot()).toBe(settled)
  })

  it.each(['load', 'select'] as const)('does not publish a %s transport rejection after disposal', async (operation) => {
    const pending = Promise.withResolvers<never>()
    const models = vi.fn<IApiClient['sessions']['models']>().mockReturnValue(pending.promise)
    const selectModel = vi.fn<IApiClient['sessions']['selectModel']>().mockReturnValue(pending.promise)
    const directory = new ModelDirectory({ models, selectModel }, 'disposed-rejection' as SessionId, () => true)
    const failedRequest = expect(operation === 'load' ? directory.load() : directory.select(OFF)).rejects.toThrow('disposed')
    directory.dispose()
    const disposed = directory.store.getSnapshot()

    pending.reject(new Error('disposed'))
    await failedRequest
    expect(directory.store.getSnapshot()).toBe(disposed)
  })
})
