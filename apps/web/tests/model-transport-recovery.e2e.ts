/** Native model menus recover from failed HTTP requests without losing the resident draft. */
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import {
  compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, REPO_ROOT, saveFailureShot } from './support.ts'

const OVERLAY = fileURLToPath(new URL('./default-model.overlay.yml', import.meta.url))
const DRAFT = 'Keep this draft while recovering model requests.'

describe('web e2e: native model transport recovery', () => {
  let browser: Browser
  let scaffold: WebScaffold | undefined
  let page: Page | undefined
  let currentMode = false

  beforeAll(async () => { browser = await chromium.launch() })
  afterAll(async () => { await browser?.close() })
  afterEach(async (context) => {
    if (context.task.result?.state === 'fail' && page !== undefined) {
      await saveFailureShot(page, `model-transport-recovery-${currentMode}`)
    }
    try { await page?.close() } finally { await scaffold?.close() }
    page = undefined
    scaffold = undefined
  })

  it.each([false, true])('recovers catalog and selection failures with Prism enabled=%s', async (enabled) => {
    currentMode = enabled
    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY })
    await scaffold.ctx.settings.update(settingsNamespace('llm-pi-ai'), {
      providers: {
        'origin-gateway': {
          displayName: 'Origin Gateway', api: 'openai-completions', baseURL: 'https://origin.invalid/v1',
          models: [{ id: 'origin-large', name: 'Origin Large' }, { id: 'origin-small', name: 'Origin Small' }],
        },
      },
    })
    await scaffold.ctx.settings.update(settingsNamespace('ui-prism'), { enabled })
    const currentPage = page = await newEnglishPage(browser)
    const consoleState = watchConsole(currentPage)
    await currentPage.goto(scaffold.baseUrl)
    await connectFreshWorkspace(currentPage, scaffold.workspaceCwd)
    if (enabled) await expect.poll(() => currentPage.locator('html').getAttribute('data-ag-cs-style')).not.toBeNull()
    else await expect.poll(() => currentPage.locator('html').getAttribute('data-ag-cs-style')).toBeNull()
    const composer = currentPage.locator('[data-composer-root] textarea')
    await composer.fill(DRAFT)
    const trigger = currentPage.getByTestId('model-selector-trigger')
    await expect.poll(() => trigger.getAttribute('data-model-id')).toBe('origin-large')
    const menu = currentPage.getByTestId('model-selector-panel')
    const failures: string[] = []
    let failCatalog = true
    let failSelection = true
    let selections = 0
    await currentPage.route('**/api/session.models', async (route) => {
      if (!failCatalog) { await route.continue(); return }
      failures.push('catalog')
      await route.fulfill({ status: 503, body: 'Catalog temporarily unavailable' })
    })
    await currentPage.route('**/api/session.selectModel', async (route) => {
      selections++
      if (!failSelection) { await route.continue(); return }
      failures.push('selection')
      await route.fulfill({ status: 503, body: 'Selection temporarily unavailable' })
    })

    await trigger.click()
    const catalogMessage = menu.getByText(/transport failure for \/api\/session\.models: HTTP 503/)
    await catalogMessage.waitFor()
    expect(await menu.getAttribute('aria-busy')).toBe('false')
    expect(await trigger.getAttribute('data-model-id')).toBe('origin-large')
    failCatalog = false
    await menu.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect.poll(() => catalogMessage.count()).toBe(0)
    await expect.poll(() => menu.getAttribute('aria-busy')).toBe('false')

    const target = menu.getByRole('menuitemradio', { name: 'Origin Small', exact: true })
    await target.click()
    const selectionMessage = currentPage.getByRole('alert').filter({ hasText: /transport failure for \/api\/session\.selectModel: HTTP 503/ })
    await selectionMessage.waitFor()
    expect(await menu.getAttribute('aria-busy')).toBe('false')
    expect(await target.isEnabled()).toBe(true)
    expect(await trigger.getAttribute('data-model-id')).toBe('origin-large')
    expect(selections).toBe(1)
    failSelection = false
    await target.click()
    await expect.poll(() => trigger.getAttribute('data-model-id')).toBe('origin-small')
    await menu.waitFor({ state: 'detached' })
    expect(await selectionMessage.count()).toBe(0)
    expect(selections).toBe(2)
    expect(await composer.inputValue()).toBe(DRAFT)
    const saved = await readFile(join(scaffold.harnessHome, 'settings.yaml'), 'utf8')
    expect(saved).toContain('model: origin-small')
    expect(consoleState).toEqual({ warnings: [], pageErrors: [] })
    const captures = join(REPO_ROOT, '.artifacts', 'model-transport-recovery')
    await mkdir(captures, { recursive: true })
    await currentPage.screenshot({ path: join(captures, `recovered-${enabled}.png`) })

    const snapshotDirectory = join(REPO_ROOT, 'apps/web/tests/snapshots/model-transport-recovery')
    const mode = webSnapshotMode()
    if (mode === 'refresh') await mkdir(snapshotDirectory, { recursive: true })
    await compareOrRefreshGolden(join(snapshotDirectory, `prism-${enabled}.expected.json`), JSON.stringify({
      prismEnabled: enabled, failures, selections, model: await trigger.getAttribute('data-model-id'),
      draft: await composer.inputValue(), savedDefault: true, ...consoleState,
    }, null, 2), mode)
  })
})
