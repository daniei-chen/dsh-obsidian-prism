/** Installed checks on the isolated Chinese Harness fixture; restore the original channel. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { clickNativePrismSettings, waitForNativeSettingsBoot } from './fixtures/native-settings-click.mjs'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const output = process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-update-check'
await mkdir(output, { recursive: true })
const { name, version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const catalogUrl = 'https://api.github.com/repos/daniei-chen/dsh-obsidian-prism/releases?per_page=30'
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })
const dialog = page.getByRole('dialog', { name: '设置', exact: true })
const section = dialog.locator('[data-prism-settings-section]')
const card = section.locator('[data-prism-plugin-card]')
const button = card.getByRole('button', { name: '检查更新', exact: true })
const checks = [], errors = []
const evidence = { browser: browser.version(), catalogs: [], blockedPrompts: 0, writes: [] }
const clean = message => String(message).replace(/([?&]token=)[^&\s"'<>]+/gi, '$1[redacted]')
let manual = false, manualCatalog

// Derive the expected UI from the actual public assets, including preview channel ordering.
function latestCandidate(releases, channel) {
  const rank = tag => {
    const match = /^v(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-(beta|rc)\.(\d{1,6}))?$/.exec(tag)
    if (!match) return null
    return [...match.slice(1, 4), { beta: 0, rc: 1 }[match[4]] ?? 2, match[5] ?? 0]
      .map(part => String(Number(part)).padStart(6, '0')).join('')
  }
  let highest = rank(`v${version}`), candidate = null
  assert.ok(highest)
  for (const release of releases) {
    const tag = release?.tag_name, key = rank(tag)
    if (!key || key <= highest || release.draft !== false || !Array.isArray(release.assets)) continue
    if (channel === 'stable' && (release.prerelease || tag.includes('-'))) continue
    const file = `dsh-obsidian-prism-${tag.slice(1)}.tgz`
    const asset = release.assets.find(item => item?.name === file)
    if (asset?.state !== 'uploaded' || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)
      || asset.browser_download_url !== `https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/${tag}/${file}`
      || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 48 * 1024 * 1024) continue
    highest = key
    candidate = tag
  }
  return candidate
}

async function catalog(route) {
  const record = { phase: manual ? 'manual' : 'entry', source: 'github' }
  evidence.catalogs.push(record)
  if (route.request().method() !== 'GET') return route.abort()
  let response
  try {
    response = await route.fetch({ timeout: 7500, maxRedirects: 0 })
    record.httpStatus = response.status()
  } catch (error) {
    record.unavailable = clean(error.message).split('\n')[0]
  }
  // Only a failed public read or service/rate-limit outage permits controlled input.
  // Preserve malformed successful replies and other HTTP errors as test failures.
  if (!response || [403, 408, 429].includes(record.httpStatus) || record.httpStatus >= 500) {
    record.source = 'controlled-empty-catalog'
    record.unavailable ??= `GitHub HTTP ${record.httpStatus}`
    if (record.phase === 'manual') manualCatalog = []
    return route.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } })
  }
  const bytes = await response.body()
  record.sha256 = createHash('sha256').update(bytes).digest('hex')
  if (record.phase === 'manual' && response.ok()) {
    try { manualCatalog = JSON.parse(bytes.toString('utf8')) } catch { /* The card must reject malformed JSON. */ }
  }
  await route.fulfill({ response })
}

async function settled() {
  await card.locator('[role="status"], [role="alert"]').first().waitFor()
  await button.waitFor()
  assert.ok(await button.isEnabled())
  const alert = card.getByRole('alert')
  if (await alert.count()) throw new Error(`Update check failed: ${clean(await alert.innerText())}`)
  return card.getByRole('status').innerText()
}

try {
  page.on('pageerror', error => errors.push(clean(error.message)))
  await page.route(u => u.origin === url.origin && u.pathname === '/api/session/prompt', route => {
    evidence.blockedPrompts++
    return route.abort()
  })
  await page.route(u => u.href === catalogUrl, catalog)
  page.on('request', request => {
    const target = new URL(request.url())
    if (target.origin !== url.origin) return
    if (/^\/api\/pluginManager\/(installBundle|updateBundle|removeBundle)$|^\/prism-api\/update\/install$/.test(target.pathname)) {
      evidence.writes.push(target.pathname)
    }
  })
  await page.route(u => u.origin === url.origin && /^\/api\/pluginManager\/(installBundle|updateBundle|removeBundle)$|^\/prism-api\/update\/install$/.test(u.pathname), route => route.abort())
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await waitForNativeSettingsBoot(page)
  evidence.hostVersion = await page.evaluate(() => window.__DSH_BOOT__?.release?.version)
  assert.ok(['0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4'].includes(evidence.hostVersion), `Unexpected Harness version: ${evidence.hostVersion}`)
  await page.locator('html[data-ag-prism-native]').waitFor({ state: 'attached' })
  // An isolated profile need not enable the experimental CPU inspector. Use
  // the shared launcher markup as a controlled CSS probe in that case.
  evidence.inspector = await page.evaluate(() => {
    const selector = 'button[class*="launcher"][aria-haspopup="menu"][aria-label*="NodeJS"][aria-label*="CPU"]'
    const native = document.querySelector(selector)
    const probe = document.createElement('button')
    // Match the class emitted by the installed rc.3 Inspector launcher module.
    probe.type = 'button'; probe.className = 'HYtwua_launcher'
    probe.setAttribute('aria-haspopup', 'menu')
    probe.setAttribute('aria-label', 'NodeJS 诊断与 Host CPU 采样，2 条未查看')
    const other = probe.cloneNode()
    other.setAttribute('aria-label', '选择模型')
    document.body.append(probe, other)
    const hadNativeMarker = document.documentElement.hasAttribute('data-ag-prism-native')
    document.documentElement.removeAttribute('data-ag-prism-native')
    try {
      const hidden = el => getComputedStyle(el).display === 'none'
      const disabledChinese = hidden(probe)
      probe.setAttribute('aria-label', 'NodeJS inspector and Host CPU captures')
      const disabledEnglish = hidden(probe)
      document.documentElement.setAttribute('data-ag-prism-native', '1')
      probe.setAttribute('aria-label', 'NodeJS 诊断与 Host CPU 采样')
      const enabledChinese = hidden(probe)
      probe.setAttribute('aria-label', 'NodeJS inspector and Host CPU captures')
      const enabledEnglish = hidden(probe)
      return { nativePresent: !!native, nativeHidden: native ? hidden(native) : null,
        disabledChinese, disabledEnglish, enabledChinese, enabledEnglish, otherVisible: !hidden(other) }
    } finally {
      if (hadNativeMarker) document.documentElement.setAttribute('data-ag-prism-native', '1')
      else document.documentElement.removeAttribute('data-ag-prism-native')
      probe.remove(); other.remove()
    }
  })
  const probe = evidence.inspector
  assert.ok(probe.disabledChinese && probe.disabledEnglish && probe.enabledChinese && probe.enabledEnglish
    && probe.otherVisible && (!probe.nativePresent || probe.nativeHidden))
  checks.push(`${evidence.hostVersion} Inspector launcher markup is hidden with and without unread count; unrelated menu launcher stays visible`)
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  evidence.settingsClick = await clickNativePrismSettings(page, dialog)
  await card.waitFor()
  assert.equal(await card.locator('[data-prism-release]').innerText(), `v${version}`)
  evidence.entryStatus = await settled()
  evidence.channel = await section.locator('[data-prism-setting="updateChannel"][aria-pressed="true"]').getAttribute('data-prism-setting-value')
  assert.ok(['stable', 'beta'].includes(evidence.channel))
  checks.push('Opened the installed Prism settings card through the native account menu and waited for its entry check')

  // The entry check can leave a visible status and a warm 60-second cache.
  // Observe a fresh request and reply after the trusted manual click before reading it again.
  const click = await button.evaluateHandle(node => {
    const observation = { trusted: false }
    node.addEventListener('click', event => { observation.trusted = event.isTrusted }, { once: true, capture: true })
    return observation
  })
  manual = true
  const [response] = await Promise.all([
    page.waitForResponse(reply => {
      const target = new URL(reply.url())
      return target.origin === url.origin && target.pathname === '/api/pluginManager/listBundles'
        && reply.request().method() === 'POST' && reply.request().postDataJSON()?.payload?.args?.options?.names?.includes(name)
    }, { timeout: 15000 }),
    button.click(),
  ])
  evidence.trustedClick = (await click.jsonValue()).trusted
  await click.dispose()
  assert.equal(evidence.trustedClick, true)
  const request = response.request()
  const args = request.postDataJSON().payload.args
  assert.deepEqual(args, { options: { names: [name] } })
  assert.equal(response.status(), 200)
  const { result } = await response.json()
  assert.equal(result?.ok, true, `listBundles failed: ${result?.error?.code}`)
  const bundle = result.value.find(row => row.name === name)
  assert.ok(bundle?.installed && !bundle.error, 'Expected a healthy installed Prism bundle')
  assert.equal(bundle.version, version)
  evidence.listBundles = { args, httpStatus: response.status(), name: bundle.name, installed: bundle.installed, version: bundle.version }
  checks.push(`Trusted manual check issued the scoped ${evidence.hostVersion} listBundles read and matched the installed package version`)

  evidence.status = await settled()
  assert.ok(Array.isArray(manualCatalog), 'Manual check must read a fresh release catalog')
  evidence.candidate = latestCandidate(manualCatalog, evidence.channel)
  assert.equal(evidence.status, evidence.candidate ? `可更新至 ${evidence.candidate}` : '已是当前渠道的最新版。')
  assert.equal(await card.getByRole('button', { name: '安装更新', exact: true }).count(), evidence.candidate ? 1 : 0)
  assert.equal(await card.locator('[data-prism-release]').innerText(), `v${version}`)
  assert.deepEqual(evidence.writes, [])
  assert.equal(evidence.blockedPrompts, 0)
  assert.deepEqual(errors, [])
  checks.push('Manual status and install affordance match the channel catalog without installing or submitting prompts')
  await card.screenshot({ path: join(output, 'update-check.png'), animations: 'disabled' })
  // Keep the old HTTP response open while switching the actual preference.
  // The second read must finish before the old one gets any response.
  page.setDefaultTimeout(6000)
  const original = evidence.channel
  const other = original === 'stable' ? 'beta' : 'stable'
  const choose = async channel => {
    const control = section.locator('[data-prism-setting="updateChannel"][data-prism-setting-value="' + channel + '"]')
    const [mutation] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/settings/mutate') && r.request().postData()?.includes('updateChannel')),
      control.click(),
    ])
    assert.equal(mutation.status(), 200)
    await control.and(page.locator('[aria-pressed="true"]')).waitFor()
  }
  const held = Promise.withResolvers(), release = Promise.withResolvers()
  let controlledReads = 0
  await page.route(u => u.href === catalogUrl, async route => {
    const first = ++controlledReads === 1
    if (first) { held.resolve(); await release.promise }
    await route.fulfill({ status: first ? 503 : 200, json: [], headers: { 'access-control-allow-origin': '*' } })
  })
  assert.equal(await section.locator('[data-prism-setting="autoUpdate"][aria-pressed="true"]').getAttribute('data-prism-setting-value'), 'off')
  try {
    await button.click()
    await Promise.race([held.promise, new Promise((_,reject) => {
      const timer = setTimeout(() => reject(new Error('The manual check did not reach the controlled catalog')), 4500)
      timer.unref()
      void held.promise.then(() => clearTimeout(timer))
    })])
    evidence.phase = 'switch'
    await choose(other)
    evidence.phase = 'new-channel'
    await card.getByText(other === 'beta' ? '预览版' : '正式版', { exact: true }).waitFor({ timeout: 4000 })
    await button.waitFor({ timeout: 4500 })
    assert.equal(await settled(), '已是当前渠道的最新版。')
    assert.equal(controlledReads, 2)
    evidence.phase = 'delayed-response'
    const delayed = page.waitForResponse(r => r.url() === catalogUrl && r.status() === 503, { timeout: 4500 })
    release.resolve()
    // The release reader cancels non-success bodies, so a download-finished
    // event is not required. Wait for the actual status and two render cycles.
    await delayed
    evidence.phase = 'render-after-error'
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal(await settled(), '已是当前渠道的最新版。')
    assert.equal(await card.getByRole('alert').count(), 0)
  } finally {
    release.resolve()
    if (await section.locator('[data-prism-setting="updateChannel"][aria-pressed="true"]').getAttribute('data-prism-setting-value') !== original) await choose(original)
  }
  await button.waitFor()
  assert.equal(await settled(), '已是当前渠道的最新版。')
  assert.equal(controlledReads, 3)
  assert.deepEqual(evidence.writes, [])
  assert.deepEqual(errors, [])
  delete evidence.phase
  evidence.switchRace = { original, other, controlledReads, lateHttpStatus: 503, restored: true }
  checks.push('An installed channel switch completes while the previous manual check is held. Its late HTTP 503 cannot overwrite the new result; switching back refreshes the original channel without installing.')
  console.log(JSON.stringify({ checks, evidence, errors }, null, 2))
} catch (error) {
  errors.push(clean(error.message))
  if (await card.isVisible().catch(() => false)) await card.screenshot({ path: join(output, 'failure-update-check.png'), timeout: 3000 }).catch(() => {})
  throw new Error(errors.at(-1))
} finally {
  await browser.close()
  await writeFile(join(output, 'update-check.json'), JSON.stringify({ checks, evidence, errors }, null, 2))
}
