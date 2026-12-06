/** Real Chromium file drops through the installed native attachment/upload owner. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { revealDemonstrationChats } from './fixtures/native-navigation.mjs'

const url = process.env.PRISM_PROBE_URL
assert.ok(url && new URL(url).hostname === '127.0.0.1' && ['5189', '5193'].includes(new URL(url).port), 'Only isolated QA profiles accept file writes')
const output = resolve(process.env.PRISM_PROBE_OUTPUT ?? '.artifacts/native-attachments')
const scratch = resolve(process.env.PRISM_TEST_TMP ?? join(process.cwd(), '..', '.dsh-prism-test-temp'))
for (let parent = scratch; ; parent = dirname(parent)) {
  assert.equal(existsSync(join(parent, '.git')), false, 'attachment fixtures must stay outside source checkouts')
  if (dirname(parent) === parent) break
}
await mkdir(output, { recursive: true }); await mkdir(scratch, { recursive: true })
const fixture = await mkdtemp(join(scratch, 'native-attachments-'))
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.setDefaultTimeout(15000)
await page.clock.setFixedTime(new Date('2026-12-06T10:00:00+08:00'))
const cdp = await page.context().newCDPSession(page)
const errors = [], checks = [], uploads = []
page.on('pageerror', e => errors.push(e.message))
await page.route('**/api/session/prompt', route => route.abort())
page.on('response', r => {
  const path = new URL(r.url()).pathname
  if (/upload.*Binary/.test(path)) uploads.push({ path, status: r.status() })
})
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  await page.evaluate(() => {
    window.__prismDropEvents = []
    document.addEventListener('drop', e => { window.__prismDropEvents.push({ trusted: e.isTrusted, files: [...(e.dataTransfer?.files ?? [])].map(f => f.name) }) })
  })
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#669df6'; ctx.fillRect(0, 0, 8, 8)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  for (const phase of ['home', 'conversation']) {
    if (phase === 'home') await page.locator('[data-sidebar-new-session]').click()
    else {
      await revealDemonstrationChats(page)
      await page.locator('[data-row-key^="session:"]').filter({ hasText: /RC8/ }).first().click()
    }
    await page.locator('[data-composer-card]').waitFor()
    for (const seat of ['conversation', 'composer']) for (const kind of ['txt', 'png']) {
      const name = `prism-${phase}-${seat}.${kind}`
      const path = join(fixture, name)
      await writeFile(path, kind === 'png' ? Buffer.from(png, 'base64') : `Prism local file-drop acceptance: ${phase} ${seat}.`)
      const area = await page.locator(seat === 'composer' ? '[data-composer-input]' : '[data-conversation-content]').boundingBox()
      assert.ok(area && area.width > 100 && area.height > 15)
      const x = area.x + Math.min(area.width * .4, 420), y = area.y + Math.min(area.height * .45, 230)
      const data = { items: [], files: [path], dragOperationsMask: 1 }
      const receipt = page.waitForResponse(r => /\/api\/session\/upload.*Binary$/.test(new URL(r.url()).pathname))
      await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data })
      const overlay = page.getByRole('status').filter({ has: page.locator('svg[width="115"]') })
      await overlay.waitFor({ state: 'visible' })
      assert.equal(await overlay.evaluate(e => getComputedStyle(e).pointerEvents), 'none', 'native drag invitation never consumes pointer targeting')
      await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data })
      if (kind === 'txt') await page.screenshot({ path: join(output, `${phase}-${seat}-drag.png`) })
      await cdp.send('Input.dispatchDragEvent', { type: 'drop', x, y, data })
      assert.equal((await receipt).status(), 200, 'the real native upload endpoint accepts the original disk file')
      const remove = page.getByRole('button', { name: new RegExp(`^移除(?:文件|图片) ${name.replaceAll('.', '\\.')}$`) })
      await remove.waitFor({ state: 'visible' })
      await overlay.waitFor({ state: 'detached' })
      if (kind === 'png') {
        await page.waitForFunction(name => {
          const image = [...document.querySelectorAll('[data-composer-card] img')].find(e => e.alt === name)
          return image?.complete && image.naturalWidth > 0
        }, name)
      }
      await page.screenshot({ path: join(output, `${phase}-${seat}-${kind}-attached.png`) })
      await remove.click()
      await remove.waitFor({ state: 'detached' })
      checks.push(`${phase}: native disk ${kind} dropped over ${seat}, uploaded, previewed and removed`)
      console.error(`native-attachments: ${phase} ${seat} ${kind}`)
    }
  }
  const trusted = await page.evaluate(() => window.__prismDropEvents)
  assert.equal(trusted.length, 8)
  assert.ok(trusted.every(e => e.trusted && e.files.length === 1), 'all eight drops originate from Chromium input, not synthetic DOM dispatch')
  assert.equal(uploads.length, 8, 'each drop uploads once; no duplicate intake')
  assert.deepEqual(errors, [])
  const result = { checks, uploads, trusted, errors, limit: 'Chromium input verifies the native web upload path; Explorer-to-desktop OLE transfer and OS integrity levels require a separate native-window check.' }
  await writeFile(join(output, 'native-attachments.json'), JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw error
} finally { await cdp.detach(); await browser.close() }
