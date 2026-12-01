/** Real built Harness: dashboard date navigation, closure persistence and resident draft/focus. */
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import * as yaml from 'js-yaml'
import { startDshProcess, type DshProcessHandle, REPO_ROOT } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { compareOrRefreshGolden, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

describe('web e2e: Prism dashboard keyboard and native composer', () => {
  let host: DshProcessHandle | undefined
  let browser: Browser | undefined
  let page: Page | undefined
  const consoleErrors: string[] = []
  const pageErrors: string[] = []

  beforeAll(async () => {
    host = await startDshProcess({
      useMock: true, useMockGtxProxy: false, themePreference: 'dark', chunkDelayMs: 0,
      uiPrismSeed: { enabled: true, homeLayout: 'studio', hostLocalization: 'off' },
    })
    browser = await chromium.launch()
    page = await newEnglishPage(browser, 900)
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
    page.on('pageerror', (error) => { pageErrors.push(error.message) })
    await page.goto(host.baseUrl)
    await connectFreshWorkspace(page, host.workspaceCwd, 'dashboard')
  })

  afterAll(async () => {
    await browser?.close()
    await host?.stop()
  })

  it('keeps dates to one Tab entry and returns a confirmed close to the unchanged native draft', async () => {
    const active = page!
    onTestFailed(async () => { await saveFailureShot(active, 'prism-dashboard-keyboard-failure') })
    const composer = active.locator('[data-composer-root] textarea')
    await composer.fill('Showcase markdown, tables, alerts, and long TypeScript code')
    await composer.press('Enter')
    await expect.poll(async () => await active.locator('[data-assistant-markdown]').last().innerText(), { timeout: 30_000 })
      .toContain('pnpm run dev:mock')
    await active.locator('[data-composer-stop]').waitFor({ state: 'detached' })
    await active.locator('[data-sidebar-new-session]').click()
    const panel = active.getByRole('region', { name: 'Home Studio Dashboard' })
    const dates = panel.getByRole('group', { name: '26-Week Activity Heatmap' }).getByRole('button')
    await expect.poll(async () => await dates.count()).toBeGreaterThan(180)
    expect(await dates.evaluateAll(elements => elements.filter(el => (el as HTMLElement).tabIndex === 0).length)).toBe(1)
    const latest = dates.last()
    await latest.focus()
    const latestDate = await latest.getAttribute('data-date')
    await latest.press('ArrowLeft')
    expect(await active.evaluate(() => document.activeElement?.getAttribute('data-date'))).not.toBe(latestDate)
    await active.keyboard.press('Control+End')
    expect(await active.evaluate(() => document.activeElement?.getAttribute('data-date'))).toBe(latestDate)
    await active.keyboard.press('Tab')
    expect(await active.evaluate(() => document.activeElement?.closest('[data-ag-cs-home-heat]') === null)).toBe(true)
    await composer.fill('Resident Prism dashboard draft')

    const artifacts = join(REPO_ROOT, '.artifacts')
    const measureTabs = () => panel.getByRole('tablist').evaluate((list) => {
      const bounds = list.getBoundingClientRect()
      return {
        fits: list.scrollWidth <= list.clientWidth,
        tabs: [...list.querySelectorAll('[role="tab"]')].map((tab) => {
          const rect = tab.getBoundingClientRect()
          return {
            name: tab.textContent?.trim(),
            fits: rect.width > 0 && rect.left >= bounds.left && rect.right <= bounds.right,
          }
        }),
      }
    })
    mkdirSync(artifacts, { recursive: true })
    await active.setViewportSize({ width: 1280, height: 720 })
    await active.screenshot({ path: join(artifacts, 'prism-dashboard-desktop.png') })
    await active.setViewportSize({ width: 390, height: 844 })
    await expect.poll(async () => await active.locator('[data-sidebar-root]').getAttribute('data-sidebar-collapsed')).toBe('true')
    const heroHeadline390 = await active.locator('[data-hero-headline]').evaluate((headline) => {
      const [mark, title, badge] = [...headline.children].map(child => child.getBoundingClientRect())
      if (mark === undefined || title === undefined || badge === undefined) throw new Error('Expected hero mark, title, and preview badge')
      return {
        markRight: mark.right,
        titleLeft: title.left,
        badgeTop: badge.top,
        titleBottom: title.bottom,
        titleHeight: title.height,
        lineHeight: Number.parseFloat(getComputedStyle(headline).lineHeight),
      }
    })
    expect(heroHeadline390.titleLeft, JSON.stringify(heroHeadline390)).toBeGreaterThanOrEqual(heroHeadline390.markRight)
    expect(heroHeadline390.titleHeight, JSON.stringify(heroHeadline390)).toBeLessThanOrEqual(heroHeadline390.lineHeight + 2)
    expect(heroHeadline390.badgeTop, JSON.stringify(heroHeadline390)).toBeGreaterThanOrEqual(heroHeadline390.titleBottom)
    await expect.poll(async () => await active.locator('[data-app-frame]').evaluate(el => el.getAnimations().some(animation => animation.playState === 'running'))).toBe(false)
    await expect.poll(async () => await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const tabs390 = await measureTabs()
    expect(await active.locator('.ag-v2-mascot-actor').evaluate((actor) => {
      const row = actor.closest('[data-composer-stack]')?.querySelector('[data-composer-workspace-row]')
      if (row === null || row === undefined) return false
      return [...row.querySelectorAll('button')].every((button) => {
        const control = button.getBoundingClientRect()
        const target = document.elementFromPoint(control.left + control.width / 2, control.top + control.height / 2)
        return target === button || button.contains(target)
      })
    })).toBe(true)
    await active.screenshot({ path: join(artifacts, 'prism-dashboard-narrow.png') })
    await active.setViewportSize({ width: 320, height: 568 })
    await expect.poll(async () => await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const tabs320 = await measureTabs()
    for (const layout of [tabs390, tabs320]) {
      expect(layout.fits).toBe(true)
      expect(layout.tabs.map(tab => tab.fits)).toEqual([true, true, true])
    }
    await compareOrRefreshGolden(join(REPO_ROOT, 'apps/web/tests/snapshots/prism-dashboard-keyboard/layout.expected.json'),
      JSON.stringify({ width390: tabs390, width320: tabs320 }, null, 2), webSnapshotMode())
    expect(await panel.locator('[data-prism-home-title]').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const heroHeadline = await active.locator('[data-hero-headline]').evaluate((headline) => {
      const [mark, title, badge] = [...headline.children].map(child => child.getBoundingClientRect())
      if (mark === undefined || title === undefined || badge === undefined) throw new Error('Expected hero mark, title, and preview badge')
      return {
        markRight: mark.right,
        titleLeft: title.left,
        titleRight: title.right,
        badgeLeft: badge.left,
        badgeTop: badge.top,
        titleBottom: title.bottom,
        titleHeight: title.height,
        lineHeight: Number.parseFloat(getComputedStyle(headline).lineHeight),
        headlineWidth: headline.clientWidth,
      }
    })
    expect(heroHeadline.titleLeft, JSON.stringify(heroHeadline)).toBeGreaterThanOrEqual(heroHeadline.markRight)
    expect(heroHeadline.titleHeight, JSON.stringify(heroHeadline)).toBeLessThanOrEqual(heroHeadline.lineHeight + 2)
    expect(heroHeadline.badgeTop, JSON.stringify(heroHeadline)).toBeGreaterThanOrEqual(heroHeadline.titleBottom)
    expect(await panel.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
    expect(await composer.evaluate((el) => {
      const bounds = el.getBoundingClientRect()
      return bounds.top >= 0 && bounds.bottom <= innerHeight
    })).toBe(true)
    expect(await panel.evaluate(el => el.getBoundingClientRect().top >= 0)).toBe(true)
    await active.screenshot({ path: join(artifacts, 'prism-dashboard-compact.png') })
    await active.setViewportSize({ width: 390, height: 844 })
    const scope = panel.getByRole('group', { name: 'Workspace scope' })
    await scope.getByRole('button', { name: 'Current', exact: true }).click()
    expect(await scope.getByRole('button', { name: 'Current', pressed: true }).count()).toBe(1)

    await panel.getByRole('button', { name: 'Close dashboard (restore in Settings)' }).click()
    await panel.waitFor({ state: 'detached' })
    await expect.poll(async () => await composer.evaluate(el => el === document.activeElement)).toBe(true)
    expect(await composer.inputValue()).toBe('Resident Prism dashboard draft')
    const saved = yaml.load(readFileSync(join(host!.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>
    expect(saved['ui-prism']?.homeLayout).toBe('classic')
    await active.reload()
    await active.locator('[data-composer-root]').waitFor()
    expect(await active.getByRole('region', { name: 'Home Studio Dashboard' }).count()).toBe(0)
    const modelTrigger = active.getByTestId('model-selector-trigger')
    await expect.poll(() => modelTrigger.getAttribute('data-model-id'), { timeout: 15_000 })
      .toBe('deepseek-v4-flash')
    await expect.poll(() => modelTrigger.getAttribute('aria-label'), { timeout: 15_000 })
      .toContain('DeepSeek-V4-Flash')
    expect({ consoleErrors, pageErrors }).toEqual({ consoleErrors: [], pageErrors: [] })
  })
})
