// Host and browser Context augmentations intentionally run in separate compiled
// faces; this source-launched fixture joins their real runtime objects only.
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import { MemorySettings } from '../../../../settings/settings/tests/memory.ts'
import { createApiProxy } from '../../../../host/apiproxy/src/api-proxy.ts'
import { apply as prismHostApply } from '../../src/index.ts'
import { apply as settingsApply, inject as settingsInject } from '../../../ui-settings/src/client/index.ts'
import { TestRemote } from '../../../../test-support/client-runtime/src/remote.ts'
import { PrismSettingsController } from '../../src/client/store.ts'

const kind = process.argv[2]
const ns = 'ui-prism'
let sequence = 0
const request = payload => ({ rpcId: `registration-${++sequence}`, payload })
function success(response) {
  assert.equal(response.result.ok, true, JSON.stringify(response))
  return response.result.value
}
function deferred() {
  let resolve
  const promise = new Promise(yes => { resolve = yes })
  return { promise, resolve }
}
async function waitSnapshot(scope, predicate) {
  if (predicate(scope.getSnapshot())) return
  await new Promise(resolve => {
    const off = scope.subscribe(() => {
      if (!predicate(scope.getSnapshot())) return
      off()
      resolve()
    })
  })
}

const host = new Context()
const provider = host.plugin(MemorySettings)
const questions = host.plugin(UserQuestionService)
await Promise.all([provider.await(), questions.await()])
let api
const apiOwner = host.plugin({ inject: ['userQuestions'], apply(ctx) {
  api = createApiProxy(ctx, { defaultModelSelection: () => ({ provider: 'unused', model: 'unused' }), cwd: process.cwd() })
} })
await apiOwner.await()
let owner = host.plugin({ name: 'settings-registration-original', apply: prismHostApply })
await owner.await()
const hostView = async () => success(await api.settings.describe(request({}))).namespaces.find(row => row.ns === ns)
const hostWrite = async (field, value) => {
  const view = await hostView()
  return success(await api.settings.mutate(request({ ns, expectedRegistrationId: view.registrationId,
    expectedRevision: view.revision, ops: [{ op: 'set', path: [field], value }] })))
}
await hostWrite('accentTone', 'cobalt')
await hostWrite('accentTone', 'iris')
const original = await hostView()
assert.equal(original.revision, 2)
let gate
const requests = []
const wire = { settings: {
  describe: payload => api.settings.describe(request(payload)),
  mutate: async payload => {
    requests.push(payload)
    const ownedGate = gate
    gate = undefined
    if (ownedGate?.phase === 'before') {
      ownedGate.ready.resolve()
      await ownedGate.release.promise
    }
    const response = await api.settings.mutate(request(payload))
    if (ownedGate?.phase === 'after') {
      ownedGate.ready.resolve(response)
      await ownedGate.release.promise
    }
    return response
  },
} }
const client = new Context()
client.provide('connection', { api: wire, isLoopback: true })
const remote = new TestRemote(client)
let forward = true
const forwarded = []
const stopDocument = host.on('settings/document-updated', (...args) => {
  if (forward) remote.$dispatch('settings/document-updated', args)
})
const stopRegistration = host.on('settings/registrations-updated', () => {
  forwarded.push('registrations-updated')
  if (forward) remote.$dispatch('settings/registrations-updated', [])
})
const settings = client.plugin({ inject: [...settingsInject], apply: settingsApply })
await settings.await()
let scope
let prism
let consumer = client.plugin({ inject: ['settingsScope'], apply(ctx) {
  scope = ctx.settingsScope.bind({ namespace: ns })
  if (kind.includes('prism')) {
    const describe = ctx.settingsScope.describe()
    prism = new PrismSettingsController(scope, () => client.get('connection'), undefined,
      (view, origin) => { describe.acceptView(view, origin) })
    ctx.effect(() => scope.subscribe(() => { prism.adoptFromScope() }), 'regression: actual Prism feedback wiring')
  }
} })
await consumer.await()
const mirror = client.settingsScope.describe()
await mirror.ensure()
const edit = (field, value) => prism ? prism.setField(field, value) : scope.set(field, value)
const replaceOwner = async (between) => {
  await owner.dispose()
  assert.equal(await hostView(), undefined)
  await between?.()
  owner = host.plugin({ name: 'settings-registration-replacement', apply: prismHostApply })
  await owner.await()
  const replacement = await hostView()
  assert.notEqual(replacement.registrationId, original.registrationId)
  assert.equal(replacement.revision, 0)
  return replacement
}
let report
try {
  const held = { phase: kind.startsWith('aba') ? 'before' : 'after', ready: deferred(), release: deferred() }
  gate = held
  const first = edit('accentTone', 'amber').then(() => ({ ok: true }), error => ({ ok: false, error: error.message }))
  const answered = await held.ready.promise
  if (kind.startsWith('aba')) {
    // Drop lifetime notifications as a disconnected client can. Same numeric
    // revision and same namespace must never authorize this old registration.
    forward = false
    const replacement = await replaceOwner()
    await hostWrite('palette', 'warm')
    await hostWrite('palette', 'host')
    const before = await hostView()
    assert.equal(before.revision, original.revision)
    assert.equal(scope.getSnapshot().registrationId, original.registrationId)
    const persistedBefore = host.settings.persisted.length
    held.release.resolve()
    const result = await first
    assert.equal(host.settings.persisted.length, persistedBefore)
    assert.equal((await hostView()).value.accentTone, 'iris')
    if (prism) {
      assert.equal(result.ok, false)
      assert.match(result.error, /registration changed/)
      // Prism preserves failed-save reporting. Native invalidation/reconnect,
      // rather than failed write feedback, owns its authoritative refresh.
      client.emit('connection/reset')
    }
    await waitSnapshot(scope, state => state.registrationId === replacement.registrationId)
    assert.equal(scope.getSnapshot().revision, 2)
    forward = true
    await edit('accentTone', 'mono')
    assert.equal((await hostView()).value.accentTone, 'mono')
    report = { kind, equalRevision: before.revision, oldRegistrationRejected: true, noPersistOnConflict: true }
  } else {
    const oldAnswer = success(answered)
    assert.equal(oldAnswer.revision, 3)
    const queuedOld = kind === 'retired-native' ? undefined
      : edit('accentTone', 'cobalt').then(() => ({ ok: true }), error => ({ ok: false, error: error.message }))
    let queuedAbsent
    const replacement = await replaceOwner(async () => {
      await waitSnapshot(scope, state => state.status === 'unavailable')
      if (kind !== 'retired-native') {
        queuedAbsent = edit('accentTone', 'mono').then(() => ({ ok: true }), error => ({ ok: false, error: error.message }))
      }
    })
    await waitSnapshot(scope, state => state.registrationId === replacement.registrationId)
    assert.equal(scope.getSnapshot().revision, 0)
    await hostWrite('enabled', false)
    await waitSnapshot(scope, state => state.registrationId === replacement.registrationId && state.revision === 1)
    const before = scope.getSnapshot()
    let retiring
    if (kind === 'retired-native') {
      retiring = consumer.dispose()
      consumer = client.plugin({ inject: ['settingsScope'], apply(ctx) { scope = ctx.settingsScope.bind({ namespace: ns }) } })
      await consumer.await()
      await mirror.ensure()
    }
    const seen = []
    const off = scope.subscribe(() => { seen.push(scope.getSnapshot()) })
    const queuedNew = kind === 'retired-native' ? undefined : edit('palette', 'warm')
    held.release.resolve()
    assert.equal((await first).ok, true)
    if (queuedOld !== undefined) {
      const oldResult = await queuedOld
      if (prism) assert.equal(oldResult.ok, false)
    }
    if (queuedAbsent !== undefined) {
      const absentResult = await queuedAbsent
      if (prism) assert.equal(absentResult.ok, false)
    }
    await queuedNew
    await retiring
    off()
    assert.equal(scope.getSnapshot().registrationId, replacement.registrationId)
    assert.equal(scope.getSnapshot().value.enabled, false)
    assert.equal(before.value.enabled, false)
    assert.ok(seen.every(state => state.registrationId === replacement.registrationId && state.value.enabled === false))
    if (prism) assert.equal(prism.getSettings().enabled, false)
    if (queuedNew !== undefined) {
      assert.equal(requests.length, 2)
      assert.equal(requests[1].expectedRegistrationId, replacement.registrationId)
      assert.equal(requests[1].expectedRevision, 1)
      assert.equal(scope.getSnapshot().value.palette, 'warm')
    }
    report = { kind, registrationNotifications: forwarded.length, replacementRevision: scope.getSnapshot().revision,
      oldAckIgnored: true, oldQueuedWriteNotRetargeted: queuedOld !== undefined, newQueuedWriteAccepted: queuedNew !== undefined }
  }
} finally {
  stopDocument()
  stopRegistration()
  await consumer.dispose()
  await settings.dispose()
  await owner.dispose()
  await apiOwner.dispose()
  await questions.dispose()
  await provider.dispose()
}
console.log(JSON.stringify(report))
