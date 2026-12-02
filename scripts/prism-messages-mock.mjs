#!/usr/bin/env node
/**
 * Local Anthropic Messages mock for Prism verification.
 *
 * The repository's llm-mock-server speaks the OpenAI chat-completions protocol, while
 * the shipped DeepSeek adapter speaks Messages (`/v1/messages`). This server answers
 * that protocol so a real conversation can be driven without provider credentials.
 *
 * It streams one thinking block followed by one text block, then reports usage. The
 * reply text names itself so a capture proves the response travelled through here.
 *
 * Run: node scripts/prism-messages-mock.mjs [port]
 */
import { createServer } from 'node:http'

const port = Number(process.argv[2] ?? 8001)
const THINKING = 'I should look at the repository layout first, then decide which surface to touch.'
const TEXT = 'Prism probe reply: the mock Messages provider is streaming through the harness.'
const MODEL = 'deepseek-v4.1-flash'
// Set MOCK_THINKING=0 to isolate whether a renderer freeze follows the thinking block
// rather than the text block.
const WITH_THINKING = process.env.MOCK_THINKING !== '0'

const send = (res, event, data) => {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

const server = createServer((req, res) => {
  if (req.method !== 'POST' || !req.url.endsWith('/messages')) {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: `no route ${req.method} ${req.url}` } }))
    return
  }
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    let parsed = {}
    try { parsed = JSON.parse(body) } catch { /* a malformed body still gets a valid refusal below */ }
    if (typeof parsed.model !== 'string') {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'model is required' } }))
      return
    }
    const stream = parsed.stream !== false
    if (!stream) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        id: 'msg_mock', type: 'message', role: 'assistant', model: parsed.model,
        content: [{ type: 'thinking', thinking: THINKING }, { type: 'text', text: TEXT }],
        stop_reason: 'end_turn', usage: { input_tokens: 12, output_tokens: 24 },
      }))
      return
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    })
    send(res, 'message_start', {
      type: 'message_start',
      message: { id: 'msg_mock', type: 'message', role: 'assistant', model: parsed.model, content: [], stop_reason: null, usage: { input_tokens: 12, output_tokens: 0 } },
    })
    let index = 0
    if (WITH_THINKING) {
      send(res, 'content_block_start', { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '' } })
      for (const piece of THINKING.match(/.{1,18}/gs) ?? []) {
        send(res, 'content_block_delta', { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: piece } })
      }
      send(res, 'content_block_stop', { type: 'content_block_stop', index })
      index += 1
    }
    send(res, 'content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
    for (const piece of TEXT.match(/.{1,18}/gs) ?? []) {
      send(res, 'content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: piece } })
    }
    send(res, 'content_block_stop', { type: 'content_block_stop', index })
    send(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 24 } })
    send(res, 'message_stop', { type: 'message_stop' })
    res.end()
  })
})

server.listen(port, '127.0.0.1', () => {
  console.log(JSON.stringify({ type: 'ready', protocol: 'anthropic-messages', baseURL: `http://127.0.0.1:${port}`, model: MODEL }))
})
