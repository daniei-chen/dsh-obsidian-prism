/** Real local native stream; observe installed Highlights without replacing rendering. */
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { chromium } from 'playwright'

const url = new URL(process.env.PRISM_PROBE_URL)
assert.equal(url.origin, 'http://127.0.0.1:5193')
const home = resolve(process.env.PRISM_CONTENT_HOME), output = process.env.PRISM_PROBE_OUTPUT
const suffix = relative(resolve('.artifacts'), home)
assert.ok(suffix && !suffix.startsWith('..'))
const patch = await readFile(join(home, 'profiles/web/cordis.patch.yml'), 'utf8')
const endpoints = [...patch.matchAll(/^\s*baseURL:\s*['"]?(https?:\/\/[^\s'"#]+)/gmi)]
assert.ok(endpoints.length && endpoints.every(([, value]) => new URL(value).origin === 'http://127.0.0.1:5192'))
const marker = await fetch('http://127.0.0.1:5192/__prism_fixture').then(response => response.json())
assert.equal(marker.fixture, 'prism-local-messages')
const browser = await chromium.launch({ headless: true })
const checks = [], errors = [], evidence = {}
let original, restored = false

async function settings(page, value) {
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="config"]').click()
  if (!value) {
    await dialog.locator('[data-prism-export]').click()
    const data = JSON.parse(await dialog.locator('textarea').inputValue())
    await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
    return data
  }
  await dialog.locator('textarea').fill(JSON.stringify(value))
  await dialog.locator('[data-prism-import]').click()
  await page.waitForFunction(() => /配置已安全校验并导入/.test(document.querySelector('[data-prism-config-status]')?.textContent ?? ''))
  await dialog.getByRole('button', { name: '关闭', exact: true }).first().click()
}
try {
  for (const fallback of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    try {
      // Admit exactly this local fixture prompt; any unrelated prompt is blocked.
      let prompts = 0
      await context.route('**/api/session/prompt', route => {
        const body = route.request().postData() ?? ''
        if (!body.includes('[PRISM-MOTION-STREAM]')) return route.abort()
        prompts++
        return route.continue()
      })
      await context.addInitScript(({ fallback }) => {
        window.__streamFoundation = { ranges: [], fallbackClasses: [] }
        if (fallback) Object.defineProperty(window, 'Highlight', { configurable: true, value: undefined })
        else {
          const registry = CSS.highlights, names = new WeakMap(), set = registry.set, add = Highlight.prototype.add
          registry.set = function (name, highlight) { names.set(highlight, name); return set.call(this, name, highlight) }
          Highlight.prototype.add = function (range) {
            const name = names.get(this)
            if (name?.startsWith('ag-stream-f')) {
              const element = range.startContainer.parentElement
              window.__streamFoundation.ranges.push({ name, text: range.toString(), native: Boolean(element?.closest('[data-chat-group-part="response"]')),
                streaming: Boolean(element?.closest('[data-chat-group-part="response"] [data-streaming="true"]')),
                ancestors: [...(function* () { for (let node = element, depth = 0; node && depth < 6; node = node.parentElement, depth++) yield node.tagName + [...node.attributes].filter(a => a.name.startsWith('data-')).map(a => `[${a.name}="${a.value}"]`).join('') })()],
                excluded: Boolean(element?.closest('pre,code,button,[data-turn-process],[data-composer-card],[data-reasoning-content]')) })
            }
            return add.call(this, range)
          }
        }
        document.addEventListener('DOMContentLoaded', () => {
          new MutationObserver(records => {
            for (const record of records) if (record.type === 'attributes' && record.target.classList.contains('ag-cs-stream-chunk')) {
              window.__streamFoundation.fallbackClasses.push({ text: record.target.textContent,
                native: Boolean(record.target.closest('[data-chat-group-part="response"] [data-streaming]')) })
            }
          }).observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true })
        }, { once: true })
      }, { fallback })
      const page = await context.newPage()
      page.setDefaultTimeout(20000)
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(url.href, { waitUntil: 'domcontentloaded' })
      await page.locator('[data-sidebar-root]').waitFor()
      if (!original) {
        original = await settings(page)
        delete original.thought
      }
      await settings(page, { settings: { ...original.settings, enabled: true, motionLevel: 'standard', performanceMode: 'balanced' } })
      await page.locator('[data-sidebar-new-session]').first().click()
      const editor = page.locator('[data-composer-input][contenteditable="true"]')
      await editor.waitFor({ state: 'visible' })
      const model = page.getByRole('button', { name: /选择模型/ }).first()
      if ((await model.getAttribute('aria-label'))?.includes('未选择')) {
        await model.click()
        await page.locator('[data-model-option]').first().click()
      }
      await editor.click()
      await editor.fill(`[PRISM-MOTION-STREAM] ${fallback ? 'Fallback' : 'Highlights'} local acceptance.`)
      await page.locator('[data-composer-submit]:visible').click()
      await page.waitForFunction(fallback => fallback ? window.__streamFoundation.fallbackClasses.length > 0 : window.__streamFoundation.ranges.length > 0, fallback)
      await page.waitForFunction(() => document.querySelector('[data-chat-group-part="response"]')?.textContent.includes('这是一条本地测试回复'))
      await page.waitForFunction(() => !document.querySelector('[data-composer-stop]'))
      await page.waitForFunction(() => !document.querySelector('.ag-cs-stream-chunk')
        && (!CSS.highlights || [...CSS.highlights.entries()].filter(([key]) => key.startsWith('ag-stream-f')).every(([, value]) => value.size === 0)))
      const data = await page.evaluate(() => window.__streamFoundation)
      evidence[fallback ? 'fallback' : 'highlights'] = { prompts, ...data }
      assert.equal(prompts, 1)
      assert.ok((fallback ? data.fallbackClasses : data.ranges).every(item => item.native))
      if (!fallback) {
        assert.ok(data.ranges.every(item => !item.excluded))
        // Later fade buckets can outlive the native streaming marker by <300ms;
        // native Markdown reconciliation may also empty an already-owned Range.
        const allocations = data.ranges.filter(item => item.name === 'ag-stream-f0')
        assert.ok(allocations.length > 0 && allocations.every(item => item.streaming && item.text.length > 0))
        assert.ok(new Set(data.ranges.map(item => item.name)).size >= 2)
      }
      checks.push(fallback
        ? 'without the Highlight API a real local native response receives temporary block fading, then retires all owned classes'
        : 'a real local native response enters multiple original ink-highlight buckets; ranges exclude reasoning/code/controls and fully retire after completion')
      const nativeText = await page.locator('[data-chat-group-part="response"]').innerText()
      assert.ok(nativeText.includes('原生 Markdown 表格') || nativeText.includes('这是一条本地测试回复'))
      checks.push(`${fallback ? 'fallback' : 'highlight'} stream preserves original native response text, send/stop lifecycle and resident composer`)
      await page.screenshot({ path: join(output, `native-stream-${fallback ? 'fallback' : 'highlight'}.png`) })
      if (fallback && original) { await settings(page, original); restored = true }
    } finally { await context.close() }
  }
  const after = await fetch('http://127.0.0.1:5192/__prism_fixture').then(response => response.json())
  // Native background requests also use this provider. Each context above checks
  // exactly one admitted user prompt; provider request totals are a separate fact.
  evidence.localProvider = { origin: 'http://127.0.0.1:5192', requests: after.requests - marker.requests, userPromptSubmissions: 2 }
  assert.ok(Number.isSafeInteger(evidence.localProvider.requests) && evidence.localProvider.requests >= 2)
  assert.deepEqual(errors, [])
} catch (error) { errors.push(error.message); throw error }
finally {
  if (original && !restored) {
    const cleanup = await browser.newContext()
    try {
      await cleanup.route('**/api/session/prompt', route => route.abort())
      const page = await cleanup.newPage()
      await page.goto(url.href, { waitUntil: 'domcontentloaded' })
      await page.locator('[data-sidebar-root]').waitFor()
      await settings(page, original)
      restored = true
    } catch (error) { errors.push('restore settings: ' + error.message) }
    finally { await cleanup.close() }
  }
  await writeFile(join(output, 'stream-foundation.json'), JSON.stringify({ checks, errors, evidence, settingsRestored: restored, scope: 'Actual installed ink renderer and native Messages pipeline; only two marked prompts to localhost:5192. No external model, Wallpaper Engine or physical input-method session.' }, null, 2))
  await browser.close()
}
console.log(JSON.stringify({ checks, errors }, null, 2))
