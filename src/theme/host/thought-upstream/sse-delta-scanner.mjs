/**
 * Synchronous OpenAI-compatible SSE delta scanner.
 *
 * Adapted from Obsidian Prism 1.0.9-beta.10, commit
 * 6a8919dd41ee5db907692d79cbf7094f18787456:
 * vendor/thought-translator/sse-delta-scanner.mjs
 *
 * The adapter intentionally keeps the upstream algorithm: TextDecoder keeps
 * UTF-8 code points across chunks, line scanning avoids per-chunk async work,
 * and the final push flushes both decoder state and an unterminated data line.
 * Local limit adjustments: cap the accumulated delta while appending and stop
 * scanning once full. Keep the input buffer under maxBytes instead of slicing
 * its JSON at maxChars, so one large network chunk cannot lose valid frames.
 */
export function createSseDeltaScanner({ maxBytes, maxChars }) {
  const decoder = new TextDecoder()
  let buffer = ''
  let totalBytes = 0
  const state = { acc: '', sawAngleTag: false }

  const parseLine = (raw) => {
    let start = 0
    let end = raw.length
    while (start < end && raw.charCodeAt(start) <= 32) start += 1
    while (end > start && raw.charCodeAt(end - 1) <= 32) end -= 1
    if (end - start < 5 || !raw.startsWith('data:', start)) return 0
    let payloadStart = start + 5
    while (payloadStart < end && raw.charCodeAt(payloadStart) <= 32) payloadStart += 1
    if (payloadStart >= end) return 0
    const payload = raw.slice(payloadStart, end)
    if (payload === '[DONE]') return 2
    try {
      const parsed = JSON.parse(payload)
      const delta = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content ?? ''
      if (delta) {
        if (!state.sawAngleTag && delta.indexOf('<') !== -1) state.sawAngleTag = true
        const remaining = Math.max(0, maxChars - state.acc.length)
        if (remaining > 0) state.acc += delta.slice(0, remaining)
        return 1
      }
    } catch {
      // Keep malformed keepalive chunks non-fatal, as the upstream scanner does.
    }
    return 0
  }

  state.push = (chunk, isFinalFlush = false) => {
    if (!isFinalFlush) {
      totalBytes += typeof chunk === 'string' ? Buffer.byteLength(chunk, 'utf8') : chunk?.byteLength ?? chunk?.length ?? 0
      if (totalBytes > maxBytes) {
        return { appended: false, done: false, full: false, error: new Error(`AI stream exceeded size limit (${maxBytes} bytes)`) }
      }
      buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true })
    } else {
      const tail = decoder.decode()
      if (tail) buffer += tail
    }
    let appended = false
    let done = false
    let full = false
    let lineStart = 0
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const lineEnd = newline > lineStart && buffer.charCodeAt(newline - 1) === 13 ? newline - 1 : newline
      const result = parseLine(buffer.slice(lineStart, lineEnd))
      if (result === 1) appended = true
      else if (result === 2) {
        done = true
        break
      }
      lineStart = newline + 1
      if (state.acc.length >= maxChars) {
        full = true
        break
      }
      newline = buffer.indexOf('\n', lineStart)
    }
    buffer = done || full ? '' : lineStart > 0 ? buffer.slice(lineStart) : buffer
    if (!full && isFinalFlush && buffer.length > 0) {
      const result = parseLine(buffer)
      if (result === 1) appended = true
      else if (result === 2) done = true
      buffer = ''
    }

    if (state.acc.length >= maxChars) {
      state.acc = state.acc.slice(0, maxChars)
      full = true
    }
    return { appended, done, full, error: null }
  }

  return state
}
