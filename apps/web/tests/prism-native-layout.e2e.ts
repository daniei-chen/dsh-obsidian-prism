/** Compare native regions before and after the persisted Prism switch. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { launchPrismBrowser, openPrismPage, type Page } from '../../../tests/e2e-prism/helpers/browser.ts'
import { REPO_ROOT, startDshProcess } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { connectWorkspace } from '../../../tests/e2e-prism/helpers/onboarding.ts'

const regions = ['[data-app-frame]', '[data-sidebar-col]', '[data-conversation-scroll]', '[data-composer-seat]']
const captureDir = join(REPO_ROOT, '.artifacts', 'prism-native-layout')

async function regionBoxes(page: Page) {
  return Promise.all(regions.map(selector => page.locator(selector).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return [x, y, width, height].map(value => Math.round(value))
  })))
}

async function disablePrism(page: Page) {
  await page.locator('[data-settings-trigger]').click()
  await page.locator('[data-settings-nav-item="general"]').click()
  const toggle = page.locator('[data-prism-toggle]')
  expect(await toggle.getAttribute('aria-pressed')).toBe('true')
  await toggle.click()
  await expect.poll(() => toggle.getAttribute('aria-pressed')).toBe('false')
  await page.keyboard.press('Escape')
  await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
  await page.locator('html[data-ag-cs-style]').waitFor({ state: 'detached' })
}

it.each([
  { locale: 'en-US', theme: 'dark' as const, viewport: { width: 1440, height: 900 }, draft: 'Native draft stays in place' },
  { locale: 'zh-CN', theme: 'light' as const, viewport: { width: 390, height: 844 }, draft: '切换主题后保留原生草稿' },
])('preserves native regions and the current draft at $locale $theme', async ({ locale, theme, viewport, draft }) => {
  const host = await startDshProcess({
    useMock: true, useMockGtxProxy: false, themePreference: theme,
    uiPrismSeed: { enabled: true, homeLayout: 'classic', hostLocalization: 'off' },
  })
  try {
    const browser = await launchPrismBrowser()
    try {
      const { page } = await openPrismPage(browser, { locale, viewport, reducedMotion: 'reduce' })
      await page.goto(host.baseUrl)
      await connectWorkspace(page, host.workspaceCwd)
      const composer = page.locator('[data-composer-root] textarea')
      const original = await composer.elementHandle()
      await composer.fill(draft)
      await page.locator('html[data-ag-cs-style]').waitFor()
      const enabled = await regionBoxes(page)
      mkdirSync(captureDir, { recursive: true })
      await page.screenshot({ path: join(captureDir, `${locale}-${theme}-on.png`) })

      await disablePrism(page)
      await page.screenshot({ path: join(captureDir, `${locale}-${theme}-off.png`) })
      expect(await composer.inputValue()).toBe(draft)
      expect(await composer.evaluate((current, previous) => current === previous, original)).toBe(true)
      expect(await regionBoxes(page)).toEqual(enabled)
    } finally {
      await browser.close()
    }
  } finally {
    await host.stop()
  }
})
