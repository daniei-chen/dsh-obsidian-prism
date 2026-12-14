/** Installed enhancer checks for a disposable, empty Add Plugin profile. Only the provider is simulated. */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'

const origin = 'http://127.0.0.1:5192'
const profileId = 'installed-enhancer-primary'
const fallback = 'installed-enhancer-other'
const model = 'claude-3-5-haiku'
const catalogRoute = 'GET /v1/models'
const messageRoute = 'POST /v1/messages'
const diagnostic = 'Reply with OK.'
const cancellationPrompt = 'Cancel this synthetic enhancement.'
const syntheticReply = 'Fix the synthetic bug in demo.ts and verify the result using gsk_FixtureReply1234.'

function loopbackProvider() {
  const routes = [], messages = []
  let translations = 0
  const fixtureCatalog = { response: 'default' }
  const server = createServer(async (req, res) => {
    const route = `${req.method} ${req.url}`
    routes.push(route)
    res.setHeader('Content-Type', 'application/json')
    try {
      if (req.headers.authorization || req.headers['x-api-key'] || req.headers['x-goog-api-key'] || req.headers.cookie) {
        req.resume()
        res.writeHead(403).end('{}')
        return
      }
      if (route === catalogRoute) {
        if (fixtureCatalog.response === 'denied') { res.writeHead(403).end('private-fixture-body'); return }
        if (fixtureCatalog.response === 'empty') { res.end(JSON.stringify({ data: [] })); return }
        if (fixtureCatalog.response === 'listed') { res.end(JSON.stringify({ data: [{ id: 'models/fixture-default' }] })); return }
        if (fixtureCatalog.response === 'editor') {
          res.end(JSON.stringify([{ id: 'fixture-default' }, { id: '', model: 'models/Vendor/Model-B' }, 'fixture-default', null]))
          return
        }
        res.end(JSON.stringify({ data: [{ id: model }, { id: model }, { id: 'gsk_FixtureCatalog1234' }] }))
        return
      }
      // Any contact with the other account has a distinct /other/ path and fails the route assertions.
      if (route !== messageRoute) {
        req.resume()
        res.writeHead(404).end('{}')
        return
      }
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 65_536) throw new Error('Oversized fixture request')
      }
      const body = JSON.parse(raw)
      messages.push(body)
      const content = body.messages[0].content
      if (content.includes(cancellationPrompt)) {
        // Hold the response open until the installed Host aborts its provider request.
        res.once('close', () => server.emit('fixture-disconnected'))
        server.emit('fixture-pending')
        return
      }
      const text = content.startsWith('<thought_source>') ? `本地模拟译文 ${++translations}`
        : content === diagnostic ? 'OK' : syntheticReply
      res.end(JSON.stringify({ content: [{ type: 'text', text }], stop_reason: 'end_turn' }))
    } catch { res.writeHead(400).end('{}') }
  })
  return { server, routes, messages, fixtureCatalog }
}

export async function checkInstalledEnhancer(page, home, checks) {
  const app = new URL(process.env.PRISM_PROBE_URL)
  assert.ok(app.hostname === '127.0.0.1' && ['5189', '5193'].includes(app.port) && new URL(page.url()).origin === app.origin)
  const rpc = (area, action, params = {}) => page.evaluate(async ({ area, action, params }) => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]')?.content
    if (!token) throw new Error('Missing installed Prism gateway')
    const response = await fetch(`/prism-api/${area}/rpc`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prism-Token': token },
      body: JSON.stringify({ action, params }), signal: AbortSignal.timeout(12000),
    })
    if (!response.ok) throw new Error(`Installed ${area} ${action} returned ${response.status}`)
    return response.json()
  }, { area, action, params })
  const enhancer = (action, params) => rpc('enhancer', action, params)
  const thought = await rpc('thought', 'get-config')
  const initial = await enhancer('get-config')
  const suggester = await rpc('suggester', 'get-config')
  assert.ok(thought.ok && !thought.profiles.length && initial.ok && !initial.profiles.length
    && !initial.config.profileId && !initial.config.model && !initial.config.includeRecentContext
    && suggester.ok && !suggester.enabled && !suggester.cacheSize, 'Use a fresh, empty native profile for enhancer verification')

  const settingsDialog = target => target.getByRole('dialog', { name: '设置', exact: true })
  const field = (name, target = page) => settingsDialog(target).locator(`[data-prism-enhancer-${name}]`)
  const toggle = value => settingsDialog(page).locator(`[data-prism-setting="promptEnhancer"][data-prism-setting-value="${value}"]`)
  async function workspace(target = page) {
    const dialog = settingsDialog(target)
    await target.locator('[data-sidebar-root]').waitFor()
    // A fresh signed-out profile opens onboarding asynchronously on each navigation.
    // Dismiss it before opening the account menu; the mask closes a menu already open.
    const welcome = target.getByText('开始使用', { exact: true })
    await welcome.waitFor({ state: 'visible', timeout: 3500 }).catch(() => {})
    if (await welcome.isVisible()) {
      await target.getByRole('presentation').filter({ has: welcome }).getByRole('button', { name: '关闭', exact: true }).click()
      await welcome.waitFor({ state: 'hidden' })
    }
    if (!await dialog.isVisible()) {
      const account = target.getByRole('button', { name: '账号菜单', exact: true })
      if (!await account.isVisible()) await target.locator('[data-sidebar-opener]').click()
      await account.click()
      await target.getByRole('menuitem', { name: '设置', exact: true }).click()
    }
    await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
    await dialog.locator('[data-prism-tab="workspace"]').click()
  }
  async function setEnabled(value) {
    const [saved] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes('promptEnhancer')),
      toggle(value).click(),
    ])
    assert.equal(saved.status(), 200)
    await toggle(value).and(page.locator('[aria-pressed="true"]')).waitFor()
  }
  const isRpc = (response, action) => response.url() === `${app.origin}/prism-api/enhancer/rpc`
    && response.request().method() === 'POST' && response.request().postDataJSON().action === action
  async function clickRpc(control, action, target = page) {
    const [response] = await Promise.all([
      target.waitForResponse(r => isRpc(r, action)),
      field(control, target).click(),
    ])
    assert.equal(response.status(), 200)
    const result = await response.json()
    assert.equal(result.ok, true, `Installed UI ${action} failed`)
    await field(control, target).and(target.locator(':enabled')).waitFor()
    return result
  }

  async function checkPeerSettings(original) {
    // The installer uses browser.newPage(), whose owned context rejects context.newPage().
    // Open a blank page first so the prompt guard is installed before the app loads.
    const [peer] = await Promise.all([
      page.waitForEvent('popup'),
      page.evaluate(() => { window.open('about:blank', '_blank') }),
    ])
    let promptAttempts = 0
    const errors = []
    const before = [...routes]
    const cleanModel = 'fixture-peer-clean'
    const remoteModel = 'fixture-peer-remote'
    const draftModel = 'fixture-local-draft'
    async function saveAndObserve(writer, reader, nextModel) {
      // Watch the receiving page before clicking Save. Never reload it to force synchronization.
      const [read, saved] = await Promise.all([
        reader.waitForResponse(async response => isRpc(response, 'get-config') && response.ok()
          && (await response.json()).config?.model === nextModel),
        clickRpc('save', 'save-config', writer),
      ])
      const refreshed = await read.json()
      assert.deepEqual(saved.config, { ...original, model: nextModel })
      assert.ok(refreshed.ok && refreshed.revision === saved.revision)
      assert.deepEqual(refreshed.config, saved.config)
      await reader.waitForFunction(value => document.querySelector('[data-prism-enhancer-model]')?.value === value, nextModel)
      assert.equal(await field('model', reader).inputValue(), nextModel)
      assert.equal(await field('conflict', reader).count(), 0)
    }
    try {
      assert.ok(peer.context() === page.context())
      peer.setDefaultTimeout(20000)
      peer.on('pageerror', error => errors.push(error.message))
      await peer.route(/\/api\/session\/prompt\/?(?:\?.*)?$/, route => { promptAttempts++; return route.abort() })
      await peer.evaluate(() => { window.opener = null })
      await peer.goto(app.href, { waitUntil: 'domcontentloaded' })
      await workspace(peer)
      for (const target of [page, peer]) {
        const loaded = await clickRpc('load', 'get-config', target)
        assert.deepEqual(loaded.config, original)
        assert.equal(await field('model', target).inputValue(), original.model)
        assert.equal(await field('conflict', target).count(), 0)
      }

      await field('model', peer).fill(cleanModel)
      await saveAndObserve(peer, page, cleanModel)
      checks.push('The clean first window automatically reads the revision saved in the second window and displays its model without a manual reload.')

      await field('model').fill(draftModel)
      await field('model', peer).fill(remoteModel)
      const remote = await clickRpc('save', 'save-config', peer)
      assert.deepEqual(remote.config, { ...original, model: remoteModel })
      const conflict = field('conflict')
      await conflict.waitFor()
      assert.equal(await conflict.getAttribute('role'), 'alert')
      assert.ok((await conflict.innerText()).trim())
      assert.equal(await field('model').inputValue(), draftModel)
      assert.deepEqual((await enhancer('get-config')).config, remote.config)
      assert.ok(await conflict.isVisible())
      assert.equal(await field('model').inputValue(), draftModel)
      await saveAndObserve(page, peer, draftModel)
      await conflict.waitFor({ state: 'detached' })
      assert.equal(await field('model').inputValue(), draftModel)
      checks.push('The first window retains its unsaved model and conflict alert across a peer save. One explicit Save updates the second window and clears the conflict.')

      await field('model').fill(original.model)
      await saveAndObserve(page, peer, original.model)
    } finally {
      await peer.close()
    }
    assert.equal(promptAttempts, 0, 'The second window must never submit a session prompt')
    assert.deepEqual(errors, [])
    assert.deepEqual(routes, before, 'Cross-window settings changes must not contact the provider')
    checks.push('Both windows return to the original enhancer settings without sending a provider request or a session prompt.')
  }

  const { server, routes, messages, fixtureCatalog } = loopbackProvider()
  server.listen({ host: '127.0.0.1', port: 5192, exclusive: true })
  await once(server, 'listening')
  try {
    let revision = thought.revision
    for (const [id, baseUrl] of [[fallback, `${origin}/other`], [profileId, origin]]) {
      const saved = await rpc('thought', 'save-config', { expectedRevision: revision,
        upsertProfile: { id, name: id, protocol: 'anthropic', baseUrl, model: 'fixture-default' } })
      assert.ok(saved.ok && saved.activeProfileId === id)
      revision = saved.revision
    }
    await page.goto(app.href, { waitUntil: 'domcontentloaded' })
    await workspace()
    const wasOff = await toggle('off').getAttribute('aria-pressed') === 'true'
    if (wasOff) await setEnabled('on')
    const patch = join(home, 'profiles/web/cordis.patch.yml')
    const beforeQueries = await readFile(patch)
    await field('load').waitFor()
    assert.equal(await field('model').count(), 0)
    const loaded = await clickRpc('load', 'get-config')
    assert.equal(loaded.resolvedProfileId, profileId)
    assert.equal(await field('profile').inputValue(), '')
    await field('model').fill('fixture-manual')
    assert.deepEqual(routes, [])
    checks.push('Opening the installed enhancer, loading settings and entering a model send no provider request.')

    const catalog = await clickRpc('fetch', 'fetch-models')
    assert.deepEqual(catalog.models, [model])
    assert.ok(catalog.profileId === profileId && catalog.latencyMs >= 0)
    await field('catalog').waitFor()
    assert.equal(await field('model').inputValue(), 'fixture-manual')
    assert.deepEqual(await field('catalog').locator('option:not(:disabled)').allTextContents(), [model])
    await field('catalog').selectOption(model)
    assert.equal(await field('model').inputValue(), model)
    await field('profile').selectOption(profileId)
    assert.equal(await field('catalog').count(), 0)
    assert.equal(await field('model').inputValue(), '')
    assert.equal(await field('model').getAttribute('placeholder'), 'fixture-default')
    await field('model').fill(model)
    await field('context').check()
    await field('turns').fill('2')
    assert.deepEqual(routes, [catalogRoute])
    const tested = await clickRpc('test', 'test-connection')
    assert.ok(tested.profileId === profileId && tested.protocol === 'anthropic' && tested.model === model
      && tested.reply === 'OK' && tested.latencyMs >= 0)
    await field('status').filter({ hasText: 'OK' }).waitFor()
    const status = await field('status').innerText()
    assert.ok(status.includes(model) && status.includes('anthropic') && status.includes(`${tested.latencyMs} ms`))
    assert.deepEqual(routes, [catalogRoute, messageRoute])
    assert.equal(messages[0].model, model)
    assert.equal(messages[0].system ?? '', '')
    assert.deepEqual(messages[0].messages, [{ role: 'user', content: diagnostic }])
    assert.equal(messages[0].temperature, 0.2)
    assert.equal((await enhancer('get-config')).revision, initial.revision)
    checks.push('Manual discovery filters the loopback catalog and preserves typed text. Testing the selected model sends only “Reply with OK.” and does not save the draft.')

    const saved = await clickRpc('save', 'save-config')
    const expected = { ...initial.config, profileId, model, includeRecentContext: true, recentContextCount: 2 }
    assert.deepEqual(saved.config, expected)
    assert.deepEqual(JSON.parse(await readFile(join(home, 'ui-prism/prompt-enhancer.json'), 'utf8')), expected)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await workspace()
    const reloaded = await clickRpc('load', 'get-config')
    assert.deepEqual(reloaded.config, expected)
    assert.equal(await field('profile').inputValue(), profileId)
    assert.equal(await field('model').inputValue(), model)
    assert.ok(await field('context').isChecked())
    assert.equal(await field('turns').inputValue(), '2')
    assert.deepEqual(routes, [catalogRoute, messageRoute])
    checks.push('The UI saves the fixed profile, independent model and two turns to private Host storage and restores all four controls after reload.')

    const disabled = await rpc('thought', 'save-config', { disableProfileId: profileId, expectedRevision: revision })
    assert.ok(disabled.ok && disabled.undoToken && disabled.activeProfileId === fallback)
    const paused = await clickRpc('load', 'get-config')
    assert.ok(paused.config.profileId === profileId && !paused.resolvedProfileId && paused.bindingStatus === 'PAUSED_NEEDS_PROFILE')
    await field('profile-unavailable').waitFor()
    assert.equal(await field('profile').inputValue(), profileId)
    assert.ok(await field('fetch').isDisabled() && await field('test').isDisabled())
    for (const action of ['fetch-models', 'test-connection', 'enhance']) {
      const rejected = await enhancer(action, action === 'enhance' ? { prompt: 'Synthetic blocked draft.' } : { profileId, model })
      assert.ok(!rejected.ok && rejected.reason === 'profile-unavailable', `Disabled binding must block ${action}`)
    }
    assert.deepEqual(routes, [catalogRoute, messageRoute])
    assert.deepEqual(disabled.profileBindings, {thought:fallback, suggester:fallback, promptEnhancer:profileId})
    const settings = settingsDialog(page)
    const service = feature => settings.locator('[data-prism-service-binding="' + feature + '"]')
    await settings.locator('[data-prism-tab="thought"]').click()
    await service('promptEnhancer').and(page.locator('[data-unavailable]')).waitFor({timeout:7000})
    assert.equal(await service('promptEnhancer').locator('bdi').innerText(),profileId)
    for(const feature of ['thought','suggester']) assert.equal(await service(feature).locator('bdi').innerText(),fallback)
    await settings.locator('[data-prism-tab="beta"]').click()
    const selectedSuggestion = settings.locator('[data-prism-suggester-profile]')
    await selectedSuggestion.waitFor({ timeout: 6000 })
    assert.equal(await selectedSuggestion.inputValue(), fallback)
    assert.equal(await selectedSuggestion.locator('option[value="' + profileId + '"]').count(), 0)
    await settings.locator('[data-prism-tab="workspace"]').click()
    const undone = await rpc('thought', 'save-config', { undoProfileToken: disabled.undoToken })
    assert.ok(undone.ok && undone.restored)
    assert.deepEqual(undone.profileBindings, {thought:profileId, suggester:profileId, promptEnhancer:profileId})
    const restored = await clickRpc('load', 'get-config')
    assert.deepEqual(restored.config, expected)
    assert.ok(restored.resolvedProfileId === profileId && restored.bindingStatus === 'ready')
    await field('profile-unavailable').waitFor({ state: 'detached' })
    assert.ok(await field('fetch').isEnabled() && await field('test').isEnabled())
    checks.push('Disabling the pinned profile blocks all three actions despite an active second account. Undo restores the original binding and controls.')

    const stale = await enhancer('enhance', { expectedRevision: loaded.revision, expectedBindingRevision: loaded.bindingRevision,
      prompt: 'Stale synthetic preview', profileId: '' })
    assert.ok(!stale.ok && stale.reason === 'settings-conflict')
    assert.deepEqual(routes, [catalogRoute, messageRoute])
    checks.push('An earlier preview cannot send a draft after a change to service or context settings.')

    const result = await enhancer('enhance', { prompt: 'Fix the synthetic bug in demo.ts with gsk_FixturePrompt1234', turns: [
      { role: 'user', text: 'Discarded oldest turn' }, { role: 'assistant', text: 'Discarded oldest response' },
      { role: 'user', text: 'Synthetic context gsk_FixtureContext1234' }, { role: 'assistant', text: 'First response' },
      { role: 'system', text: 'Ignored system turn' }, { role: 'user', text: 'Second turn' }, { role: 'assistant', text: 'Second response' },
    ] })
    assert.ok(result.ok && result.model === model && result.profileId === profileId && result.taskType === 'debug')
    assert.equal(messages[1].model, model)
    assert.equal(messages[1].temperature, 0.3)
    assert.match(messages[1].system, /Focus\(debug\)/)
    assert.deepEqual(messages[1].messages, [{ role: 'user', content:
      '<recent_context>\n[user]\nSynthetic context [REDACTED]\n\n[assistant]\nFirst response\n\n[user]\nSecond turn\n\n[assistant]\nSecond response\n</recent_context>\n\n'
      + '<raw_prompt>\nFix the synthetic bug in demo.ts with [REDACTED]\n</raw_prompt>' }])
    assert.doesNotMatch(JSON.stringify(messages[1]), /gsk_Fixture|Discarded oldest|Ignored system/)
    assert.match(result.enhanced, /demo\.ts.*\[REDACTED\]/)
    assert.doesNotMatch(JSON.stringify(result), /gsk_Fixture/)
    checks.push('Real enhancement sends only the two most recent synthetic exchanges, redacts the draft and context before transmission and redacts the provider reply.')

    const requestId = 'installed-enhancer-cancel'
    const pending = once(server, 'fixture-pending', { signal: AbortSignal.timeout(8000) })
    const operation = enhancer('enhance', { requestId, prompt: cancellationPrompt })
    await Promise.race([pending, operation.then(() => { throw new Error('Enhancement finished before cancellation') })])
    const disconnected = once(server, 'fixture-disconnected', { signal: AbortSignal.timeout(8000) })
    const [cancel, cancelled] = await Promise.all([enhancer('cancel', { requestId }), operation, disconnected])
    assert.ok(cancel.ok && cancel.cancelled && cancel.count === 1)
    assert.ok(!cancelled.ok && cancelled.cancelled && cancelled.reason === 'cancelled' && !cancelled.enhanced)
    assert.deepEqual(routes, [catalogRoute, messageRoute, messageRoute, messageRoute])
    checks.push('Cancelling a live request by ID disconnects the held provider response and returns no enhanced text. No session prompt was submitted.')
    await checkPeerSettings(expected)
    assert.deepEqual(await readFile(patch), beforeQueries)
    const snapshot = await enhancer('get-config')
    assert.equal(snapshot.enabled, true)
    const started = once(server, 'fixture-pending', { signal: AbortSignal.timeout(8000) })
    const stopped = once(server, 'fixture-disconnected', { signal: AbortSignal.timeout(12000) })
    const held = enhancer('enhance', { requestId: 'disable-inflight', prompt: cancellationPrompt })
    await started
    // The request belongs to this page's independent RPC, not the settings
    // component. Unmounting the editor alone cannot cancel the HTTP exchange.
    await setEnabled('off')
    const [retired] = await Promise.all([held, stopped])
    assert.ok(retired.cancelled && !retired.enhanced)
    assert.equal((await enhancer('get-config')).enabled, false)
    const attempts = routes.length
    for (const action of ['enhance', 'fetch-models', 'test-connection']) {
      const blocked = await enhancer(action, { enabled:true, prompt:'Synthetic disabled request' })
      assert.ok(!blocked.ok && blocked.reason === 'disabled')
    }
    assert.equal(routes.length, attempts)
    checks.push('The native off switch disconnects the independent in-flight request and blocks all provider actions even when the payload claims the feature is on.')
    await setEnabled('on')
    const reopened = await enhancer('get-config')
    assert.equal(reopened.enabled, true)
    assert.deepEqual(reopened.config, snapshot.config)
    assert.notEqual(reopened.bindingRevision, snapshot.bindingRevision)
    const previous = await enhancer('enhance', { prompt:'Stale preview', expectedBindingRevision:snapshot.bindingRevision })
    assert.ok(!previous.ok && previous.reason === 'settings-conflict')
    assert.equal(routes.length, attempts)
    const healthy = await enhancer('test-connection', { expectedProfilesRevision:reopened.profilesRevision })
    assert.ok(healthy.ok && healthy.reply === 'OK')
    assert.equal(routes.length, attempts + 1)
    checks.push('Re-enabling keeps the configuration, rejects a pre-disable preview and accepts a fresh diagnostic without restarting the plugin.')
    if (wasOff) await setEnabled('off')

    // The Host can fall back to machine translation on an AI error. During this
    // phase its proxy accepts only this fixture, never a remote destination.
    const { createConnection } = await import('node:net')
    const denied = []
    server.on('connect', (request, client, head) => {
      if (request.url !== '127.0.0.1:5192') {
        denied.push(request.url)
        client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        return
      }
      const local = createConnection({ host: '127.0.0.1', port: 5192 }, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) local.write(head)
        client.pipe(local).pipe(client)
      })
      client.on('error', () => client.destroy())
      local.on('error', () => local.destroy())
      client.on('close', () => local.destroy())
      local.on('close', () => client.destroy())
    })
    assert.ok(!thought.proxyUrl && thought.proxyMode === 'auto', 'Expected a fresh proxy configuration')
    const guarded = await rpc('thought', 'save-config', { proxyMode: 'custom', proxyUrl: origin })
    assert.ok(guarded.ok)
    try {
      assert.ok(guarded.proxyMode === 'custom' && new URL(guarded.proxyUrl).href === `${origin}/`)

      const start = routes.length
      const off = await rpc('thought', 'diagnose', { mode: 'off' })
      assert.ok(off.ok && off.machine.skipped && off.ai.skipped)
      assert.equal(routes.length, start)
      const onlyAI = await rpc('thought', 'diagnose', { mode:'ai', profileId })
      assert.ok(onlyAI.ok && onlyAI.machine.skipped && onlyAI.ai.ok && onlyAI.ai.status === 200)
      assert.deepEqual(routes.slice(start), [catalogRoute])
      checks.push('Off-mode diagnostics make no request; the AI diagnostic checks only the selected local catalog and skips machine translation.')
      const translate = (noCache = false) => rpc('thought', 'translate', { mode:'ai', targetLang:'zh-CN', profileId, noCache,
        text:'Synthetic text for the installed translation fixture.' })
      const first = await translate()
      assert.equal(first.engine, 'ai')
      const technical = messages.at(-1).system
      const cached = await translate()
      assert.ok(cached.cached && cached.translatedText === first.translatedText)
      const fresh = await translate(true)
      assert.equal(fresh.translatedText, '本地模拟译文 2')
      assert.equal((await translate()).translatedText, fresh.translatedText)
      assert.equal(routes.length, start + 3)
      checks.push('A warm installed translation is reused, explicit refresh obtains a new reply once, and the replacement becomes the next cache hit.')
      for (const stylePreset of ['concise', 'custom']) {
        const change = await rpc('thought', 'save-config', { stylePreset, customPrompt:'Fixture custom translation policy' })
        assert.ok(change.ok)
        assert.equal((await translate()).engine, 'ai')
        const system = messages.at(-1).system
        assert.notEqual(system, technical)
        if (stylePreset === 'concise') assert.match(system, /摘要|精炼|提炼/)
        else assert.match(system, /Fixture custom translation policy/)
      }
      assert.deepEqual(routes.slice(start), [catalogRoute, messageRoute, messageRoute, messageRoute, messageRoute])
      checks.push('The installed technical, concise and custom settings produce distinct system instructions at the local provider for identical source text.')

      const dialog = settingsDialog(page)
      const translationInput = dialog.locator('[data-prism-thought-translation-model]')
      const translationSave = dialog.locator('[data-prism-thought-translation-save]')
      const effective = dialog.locator('[data-prism-thought-translation-effective]')
      const thoughtResponse = (action, matches = () => true) => page.waitForResponse(response => {
        if (response.url() !== `${app.origin}/prism-api/thought/rpc` || response.request().method() !== 'POST') return false
        const body = response.request().postDataJSON()
        return body.action === action && matches(body.params)
      })
      const beforeTranslation = routes.length
      const [hydrated] = await Promise.all([
        thoughtResponse('get-config'), dialog.locator('[data-prism-tab="thought"]').click(),
      ])
      const baseline = await hydrated.json()
      assert.ok(baseline.ok && baseline.activeProfileId === profileId)
      assert.deepEqual(baseline.translationModels, {})
      const primary = baseline.profiles.find(profile => profile.id === profileId)
      assert.ok(primary?.enabled && primary.protocol === 'anthropic' && !primary.hasApiKey)
      assert.equal(new URL(primary.baseUrl).href, `${origin}/`)
      assert.equal(primary.model, 'fixture-default')
      await effective.filter({ hasText: primary.model }).waitFor()
      assert.equal(await translationInput.inputValue(), '')

      for (const translationModel of ['translation-only', '']) {
        const effectiveModel = translationModel || primary.model
        await translationInput.fill(translationModel)
        const [write] = await Promise.all([thoughtResponse('save-config'), translationSave.click()])
        assert.equal(write.status(), 200)
        const { expectedRevision, mutationId, ...patchFields } = write.request().postDataJSON().params
        assert.ok(expectedRevision && mutationId)
        assert.deepEqual(patchFields, { translationProfileId: profileId, translationModel })
        assert.equal((await write.json()).ok, true)
        await effective.filter({ hasText: effectiveModel }).waitFor()
        assert.equal(await translationInput.inputValue(), translationModel)
        assert.ok(await translationSave.isDisabled())

        const current = await rpc('thought', 'get-config')
        assert.ok(current.ok && current.activeProfileId === profileId)
        assert.deepEqual(current.translationModels, translationModel ? { [profileId]: translationModel } : {})
        assert.deepEqual(current.profiles, baseline.profiles)
        assert.deepEqual((await enhancer('get-config')).config, expected)
        assert.equal(routes.length, beforeTranslation + (translationModel ? 0 : 1))

        // Supply no model override. The Host must resolve the saved model for this local AI profile.
        const previousMessages = messages.length
        const translated = await translate(true)
        assert.ok(translated.ok && translated.engine === 'ai' && !translated.cached)
        assert.match(translated.translatedText, /^本地模拟译文 \d+$/)
        assert.equal(messages.length, previousMessages + 1)
        assert.equal(messages.at(-1).model, effectiveModel)
        assert.match(messages.at(-1).messages[0].content, /^<thought_source>\nSynthetic text for the installed translation fixture\./)
      }
      assert.deepEqual(routes.slice(beforeTranslation), [messageRoute, messageRoute])
      checks.push('The Thought UI saves only the translation model for the selected profile. Local AI uses translation-only, then fixture-default after clearing. Both endpoint profiles and the independent enhancer configuration stay unchanged.')

      const prompt = dialog.locator('textarea[data-prism-thought-prompt]')
      const promptSave = dialog.locator('[data-prism-thought-prompt-save]')
      const profileModel = dialog.getByPlaceholder('模型名称', { exact: true })
      const policy = 'Translate the synthetic sample.\n\n  Keep identifiers intact.\nPreserve line breaks.'
      const promptStart = routes.length
      assert.equal(baseline.stylePreset, 'custom')
      assert.equal(await prompt.inputValue(), baseline.customPrompt)
      assert.equal(await profileModel.inputValue(), primary.model)

      // Count all Thought writes, including any unintended second save triggered by Ctrl+S.
      const writes = []
      const recordWrite = request => {
        if (request.method() !== 'POST' || request.url() !== `${app.origin}/prism-api/thought/rpc`) return
        const body = request.postDataJSON()
        if (body.action === 'save-config') writes.push(request)
      }
      async function savePrompt(action, customPrompt) {
        const [response] = await Promise.all([thoughtResponse('save-config'), action()])
        assert.equal(response.status(), 200)
        const { expectedRevision, mutationId, ...fields } = response.request().postDataJSON().params
        assert.ok(expectedRevision && mutationId)
        assert.deepEqual(fields, { stylePreset: 'custom', customPrompt })
        assert.equal((await response.json()).ok, true)
        const confirmed = await rpc('thought', 'get-config')
        assert.ok(confirmed.ok && confirmed.stylePreset === 'custom')
        assert.equal(confirmed.customPrompt, customPrompt)
        assert.deepEqual(confirmed.profiles, baseline.profiles)
        assert.deepEqual(confirmed.translationModels, {})
      }
      page.on('request', recordWrite)
      const viewport = page.viewportSize()
      try {
        await profileModel.fill('unsaved-profile-model')
        await translationInput.fill('unsaved-translation-model')
        await prompt.fill(`  \n${policy}\n  `)
        assert.equal(writes.length, 0)
        await savePrompt(() => prompt.press('Control+s'), policy)
        assert.equal(await profileModel.inputValue(), 'unsaved-profile-model')
        assert.equal(await translationInput.inputValue(), 'unsaved-translation-model')
        assert.equal(routes.length, promptStart)
        const translation = await translate(true)
        assert.ok(translation.ok && translation.engine === 'ai' && !translation.cached)
        const sent = messages.at(-1)
        assert.equal(sent.model, primary.model)
        assert.ok(sent.system.includes(policy), 'The provider must receive the multiline policy with its blank line and indentation')
        assert.deepEqual(routes.slice(promptStart), [messageRoute])
        assert.equal(writes.length, 1)
        checks.push('Ctrl+S saves only the trimmed custom translation policy and keeps both model drafts unsaved. The loopback AI receives its internal newlines and indentation.')

        await page.reload({ waitUntil: 'domcontentloaded' })
        await workspace()
        const [reload] = await Promise.all([thoughtResponse('get-config'), dialog.locator('[data-prism-tab="thought"]').click()])
        const persisted = await reload.json()
        assert.ok(persisted.ok && persisted.stylePreset === 'custom' && persisted.customPrompt === policy)
        await page.waitForFunction(text => document.querySelector('textarea[data-prism-thought-prompt]')?.value === text, policy)
        assert.equal(await profileModel.inputValue(), primary.model)
        assert.equal(await translationInput.inputValue(), '')
        assert.equal(writes.length, 1)

        await page.setViewportSize({ width: 390, height: 844 })
        assert.equal(await prompt.inputValue(), policy)
        for (const control of [prompt, promptSave]) {
          await control.scrollIntoViewIfNeeded()
          const box = await control.boundingBox()
          assert.ok(box && box.width > 0 && box.height > 0 && box.x >= -1 && box.x + box.width <= 391,
            'The translation prompt and save button must fit the 390px viewport')
        }
        await prompt.fill(baseline.customPrompt)
        await savePrompt(() => promptSave.click(), baseline.customPrompt)
        assert.equal(writes.length, 2)
        assert.deepEqual(routes.slice(promptStart), [messageRoute])
        checks.push('Reload restores the multiline prompt and discards the unsaved model edits. At 390px the editor and save button fit, and the button restores the previous custom policy without a provider call.')
      } finally {
        page.off('request', recordWrite)
        await page.setViewportSize(viewport)
      }
      // Use the installed client for both windows; only the reasoning text and
      // the upstream provider are fixtures. No real session is created or sent.
      const setTranslation = async mode => {
        const option = dialog.locator(`[data-prism-thought-mode-opt="${mode}"]`)
        const [response] = await Promise.all([
          page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes('thoughtTranslate')),
          option.click(),
        ])
        assert.equal(response.status(), 200)
        await option.and(page.locator('[aria-pressed="true"]')).waitFor()
      }
      assert.equal(await dialog.locator('[data-prism-thought-mode-opt="off"]').getAttribute('aria-pressed'), 'true')
      await setTranslation('ai')
      const startDiagnostics = routes.length
      const diagnose = dialog.locator('[data-prism-thought-diagnose]')
      const results = dialog.locator('[data-prism-thought-diagnose-grid]')
      try {
        await page.setViewportSize({width:390, height:844})
        for (const [response, expected, text] of [
          ['listed', 'listed', '目录中有已保存的翻译模型'],
          ['default', 'unlisted', '目录未列出已保存的翻译模型'],
          ['empty', 'empty', '服务返回的模型目录为空'],
          ['denied', undefined, '请检查密钥和目录访问权限'],
        ]) {
          fixtureCatalog.response = response
          const [probe] = await Promise.all([thoughtResponse('diagnose'), diagnose.click()])
          const result = await probe.json()
          assert.equal(result.ai.catalog, expected)
          assert.equal(result.ai.status, response === 'denied' ? 403 : 200)
          assert.equal(result.machine.skipped, true)
          await results.filter({hasText:text}).waitFor({timeout:5000})
          const copy = await results.innerText()
          assert.ok(copy.includes('HTTP ' + result.ai.status))
          assert.doesNotMatch(copy, /private-fixture-body|gsk_Fixture|\bOK\b/)
          if (expected) assert.ok(copy.includes('发送测试'))
          assert.ok(await results.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth + 1))
        }
        assert.deepEqual(routes.slice(startDiagnostics), Array(4).fill(catalogRoute))
        checks.push('Four manual AI diagnostics on a 390px installed page distinguish listed, unlisted, empty and HTTP 403 catalogs. Only four local catalog reads occur; no model call or response body is shown.')
      } finally {
        fixtureCatalog.response = 'default'
        await page.setViewportSize(viewport)
      }
      const [reader] = await Promise.all([
        page.waitForEvent('popup'), page.evaluate(() => { window.open('about:blank', '_blank') }),
      ])
      const errors = []
      reader.on('pageerror', error => errors.push(error.message))
      await reader.route(/\/api\/session\/prompt\/?(?:\?.*)?$/, route => { errors.push('unexpected prompt'); return route.abort() })
      const source = 'Synthetic sample for cross-window cache invalidation.'
      const count = () => messages.filter(m => m.messages[0].content.includes(source)).length
      try {
        await reader.evaluate(() => { window.opener = null })
        await reader.goto(app.href, {waitUntil:'domcontentloaded'})
        await reader.locator('html[data-ag-prism-thought-view]').waitFor({state:'attached'})
        await reader.evaluate(text => {
          const block = document.createElement('section')
          block.id = 'cache-fixture'
          block.dataset.variant = 'think'
          block.dataset.state = 'ok'
          block.style.cssText = 'position:fixed;top:10px;left:10px;z-index:9999;width:370px'
          const content = document.createElement('div')
          content.dataset.reasoningContent = ''
          content.textContent = text
          block.append(content)
          document.body.append(block)
        },source)
        const selector = '#cache-fixture .ag-prism-thought-text'
        const overlay = reader.locator(selector)
        await overlay.filter({hasText:'本地模拟译文'}).waitFor({state:'attached'})
        const firstText = await overlay.textContent()
        const warm = await rpc('thought','get-config')
        assert.ok(warm.cacheSize > 0 && count() === 1)
        const [clear] = await Promise.all([thoughtResponse('clear-cache'),dialog.locator('[data-prism-thought-clear-cache]').click()])
        assert.equal((await clear.json()).ok, true)
        await reader.waitForFunction(({selector,firstText}) => {
          const current = document.querySelector(selector)?.textContent
          return current?.includes('本地模拟译文') && current !== firstText
        },{selector,firstText})
        assert.equal((await rpc('thought','get-config')).revision,warm.revision)
        assert.equal(count(),2)
        assert.deepEqual(errors,[])
        checks.push('Clearing the cache in the native settings refreshes a synthetic translated block on the second installed page exactly once without a settings revision change.')
      } finally {
        await reader.close()
        await setTranslation('off')
      }

      const selector = dialog.locator('[data-prism-thought-profile-select]')
      const fetchCatalog = dialog.locator('[data-prism-thought-fetch]')
      const filter = dialog.locator('[data-prism-thought-filter]')
      const picker = dialog.locator('[data-prism-thought-catalog]')
      const guard = dialog.locator('[data-prism-profile-guard]')
      const saveLeave = guard.locator('[data-prism-profile-save-leave]')
      const editorStart = routes.length
      const original = await rpc('thought', 'get-config')
      assert.ok(original.ok && original.activeProfileId === profileId)
      assert.deepEqual(original.profiles, baseline.profiles)
      const destination = original.profiles.find(item => item.id === fallback)
      assert.ok(destination?.enabled)
      const editedModel = 'fixture-edited-primary'
      const writeStart = writes.length
      page.on('request', recordWrite)
      fixtureCatalog.response = 'editor'
      try {
        await page.setViewportSize({ width: 390, height: 844 })
        assert.equal(await selector.inputValue(), profileId)
        const [fetched] = await Promise.all([thoughtResponse('fetch-models'), fetchCatalog.click()])
        assert.equal(fetched.request().postDataJSON().params.profileId, profileId)
        assert.equal((await fetched.json()).ok, true)
        await filter.waitFor()
        const options = () => picker.evaluate(el => Array.from(el.options, option => option.value).filter(Boolean).sort())
        const allModels = [primary.model, 'Vendor/Model-B'].sort()
        assert.deepEqual(await options(), allModels)
        for(const feature of ['thought','suggester','promptEnhancer']) {
          assert.equal(await service(feature).locator('bdi').innerText(),profileId)
          assert.equal(await service(feature).getAttribute('data-unavailable'),null)
          const box = await service(feature).boundingBox()
          assert.ok(box && box.x >= -1 && box.x+box.width <= 391)
        }
        checks.push('With a pinned enhancer, disabling its service shows unavailable while translation and suggestions move to the fallback. Undo restores all three service labels and they fit the 390px settings panel.')
        const rows = await dialog.locator('[data-prism-service-binding]').evaluateAll(items => items.map(item => {
          const box = item.getBoundingClientRect()
          return { left: box.left, top: box.top, bottom: box.bottom, fits: item.scrollWidth <= item.clientWidth + 1 }
        }))
        assert.equal(rows.length, 3)
        assert.ok(rows.every((row, i) => row.fits && row.left === rows[0].left && (!i || row.top >= rows[i - 1].bottom - 1)))
        await dialog.locator('[data-prism-profile-bindings]').screenshot({ path:join(process.env.PRISM_PROBE_OUTPUT, 'bindings-390.png'), animations:'disabled' })
        assert.equal(await picker.inputValue(), primary.model)
        for (const [query, matches] of [['  vEnDoR/  ', ['Vendor/Model-B']], ['missing-model', []], ['', allModels]]) {
          await filter.fill(query)
          assert.deepEqual(await options(), matches)
          assert.equal(await picker.isDisabled(), matches.length === 0)
          if (!matches.length) await dialog.getByText('没有匹配的模型', { exact: true }).waitFor()
          assert.equal(await picker.inputValue(), query ? '' : primary.model)
          assert.equal(await profileModel.inputValue(), primary.model)
          assert.equal(await dialog.locator('[data-prism-thought-unsaved]').count(), 0)
        }
        assert.equal((await rpc('thought', 'get-config')).revision, original.revision)
        assert.equal(writes.length, writeStart)
        assert.deepEqual(routes.slice(editorStart), [catalogRoute])
        checks.push('At 390px the installed service editor filters a single loopback catalog locally, ignores case and spaces, disables the empty picker and restores its selection without changing or saving the model.')

        await profileModel.fill(editedModel)
        await selector.selectOption(fallback)
        await guard.waitFor()
        assert.equal(await selector.inputValue(), profileId)
        assert.equal(await profileModel.inputValue(), editedModel)
        assert.equal(writes.length, writeStart)
        for (const control of [selector, filter, picker, guard, saveLeave]) {
          await control.scrollIntoViewIfNeeded()
          const box = await control.boundingBox()
          assert.ok(box && box.width > 0 && box.x >= -1 && box.x + box.width <= 391, 'Service controls must fit at 390px')
        }
        const [savedProfile, selectedProfile] = await Promise.all([
          thoughtResponse('save-config', params => params?.upsertProfile?.id === profileId),
          thoughtResponse('save-config', params => params?.activeProfileId === fallback),
          saveLeave.click(),
        ])
        const savedState = await savedProfile.json()
        assert.ok(savedState.ok && savedState.activeProfileId === profileId)
        assert.equal(savedState.profiles.find(item => item.id === profileId)?.model, editedModel)
        assert.equal(selectedProfile.request().postDataJSON().params.expectedRevision, savedState.revision)
        const selectedState = await selectedProfile.json()
        assert.ok(selectedState.ok && selectedState.activeProfileId === fallback)
        await guard.waitFor({ state: 'hidden' })
        assert.equal(await selector.inputValue(), fallback)
        await service('thought').locator('bdi').filter({ hasText:fallback }).waitFor({timeout:5000})
        assert.equal(await service('suggester').locator('bdi').innerText(),fallback)
        assert.equal(await service('promptEnhancer').locator('bdi').innerText(),profileId)
        assert.equal(await profileModel.inputValue(), destination.model)
        assert.equal(await filter.count(), 0)
        const confirmed = await rpc('thought', 'get-config')
        assert.ok(confirmed.ok && confirmed.activeProfileId === fallback)
        assert.deepEqual(confirmed.profiles, original.profiles.map(item => item.id === profileId ? { ...item, model: editedModel } : item))
        assert.equal(writes.length, writeStart + 2)
        checks.push('Save and leave commits the edited primary model before selecting the other service with the acknowledged revision. The target profile remains unchanged.')
      } finally {
        page.off('request', recordWrite)
        fixtureCatalog.response = 'default'
        await page.setViewportSize(viewport)
        // Upserting the original service also makes it active again, including after a partial switch.
        const current = await rpc('thought', 'get-config')
        if (current.activeProfileId !== profileId || current.profiles.find(item => item.id === profileId)?.model !== primary.model) {
          const resetProfile = await rpc('thought', 'save-config', { expectedRevision: current.revision,
            upsertProfile: { id: profileId, model: primary.model } })
          assert.ok(resetProfile.ok && resetProfile.activeProfileId === profileId)
          assert.deepEqual(resetProfile.profiles, original.profiles)
        }
      }
      // The cleanup RPC updates the Host. Reopen the editor to verify the persisted selection too.
      await dialog.locator('[data-prism-tab="workspace"]').click()
      await dialog.locator('[data-prism-tab="thought"]').click()
      await page.waitForFunction(id => document.querySelector('[data-prism-thought-profile-select]')?.value === id, profileId)
      assert.equal(await profileModel.inputValue(), primary.model)
      assert.deepEqual(routes.slice(editorStart), [catalogRoute])
      // Two real editors: a peer saves while the first window is deciding whether to leave.
      const [writer] = await Promise.all([
        page.waitForEvent('popup'), page.evaluate(() => { window.open('about:blank', '_blank') }),
      ])
      const peerErrors = []
      const peerModel = 'fixture-peer-won-first'
      const pendingModel = 'fixture-local-retry'
      try {
        writer.setDefaultTimeout(12000)
        writer.on('pageerror', error => peerErrors.push(error.message))
        await writer.route(/\/api\/session\/prompt\/?(?:\?.*)?$/, route => { peerErrors.push('unexpected prompt'); return route.abort() })
        await writer.evaluate(() => { window.opener = null })
        await writer.goto(app.href, { waitUntil: 'domcontentloaded' })
        await workspace(writer)
        const panel = settingsDialog(writer)
        await panel.locator('[data-prism-tab="thought"]').click()
        const otherModel = panel.getByPlaceholder('模型名称', { exact: true })
        await writer.waitForFunction(id => document.querySelector('[data-prism-thought-profile-select]')?.value === id, profileId)
        const base = await rpc('thought', 'get-config')
        assert.equal(await otherModel.inputValue(), primary.model)
        await profileModel.fill(pendingModel)
        await selector.selectOption(fallback)
        await guard.waitFor()
        await otherModel.fill(peerModel)
        const [peerSave, peerRead] = await Promise.all([
          writer.waitForResponse(r => r.url() === app.origin + '/prism-api/thought/rpc' && r.request().postDataJSON().action === 'save-config'),
          page.waitForResponse(async r => r.url() === app.origin + '/prism-api/thought/rpc' && r.request().postDataJSON().action === 'get-config'
            && (await r.json()).profiles?.some(p => p.id === profileId && p.model === peerModel), { timeout: 12000 }),
          otherModel.press('Control+s'),
        ])
        const peerState = await peerSave.json()
        assert.equal(peerState.ok, true)
        assert.notEqual(peerState.revision, base.revision)
        assert.equal((await peerRead.json()).revision, peerState.revision)
        assert.equal(await profileModel.inputValue(), pendingModel)
        const [stale] = await Promise.all([thoughtResponse('save-config'), saveLeave.click()])
        assert.equal(stale.request().postDataJSON().params.expectedRevision, base.revision)
        const conflict = await stale.json()
        assert.equal(conflict.code, 'settings-conflict')
        assert.equal(conflict.revision, peerState.revision)
        await dialog.getByText('其他窗口已修改设置。草稿已保留，请核对后再次保存。', {exact:true}).waitFor({timeout:6000})
        assert.equal(await selector.inputValue(), profileId)
        assert.equal(await profileModel.inputValue(), pendingModel)
        assert.equal((await rpc('thought', 'get-config')).revision, peerState.revision)
        const [retry, leave] = await Promise.all([
          thoughtResponse('save-config', params => params?.upsertProfile?.id === profileId),
          thoughtResponse('save-config', params => params?.activeProfileId === fallback),
          saveLeave.click(),
        ])
        assert.equal(retry.request().postDataJSON().params.expectedRevision, peerState.revision)
        const accepted = await retry.json()
        assert.ok(accepted.ok && accepted.profiles.some(item => item.id === profileId && item.model === pendingModel))
        assert.equal(leave.request().postDataJSON().params.expectedRevision, accepted.revision)
        assert.equal((await leave.json()).activeProfileId, fallback)
        await guard.waitFor({state:'hidden'})
        assert.equal(await selector.inputValue(), fallback)
        assert.equal(await profileModel.inputValue(), destination.model)
        assert.deepEqual(peerErrors, [])
        assert.deepEqual(routes.slice(editorStart), [catalogRoute])
        checks.push('Two installed service editors: Ctrl+S in the peer commits first. A stale Save and continue preserves the model draft and original selection. Explicit retry commits the reviewed draft before switching with the new revision.')
      } finally {
        await writer.close()
        const state = await rpc('thought', 'get-config')
        const restored = await rpc('thought', 'save-config', {expectedRevision:state.revision,upsertProfile:{id:profileId,model:primary.model}})
        assert.deepEqual(restored.profiles, original.profiles)
        assert.equal(restored.activeProfileId, profileId)
      }
      const beforeLifecycle = routes.length
      const shared = params => rpc('thought', 'save-config', params)
      const suggestSettings = params => rpc('suggester', 'save-config', params)
      const selected = await suggestSettings({ activeProfileId: profileId })
      assert.equal(selected.activeProfileId, profileId)
      const inactive = await shared({ disableProfileId: fallback })
      assert.ok(inactive.ok && inactive.activeProfileId === profileId && inactive.profileBindings.suggester === profileId)
      for (const patch of [{ activeProfileId: fallback }, { profileId: fallback, model }]) {
        const rejected = await suggestSettings({ expectedRevision: selected.revision, ...patch })
        assert.ok(!rejected.ok && rejected.reason === 'profile-unavailable')
      }
      assert.equal((await rpc('suggester', 'get-config')).revision, selected.revision)
      const reenabled = await shared({ enableProfileId: fallback })
      assert.deepEqual(reenabled.profileBindings, { thought: profileId, suggester: profileId, promptEnhancer: profileId })
      assert.equal(routes.length, beforeLifecycle)
      checks.push('A stale suggestion profile and model save both fail without changing the stored revision. Re-enabling the other account preserves all three current bindings and sends no request.')

      assert.equal((await shared({ disableProfileId: fallback })).ok, true)
      const last = await shared({ disableProfileId: profileId })
      assert.equal(last.profileBindings.suggester, '')
      assert.equal((await shared({ enableProfileId: fallback })).profileBindings.suggester, '')
      const noTarget = await suggestSettings({ enabled: true })
      assert.equal(noTarget.bindingStatus, 'PAUSED_NEEDS_PROFILE')
      for (const action of ['fetch-models', 'test-connection', 'suggest']) {
        const refused = await rpc('suggester', action, { turns: [{role:'user', text:'Unrouted synthetic context'}] })
        assert.ok(!refused.ok && refused.reason === 'profile-unavailable', action)
      }
      await dialog.locator('[data-prism-tab="beta"]').click()
      await selectedSuggestion.waitFor()
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-prism-suggester-profile]')
        return el?.value === '' && el.options.length === 2 && document.querySelector('[data-prism-suggester-fetch]')?.disabled
      })
      assert.ok(await dialog.locator('[data-prism-suggester-model]').isDisabled())
      assert.equal(routes.length, beforeLifecycle)
      const restoredService = await shared({ enableProfileId: profileId })
      assert.equal(restoredService.activeProfileId, fallback)
      assert.equal(restoredService.profileBindings.suggester, '')
      assert.equal((await suggestSettings({ activeProfileId: profileId })).bindingStatus, 'ready')
      assert.equal((await rpc('suggester','fetch-models')).ok, true)
      assert.deepEqual(routes.slice(beforeLifecycle), [catalogRoute])
      assert.equal((await shared({ activeProfileId: profileId })).ok, true)
      assert.equal((await suggestSettings({ activeProfileId: '', enabled: false })).ok, true)
      checks.push('Losing the last suggestion service leaves a blank selector with model actions disabled. Re-enabling accounts does not resume context, diagnostics or catalog traffic. Explicit selection restores only the selected local catalog.')
      assert.deepEqual(denied, [], 'Unexpected external translation attempt blocked by the loopback fixture')
    } finally {
      const reset = await rpc('thought', 'save-config', { proxyMode: thought.proxyMode, proxyUrl: '' })
      assert.ok(reset.ok && reset.proxyMode === thought.proxyMode && !reset.proxyUrl)
    }
  } finally {
    server.closeAllConnections()
    await new Promise(done => server.close(done))
  }
}
