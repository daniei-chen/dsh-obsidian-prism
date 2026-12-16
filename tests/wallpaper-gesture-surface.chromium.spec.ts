// SPDX-License-Identifier: GPL-3.0-only
// Offline computed-style checks for the beta.10 wallpaper gesture focus surface.
import { existsSync, readFileSync } from 'node:fs'
import { transform } from 'lightningcss'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const executablePath = [process.env.PRISM_CSS_BROWSER, chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((path): path is string => !!path && existsSync(path))

const code = readFileSync('src/theme/client/ui/PrismSettings.module.css')
const compilable = transform({
  filename: 'src/theme/client/ui/PrismSettings.module.css',
  code,
  cssModules: true,
  minify: true,
})
const css = compilable.code.toString()
const names = Object.fromEntries(Object.entries(compilable.exports ?? {}).map(([key, value]) => [key, value.name]))

describe.skipIf(!executablePath)('wallpaper slider gesture focus surface', () => {
  let browser: Browser
  let page: Page

  beforeAll(async () => { browser = await chromium.launch({ executablePath, headless: true }) }, 30_000)
  afterAll(async () => { await browser?.close() })
  afterEach(async () => { await page?.close() })

  beforeEach(async () => {
    page = await browser.newPage({ offline: true, viewport: { width: 720, height: 800 } })
    await page.setContent(`<!doctype html><html><head><style>
      :root {
        --dsw-alias-bg-base: #f4f7fb;
        --dsw-alias-bg-layer-1: #ffffff;
        --dsw-alias-bg-layer-2: #e9eff8;
        --dsw-alias-border-l1: #dce4ee;
        --dsw-alias-border-l2: #cbd5e1;
        --dsw-alias-brand-primary: #2563eb;
        --dsw-alias-label-primary: #172033;
      }
      ${css}
    </style></head><body>
      <div class="${names.section}" id="section" data-prism-wallpaper-gesture="">
        <div class="${names.settingsContent}">
          <div class="${names.headerCard}" id="header">Header</div>
          <div class="${names.tabPanel}">
            <div class="${names.tabBody}">
              <div class="${names.wbCard}" id="suggester">Suggester</div>
              <div class="${names.wbCard}" id="wallpaper" data-prism-wallpaper-card="">
                <div id="gallery">Gallery</div>
                <div class="${names.wbGrid}">
                  <div class="${names.wallpaperResettableField}" id="opacity" data-prism-ghost-anchor="">
                    <label>Opacity: 0.28</label>
                  </div>
                  <div class="${names.wallpaperResettableField}" id="blur">
                    <label>Blur: 4px</label>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </body></html>`)
  }, 30_000)

  const opacity = (selector: string) => page.locator(selector).evaluate(node => {
    return Number(getComputedStyle(node).opacity)
  })

  it('ghosts unrelated settings and elevates only the active slider plate, then restores them', async () => {
    expect(await opacity('#header')).toBeCloseTo(0.12)
    expect(await opacity('#suggester')).toBeCloseTo(0.12)
    expect(await opacity('#gallery')).toBeCloseTo(0.12)
    expect(await opacity('#blur')).toBeCloseTo(0.12)
    expect(await opacity('#opacity')).toBe(1)
    const plate = await page.locator('#opacity').evaluate(node => {
      const style = getComputedStyle(node)
      return { background: style.backgroundColor, shadow: style.boxShadow, outline: style.outlineWidth }
    })
    expect(plate.background).not.toBe('rgba(0, 0, 0, 0)')
    expect(plate.shadow).not.toBe('none')
    expect(plate.outline).toBe('4px')

    await page.evaluate(() => document.querySelector('#section')!.removeAttribute('data-prism-wallpaper-gesture'))
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#header')!).opacity === '1')
    expect(await opacity('#header')).toBe(1)
    expect(await opacity('#suggester')).toBe(1)
    expect(await opacity('#gallery')).toBe(1)
    expect(await opacity('#blur')).toBe(1)
  })

  it('respects the effective motion-off and reduced-motion guards', async () => {
    await page.evaluate(() => {
      document.documentElement.dataset.agCsMotion = 'off'
      document.querySelector('#section')!.removeAttribute('data-prism-wallpaper-gesture')
    })
    await page.waitForTimeout(30)
    expect(await page.locator('#header').evaluate(node => getComputedStyle(node).transitionDuration)).toBe('0s')
    await page.locator('#section').evaluate(node => node.setAttribute('data-prism-wallpaper-gesture', ''))
    expect(await opacity('#header')).toBeCloseTo(0.12)
    expect(await opacity('#opacity')).toBe(1)
  })
})
