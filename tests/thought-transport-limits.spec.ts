import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSseDeltaScanner } from '../src/theme/host/thought-upstream/sse-delta-scanner.mjs'
import {
  THOUGHT_AI_NON_STREAM_TIMEOUT_MS,
  THOUGHT_AI_STREAM_TIMEOUT_MS,
  THOUGHT_SSE_PARTIAL_THROTTLE_MS,
  cleanThoughtSseText,
  composeThoughtAbortSignal,
  createManagedThoughtTimeout,
  createThoughtSsePartialEmitter,
  isThoughtTimeoutError,
  parseThoughtNumberedBatchLines,
  stripThinkTagsAndQuotes,
  type ThoughtSseDeltaResult,
} from '../src/theme/host/thought-transport-limits.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const sseResult = (overrides: Partial<ThoughtSseDeltaResult> = {}): ThoughtSseDeltaResult => ({
  appended: false,
  done: false,
  full: false,
  error: null,
  ...overrides,
})

describe('thought transport timeout limits', () => {
  it('exports the upstream 45s stream, 15s non-stream, and 56ms partial limits', () => {
    expect(THOUGHT_AI_STREAM_TIMEOUT_MS).toBe(45_000)
    expect(THOUGHT_AI_NON_STREAM_TIMEOUT_MS).toBe(15_000)
    expect(THOUGHT_SSE_PARTIAL_THROTTLE_MS).toBe(56)
  })

  it('aborts with TimeoutError at the deadline and clears the timer on cleanup', () => {
    vi.useFakeTimers()
    const stream = createManagedThoughtTimeout(THOUGHT_AI_STREAM_TIMEOUT_MS)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(44_999)
    expect(stream.signal.aborted).toBe(false)
    vi.advanceTimersByTime(1)
    expect(stream.signal.aborted).toBe(true)
    expect(isThoughtTimeoutError(stream.signal.reason)).toBe(true)
    expect(stream.signal.reason).toMatchObject({
      name: 'TimeoutError',
      message: 'The operation was aborted due to timeout',
    })
    stream.cleanup()
    stream.cleanup()
    expect(vi.getTimerCount()).toBe(0)

    const nonStream = createManagedThoughtTimeout(THOUGHT_AI_NON_STREAM_TIMEOUT_MS)
    nonStream.cleanup()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(THOUGHT_AI_NON_STREAM_TIMEOUT_MS * 2)
    expect(nonStream.signal.aborted).toBe(false)
  })

  it('treats non-positive and non-finite deadlines as disabled', () => {
    vi.useFakeTimers()
    const zero = createManagedThoughtTimeout(0)
    const infinite = createManagedThoughtTimeout(Number.POSITIVE_INFINITY)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(100_000)
    expect(zero.signal.aborted).toBe(false)
    expect(infinite.signal.aborted).toBe(false)
    zero.cleanup()
    infinite.cleanup()
  })

  it('preserves an already-aborted external signal without creating a timeout', () => {
    vi.useFakeTimers()
    const external = new AbortController()
    const reason = new DOMException('caller stopped', 'AbortError')
    external.abort(reason)
    const scope = composeThoughtAbortSignal(THOUGHT_AI_STREAM_TIMEOUT_MS, external.signal)
    expect(scope.signal).toBe(external.signal)
    expect(scope.signal.reason).toBe(reason)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(THOUGHT_AI_STREAM_TIMEOUT_MS + 1)
    expect(scope.signal.reason).toBe(reason)
    scope.cleanup()
    expect(scope.signal.aborted).toBe(true)
  })

  it('forwards external cancellation with its reason and clears the pending timeout', () => {
    vi.useFakeTimers()
    const external = new AbortController()
    const reason = new DOMException('caller cancelled', 'AbortError')
    const scope = composeThoughtAbortSignal(THOUGHT_AI_NON_STREAM_TIMEOUT_MS, external.signal)
    expect(scope.signal.aborted).toBe(false)
    expect(vi.getTimerCount()).toBe(1)
    external.abort(reason)
    expect(scope.signal.aborted).toBe(true)
    expect(scope.signal.reason).toBe(reason)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(THOUGHT_AI_NON_STREAM_TIMEOUT_MS + 1)
    expect(scope.signal.reason).toBe(reason)
    scope.cleanup()
    expect(scope.signal.reason).toBe(reason)
  })

  it('composes timeout cancellation and removes both timer and external listener on cleanup', () => {
    vi.useFakeTimers()
    const external = new AbortController()
    const scope = composeThoughtAbortSignal(THOUGHT_AI_STREAM_TIMEOUT_MS, external.signal)
    vi.advanceTimersByTime(THOUGHT_AI_STREAM_TIMEOUT_MS)
    expect(isThoughtTimeoutError(scope.signal.reason)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    external.abort(new DOMException('late caller abort', 'AbortError'))
    expect(isThoughtTimeoutError(scope.signal.reason)).toBe(true)

    const otherExternal = new AbortController()
    const cleaned = composeThoughtAbortSignal(THOUGHT_AI_STREAM_TIMEOUT_MS, otherExternal.signal)
    expect(vi.getTimerCount()).toBe(1)
    cleaned.cleanup()
    expect(vi.getTimerCount()).toBe(0)
    otherExternal.abort(new DOMException('ignored', 'AbortError'))
    vi.advanceTimersByTime(THOUGHT_AI_STREAM_TIMEOUT_MS)
    expect(cleaned.signal.aborted).toBe(false)
  })

  it('returns a live scope when no timeout or external signal is available', () => {
    vi.useFakeTimers()
    const disabled = composeThoughtAbortSignal(0)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(100_000)
    expect(disabled.signal.aborted).toBe(false)
    disabled.cleanup()

    const external = new AbortController()
    const passthrough = composeThoughtAbortSignal(0, external.signal)
    expect(passthrough.signal).toBe(external.signal)
    external.abort()
    expect(passthrough.signal.aborted).toBe(true)
  })
})

describe('thought SSE partial emitter', () => {
  it('throttles appended callbacks to 56ms and always flushes final text', () => {
    let now = 1_000
    const onPartial = vi.fn()
    const emitter = createThoughtSsePartialEmitter({ onPartial, now: () => now })
    expect(emitter.push(sseResult({ appended: true }), { acc: 'Hello', sawAngleTag: false }))
      .toEqual({ stop: false, error: null })
    expect(onPartial).toHaveBeenLastCalledWith('Hello')
    expect(onPartial).toHaveBeenCalledTimes(1)

    now += 30
    emitter.push(sseResult({ appended: true }), { acc: 'Hello world', sawAngleTag: false })
    expect(onPartial).toHaveBeenCalledTimes(1)

    now += 26
    emitter.push(sseResult({ appended: true }), { acc: 'Hello world!', sawAngleTag: false })
    expect(onPartial).toHaveBeenLastCalledWith('Hello world!')
    expect(onPartial).toHaveBeenCalledTimes(2)

    now += 10
    emitter.push(sseResult({ appended: true }), { acc: 'Hello world!!', sawAngleTag: false })
    expect(onPartial).toHaveBeenCalledTimes(2)

    expect(emitter.finish({ acc: 'Hello world!!!', sawAngleTag: false })).toBe('Hello world!!!')
    expect(onPartial).toHaveBeenLastCalledWith('Hello world!!!')
    expect(onPartial).toHaveBeenCalledTimes(3)
    expect(emitter.terminal).toBe(true)

    expect(emitter.finish({ acc: 'Late final', sawAngleTag: false })).toBe('Hello world!!!')
    expect(emitter.push(sseResult({ appended: true }), { acc: 'Late', sawAngleTag: false }))
      .toEqual({ stop: true, error: null })
    expect(onPartial).toHaveBeenCalledTimes(3)
  })

  it('does not consume the throttle window for empty cleaned snapshots and strips angle tags', () => {
    let now = 1_000
    const onPartial = vi.fn()
    const emitter = createThoughtSsePartialEmitter({ onPartial, now: () => now })
    emitter.push(sseResult({ appended: true }), { acc: '<thought_source>', sawAngleTag: true })
    expect(onPartial).not.toHaveBeenCalled()

    now += 1
    emitter.push(sseResult({ appended: true }), {
      acc: '<thought_source>Visible<think>hidden</think> tail</thought_source>',
      sawAngleTag: true,
    })
    expect(onPartial).toHaveBeenCalledTimes(1)
    expect(onPartial).toHaveBeenLastCalledWith('Visible tail')

    expect(emitter.finish({
      acc: '<thought_source>Visible<think>unclosed reasoning',
      sawAngleTag: true,
    })).toBe('Visible')
    expect(onPartial).toHaveBeenLastCalledWith('Visible')
    expect(onPartial).toHaveBeenCalledTimes(2)
  })

  it('final-flushes on done/full, skips full partial throttling, and ignores late pushes', () => {
    let now = 1_000
    const onPartial = vi.fn()
    const doneEmitter = createThoughtSsePartialEmitter({ onPartial, now: () => now })
    expect(doneEmitter.push(sseResult({ appended: true }), { acc: 'A', sawAngleTag: false }))
      .toEqual({ stop: false, error: null })
    now += 10
    expect(doneEmitter.push(sseResult({ appended: true, done: true }), { acc: 'AB', sawAngleTag: false }))
      .toEqual({ stop: true, error: null })
    expect(onPartial.mock.calls.map(call => call[0])).toEqual(['A', 'AB'])
    expect(doneEmitter.terminal).toBe(true)
    doneEmitter.push(sseResult({ appended: true }), { acc: 'ABC', sawAngleTag: false })
    expect(onPartial).toHaveBeenCalledTimes(2)

    const fullCalls: string[] = []
    now = 2_000
    const fullEmitter = createThoughtSsePartialEmitter({
      onPartial: text => fullCalls.push(text),
      now: () => now,
    })
    expect(fullEmitter.push(sseResult({ appended: true, full: true }), { acc: 'capped', sawAngleTag: false }))
      .toEqual({ stop: true, error: null })
    expect(fullCalls).toEqual(['capped'])
    expect(fullEmitter.terminal).toBe(true)
  })

  it('suppresses throttled callbacks for scanner final-flush steps and flushes on finish', () => {
    const onPartial = vi.fn()
    const emitter = createThoughtSsePartialEmitter({ onPartial, now: () => 2_000 })
    emitter.push(sseResult({ appended: true }), { acc: 'tail', sawAngleTag: false }, true)
    expect(onPartial).not.toHaveBeenCalled()
    expect(emitter.finish({ acc: 'tail', sawAngleTag: false })).toBe('tail')
    expect(onPartial).toHaveBeenCalledTimes(1)
    expect(onPartial).toHaveBeenLastCalledWith('tail')
  })

  it('stops callbacks on cancellation, errors, and failures without emitting late text', () => {
    let now = 1_000
    const cancelled = vi.fn()
    const cancelEmitter = createThoughtSsePartialEmitter({ onPartial: cancelled, now: () => now })
    cancelEmitter.push(sseResult({ appended: true }), { acc: 'A', sawAngleTag: false })
    cancelEmitter.cancel()
    expect(cancelEmitter.terminal).toBe(true)
    expect(cancelEmitter.finish({ acc: 'AB', sawAngleTag: false })).toBe('')
    expect(cancelEmitter.push(sseResult({ appended: true }), { acc: 'ABC', sawAngleTag: false }))
      .toEqual({ stop: true, error: null })
    expect(cancelled.mock.calls.map(call => call[0])).toEqual(['A'])

    const errored = vi.fn()
    const error = new Error('stream failed')
    const errorEmitter = createThoughtSsePartialEmitter({ onPartial: errored, now: () => now })
    errorEmitter.push(sseResult({ appended: true }), { acc: 'A', sawAngleTag: false })
    expect(errorEmitter.push(sseResult({ error }), { acc: 'AB', sawAngleTag: false }))
      .toEqual({ stop: true, error })
    expect(errorEmitter.finish({ acc: 'AB', sawAngleTag: false })).toBe('')
    expect(errorEmitter.push(sseResult({ appended: true }), { acc: 'ABC', sawAngleTag: false }))
      .toEqual({ stop: true, error })
    expect(errored.mock.calls.map(call => call[0])).toEqual(['A'])

    const failed = vi.fn()
    const failEmitter = createThoughtSsePartialEmitter({ onPartial: failed, now: () => now })
    failEmitter.fail(new Error('reader cancelled'))
    expect(failEmitter.finish({ acc: 'late', sawAngleTag: false })).toBe('')
    expect(failEmitter.push(sseResult({ appended: true }), { acc: 'late', sawAngleTag: false }))
      .toMatchObject({ stop: true, error: expect.any(Error) })
    expect(failed).not.toHaveBeenCalled()
  })

  it('becomes terminal if a partial callback throws so later chunks cannot re-enter', () => {
    const callback = vi.fn(() => {
      throw new Error('DOM callback failed')
    })
    const emitter = createThoughtSsePartialEmitter({ onPartial: callback, now: () => 1_000 })
    expect(() => emitter.push(sseResult({ appended: true }), { acc: 'A', sawAngleTag: false }))
      .toThrow('DOM callback failed')
    expect(emitter.terminal).toBe(true)
    expect(emitter.push(sseResult({ appended: true }), { acc: 'AB', sawAngleTag: false }))
      .toMatchObject({ stop: true, error: expect.any(Error) })
    expect(emitter.finish({ acc: 'AB', sawAngleTag: false })).toBe('')
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('integrates with the upstream-compatible SSE scanner and flushes a completed stream', () => {
    let now = 1_000
    const onPartial = vi.fn()
    const scanner = createSseDeltaScanner({ maxBytes: 4096, maxChars: 4096 })
    const emitter = createThoughtSsePartialEmitter({ onPartial, now: () => now })
    const encoder = new TextEncoder()
    const frame = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n`

    emitter.push(scanner.push(encoder.encode(frame('Hello'))), scanner)
    expect(onPartial.mock.calls.map(call => call[0])).toEqual(['Hello'])

    now += 10
    emitter.push(scanner.push(encoder.encode(`${frame(' world')}data: [DONE]\n`)), scanner)
    expect(onPartial.mock.calls.map(call => call[0])).toEqual(['Hello', 'Hello world'])
    expect(scanner.acc).toBe('Hello world')
    expect(emitter.terminal).toBe(true)
  })
})

describe('thought stream text cleaning', () => {
  it('strips paired and unclosed think blocks plus source delimiters', () => {
    expect(stripThinkTagsAndQuotes(
      '<thought_source>Before<think>plan</think> after<think>more</think></thought_source>',
    )).toBe('Before after')
    expect(stripThinkTagsAndQuotes('Visible<think>unfinished reasoning')).toBe('Visible')
    expect(stripThinkTagsAndQuotes('Start<THOUGHT_SOURCE role="test"> end</thought_source>')).toBe('Start end')
    expect(stripThinkTagsAndQuotes('  plain text  ')).toBe('plain text')
    expect(isThoughtTimeoutError(new DOMException('x', 'AbortError'))).toBe(false)
    expect(isThoughtTimeoutError(null)).toBe(false)
  })

  it('trims without stripping tags when the scanner did not see an angle tag', () => {
    expect(cleanThoughtSseText('  plain text  ', false)).toBe('plain text')
    expect(cleanThoughtSseText('<thought_source>tagged</thought_source>', true)).toBe('tagged')
  })
})

describe('thought numbered batch parser', () => {
  it('parses bracketed and full-width numbered lines in index order', () => {
    const parsed = parseThoughtNumberedBatchLines(
      '\r\n【1】 Second\r\n[0] First\r\n\r\n[ 2 ] Third\r\n',
      3,
    )
    expect(parsed).toEqual({
      items: ['First', 'Second', 'Third'],
      matchedCount: 3,
      duplicateIndices: [],
      positionalFallback: false,
    })
  })

  it('rejects duplicate indices, including full-width and leading-zero variants', () => {
    const parsed = parseThoughtNumberedBatchLines([
      '[0] First',
      '[1] Second',
      '[01] Duplicate second',
      '【0】 Duplicate first',
      '[2] Third',
    ].join('\n'), 3)
    expect(parsed.items).toEqual(['', '', 'Third'])
    expect(parsed.duplicateIndices).toEqual([0, 1])
    expect(parsed.matchedCount).toBe(5)
    expect(parsed.positionalFallback).toBe(false)
  })

  it('ignores out-of-range indices and preserves the remaining slots', () => {
    const parsed = parseThoughtNumberedBatchLines('[0] Zero\n[9] Ignored\n[1] One', 2)
    expect(parsed).toEqual({
      items: ['Zero', 'One'],
      matchedCount: 2,
      duplicateIndices: [],
      positionalFallback: false,
    })
  })

  it('falls back to positional lines only when more than one item was expected', () => {
    const fallback = parseThoughtNumberedBatchLines('One\n\nTwo\nThree', 3)
    expect(fallback).toEqual({
      items: ['One', 'Two', 'Three'],
      matchedCount: 0,
      duplicateIndices: [],
      positionalFallback: true,
    })

    const single = parseThoughtNumberedBatchLines('Only one line', 1)
    expect(single).toEqual({
      items: [''],
      matchedCount: 0,
      duplicateIndices: [],
      positionalFallback: false,
    })

    const wrongCount = parseThoughtNumberedBatchLines('One\nTwo', 3)
    expect(wrongCount.items).toEqual(['', '', ''])
    expect(wrongCount.positionalFallback).toBe(false)
  })

  it('returns an empty parse for invalid expected counts without throwing', () => {
    for (const count of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(parseThoughtNumberedBatchLines('[0] value', count)).toEqual({
        items: [],
        matchedCount: 0,
        duplicateIndices: [],
        positionalFallback: false,
      })
    }
  })
})
