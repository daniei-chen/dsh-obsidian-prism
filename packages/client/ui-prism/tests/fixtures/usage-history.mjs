/** Keyless Loader composition joins native logs, projection watermarks, API pagination and Prism's rollup. */
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import SessionStore from '@deepseek-ai/dsh-session'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import * as SessionStats from '@deepseek-ai/dsh-session-stats'
import { createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { createApiProxy } from '../../../../host/apiproxy/src/api-proxy.ts'
import { UsageCollector } from '../../src/client/runtime/usage-collector.ts'
import { aggregateUsageRollup } from '../../src/client/runtime/usage-core.ts'

const host = new Context()
host.baseUrl = new URL('./', import.meta.url).href
let api
const modules = new Map([
  ['@deepseek-ai/dsh-session', SessionStore],
  ['@deepseek-ai/dsh-agent', AgentRegistry],
  ['@deepseek-ai/dsh-user-questions', UserQuestions],
  ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
  ['@deepseek-ai/dsh-token-meter', TokenMeter],
  ['@deepseek-ai/dsh-session-stats', SessionStats],
  ['usage-history-gateway', { inject: ['sessions', 'agents', 'userQuestions', 'sessionProjections'], apply(ctx) {
    api = createApiProxy(ctx, { defaultModelSelection: () => ({ provider: 'fixture', model: 'fixture' }), cwd: process.cwd() })
  } }],
])
await host.plugin(Loader)
host.loader.builtins.include = Include
host.loader.internal = { version: 'v2', async import(specifier) {
  assert.ok(modules.has(specifier), `unexpected Loader import: ${specifier}`)
  return modules.get(specifier)
} }
let collector
try {
  await host.loader.create({ name: 'cordis:include', config: { path: new URL('./usage-history.cordis.yml', import.meta.url).href } })
  await host.loader.await()
  assert.deepEqual([...host.loader.entries()].filter(entry => entry.fiber === undefined && !entry.disabled), [])
  const session = host.sessions.create(undefined, { cwd: process.cwd() })
  const usage = { inputTokens: 60, cacheReadTokens: 40, outputTokens: 10 }
  for (let turn = 1; turn <= 101; turn++) {
    session.append('turn/start', { turn })
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: `prompt ${turn}` }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('step/start', { turn, step: 1 })
    session.append('assistant/message', { turn, step: 1, usage,
      message: createAssistantMessage({ content: [{ type: 'text', text: 'reply' }], source: { provider: 'fixture', model: turn === 1 ? 'earlier-model' : 'current-model' } }),
    }, { surfaceOp: 'append' })
    session.append('step/end', { turn, step: 1 })
    if (turn < 101) session.append('turn/end', { turn, reason: { kind: 'completed' } })
  }
  let rpc = 0
  const request = payload => ({ rpcId: `usage-${++rpc}`, payload })
  const pageRequests = []
  const wire = { api: { sessions: {
    list: payload => api.sessions.list(request(payload)),
    history: payload => { pageRequests.push(payload); return api.sessions.history(request(payload)) },
  } } }
  collector = new UsageCollector({ getConnection: () => wire, getSessions: () => undefined, getWorkspaces: () => undefined,
    storage: { getItem: () => null, setItem: () => {} } })
  const firstList = await api.sessions.list(request({}))
  assert.equal(firstList.result.ok, true)
  const before = firstList.result.value.items.find(row => row.sessionId === session.id)
  assert.equal(before.projections.values.tokenUsage.outputTokens, 1010)
  await collector.refresh()
  const initial = aggregateUsageRollup(collector.getSnapshot().records)
  assert.equal(initial.tokens, 11110)
  assert.equal(initial.calls, 101)
  assert.equal(initial.models.find(row => row.id === 'earlier-model').tokens, 110)
  assert.equal(pageRequests.length, 2)
  assert.ok(pageRequests[1].beforeSeq > 0)

  // A second model call in the same last human turn changes the projection, never prompt recency.
  session.append('step/start', { turn: 101, step: 2 })
  session.append('assistant/message', { turn: 101, step: 2, usage,
    message: createAssistantMessage({ content: [{ type: 'text', text: 'second step' }], source: { provider: 'fixture', model: 'current-model' } }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 101, step: 2 })
  session.append('turn/end', { turn: 101, reason: { kind: 'completed' } })
  const secondList = await api.sessions.list(request({}))
  const after = secondList.result.value.items.find(row => row.sessionId === session.id)
  assert.equal(after.updatedAt, before.updatedAt)
  assert.ok(after.projections.asOfSeq > before.projections.asOfSeq)
  await collector.refresh()
  const latest = aggregateUsageRollup(collector.getSnapshot().records)
  assert.equal(latest.tokens, 11220)
  assert.equal(latest.calls, 102)
  assert.equal(latest.cacheHitRate, 0.4)
  assert.equal(pageRequests.length, 3)
  await collector.refresh()
  assert.equal(pageRequests.length, 3)
  const failedUsage = { inputTokens: 9, outputTokens: 1 }
  const failure = { message: 'fixture provider failure', code: 'SERVER_ERROR' }
  session.append('turn/start', { turn: 102 })
  session.append('step/start', { turn: 102, step: 1 })
  session.append('request/context', { provider: 'fixture', model: 'failed-model' })
  session.append('assistant/chunk', { turn: 102, step: 1, chunk: { type: 'usage', usage: failedUsage } })
  session.append('assistant/chunk', { turn: 102, step: 1, chunk: { type: 'finish', reason: { kind: 'error', failure } } })
  session.append('step/end', { turn: 102, step: 1 })
  session.append('turn/end', { turn: 102, reason: { kind: 'error', error: failure } })
  await collector.refresh()
  const failed = aggregateUsageRollup(collector.getSnapshot().records)
  assert.equal(failed.tokens, 11230)
  assert.equal(failed.models.find(row => row.id === 'failed-model').tokens, 10)

  session.append('turn/start', { turn: 103 })
  session.append('step/start', { turn: 103, step: 1 })
  session.append('request/context', { provider: 'fixture', model: 'retry-model' })
  session.append('assistant/chunk', { turn: 103, step: 1, chunk: { type: 'usage', usage: failedUsage } })
  await collector.refresh()
  assert.equal(aggregateUsageRollup(collector.getSnapshot().records).tokens, 11240)
  session.append('assistant/chunk', { turn: 103, step: 1, chunk: { type: 'usage', usage: { inputTokens: 18, outputTokens: 2 } } })
  session.append('assistant/message', { turn: 103, step: 1, usage: { inputTokens: 18, outputTokens: 2 },
    message: createAssistantMessage({ content: [{ type: 'text', text: 'retry settled' }], source: { provider: 'fixture', model: 'retry-model' } }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 103, step: 1 })
  session.append('turn/end', { turn: 103, reason: { kind: 'completed' } })
  await collector.refresh()
  const settled = aggregateUsageRollup(collector.getSnapshot().records)
  const native = (await api.sessions.list(request({}))).result.value.items.find(row => row.sessionId === session.id).projections.values.tokenUsage
  const nativeTokens = native.uncachedInputTokens + native.cacheReadTokens + native.cacheWriteTokens + native.outputTokens
  assert.equal(settled.tokens, 11250)
  assert.equal(settled.tokens, nativeTokens)
  assert.equal(settled.calls, 104)
  assert.equal(settled.models.find(row => row.id === 'retry-model').tokens, 20)
  console.log(JSON.stringify({ turns: 101, initialTokens: initial.tokens, latestTokens: latest.tokens,
    calls: latest.calls, cacheHitRate: latest.cacheHitRate, pageRequests: pageRequests.length, promptTimestampUnchanged: true,
    failedTokens: failed.tokens, settledTokens: settled.tokens, settledCalls: settled.calls, nativeTokens }))
} finally {
  collector?.destroy()
  await host.fiber.dispose()
}
