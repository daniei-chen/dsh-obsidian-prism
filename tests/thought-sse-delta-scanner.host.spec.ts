import { describe, expect, it } from 'vitest'
import { MAX_SINGLE_THOUGHT_CHARS, readSseDeltaBounded } from '../src/theme/host/thought-proxy.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const data = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}`

function stream(chunks: Uint8Array[], onCancel?: () => void): ReadableStream<Uint8Array> {
  let index = 0
  return new ReadableStream({
    pull(controller) {
      if (index >= chunks.length) { controller.close(); return }
      controller.enqueue(chunks[index++]!)
    },
    cancel() { onCancel?.() },
  })
}

describe('beta.10 SSE delta scanner in the host transport', () => {
  it('flushes an unterminated final data line and preserves UTF-8 characters split across chunks', async () => {
    const encoded = bytes(data('译文🌊'))
    const split = encoded.findIndex(byte => byte >= 0xe4)
    expect(await readSseDeltaBounded(stream([encoded.slice(0, split + 1), encoded.slice(split + 1)]), 1024)).toBe('译文🌊')
  })

  it('handles CRLF, ignores malformed keepalives, and stops cleanly at [DONE]', async () => {
    let cancelled = false
    const body = stream([
      bytes(': keepalive\r\ndata: not-json\r\n'),
      bytes(`${data('first')}\r\ndata: [DONE]\r\n${data('late')}\r\n`),
    ], () => { cancelled = true })
    expect(await readSseDeltaBounded(body, 2048)).toBe('first')
    expect(cancelled).toBe(true)
  })

  it('rejects a byte limit overflow and cancels the owned reader', async () => {
    let cancelled = false
    const body = stream([bytes(`${data('x')}\n`), bytes('x'.repeat(128))], () => { cancelled = true })
    await expect(readSseDeltaBounded(body, 32)).rejects.toThrow(/byte safety limit/i)
    expect(cancelled).toBe(true)
  })

  it('honors cancellation while waiting on a body chunk', async () => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      pull() { return new Promise<void>(() => {}) },
      cancel() { cancelled = true },
    })
    const owner = new AbortController()
    const pending = readSseDeltaBounded(body, 1024, owner.signal)
    owner.abort(new DOMException('cancelled fixture', 'AbortError'))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancelled).toBe(true)
  })

  it('caps accumulated text at the upstream thought-character limit', async () => {
    const body = stream([bytes(data('a'.repeat(MAX_SINGLE_THOUGHT_CHARS + 16)))])
    expect(await readSseDeltaBounded(body, 1_000_000)).toHaveLength(MAX_SINGLE_THOUGHT_CHARS)
  })
})
