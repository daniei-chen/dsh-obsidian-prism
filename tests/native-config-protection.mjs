/** Corrupt only the owned synthetic profile file; run last because the Host retains the failure diagnostic. */
import assert from 'node:assert/strict'
import { readFile, realpath, writeFile, unlink } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = await realpath(resolve('.artifacts'))
const home = await realpath(process.env.PRISM_BROWSER_TEST_HOME)
const suffix = relative(root, home)
assert.ok(suffix && !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`))
const file = join(home, 'ui-prism-wallpaper.json')
const output = process.env.PRISM_PROBE_OUTPUT
let original
try { original = await readFile(file) } catch (error) { if (error.code !== 'ENOENT') throw error }
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
const checks = [], errors = []
page.on('pageerror', error => errors.push(error.message))
try {
  await page.route('**/api/session/prompt', route => route.abort())
  await page.goto(process.env.PRISM_PROBE_URL, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-sidebar-root]').waitFor()
  const corrupt = Buffer.from('{"synthetic-corrupt-config": preserve exactly\n')
  await writeFile(file, corrupt)
  const result = await page.evaluate(async () => {
    const headers = { 'Content-Type': 'application/json', 'X-Prism-Token': document.querySelector('meta[name="dsh-prism-api-token"]').content }
    const call = async (action, params) => {
      const response = await fetch('/prism-api/wallpaper/rpc', { method: 'POST', headers, body: JSON.stringify({ action, params }) })
      return { status: response.status, body: await response.json() }
    }
    const first = await call('set-config', { opacity: 0.73 })
    const state = await call('get-config')
    const retry = await call('set-config', { enabled: true })
    return { first, state, retry }
  })
  assert.equal(result.first.status, 500)
  assert.equal(result.state.body.configLoadError, 'config-unreadable')
  assert.equal(result.retry.body.ok, false)
  assert.equal(result.retry.body.code, 'config-unreadable')
  assert.deepEqual(await readFile(file), corrupt)
  checks.push('installed Host preserves the exact bytes of a config corrupted after startup and refuses both initial and subsequent saves')
  await page.getByRole('button', { name: '账号菜单', exact: true }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByRole('button', { name: 'Prism 主题', exact: true }).click()
  await dialog.locator('[data-prism-tab="beta"]').click()
  await dialog.locator('[data-prism-wallpaper-config-unreadable]').waitFor()
  assert.match(await dialog.locator('[data-prism-wallpaper-config-unreadable]').innerText(), /原文件已保留/)
  checks.push('native wallpaper settings display the localized recovery diagnostic instead of silently presenting writable defaults')
  assert.deepEqual(errors, [])
  await writeFile(join(output, 'config-protection.json'), JSON.stringify({ checks, errors, evidence: {
    originalBytesPreserved: true, firstStatus: result.first.status, nextCode: result.retry.body.code, diagnosticVisible: true,
  } }, null, 2))
} finally {
  if (original) await writeFile(file, original)
  else await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error })
  await browser.close()
}
