/** Browser verification of the installed Prism web profile using a loopback model. */

import { fail, match } from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { startMockLlmServer } from '../../packages/test-support/llm-mock-server/src/index.ts'
import { launchPrismBrowser, type Browser } from '../../tests/e2e-prism/helpers/browser.ts'
import { connectWorkspace } from '../../tests/e2e-prism/helpers/onboarding.ts'
import { buildMockChildEnv, prepareMockDshHome } from '../dev-mock.ts'

const successText = 'Prism packed UI round trip confirmed.'
const mockPatch = fileURLToPath(new URL('../mock.cordis.patch.yml', import.meta.url))
const browsePatch = fileURLToPath(new URL('../../tests/e2e-prism/overlays/pin-browse-picker.overlay.yml', import.meta.url))

/**
 * Boot the consumer's CLI, open native Prism settings and send a mock turn.
 * @param bin - Path to the installed CLI entry.
 * @param consumerRoot - Independent npm consumer containing the install.
 * @param environment - Isolated child environment from the packed installer.
 * @param screenshot - Optional output path for the successful browser capture.
 */
export async function verifyPackedPrismWeb(
  bin: string,
  consumerRoot: string,
  environment: NodeJS.ProcessEnv,
  screenshot?: string,
): Promise<void> {
  const dshHome = join(consumerRoot, '.dsh')
  const workspace = join(consumerRoot, 'workspace')
  await mkdir(workspace)
  await mkdir(dshHome, { recursive: true })
  await writeFile(join(dshHome, 'settings.yaml'), 'ui-theme:\n  preference: dark\nui-prism:\n  enabled: true\n  homeRipple: false\n  mascotHabitat: lamp\n')
  prepareMockDshHome(dshHome)

  const mock = await startMockLlmServer({ port: 0, sequence: ['success'], repeatLast: true, chunkDelayMs: 0, successText })
  const args = [bin, 'web', '--patch', mockPatch, '--patch', browsePatch, '--no-open', '--host', '127.0.0.1', '--port', '0']
  const child = spawn(process.execPath, args, {
    cwd: consumerRoot,
    env: buildMockChildEnv(environment, dshHome, mock.baseURL),
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let startupError: Error | undefined
  child.once('error', (error) => { startupError = error })
  const closed = new Promise<void>(resolve => child.once('close', () => { resolve() }))
  let logs = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (bytes: Buffer) => { logs += bytes.toString() })

  let browser: Browser | undefined
  try {
    const deadline = Date.now() + 90_000
    let url: string | undefined
    while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
      if (startupError !== undefined) throw startupError
      url = /dsh web:\s*(http:\/\/127\.0\.0\.1:\d+[^\s]*)/.exec(logs)?.[1]
      if (url !== undefined) break
      await delay(100)
    }
    if (url === undefined) fail('The installed CLI did not announce a loopback web URL')
    browser = await launchPrismBrowser()
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' })
    const pageErrors: string[] = []
    page.on('pageerror', (error) => { pageErrors.push(error.message) })
    await page.goto(url)
    await connectWorkspace(page, workspace)
    await page.locator('.ag-v2-habitat-frame [data-habitat-mode="lamp"]').waitFor()
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-settings-nav-item="prism"]').click()
    await page.locator('[data-prism-tab="appearance"]').waitFor()
    await page.locator('[data-settings-nav-item="plugins"]').click()
    await page.getByRole('tab', { name: 'Obsidian Prism' }).click()
    const release = page.locator('[data-prism-plugin-card]').getByRole('link', { name: 'Release notes' })
    match(await release.getAttribute('href') ?? '', /^https:\/\/github\.com\/daniei-chen\/dsh-obsidian-prism\/releases$/)
    await page.keyboard.press('Escape')
    const model = page.getByTestId('model-selector-trigger')
    await model.click()
    const panel = page.getByTestId('model-selector-panel')
    await panel.getByText('Flash', { exact: false }).first().waitFor()
    await page.keyboard.press('Escape')
    const composer = page.locator('[data-composer-root] textarea')
    await composer.fill('Return the packed smoke marker.')
    await composer.press('Enter')
    await page.locator('[data-assistant-markdown]').getByText(successText).waitFor({ timeout: 30_000 })
    match(await model.getAttribute('data-model-id') ?? '', /flash/i)
    if (pageErrors.length > 0) fail(pageErrors.join('\n'))
    if (screenshot !== undefined) await page.screenshot({ path: screenshot })
    console.log('release verify-packed-install: native Prism, release channel, Flash model menu and loopback turn passed')
  } catch (error) {
    throw new Error(`Installed Prism browser check failed. Host output:\n${logs}`, { cause: error })
  } finally {
    try {
      await browser?.close()
    } finally {
      if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM')
        const graceful = await Promise.race([closed.then(() => true), delay(5_000, false, { ref: false })])
        if (!graceful) child.kill('SIGKILL')
      }
      await closed
      await mock.close()
    }
  }
}
