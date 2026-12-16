/**
 * Pure host transport limits for thought translation.
 *
 * Adapted from Obsidian Prism 1.0.9-beta.10:
 * - `vendor/thought-translator/translator-service.mjs:156-191` managed timeout
 *   signals composed with an external AbortSignal;
 * - `translator-service.mjs:1910-1930` 15s non-stream deadline and
 *   `translator-service.mjs:2757-2943` 45s streaming deadline with 56ms SSE
 *   partial throttling and a forced final flush;
 * - `translator-service.mjs:542-552` think/source tag stripping;
 * - `translator-service.mjs:2945-2981` numbered batch output parsing.
 *
 * The host remains authoritative for providers, credentials, network access,
 * and request ownership. This module has no I/O or timer scheduling beyond the
 * explicit timeout scope created by the caller.
 */

/** Upstream AI streaming deadline (`translator-service.mjs:2811`). */
export const THOUGHT_AI_STREAM_TIMEOUT_MS = 45_000

/** Upstream non-stream chat completion deadline (`translator-service.mjs:1910`). */
export const THOUGHT_AI_NON_STREAM_TIMEOUT_MS = 15_000

/** Upstream minimum interval between SSE partial callbacks (`translator-service.mjs:2848`). */
export const THOUGHT_SSE_PARTIAL_THROTTLE_MS = 56

/** A managed AbortSignal plus idempotent cleanup for its timer and listeners. */
export interface ThoughtAbortScope {
  signal: AbortSignal
  cleanup: () => void
}

function createThoughtTimeoutError(): Error {
  const message = 'The operation was aborted due to timeout'
  if (typeof DOMException === 'function') return new DOMException(message, 'TimeoutError')
  return Object.assign(new Error(message), { name: 'TimeoutError' })
}

/** Return `true` when an error carries the upstream `TimeoutError` reason. */
export function isThoughtTimeoutError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'TimeoutError'
}

function isEnabledTimeout(timeoutMs: number): boolean {
  return Number.isFinite(timeoutMs) && timeoutMs > 0
}

/**
 * Create a managed timeout signal matching `createManagedTimeoutSignal`.
 * A non-positive or non-finite timeout disables the timer and returns a
 * never-aborting signal so callers can safely use `cleanup()` in `finally`.
 */
export function createManagedThoughtTimeout(timeoutMs: number): ThoughtAbortScope {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | null = null
  if (isEnabledTimeout(timeoutMs)) {
    timer = setTimeout(() => {
      timer = null
      controller.abort(createThoughtTimeoutError())
    }, timeoutMs)
  }
  return {
    signal: controller.signal,
    cleanup() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    },
  }
}

/**
 * Compose a host timeout with a caller-owned AbortSignal.
 *
 * The external signal wins when already aborted; otherwise timeout and
 * external cancellation share one abort scope whose reason is preserved and
 * whose timer/listener cleanup is idempotent. `cleanup()` cancels pending
 * timers and listeners without aborting the returned signal.
 */
export function composeThoughtAbortSignal(
  timeoutMs: number,
  externalSignal: AbortSignal | null = null,
): ThoughtAbortScope {
  if (!externalSignal) {
    return isEnabledTimeout(timeoutMs)
      ? createManagedThoughtTimeout(timeoutMs)
      : { signal: new AbortController().signal, cleanup: () => {} }
  }
  if (externalSignal.aborted) return { signal: externalSignal, cleanup: () => {} }
  if (!isEnabledTimeout(timeoutMs)) return { signal: externalSignal, cleanup: () => {} }

  const external = externalSignal
  const managed = createManagedThoughtTimeout(timeoutMs)
  const controller = new AbortController()
  let cleaned = false

  function cleanup(): void {
    if (cleaned) return
    cleaned = true
    managed.cleanup()
    managed.signal.removeEventListener('abort', onTimeoutAbort)
    external.removeEventListener('abort', onExternalAbort)
  }

  function onTimeoutAbort(): void {
    cleanup()
    if (!controller.signal.aborted) controller.abort(managed.signal.reason)
  }

  function onExternalAbort(): void {
    cleanup()
    if (!controller.signal.aborted) controller.abort(external.reason)
  }

  managed.signal.addEventListener('abort', onTimeoutAbort, { once: true })
  external.addEventListener('abort', onExternalAbort, { once: true })
  return { signal: controller.signal, cleanup }
}

/**
 * Remove paired/unclosed `<think>` blocks and `<thought_source>` delimiters.
 * Attribute-bearing source tags remain supported for the native host contract.
 */
export function stripThinkTagsAndQuotes(text: unknown): string {
  let s = String(text ?? '')
  if (s.includes('<') && /<think|<\/?thought_source/i.test(s)) {
    s = s.replace(/<think>[\s\S]*?<\/think>/gi, '')
    if (/<think>/i.test(s) && !/<\/think>/i.test(s)) {
      s = s.replace(/<think>[\s\S]*$/i, '')
    }
    s = s.replace(/<\/?thought_source\b[^>]*>/gi, '')
  }
  return s.trim()
}

/** Mirror upstream `cleanAcc`: strip tags only when the scanner saw an angle tag. */
export function cleanThoughtSseText(text: unknown, sawAngleTag: boolean): string {
  return sawAngleTag ? stripThinkTagsAndQuotes(text) : String(text ?? '').trim()
}

/** Minimal scanner result shape accepted by the SSE partial emitter. */
export interface ThoughtSseDeltaResult {
  appended: boolean
  done: boolean
  full: boolean
  error: Error | null
}

/** Text snapshot from an SSE delta scanner. */
export interface ThoughtSseTextState {
  readonly acc: string
  readonly sawAngleTag: boolean
}

/** Result of feeding one scanner step into the partial emitter. */
export interface ThoughtSsePartialStep {
  stop: boolean
  error: Error | null
}

/** Options for {@link createThoughtSsePartialEmitter}. */
export interface ThoughtSsePartialEmitterOptions {
  onPartial?: ((text: string) => void) | undefined
  throttleMs?: number | undefined
  now?: (() => number) | undefined
}

/** Pure throttle/terminal state machine for SSE partial translation callbacks. */
export interface ThoughtSsePartialEmitter {
  readonly terminal: boolean
  /**
   * Process one scanner result. Mirrors upstream `processChunkSync`:
   * - errors terminate without a final callback;
   * - `full` stops and final-flushes the capped accumulator;
   * - `appended` emits only when at least `throttleMs` elapsed since the last
   *   non-empty emit, unless this is the final scanner flush;
   * - `done` stops and final-flushes.
   */
  push(result: ThoughtSseDeltaResult, state: ThoughtSseTextState, isFinalFlush?: boolean): ThoughtSsePartialStep
  /** Forced final flush for normal EOF/end. Idempotent after termination. */
  finish(state: ThoughtSseTextState): string
  /** Cancellation suppresses any further partial or final callbacks. */
  cancel(): void
  /** Failure suppresses any further partial or final callbacks. */
  fail(error?: unknown): void
}

/**
 * Create a pure SSE partial emitter adapted from `translateAiStream`.
 *
 * Throttled partials use the scanner's `appended` flag and a 56ms minimum
 * interval. Normal termination (`done`, `full`, or `finish`) always performs
 * one final flush outside the throttle window. Cancellation and errors stop
 * callbacks immediately; any late scanner step is a no-op.
 */
export function createThoughtSsePartialEmitter(
  options: ThoughtSsePartialEmitterOptions = {},
): ThoughtSsePartialEmitter {
  const onPartial = options.onPartial
  const throttleMs = options.throttleMs !== undefined && Number.isFinite(options.throttleMs)
    ? Math.max(0, options.throttleMs)
    : THOUGHT_SSE_PARTIAL_THROTTLE_MS
  const now = options.now ?? Date.now
  let lastEmitAt = 0
  let terminal = false
  let terminalError: Error | null = null
  let finalText = ''

  const markFailed = (error: unknown): Error => {
    const normalized = error instanceof Error ? error : new Error(String(error ?? 'Translation stream failed'))
    terminal = true
    terminalError = normalized
    return normalized
  }

  const emit = (text: string): void => {
    if (!onPartial) return
    try {
      onPartial(text)
    } catch (error) {
      throw markFailed(error)
    }
  }

  const finish = (state: ThoughtSseTextState): string => {
    if (terminal) return finalText
    terminal = true
    finalText = cleanThoughtSseText(state.acc, state.sawAngleTag)
    if (finalText) emit(finalText)
    return finalText
  }

  return {
    get terminal() {
      return terminal
    },

    push(result, state, isFinalFlush = false) {
      if (terminal) return { stop: true, error: terminalError }
      if (result.error) {
        terminal = true
        terminalError = result.error
        return { stop: true, error: result.error }
      }
      if (result.full) {
        finish(state)
        return { stop: true, error: null }
      }
      if (result.appended && !isFinalFlush && onPartial) {
        const timestamp = now()
        if (timestamp - lastEmitAt >= throttleMs) {
          const cleaned = cleanThoughtSseText(state.acc, state.sawAngleTag)
          if (cleaned) {
            lastEmitAt = timestamp
            emit(cleaned)
          }
        }
      }
      if (result.done) {
        finish(state)
        return { stop: true, error: null }
      }
      return { stop: false, error: null }
    },

    finish,

    cancel() {
      if (terminal) return
      terminal = true
      terminalError = null
    },

    fail(error = null) {
      if (terminal) return
      terminal = true
      terminalError = error instanceof Error ? error : error == null ? null : new Error(String(error))
    },
  }
}

/** Parsed numbered batch output plus duplicate/fallback diagnostics. */
export interface ThoughtNumberedBatchParse {
  /** Ordered results; duplicate indices are cleared to `''`. */
  items: string[]
  /** Recognized in-range numbered lines, including duplicates. */
  matchedCount: number
  /** Indices that appeared more than once and were rejected. */
  duplicateIndices: number[]
  /** True when unnumbered output was mapped by position. */
  positionalFallback: boolean
}

/**
 * Parse `[n]` / `【n】` numbered batch output.
 *
 * Mirrors `_parseNumberedBatchLines` (`translator-service.mjs:2945-2981`):
 * duplicate indices poison that slot to `''`, out-of-range indices are
 * ignored, and unnumbered output with exactly `expectedCount` lines falls back
 * to positional order only when more than one item was expected.
 */
export function parseThoughtNumberedBatchLines(
  rawOut: unknown,
  expectedCount: number,
): ThoughtNumberedBatchParse {
  if (!Number.isInteger(expectedCount) || expectedCount <= 0) {
    return { items: [], matchedCount: 0, duplicateIndices: [], positionalFallback: false }
  }

  const lines = String(rawOut ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
  const items = new Array<string>(expectedCount).fill('')
  const seen = new Set<number>()
  const poisoned = new Set<number>()
  let matchedCount = 0

  for (const line of lines) {
    const match = /^(?:\[|【)\s*(\d+)\s*(?:\]|】)\s*(.*)$/.exec(line)
    if (!match) continue
    const index = Number(match[1])
    if (!Number.isInteger(index) || index < 0 || index >= expectedCount) continue
    matchedCount += 1
    if (seen.has(index)) {
      poisoned.add(index)
      items[index] = ''
    } else {
      seen.add(index)
      items[index] = (match[2] ?? '').trim()
    }
  }

  for (const index of poisoned) items[index] = ''

  let positionalFallback = false
  if (expectedCount > 1 && matchedCount === 0 && lines.length === expectedCount) {
    for (let index = 0; index < expectedCount; index += 1) {
      items[index] = lines[index] ?? ''
    }
    positionalFallback = true
  }

  return {
    items,
    matchedCount,
    duplicateIndices: [...poisoned].sort((a, b) => a - b),
    positionalFallback,
  }
}
