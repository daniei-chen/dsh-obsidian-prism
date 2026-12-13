// SPDX-License-Identifier: GPL-3.0-only
// Offline interaction check for the deferred module. No gateway or Harness startup.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const fixture = await build({ entryPoints: ['src/theme/client/deferred/adaptation-prompt.ts'],
  write: false, bundle: true, platform: 'browser', format: 'iife', globalName: 'promptFixture' })
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(4000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setContent(`<main data-conversation-content data-conversation-session="A" data-content-phase="hero">
    <form data-composer-card style="container-type:inline-size">
      <div data-composer-input data-phase="plain" contenteditable="true">Original</div>
      <div data-ag-cs-composer-footer style="display:flex;flex-wrap:wrap"><button type="submit">Send</button></div>
    </form></main>`)
  await page.addScriptTag({ content: fixture.outputFiles[0].text })
  await page.evaluate(() => {
    const editor = document.querySelector('[data-composer-input]')
    const input = { draft: editor.textContent, phase: 'plain', attachmentIds: [], occurrences: [] }
    const inputActions = { setDraft(text) { input.draft = editor.textContent = text } }
    window.actions = []
    document.addEventListener('submit', event => { event.preventDefault(); window.actions.push('submit') })
    window.fetch = async (url, init) => {
      if (url !== '/prism-api/enhancer/rpc') throw new Error(url)
      const { action } = JSON.parse(init.body)
      window.actions.push(action)
      return Response.json(action === 'get-config' ? { ok: true, config: {} } : { ok: true, enhanced: 'Edited' })
    }
    window.runtime = window.promptFixture.create({ doc: document, win: window, locale: 'en', enabled: true,
      read: () => ({ input, inputActions, running: false, sessionId: 'A' }) })
  })
  const control = id => page.getByTestId(`prism-prompt-enhancer-${id}`)
  const click = id => control(id).click()
  const editor = page.locator('[data-composer-input]')
  await editor.focus()
  await click('preview')
  assert.equal(await control('panel').evaluate(el => el.matches(':modal') && el.contains(document.activeElement)), true)
  assert.deepEqual(await page.evaluate(() => window.actions), [])
  await click('retry')
  await click('edit')
  await control('edit-input').fill('My version')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second line')
  assert.equal(await editor.textContent(), 'Original')
  assert.equal(await control('panel').evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth), true)
  await click('replace')
  assert.equal(await editor.textContent(), 'My version\nSecond line')
  await click('restore')
  assert.equal(await editor.textContent(), 'Original')
  await click('preview')
  await page.keyboard.press('Escape')
  assert.equal(await control('panel').count(), 0)
  await click('preview')
  await page.mouse.click(5, 5)
  assert.equal(await control('panel').count(), 0)
  await page.evaluate(() => window.runtime.destroy())
  assert.equal(await control('controls').count(), 0)
  assert.deepEqual(await page.evaluate(() => window.actions), ['get-config', 'enhance'])
  assert.deepEqual(errors, [])
  console.log('Prompt enhancer offline Chromium interaction passed at 390px.')
} finally {
  await browser.close()
}
