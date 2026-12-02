/** Built native settings under lost acknowledgements, remounts and failed recovery reads. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import yaml from 'js-yaml'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFailed } from 'vitest'
import { startDshProcess, REPO_ROOT, type DshProcessHandle } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { compareOrRefreshGolden, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, readEnglishComposerPermission, saveFailureShot } from './support.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => { resolve = yes })
  return { promise, resolve }
}

describe('web e2e: Prism settings recovery', () => {
  let browser: Browser
  let browserContext: BrowserContext
  let host: DshProcessHandle
  let page: Page
  let release: ReturnType<typeof deferred<undefined>> | undefined
  let errors: string[]
  let trace: unknown[]
  let caseName: string
  let restartingHost: boolean
  const captures = join(REPO_ROOT, '.artifacts', 'prism-settings-recovery')
  const composer = () => page.locator('[data-composer-root] textarea')
  const draft = 'Resident draft through uncertain settings saves'
  const open = async (tab: 'appearance' | 'beta' | 'thought', target = page) => {
    await target.locator('[data-settings-trigger]').click()
    await target.locator('[data-settings-nav-item="prism"]').click()
    await target.locator(`[data-prism-tab="${tab}"]`).click()
  }
  const close = async () => {
    await page.keyboard.press('Escape')
    await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
    expect(await composer().inputValue()).toBe(draft)
  }
  const json = (name: string) => JSON.parse(readFileSync(join(host.dshHome, name), 'utf8')) as Record<string, unknown>
  const golden = async (name: string, value: unknown) => {
    const directory = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-settings-recovery')
    const mode = webSnapshotMode()
    if (mode === 'refresh') mkdirSync(directory, { recursive: true })
    await compareOrRefreshGolden(join(directory, `${name}.expected.json`), JSON.stringify(value, null, 2), mode)
  }

  beforeAll(async () => {
    mkdirSync(captures, { recursive: true })
    browser = await chromium.launch()
  })
  afterAll(async () => { await browser?.close() })
  beforeEach(async (context) => {
    caseName = context.task.name.includes('release channel') ? 'plugin-release'
      : context.task.name.includes('translation conflict') ? 'thought-conflict'
        : context.task.name.includes('Beta conflict') ? 'beta-conflict'
          : context.task.name.includes('Host restart') ? 'restart'
            : context.task.name.includes('peer-window') ? 'peer-window'
              : context.task.name.includes('two windows') ? 'windows'
                : context.task.name.includes('atomic') ? 'atomic' : context.task.name.includes('wallpaper') ? 'wallpaper' : 'suggester'
    trace = []
    errors = []
    restartingHost = false
    release = undefined
    host = await startDshProcess({
      useMock: true, useMockGtxProxy: false, themePreference: 'dark', chunkDelayMs: 0,
      uiPrismSeed: { enabled: true, hostLocalization: 'off', homeRipple: false, homeGlow: false },
    })
    browserContext = await browser.newContext({ viewport: { width: 1680, height: 900 }, locale: 'en-US' })
    page = await browserContext.newPage()
    page.on('response', (response) => {
      if (response.status() >= 400) trace.push({ httpFailure: { path: new URL(response.url()).pathname, status: response.status() } })
    })
    page.on('pageerror', (error) => { errors.push(error.message) })
    page.on('console', (message) => {
      const text = message.text()
      if (message.type() !== 'error' || text.includes('net::ERR_FAILED')) return
      // Terminating the old host can truncate its open development event stream.
      if (restartingHost && message.location().url === `${host.baseUrl}/plugins/events`
        && text === 'Failed to load resource: net::ERR_INCOMPLETE_CHUNKED_ENCODING') return
      errors.push(text)
    })
    onTestFailed(async () => { await saveFailureShot(page, `prism-settings-recovery-${caseName}-failure`) })
    await page.goto(host.baseUrl)
    await connectFreshWorkspace(page, host.workspaceCwd, 'recovery')
    await composer().fill(draft)
  })
  afterEach(async () => {
    release?.resolve(undefined)
    writeFileSync(join(captures, `${caseName}-wire.json`), JSON.stringify({ trace, errors, host: host?.getLogs() }, null, 2))
    await page?.close()
    await browserContext?.close()
    await host?.stop()
  })

  it('shows the Prism release channel in the native Plugins tabs', async () => {
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-settings-nav-item="plugins"]').click()
    const tab = page.getByRole('tab', { name: 'Obsidian Prism' })
    await tab.focus()
    await tab.press('Enter')
    const card = page.getByRole('tabpanel', { name: 'Obsidian Prism' }).getByRole('article')
    const link = card.getByRole('link', { name: 'Release notes' })
    await link.waitFor()
    const href = await link.getAttribute('href')
    const version = await card.locator('[data-prism-release]').innerText()
    const channel = await card.getByText('Preview', { exact: true }).innerText()
    expect(href).toBe('https://github.com/daniei-chen/dsh-obsidian-prism/releases')
    expect(version).toMatch(/^v\d+\.\d+\.\d+(?:-rc\.\d+)?$/)
    expect(await link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(await tab.getAttribute('aria-selected')).toBe('true')
    await page.screenshot({ path: join(captures, 'plugin-release-dark.png') })
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(async () => {
      const rect = await card.boundingBox()
      return rect !== null && rect.x >= 0 && rect.x + rect.width <= 391
    }).toBe(true)
    await page.screenshot({ path: join(captures, 'plugin-release-narrow.png') })
    const candidate = 'v0.0.1-rc.3'
    await page.route('**/prism-api/update/check', async (route) => {
      await route.fulfill({ json: { candidate: { version: candidate, downloadUrl: `${href}/download/${candidate}/test.zip` },
        pendingVersion: null, managed: true } })
    })
    const installRequests: string[] = []
    await page.route('**/prism-api/update/install', async (route) => {
      const body = route.request().postDataJSON() as { version: string }
      installRequests.push(body.version)
      await route.fulfill({ json: { version: body.version } })
    })
    await page.locator('[data-settings-nav-item="prism"]').click()
    const themeCard = page.locator('[data-prism-settings-section] [data-prism-plugin-card]')
    await themeCard.getByRole('button', { name: 'Check for updates' }).click()
    await themeCard.getByRole('status').filter({ hasText: candidate }).waitFor()
    expect(installRequests).toEqual([])
    await themeCard.getByRole('button', { name: 'Install update' }).click()
    await themeCard.getByRole('status').filter({ hasText: 'Restart the app' }).waitFor()
    expect(installRequests).toEqual([candidate])
    await close()
    expect(errors).toEqual([])
    await golden('plugin-release', { channel, href, nativeTab: 'Obsidian Prism', themeUpdate: installRequests, draftRetained: true })
  })

  it('recovers an atomic committed save without invalidation and preserves a queued edit across settings remount', async () => {
    await open('appearance')
    const lost = deferred<{ revision: number }>()
    release = deferred<undefined>()
    let blockReads = true
    let failedReads = 0
    let intercepted = false
    const mutations: Array<{ ops: unknown[]; expectedRevision?: number }> = []
    await page.route('**/api/settings.describe', async (route) => {
      if (!blockReads) { await route.continue(); return }
      failedReads++
      await route.abort('failed')
    })
    await page.route('**/api/settings.mutate', async (route) => {
      const request = route.request().postDataJSON() as {
        payload: { ns: string; ops: Array<{ path: string[]; value: unknown }>; expectedRevision?: number }
      }
      if (request.payload.ns !== 'ui-prism') { await route.continue(); return }
      mutations.push(request.payload)
      if (intercepted || !request.payload.ops.some(op => op.path[0] === 'accentTone' && op.value === 'iris')) {
        await route.continue()
        return
      }
      intercepted = true
      const response = await route.fetch()
      const body = await response.json() as { result: { ok: boolean; value: { revision: number } } }
      trace.push({ phase: 'committed-before-lost-ack', request: request.payload, result: body.result })
      lost.resolve(body.result.value)
      await release!.promise
      await route.abort('failed')
    })
    await page.locator('[data-prism-accent-opt="iris"]').click()
    const committed = await lost.promise
    await expect.poll(() => failedReads).toBeGreaterThan(0)
    await close()
    await open('appearance')
    await page.locator('[data-prism-palette-opt="warm"]').click()
    expect(mutations).toHaveLength(1)
    blockReads = false
    release.resolve(undefined)
    await expect.poll(() => mutations.length).toBe(2)
    await expect.poll(() => (yaml.load(readFileSync(join(host.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>)['ui-prism']?.palette).toBe('warm')
    expect(mutations[1]?.expectedRevision).toBe(committed.revision)
    expect(mutations[1]?.ops).toEqual([{ op: 'set', path: ['palette'], value: 'warm' }])
    await expect.poll(() => page.locator('[data-prism-accent-opt="iris"]').getAttribute('aria-pressed')).toBe('true')
    await expect.poll(() => page.locator('[data-prism-palette-opt="warm"]').getAttribute('aria-pressed')).toBe('true')
    expect(await page.locator('[role="alert"]').count()).toBe(0)
    await close()
    await page.reload()
    await expect.poll(() => composer().inputValue()).toBe(draft)
    await open('appearance')
    await expect.poll(() => page.locator('[data-prism-accent-opt="iris"]').getAttribute('aria-pressed')).toBe('true')
    await expect.poll(() => page.locator('[data-prism-palette-opt="warm"]').getAttribute('aria-pressed')).toBe('true')
    await page.screenshot({ path: join(captures, 'atomic-recovered.png') })
    await close()
    await golden('atomic', {
      accent: 'iris', palette: 'warm', writes: mutations.map(item => item.ops),
      draft: await composer().inputValue(), model: await page.getByTestId('model-selector-trigger').getAttribute('data-model-id'),
      effort: await page.getByTestId('model-selector-trigger').getAttribute('data-effort-id'),
      permission: await readEnglishComposerPermission(page), errors,
    })
    expect(errors).toEqual([])
  })

  it.each(['wallpaper', 'suggester'] as const)('reconciles a lost %s acknowledgement before reopened settings hydrate or write', async (area) => {
    await open('beta')
    const field = area === 'wallpaper' ? 'opacity' : 'ttlMinutes'
    const file = `ui-prism-${area}.json`
    const action = area === 'wallpaper' ? 'set-config' : 'save-config'
    const input = () => area === 'wallpaper'
      ? page.getByRole('slider', { name: /^Wallpaper Opacity/ })
      : page.getByRole('spinbutton', { name: 'Cache TTL (Minutes)' })
    // The native range rounds the persisted 0.28 default to its 0.05 step.
    await expect.poll(() => input().inputValue()).toBe(area === 'wallpaper' ? '0.3' : '15')
    const committed = deferred<undefined>()
    release = deferred<undefined>()
    let intercepted = false
    const writes: Record<string, unknown>[] = []
    await page.route(`**/prism-api/${area}/rpc`, async (route) => {
      const request = route.request().postDataJSON() as { action: string; params?: Record<string, unknown> }
      trace.push(request)
      if (request.action !== action) { await route.continue(); return }
      writes.push(request.params ?? {})
      if (intercepted) { await route.continue(); return }
      intercepted = true
      const response = await route.fetch()
      const result: unknown = await response.json()
      trace.push({ committed: result })
      committed.resolve(undefined)
      await release!.promise
      await route.abort('failed')
    })
    if (area === 'wallpaper') { await input().focus(); await input().press('End') }
    else await input().fill('30')
    await committed.promise
    expect(json(file)[field]).toBe(area === 'wallpaper' ? 0.85 : 30)
    await close()
    await open('beta')
    if (area === 'wallpaper') { await input().focus(); await input().press('End'); await input().press('ArrowLeft') }
    else await input().fill('45')
    const expected = area === 'wallpaper' ? 0.8 : 45
    release.resolve(undefined)
    await expect.poll(() => json(file)[field]).toBe(expected)
    await expect.poll(() => input().inputValue()).toBe(String(expected))
    expect(writes.every(patch => Object.keys(patch).length === 3 && field in patch
      && typeof patch.expectedRevision === 'string' && typeof patch.mutationId === 'string')).toBe(true)
    expect(writes[0]?.[field]).toBe(area === 'wallpaper' ? 0.85 : 30)
    expect(writes.at(-1)?.[field]).toBe(expected)
    await close()
    await page.reload()
    await expect.poll(() => composer().inputValue()).toBe(draft)
    await open('beta')
    await expect.poll(() => input().inputValue()).toBe(String(expected))
    if (area === 'wallpaper') {
      const apply = page.locator('[data-prism-wallpaper-apply]')
      for (const viewport of [{ width: 1680, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
        await page.setViewportSize(viewport)
        await apply.scrollIntoViewIfNeeded()
        const layout = await apply.evaluate((button) => {
          const row = button.parentElement!
          const panel = button.closest('[data-settings-panel]')!
          const box = panel.getBoundingClientRect()
          const ancestors = []
          for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
            const style = getComputedStyle(parent)
            if (style.transform !== 'none' || style.filter !== 'none' || style.backdropFilter !== 'none') {
              ancestors.push({ tag: parent.tagName, className: parent.className,
                transform: style.transform, filter: style.filter, backdropFilter: style.backdropFilter })
            }
          }
          const hits = [...row.querySelectorAll('button')].map((element) => {
            const rect = element.getBoundingClientRect()
            return { text: element.textContent, x: rect.x, y: rect.y, width: rect.width, height: rect.height,
              hit: element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) }
          })
          const words = [...row.querySelectorAll('button')].flatMap((element) => {
            const node = element.firstChild!
            return [...(node.textContent ?? '').matchAll(/\S+/g)].map((match) => {
              const range = document.createRange()
              range.setStart(node, match.index)
              range.setEnd(node, match.index + match[0].length)
              return { word: match[0], lines: range.getClientRects().length }
            })
          })
          return { width: row.clientWidth, scrollWidth: row.scrollWidth, words, hits, ancestors,
            panel: { x: box.x, y: box.y, width: box.width, height: box.height } }
        })
        trace.push({ viewport, layout })
        expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width)
        expect(layout.words.filter(word => word.lines !== 1)).toEqual([])
        expect(layout.hits.filter(button => !button.hit)).toEqual([])
        await page.screenshot({ path: join(captures, `wallpaper-controls-${viewport.width}.png`) })
      }
      await page.setViewportSize({ width: 1680, height: 900 })
      await apply.scrollIntoViewIfNeeded()
    }
    await page.screenshot({ path: join(captures, `${area}-recovered.png`) })
    await close()
    await golden(area, {
      field, value: json(file)[field], writes: writes.map(patch => ({ [field]: patch[field] })),
      draft: await composer().inputValue(), errors,
    })
    expect(errors).toEqual([])
  })

  it('recovers native and Beta saves after a real Host restart while preserving the open page and draft', async () => {
    await open('appearance')
    await page.locator('[data-prism-accent-opt="iris"]').click()
    await expect.poll(() => (yaml.load(readFileSync(join(host.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>)['ui-prism']?.accentTone).toBe('iris')
    await page.locator('[data-prism-tab="beta"]').click()
    const ttl = page.getByRole('spinbutton', { name: 'Cache TTL (Minutes)' })
    await expect.poll(() => ttl.inputValue()).toBe('15')
    await ttl.fill('30')
    await expect.poll(() => json('ui-prism-suggester.json').ttlMinutes).toBe(30)
    await close()
    const beforeToken = await page.locator('meta[name="dsh-prism-api-token"]').getAttribute('content')
    const reconnected = page.waitForResponse(response => response.url().endsWith('/api/settings.describe') && response.ok())
    const streamReady = page.waitForResponse(response => response.url() === `${host.baseUrl}/plugins/events` && response.ok())
    restartingHost = true
    try {
      await Promise.all([host.restart(), reconnected, streamReady])
    } finally {
      restartingHost = false
    }
    expect(await composer().inputValue()).toBe(draft)
    await open('beta')
    await expect.poll(() => ttl.inputValue()).toBe('30')
    await ttl.fill('45')
    await expect.poll(() => json('ui-prism-suggester.json').ttlMinutes).toBe(45)
    expect((await page.locator('meta[name="dsh-prism-api-token"]').getAttribute('content')) !== beforeToken).toBe(true)
    await page.locator('[data-prism-tab="appearance"]').click()
    await page.locator('[data-prism-palette-opt="warm"]').click()
    await expect.poll(() => (yaml.load(readFileSync(join(host.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>)['ui-prism']?.palette).toBe('warm')
    await page.screenshot({ path: join(captures, 'restart-recovered.png') })
    await close()
    const muxFailure = /^WebSocket connection to 'ws:\/\/127\.0\.0\.1:\d+\/api\/events\.mux' failed:/
    const interruptedHandshake = (message: string) => muxFailure.test(message)
      && message.endsWith('Connection closed before receiving a handshake response')
    const unexpected = errors.filter(message => !message.includes('status of 401')
      && !/net::ERR_CONNECTION_(?:RESET|REFUSED|CLOSED)/.test(message) && !interruptedHandshake(message))
    expect(unexpected).toEqual([])
    await golden('restart', {
      ttlMinutes: json('ui-prism-suggester.json').ttlMinutes,
      draft: await composer().inputValue(), tokenRenewed: true, errors: unexpected,
    })
  })

  it('rejects a stale peer-window native save and retains the other window change before explicit retry', async () => {
    const peer = await newEnglishPage(browser, 900)
    try {
      await peer.goto(host.baseUrl)
      await open('appearance')
      await open('appearance', peer)
      const waiting = deferred<undefined>()
      release = deferred<undefined>()
      let writes = 0
      await page.route('**/api/settings.mutate', async (route) => {
        writes++
        if (writes === 1) { waiting.resolve(undefined); await release!.promise }
        await route.continue()
      })
      await page.locator('[data-prism-palette-opt="warm"]').click()
      await waiting.promise
      await peer.locator('[data-prism-accent-opt="iris"]').click()
      await expect.poll(() => peer.locator('[data-prism-accent-opt="iris"]').getAttribute('aria-pressed')).toBe('true')
      await expect.poll(() => (yaml.load(readFileSync(join(host.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>)['ui-prism']?.accentTone).toBe('iris')
      release.resolve(undefined)
      await page.getByRole('alert').waitFor()
      await expect.poll(() => page.locator('[data-prism-accent-opt="iris"]').getAttribute('aria-pressed')).toBe('true')
      await expect.poll(() => page.locator('[data-prism-palette-opt="obsidian"]').getAttribute('aria-pressed')).toBe('true')
      expect(writes).toBe(1)
      await page.locator('[data-prism-palette-opt="warm"]').click()
      await expect.poll(() => peer.locator('[data-prism-palette-opt="warm"]').getAttribute('aria-pressed')).toBe('true')
      expect(writes).toBe(2)
      await page.screenshot({ path: join(captures, 'peer-window-recovered.png') })
      await close()
      await golden('peer-window', { writes, draft: await composer().inputValue(), errors })
      expect(errors).toEqual([])
    } finally { release?.resolve(undefined); await peer.close() }
  })

  it('rejects a delayed Beta conflict without replaying it and permits a fresh explicit edit', async () => {
    const peer = await page.context().newPage()
    try {
      await peer.goto(host.baseUrl)
      await open('beta')
      await open('beta', peer)
      const ttl = page.getByRole('spinbutton', { name: 'Cache TTL (Minutes)' })
      const peerTtl = peer.getByRole('spinbutton', { name: 'Cache TTL (Minutes)' })
      await expect.poll(() => ttl.inputValue()).toBe('15')
      await expect.poll(() => peerTtl.inputValue()).toBe('15')
      const waiting = deferred<undefined>()
      release = deferred<undefined>()
      let writes = 0
      await page.route('**/prism-api/suggester/rpc', async (route) => {
        const body = route.request().postDataJSON() as { action: string }
        if (body.action === 'save-config') {
          writes++
          if (writes === 1) { waiting.resolve(undefined); await release!.promise }
        }
        await route.continue()
      })
      const response = page.waitForResponse(incoming => incoming.url().endsWith('/prism-api/suggester/rpc')
        && (incoming.request().postDataJSON() as { action: string }).action === 'save-config')
      await ttl.fill('20')
      await waiting.promise
      const peerResponse = peer.waitForResponse(incoming => incoming.url().endsWith('/prism-api/suggester/rpc')
        && (incoming.request().postDataJSON() as { action: string }).action === 'save-config')
      await peerTtl.fill('40')
      expect(await (await peerResponse).json()).toMatchObject({ ok: true, ttlMinutes: 40 })
      expect(json('ui-prism-suggester.json').ttlMinutes).toBe(40)
      release.resolve(undefined)
      expect(await (await response).json()).toMatchObject({ ok: false, code: 'settings-conflict', ttlMinutes: 40 })
      const conflict = page.getByRole('alert')
      await conflict.waitFor()
      expect(await conflict.textContent()).toBe('Settings changed in another window. Review your draft and save again.')
      const bounds = await conflict.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.y).toBeGreaterThanOrEqual(0)
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(900)
      expect(await ttl.inputValue()).toBe('20')
      expect(json('ui-prism-suggester.json').ttlMinutes).toBe(40)
      expect(writes).toBe(1)
      await page.screenshot({ path: join(captures, 'beta-conflict-retained.png') })
      const retry = page.waitForResponse(incoming => incoming.url().endsWith('/prism-api/suggester/rpc')
        && (incoming.request().postDataJSON() as { action: string }).action === 'save-config')
      await ttl.fill('25')
      expect(await (await retry).json()).toMatchObject({ ok: true, ttlMinutes: 25 })
      await expect.poll(() => peerTtl.inputValue()).toBe('25')
      expect(json('ui-prism-suggester.json').ttlMinutes).toBe(25)
      await close()
      await golden('beta-conflict', { rejected: true, retainedDraft: 20, peerCommitted: 40, retried: 25, writes, draft: await composer().inputValue(), errors })
      expect(errors).toEqual([])
    } finally { release?.resolve(undefined); await peer.close() }
  })

  it('preserves a translation conflict draft after a peer save and commits only an explicit retry', async () => {
    await open('thought')
    await page.getByRole('button', { name: '+ New', exact: true }).click()
    await page.getByPlaceholder('Profile Name', { exact: true }).fill('Initial profile')
    await page.getByPlaceholder('API Base URL', { exact: true }).fill('http://localhost:11434/v1')
    await page.getByPlaceholder('Model Name', { exact: true }).fill('local-model')
    const seedResponse = page.waitForResponse(incoming => incoming.url().endsWith('/prism-api/thought/rpc')
      && (incoming.request().postDataJSON() as { action: string }).action === 'save-config')
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click()
    expect(await (await seedResponse).json()).toMatchObject({ ok: true })
    const peer = await page.context().newPage()
    try {
      await peer.goto(host.baseUrl)
      await open('thought', peer)
      const name = page.getByPlaceholder('Profile Name', { exact: true })
      const peerName = peer.getByPlaceholder('Profile Name', { exact: true })
      await expect.poll(() => peerName.inputValue()).toBe('Initial profile')
      await name.fill('My retained draft')
      const peerResponse = peer.waitForResponse(incoming => incoming.url().endsWith('/prism-api/thought/rpc')
        && (incoming.request().postDataJSON() as { action: string }).action === 'save-config')
      await peerName.fill('Peer saved profile')
      await peer.getByRole('button', { name: 'Save Profile', exact: true }).click()
      expect(await (await peerResponse).json()).toMatchObject({ ok: true })
      const response = page.waitForResponse(incoming => incoming.url().endsWith('/prism-api/thought/rpc')
        && (incoming.request().postDataJSON() as { action: string }).action === 'save-config')
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click()
      expect(await (await response).json()).toMatchObject({ ok: false, code: 'settings-conflict' })
      await page.getByRole('alert', { name: '' }).waitFor()
      expect(await page.getByRole('alert').textContent()).toBe('Settings changed in another window. Review your draft and save again.')
      expect(await name.inputValue()).toBe('My retained draft')
      const profiles = () => json('ui-prism-thought.json').profiles as Array<{ name: string }>
      expect(profiles().map(profile => profile.name)).toEqual(['Peer saved profile'])
      await page.screenshot({ path: join(captures, 'thought-conflict-retained.png') })
      const retry = page.waitForResponse(incoming => incoming.url().endsWith('/prism-api/thought/rpc')
        && (incoming.request().postDataJSON() as { action: string }).action === 'save-config')
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click()
      expect(await (await retry).json()).toMatchObject({ ok: true })
      await expect.poll(() => peerName.inputValue()).toBe('My retained draft')
      expect(profiles().map(profile => profile.name)).toEqual(['My retained draft'])
      await close()
      await golden('thought-conflict', { rejected: true, retainedDraft: 'My retained draft', peerCommitted: 'Peer saved profile', final: profiles().map(profile => profile.name), draft: await composer().inputValue(), errors })
      expect(errors).toEqual([])
    } finally { await peer.close() }
  })

  it('keeps Beta controls current in two windows without discarding unsaved input', async () => {
    const peer = await page.context().newPage()
    try {
      await peer.goto(host.baseUrl)
      await open('beta')
      await open('beta', peer)
      const ttl = page.getByRole('spinbutton', { name: 'Cache TTL (Minutes)' })
      const peerTtl = peer.getByRole('spinbutton', { name: 'Cache TTL (Minutes)' })
      await expect.poll(() => ttl.inputValue()).toBe('15')
      await expect.poll(() => peerTtl.inputValue()).toBe('15')
      const path = page.getByPlaceholder('Local Image or Video Path')
      await path.fill('Unsaved local media draft')
      await peerTtl.fill('30')
      await expect.poll(() => json('ui-prism-suggester.json').ttlMinutes).toBe(30)
      await expect.poll(() => ttl.inputValue()).toBe('30')
      expect(await path.inputValue()).toBe('Unsaved local media draft')
      await ttl.fill('45')
      await expect.poll(() => peerTtl.inputValue()).toBe('45')
      await page.screenshot({ path: join(captures, 'windows-synchronized.png') })
      await close()
      await golden('windows', { ttlMinutes: json('ui-prism-suggester.json').ttlMinutes, draft: await composer().inputValue(), errors })
      expect(errors).toEqual([])
    } finally { await peer.close() }
  })
})
