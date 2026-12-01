/** Wire schemas and native API refusal distinguish registration replacement from a numeric edit. */
import { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { describe, expect, it } from 'vitest'
import { MemorySettings } from '../../../settings/settings/tests/memory.ts'
import { createApiProxy } from '../src/api-proxy.ts'
import type { RpcRequest, RpcResponse } from '../src/api/rpc.ts'
import {
  settingsUpdateRequestSchema, settingsReplaceRequestSchema, settingsMutateRequestSchema,
  settingsNamespaceViewSchema,
} from '../src/api/settings.schema.ts'

let sequence = 0
function request<T>(payload: T): RpcRequest<T> {
  return { rpcId: `registration-${++sequence}` as never, payload }
}
function success<T>(response: RpcResponse<T>): T {
  expect(response.result.ok).toBe(true)
  if (!response.result.ok) throw new Error(response.result.error.message)
  return response.result.value
}

describe('registration identity on settings RPCs', () => {
  it.each([
    [settingsUpdateRequestSchema, { ns: 'settings-test', patch: {} }],
    [settingsReplaceRequestSchema, { ns: 'settings-test', section: {} }],
    [settingsMutateRequestSchema, { ns: 'settings-test', ops: [] }],
  ])('requires a nonempty registration identity for every wire mutation', (schema, value) => {
    expect(schema.safeParse(value).success).toBe(false)
    expect(schema.safeParse({ ...value, expectedRegistrationId: '' }).success).toBe(false)
    expect(schema.safeParse({ ...value, expectedRegistrationId: 'an-opaque-registration' }).success).toBe(true)
  })

  it('reports a retired identity even when the replacement reaches the same revision, and forwards both lifecycle events', async () => {
    const ctx = new Context()
    const provider = ctx.plugin(MemorySettings)
    const questions = ctx.plugin(UserQuestionService)
    await Promise.all([provider.await(), questions.await()])
    const ns = settingsNamespace('settings-test')
    const schema = z.object({ enabled: z.boolean().default(true) })
    const install = async () => {
      const owner = ctx.plugin({ inject: ['settings'], apply(child: Context) { child.settings.register(ns, schema) } })
      await owner.await()
      return owner
    }
    const a = await install()
    ctx.provide('workspaceRegistry', { list: () => [], archivedSessionIds: [] } as never)
    const api = createApiProxy(ctx, { defaultModelSelection: () => ({ provider: 'unused', model: 'unused' }), cwd: process.cwd() })
    const view = async () => success(await api.settings.describe(request({}))).namespaces[0]!
    const old = await view()
    const abort = new AbortController()
    const frames = api.events.host(request({}), abort.signal)[Symbol.asyncIterator]()
    const registered = frames.next()
    await a.dispose()
    const removedFrame = await registered
    if (removedFrame.done) throw new Error('Host stream ended before registration removal')
    expect(removedFrame.value.payload).toMatchObject({ type: 'host/remote-event', event: 'settings/registrations-updated', args: [] })
    const nextEvent = frames.next()
    const b = await install()
    const addedFrame = await nextEvent
    if (addedFrame.done) throw new Error('Host stream ended before registration')
    expect(addedFrame.value.payload).toMatchObject({ type: 'host/remote-event', event: 'settings/registrations-updated', args: [] })
    abort.abort()
    await frames.return?.()
    const fresh = await view()
    expect(settingsNamespaceViewSchema.safeParse(fresh).success).toBe(true)
    expect(fresh.revision).toBe(old.revision)
    expect(fresh.registrationId).not.toBe(old.registrationId)
    const response = await api.settings.update(request({ ns, patch: { enabled: false },
      expectedRevision: old.revision, expectedRegistrationId: old.registrationId }))
    expect(response.result).toMatchObject({ ok: false, error: {
      code: 'settings-registration-conflict', details: {
        ns, expectedRegistrationId: old.registrationId, actualRegistrationId: fresh.registrationId,
      },
    } })
    expect((ctx.settings as MemorySettings).persisted).toEqual([])
    expect(success(await api.settings.update(request({ ns, patch: { enabled: false },
      expectedRevision: 0, expectedRegistrationId: fresh.registrationId })))).toMatchObject({
      registrationId: fresh.registrationId, revision: 1,
    })
    await b.dispose()
    await questions.dispose()
    await provider.dispose()
  })
})
