import { afterEach, describe, expect, it, vi } from 'vitest'
import { chromium } from 'playwright'
import { JSDOM } from 'jsdom'
import { createRecoverySelectionFence, installPeriodicObservation, observeSelectionAttempt, observeSelectionQuiet } from './native-periodic-followup.mjs'

vi.mock('playwright', () => ({ chromium: { launch: vi.fn(() => { throw new Error('Runner helper tests must not launch a browser') }) } }))

afterEach(() => {
  expect(chromium.launch).not.toHaveBeenCalled()
  vi.useRealTimers()
})

describe('periodic runner receipt timing without a native Host', () => {
  it('records receipt and projection while Space is still pending, then preserves its timeout without retrying', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    const input = Promise.withResolvers<void>(), request = Promise.withResolvers<any>()
    const receipt = Promise.withResolvers<any>(), projection = Promise.withResolvers<any>()
    const timing: any = {}
    const action = vi.fn(() => { timing.inputAt = 1020; return input.promise })
    const observeProjection = vi.fn(() => projection.promise)
    const timeout = new Error('elementHandle.press: Timeout 30000ms exceeded')
    const task = observeSelectionAttempt({ action, observeRequest: () => request.promise, observeProjection, timing }).catch(error => error)
    await vi.advanceTimersByTimeAsync(0)
    vi.setSystemTime(1100)
    const record = { requestAt: 1100, responseAt: null as number | null, receipt: receipt.promise }
    request.resolve(record)
    await vi.advanceTimersByTimeAsync(0)
    vi.setSystemTime(1200)
    record.responseAt = 1200
    receipt.resolve({ result: { ok: true } })
    await vi.advanceTimersByTimeAsync(0)
    projection.resolve({ at: 1250 })
    await vi.advanceTimersByTimeAsync(0)
    expect(timing).toMatchObject({ inputStartedAt: 1000, inputAt: 1020, requestAt: 1100, responseAt: 1200, projectionAt: 1250, inputStatus: 'pending' })
    vi.setSystemTime(31000)
    input.reject(timeout)
    expect(await task).toBe(timeout)
    expect(action).toHaveBeenCalledTimes(1)
    expect(observeProjection).toHaveBeenCalledTimes(1)
    expect(timing).toMatchObject({ inputStatus: 'failed', inputCompletedAt: 31000, inputError: timeout.message })
  })

  it('keeps observing an input that timed out before its late request appeared', async () => {
    const request = Promise.withResolvers<any>(), timing: any = {}
    const timeout = new Error('Space timed out')
    const action = vi.fn(() => Promise.reject(timeout))
    const task = observeSelectionAttempt({ action, observeRequest: () => request.promise,
      observeProjection: async () => ({ at: 50 }), timing, now: () => 10 }).catch(error => error)
    await Promise.resolve()
    request.resolve({ requestAt: 30, responseAt: 40, receipt: Promise.resolve({ result: { ok: true } }) })
    expect(await task).toBe(timeout)
    expect(timing).toMatchObject({ inputStartedAt: 10, inputAt: null, requestAt: 30, responseAt: 40, projectionAt: 50, inputStatus: 'failed' })
    expect(action).toHaveBeenCalledTimes(1)
  })

  it('records projection independently even when the response body fails', async () => {
    const timing: any = {}, projection = vi.fn(async () => ({ at: 25 }))
    const bodyError = new Error('receipt body unavailable')
    await expect(observeSelectionAttempt({ action: async () => {}, timing, now: () => 10,
      observeRequest: async () => ({ requestAt: 20, responseAt: 30, receipt: Promise.reject(bodyError) }),
      observeProjection: projection })).rejects.toBe(bodyError)
    expect(timing).toMatchObject({ inputStartedAt: 10, inputAt: null, requestAt: 20, responseAt: 30, projectionAt: 25 })
    expect(projection).toHaveBeenCalledTimes(1)
  })

  it('does not claim a projection or repeat input after a DOM observation timeout', async () => {
    const timing: any = {}, action = vi.fn(async () => {})
    await expect(observeSelectionAttempt({ action, timing, now: () => 10,
      observeRequest: async () => ({ requestAt: 20, responseAt: 30, receipt: Promise.resolve({ result: { ok: true } }) }),
      observeProjection: async () => { throw new Error('native projection timed out') } })).rejects.toThrow('native projection timed out')
    expect(timing).toMatchObject({ requestAt: 20, responseAt: 30, projectionAt: null, inputStatus: 'completed' })
    expect(action).toHaveBeenCalledTimes(1)
  })

  it('captures actual DOM input and settled projection times before delayed automation acknowledgements', async () => {
    const dom = new JSDOM('<main data-conversation-content data-content-phase="active" data-conversation-session="session-one">'
      + '<div data-composer-card><button aria-haspopup="menu" aria-busy="false" aria-label="Original (High)">'
      + '<span data-provider-id="provider-one" data-model-id="model-one"></span></button></div></main>'
      + '<div id="ag-prism-periodic-picker-root"><button data-aux-id="native:target"></button></div><div data-prism-native-model></div>',
    { runScripts: 'outside-only' })
    try {
      let clock = 100
      dom.window.Date.now = () => clock
      const deliveredInputs: any[] = [], deliveredProjections: any[] = []
      ;(dom.window as any).__periodicFollowupInput = vi.fn((value: any) => { deliveredInputs.push(value); return new Promise(() => {}) })
      ;(dom.window as any).__periodicFollowupProjection = vi.fn((value: any) => { deliveredProjections.push(value); return new Promise(() => {}) })
      dom.window.eval(`(${installPeriodicObservation.toString()})()`)
      const button = dom.window.document.querySelector('#ag-prism-periodic-picker-root button')!
      button.dispatchEvent(new dom.window.KeyboardEvent('keydown', { code: 'Space', bubbles: true }))
      const trigger = dom.window.document.querySelector('[aria-haspopup]')!
      trigger.setAttribute('aria-busy', 'true')
      await Promise.resolve()
      clock = 200
      trigger.querySelector('span')!.setAttribute('data-provider-id', 'provider-two')
      trigger.querySelector('span')!.setAttribute('data-model-id', 'model-two')
      trigger.setAttribute('aria-label', 'Target (Max)')
      await Promise.resolve()
      expect(deliveredProjections.at(-1)).toMatchObject({ at: 200, ready: false })
      clock = 300
      trigger.setAttribute('aria-busy', 'false')
      await Promise.resolve()
      expect(deliveredInputs).toMatchObject([{ at: 100, kind: 'Space keydown' }])
      expect(deliveredProjections.at(-1)).toMatchObject({ at: 300, ready: true, sessionId: 'session-one',
        provider: 'provider-two', model: 'model-two', label: 'Target (Max)' })
      clock = 999
      const snapshot = (dom.window as any).__periodicFollowup
      expect(snapshot.inputs[0].at).toBe(100)
      expect(snapshot.projections.at(-1).at).toBe(300)
      dom.window.document.querySelector('[data-prism-native-model]')!.dispatchEvent(new dom.window.CustomEvent('dsh:prism:select-model', { bubbles: true }))
      expect(deliveredInputs.at(-1)).toMatchObject({ at: 999, kind: 'native selection event' })
    } finally { dom.window.close() }
  })
})

describe('periodic runner recovery fence and quiet observation', () => {
  it('blocks the old page and admits only one exact native provider/model/effort/session restoration', () => {
    const fence = createRecoverySelectionFence(), oldPage = {}, controlPage = {}
    const selection = { sessionId: 'session-original', provider: 'provider-original', model: 'model-original', reasoningEffort: 'high' }
    expect(fence.admit(oldPage, selection)).toBe(true)
    fence.engage()
    expect(fence.admit(oldPage, selection)).toBe(false)
    expect(fence.admit(controlPage, selection)).toBe(false)
    fence.allowOnce(controlPage, selection)
    expect(fence.admit(oldPage, selection)).toBe(false)
    for (const key of ['provider', 'model', 'reasoningEffort', 'sessionId']) {
      expect(fence.admit(controlPage, { ...selection, [key]: 'late-value' })).toBe(false)
    }
    expect(fence.admit(controlPage, { ...selection, reasoningEffort: undefined })).toBe(false)
    expect(fence.admit(controlPage, { ...selection })).toBe(true)
    expect(fence.admit(controlPage, selection)).toBe(false)
    expect(fence.admit(oldPage, { ...selection, reasoningEffort: 'max' })).toBe(false)
  })

  it('starts quiet time after drainage, and restarts it when a late write arrives', async () => {
    let clock = 0
    const writes = [{ pendingMs: 500 }], drained = new Set()
    let added = false
    const result = await observeSelectionQuiet({ records: () => writes, quietMs: 300, timeoutMs: 2000, now: () => clock,
      drain: async records => {
        for (const record of records) if (!drained.has(record)) { clock += record.pendingMs; drained.add(record) }
      },
      pause: async ms => {
        clock += ms
        if (!added) { writes.push({ pendingMs: 200 }); added = true }
      },
    })
    // 500ms initial drainage, 100ms observation, 200ms late drainage, then 300ms quiet.
    expect(result).toEqual({ startedAt: 0, endedAt: 1100, quietMs: 300, requestCount: 2 })
    expect(drained.size).toBe(2)
  })

  it('does not authorize restoration after an uncertain receipt', async () => {
    const restore = vi.fn(), uncertain = new Error('forwarded request has no complete receipt')
    await expect(observeSelectionQuiet({ records: () => [{}], drain: async () => { throw uncertain } })
      .then(restore)).rejects.toBe(uncertain)
    expect(restore).not.toHaveBeenCalled()
  })

  it('fails continuing late writes at the recovery deadline', async () => {
    let clock = 0
    const writes: object[] = []
    await expect(observeSelectionQuiet({ records: () => writes, drain: async () => {}, quietMs: 200, timeoutMs: 500,
      now: () => clock, pause: async ms => { clock += ms; writes.push({}) } })).rejects.toThrow('recovery deadline')
  })
})
