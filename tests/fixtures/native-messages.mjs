/** Deterministic local Messages service for isolated native content/streaming acceptance. */
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
const port = Number(process.env.PRISM_MESSAGES_PORT ?? 5192)
if (![5192, 5195].includes(port)) throw new Error('Use a reserved local QA model port')
let requests = 0
const ordinary = 'RC8 原生会话验收。输入框从新会话开始就固定在底部，标题居中。发送后保留平滑光晕，右侧浏览器和工具面板由 Harness 原生管理。\n\n这是一条本地测试回复，用于核对连续流式显示、轮次小点、上下文与速度信息。'
function wideReply() {
  const head = Array.from({ length: 20 }, (_, index) => `Column ${index + 1}`)
  const rows = Array.from({ length: 24 }, (_, row) => `| ${head.map((_, index) => `value-${row + 1}-${index + 1}-readable`).join(' | ')} |`)
  const code = Array.from({ length: 1800 }, (_, index) => `// line ${index + 1}: deterministic content preserves Settings and 工作区; do not translate user code.`).join('\n')
  return `Prism local content acceptance.\n\n| ${head.join(' | ')} |\n| ${head.map(() => '---').join(' | ')} |\n${rows.join('\n')}\n\n\`\`\`typescript\n${code}\n\`\`\`\n\nPrism content acceptance complete.`
}
const server = createServer(async (req, res) => {
  if (req.url === '/__prism_fixture') {
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ fixture: 'prism-local-messages', requests })); return
  }
  if (!req.url?.includes('messages')) { res.writeHead(404); res.end('local RC8 fixture'); return }
  let raw = ''
  for await (const chunk of req) { raw += chunk; if (raw.length > 4 * 1024 * 1024) { res.writeHead(413); res.end(); return } }
  requests++
  const content = raw.includes('[PRISM-CONTENT-ACCEPTANCE]') ? wideReply() : ordinary
  const large = content !== ordinary
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' })
  const send = (type, value) => { if (!res.destroyed) res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`) }
  send('message_start', { message: { id: `prism-local-${requests}`, type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], stop_reason: null,
    stop_sequence: null, usage: { input_tokens: 1450, output_tokens: 0, cache_read_input_tokens: 1050, cache_creation_input_tokens: 0 } } })
  send('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } })
  for (const text of ['检查输入布局、', '原生 Markdown 表格、', '流式绘制与代码边界。']) {
    send('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: text } }); await delay(250)
  }
  send('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'prism-local' } })
  send('content_block_stop', { index: 0 })
  send('content_block_start', { index: 1, content_block: { type: 'text', text: '' } })
  const stride = large ? 2048 : 3
  for (let index = 0; index < content.length && !res.destroyed; index += stride) {
    send('content_block_delta', { index: 1, delta: { type: 'text_delta', text: content.slice(index, index + stride) } }); await delay(large ? 18 : 110)
  }
  send('content_block_stop', { index: 1 })
  send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: large ? 45000 : 110 } })
  send('message_stop', {}); res.end()
})
server.listen(port, '127.0.0.1', () => { console.log(`Prism deterministic Messages fixture listening on ${port}`) })
