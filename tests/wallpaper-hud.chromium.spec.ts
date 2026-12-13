// SPDX-License-Identifier: GPL-3.0-only
// Isolated layout and keyboard checks for the retained Fresnel HUD, without a Host.
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'

let browser: Browser, page: Page, script: string
const button = (id: string) => page.getByTestId(`prism-wp-hud-${id}`)
const root = () => page.getByTestId('prism-wallpaper-hud')

beforeAll(async () => {
  const bundle = await build({
    entryPoints: ['src/theme/client/runtime/wallpaper-upstream/wallpaper-hud.cjs'],
    bundle: true, write: false, globalName: 'optics',
  })
  script = bundle.outputFiles[0]!.text
  browser = await chromium.launch({ headless: true })
})
afterAll(async () => { await browser?.close() })
beforeEach(async () => {
  page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(3000)
  await page.setContent(`<html lang="en"><body>
    <button data-prism-wallpaper-hud-open>Optics</button>
    <div data-composer-card style="position:fixed;bottom:12px;left:16px;right:16px;height:100px">
      <textarea>Unsent draft</textarea><button style="position:absolute;right:0;bottom:8px">Send</button>
    </div></body></html>`)
  await page.addScriptTag({ content: script })
  await page.evaluate(() => {
    const api = (window as any).optics
    const hud = api.createWallpaperHud({ window, document, openStudio() {}, client: {
      getState: () => ({ enabled: true, activeSlot: { stage: 'island' } }), toggleCompare() {},
    } })
    document.querySelector('[data-prism-wallpaper-hud-open]')!.addEventListener('click', () => hud.open())
    Object.assign(window, { hud })
  })
  await page.getByRole('button', { name: 'Optics', exact: true }).click()
})
afterEach(async () => { await page?.close() })

it('fits every locale at 390px and leaves the growing native composer usable', async () => {
  await button('adv-toggle').click()
  const measures = await page.evaluate(() => {
    const { hud, optics } = window as any
    const panel = document.getElementById('ag-prism-wp-hud')!
    const errors: string[] = []
    for (const [lang, pack] of Object.entries<any>(optics.HUD_I18N)) {
      hud.setLocale(lang)
      const rect = panel.getBoundingClientRect()
      if (rect.left < 0 || rect.right > innerWidth || rect.top < 0 || panel.scrollWidth > panel.clientWidth
        || rect.bottom > document.querySelector('[data-composer-card]')!.getBoundingClientRect().top) errors.push(lang)
      if (panel.querySelector('.hud-fresnel-pill')!.getAttribute('aria-label') !== pack.title) errors.push(lang)
      const buttons = [...panel.querySelectorAll('button')].filter(b => b.offsetHeight)
      const moodRows = new Set(buttons.filter(b => b.dataset.testid?.includes('mood-')).map(b => b.offsetTop))
      if (moodRows.size !== 1) errors.push(`${lang} wrapped moods`)
      for (const b of buttons) {
        const r = b.getBoundingClientRect()
        if (!b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) || r.width < 32 || r.height < 32
          || b.scrollWidth > b.clientWidth || !(b.getAttribute('aria-label') || b.textContent)) errors.push(`${lang} ${b.dataset.testid}`)
      }
    }
    return { locales: Object.keys(optics.HUD_I18N).length, errors }
  })
  expect(measures).toEqual({ locales: 9, errors: [] })
  await page.locator('[data-composer-card]').evaluate(card => { card.style.height = '215px' })
  await expect.poll(() => root().evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(617)
  await page.getByRole('textbox').focus()
  await page.keyboard.press('Escape')
  expect(await root().isVisible()).toBe(true)
  expect(await page.getByRole('textbox').inputValue()).toBe('Unsent draft')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
})

it('keeps the drawer and close button reachable after a corner drag, resize and reopen', async () => {
  await page.setViewportSize({ width: 1200, height: 720 })
  await expect.poll(() => root().evaluate(el => el.getBoundingClientRect().left)).toBeGreaterThan(500)
  const box = (await root().boundingBox())!
  await page.mouse.move(box.x + 4, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(1198, 718)
  await page.mouse.up()
  await expect.poll(() => root().evaluate(el => el.getBoundingClientRect().bottom)).toBeGreaterThan(700)
  await button('adv-toggle').click()
  const inside = () => root().evaluate(el => {
    const r = el.getBoundingClientRect()
    return r.left >= 7 && r.top >= 7 && r.right <= innerWidth - 7 && r.bottom <= innerHeight - 7
  })
  expect(await inside()).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(inside).toBe(true)
  await button('fold').click()
  await button('expand').click()
  expect(await inside()).toBe(true)
  await button('close').click()
  await page.getByRole('button', { name: 'Optics', exact: true }).click()
  expect(await inside()).toBe(true)
  await button('close').click()
})

it('moves focus locally, skips unavailable comparison and returns to the opener on Escape', async () => {
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))
  await expect.poll(focused).toBe('prism-wp-hud-power')
  await page.keyboard.press('End')
  expect(await focused()).toBe('prism-wp-hud-close')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  expect(await focused()).toBe('prism-wp-hud-expand')
  await page.keyboard.press('Enter')
  expect(await focused()).toBe('prism-wp-hud-fold')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  expect(await focused()).toBe('prism-wp-hud-stage-island')
  await button('depth-sandwich').focus()
  await page.keyboard.press('ArrowRight')
  expect(await focused()).toBe('prism-wp-hud-brand-resonance')
  await page.keyboard.press('Escape')
  expect(await focused()).toBe('prism-wp-hud-adv-toggle')
  await page.keyboard.press('Escape')
  expect(await root().count()).toBe(0)
  expect(await page.locator('[data-prism-wallpaper-hud-open]').evaluate(el => el === document.activeElement)).toBe(true)
})
