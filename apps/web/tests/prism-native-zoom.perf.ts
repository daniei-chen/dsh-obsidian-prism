/** Actual Chromium page zoom against the built Harness and its context card. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type BrowserContext, type Locator } from 'playwright'
import { expect, it } from 'vitest'
import { REPO_ROOT, startDshProcess } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { connectFreshWorkspace, saveFailureShot } from './support.ts'

interface ZoomTabs {
  query(filter: object): Promise<Array<{ id?: number; url?: string }>>
  setZoom(tabId: number, factor: number): Promise<void>
  getZoom(tabId: number): Promise<number>
}

/**
 * Record the visible card bounds and its scrollable space in CSS pixels.
 * @param card - Open native context card.
 * @returns Card and visual viewport measurements.
 */
function measureCard(card: Locator) {
  return card.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const viewport = window.visualViewport!
    return {
      bounds: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
      viewport: { width: viewport.width, height: viewport.height, scale: viewport.scale },
      devicePixelRatio: window.devicePixelRatio,
      horizontalOverflow: node.scrollWidth - node.clientWidth,
      focused: document.activeElement === node,
    }
  })
}

it('keeps the whale context card readable and keyboard accessible through actual browser zoom', async () => {
  const captures = join(REPO_ROOT, '.artifacts', 'prism-native-context-zoom')
  mkdirSync(captures, { recursive: true })
  const host = await startDshProcess({
    useMock: true, useMockGtxProxy: false, themePreference: 'light', chunkDelayMs: 0,
    mockPromptTokens: 436_000,
    uiPrismSeed: { enabled: true, hostLocalization: 'off', homeRipple: false },
  })
  const extension = join(host.tempRoot, 'zoom-extension')
  const workerName = 'prism-zoom-worker.js'
  const headed = process.env['PRISM_NATIVE_BROWSER_HEADED'] === '1'
  const errors: string[] = []
  const measurements: unknown[] = []
  let context: BrowserContext | undefined
  try {
    mkdirSync(extension)
    writeFileSync(join(extension, 'manifest.json'), JSON.stringify({
      name: 'Harness test zoom', manifest_version: 3, version: '1.0',
      permissions: ['tabs'], background: { service_worker: workerName },
    }))
    writeFileSync(join(extension, workerName), 'chrome.runtime.onInstalled.addListener(() => {})\n')
    writeFileSync(join(extension, 'zoom.html'), '<!doctype html><title>Harness test zoom</title>\n')
    const executablePath = process.env['PRISM_NATIVE_CHROMIUM_PATH']
    context = await chromium.launchPersistentContext(join(host.tempRoot, 'zoom-profile'), {
      channel: 'chromium', ...(executablePath === undefined ? {} : { executablePath }), headless: !headed, viewport: null,
      locale: 'en-US', reducedMotion: 'reduce',
      args: ['--window-size=1440,1000', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    })
    const isZoomWorker = (worker: { url(): string }) => worker.url().endsWith(`/${workerName}`)
    const worker = context.serviceWorkers().find(isZoomWorker)
      ?? await context.waitForEvent('serviceworker', { predicate: isZoomWorker, timeout: 10_000 })
    const page = context.pages()[0] ?? await context.newPage()
    const controller = await context.newPage()
    await controller.goto(new URL('./zoom.html', worker.url()).href)
    await page.bringToFront()
    const browserPage = await context.newCDPSession(page)
    page.on('pageerror', (error) => { errors.push(error.message) })
    page.on('console', (entry) => { if (entry.type() === 'error') errors.push(entry.text()) })
    const zoom = async (factor: number) => {
      const actual = await controller.evaluate(async ({ origin, factor }) => {
        const { tabs } = (window as unknown as { chrome: { tabs: ZoomTabs } }).chrome
        const tab = (await tabs.query({})).find(candidate => candidate.url !== undefined
          && new URL(candidate.url).origin === origin)
        if (tab?.id === undefined) throw new Error('The disposable browser has no Harness tab')
        await tabs.setZoom(tab.id, factor)
        return tabs.getZoom(tab.id)
      }, { origin: new URL(host.baseUrl).origin, factor })
      expect(actual).toBeCloseTo(factor, 2)
    }

    await page.goto(host.baseUrl)
    await connectFreshWorkspace(page, host.workspaceCwd, 'native-context-zoom')
    const editor = page.locator('[data-composer-root] textarea')
    await editor.fill('Reply with a short greeting')
    await editor.press('Enter')
    const meter = page.locator('[data-ag-prism-pulse-bar] [data-card="context"]')
    await meter.waitFor()
    await page.locator('[data-composer-stop]').waitFor({ state: 'detached' })
    const draft = 'Keep this draft during page zoom'
    await editor.fill(draft)
    const card = page.getByRole('dialog', { name: 'Context Window' })
    const ocean = card.locator('[data-prism-context-ocean]')
    await meter.press('Enter')
    await ocean.waitFor()
    const summary = await card.locator('strong').first().innerText()
    expect(summary).toMatch(/43\.6% used.*56\.4% free/)
    const base = await page.evaluate(() => ({ pixels: devicePixelRatio, width: innerWidth }))

    for (const [phase, factor] of [['baseline', 1], ['zoomed', 2], ['restored', 1]] as const) {
      await zoom(factor)
      await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeCloseTo(base.pixels * factor, 2)
      const placement = await measureCard(card)
      measurements.push({ phase, factor, ...placement })
      expect(placement.viewport.scale).toBeCloseTo(1, 2)
      expect(placement.viewport.width).toBeCloseTo(base.width / factor, 0)
      expect(placement.bounds.left).toBeGreaterThanOrEqual(11)
      expect(placement.bounds.top).toBeGreaterThanOrEqual(11)
      expect(placement.bounds.right).toBeLessThanOrEqual(placement.viewport.width - 11)
      expect(placement.bounds.bottom).toBeLessThanOrEqual(placement.viewport.height - 11)
      expect(placement.horizontalOverflow).toBe(0)
      expect(placement.focused).toBe(true)
      expect(await card.locator('strong').first().innerText()).toBe(summary)
      expect(await editor.inputValue()).toBe(draft)
      const { data } = await browserPage.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
      writeFileSync(join(captures, `${phase}.png`), Buffer.from(data, 'base64'))
    }
    await zoom(2)
    const viewToggle = card.locator('button[data-mode="ocean"]')
    await page.keyboard.press('Tab')
    expect(await viewToggle.evaluate(node => document.activeElement === node)).toBe(true)
    await page.keyboard.press('Enter')
    await card.locator('button[data-mode="bar"]').waitFor()
    expect(await card.locator('strong').first().innerText()).toBe(summary)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    expect(await meter.evaluate(node => document.activeElement === node)).toBe(true)
    expect(errors).toEqual([])
  } catch (error) {
    const page = context?.pages()[0]
    if (page !== undefined) await saveFailureShot(page, 'prism-native-context-zoom-failure').catch(() => {})
    throw error
  } finally {
    try {
      writeFileSync(join(captures, 'measurements.json'), JSON.stringify({ headed, measurements, errors }, null, 2))
      await context?.close()
    } finally {
      await host.stop()
    }
  }
})
