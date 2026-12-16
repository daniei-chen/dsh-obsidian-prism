// SPDX-License-Identifier: GPL-3.0-only
// Offline paint checks for the packaged transcript mask and the live horizon beneath it.
import { existsSync, readFileSync } from 'node:fs'
import { transform } from 'lightningcss'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const executablePath = [process.env.PRISM_CSS_BROWSER, chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((path): path is string => !!path && existsSync(path))

const code = readFileSync('src/native-layout.css')
const layout = transform({ filename: 'native-layout.css', code, minify: true }).code.toString()
const core = readFileSync('src/theme/client/styles/prism-core.css', 'utf8')

describe.skipIf(!executablePath)('native conversation horizon', () => {
  let browser: Browser, page: Page
  beforeAll(async () => { browser = await chromium.launch({ executablePath, headless: true }) })
  afterAll(async () => { await browser?.close() })
  afterEach(async () => { await page?.close() })

  beforeEach(async () => {
    page = await browser.newPage({ offline: true, viewport: { width: 400, height: 600 }, deviceScaleFactor: 1 })
    await page.setContent(`<!doctype html><html data-ag-cs-style data-ag-prism-native data-ag-cs-theme="light">
      <style>
        body { margin: 0 }
        [data-conversation-scroll] { display: flex; flex-direction: column; height: 600px; overflow-y: auto }
        [data-slot="conversation.session"] { display: contents }
        [data-slot="conversation.session"] > div { flex: none }
        [data-slot="conversation.view"] { height: 1800px; background: red }
        [data-composer-seat] { position: sticky; bottom: 0; flex: none; margin-top: auto; background: white }
        /* rc.2 independent views own their scroll range and put the seat over the viewport. */
        [data-conversation-scroll]:has([data-conversation-composer-overlay]) { position: relative }
        [data-conversation-scroll]:has([data-conversation-composer-overlay]) > [data-composer-seat] { position: absolute; inset-inline: 0 }
        [data-slot="conversation.view"]:has(> [data-conversation-composer-overlay]) { height: var(--dsh-conversation-viewport-height) }
        [data-slot="conversation.view"] > [data-conversation-composer-overlay] { height: 100%; overflow-y: auto }
        [data-composer-card] { width: 240px; margin: auto }
        textarea { display: block; width: 100%; height: 76px; border: 0; padding: 0; background: lime }
      </style>
      <style>${layout}</style><style>${core}</style>
      <body><main data-prism-conversation-surface>
        <div class="ag-cs-conv-aura-host"><canvas class="ag-cs-conv-glow"></canvas></div>
        <section data-phase="active"><div data-conversation-content data-content-phase="active">
          <div data-conversation-scroll style="--dsh-composer-height:96px; --dsh-conversation-viewport-height:600px">
            <div data-slot="conversation.session"><div><div data-slot="conversation.view"></div></div></div>
            <div data-composer-seat><div data-composer-card><textarea data-composer-input>Draft</textarea></div></div>
          </div>
        </div></section>
      </main></body></html>`)
    await paintHorizon('blue')
  })

  async function paintHorizon(color: string) {
    await page.locator('canvas').evaluate((canvas: HTMLCanvasElement, fill: string) => {
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }, color)
  }

  async function sample(scrollTop: number) {
    const position = await page.locator('[data-conversation-scroll]').evaluate(async (scroll, top) => {
      scroll.scrollTop = top
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const seat = scroll.querySelector('[data-composer-seat]')!.getBoundingClientRect()
      return { scrollTop: scroll.scrollTop, seatTop: seat.top }
    }, scrollTop)
    expect(position.scrollTop).toBe(scrollTop)
    // Decode the composited PNG in memory. Sample the exposed gutter and the input at the same depth.
    const png = (await page.screenshot()).toString('base64')
    return page.evaluate(async ({ png, seatTop }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const rgb = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]
      return { seatTop, top: rgb(32, 4), above: rgb(32, seatTop - 4), fade: rgb(32, seatTop + 18),
        beneath: rgb(32, seatTop + 48), bottom: rgb(32, image.height - 1), input: rgb(200, seatTop + 48) }
    }, { png, seatTop: position.seatTop })
  }

  it('gives a focused native card its own surface back when restyling is switched off', async () => {
    const card = page.locator('[data-composer-card]')
    await page.addStyleTag({ content: '[data-composer-card]:focus-within { --ag-cs-composer-bg: white; background: linear-gradient(white, silver) #eff3fa; backdrop-filter: none }' })
    await page.locator('textarea').focus()
    const surface = () => card.evaluate(el => {
      const style = getComputedStyle(el)
      return [style.backgroundColor, style.backgroundImage, style.backdropFilter]
    })
    const native = await surface()
    expect(native[1]).toContain('linear-gradient')
    await page.evaluate(() => document.documentElement.dataset.agCsComposer = 'on')
    expect(await surface()).toEqual(['color(srgb 1 1 1 / 0.78)', 'none', 'blur(8px)'])
    await page.evaluate(() => document.documentElement.dataset.agCsComposer = 'off')
    expect(await surface()).toEqual(native)
    expect(await page.locator('textarea').evaluate(el => el === document.activeElement)).toBe(true)
  })
  it('respects the dark native fill and restores it during route gaps even while the canvas survives', async () => {
    const result = await page.evaluate(() => {
      const root = document.documentElement
      root.dataset.agCsComposer = 'on'
      root.dataset.agCsTheme = 'dark'
      const content = document.querySelector<HTMLElement>('[data-conversation-content]')!
      const card = document.querySelector<HTMLElement>('[data-composer-card]')!
      card.style.setProperty('--ag-cs-composer-bg', 'initial')
      card.style.setProperty('--dsw-specific-input-major', 'rgb(20, 30, 50)')
      const read = () => {
        const style = getComputedStyle(card)
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.fillStyle = style.backgroundColor
        ctx.fillRect(0, 0, 1, 1)
        return { rgba: [...ctx.getImageData(0, 0, 1, 1).data], blur: style.backdropFilter }
      }
      const active = read()
      content.dataset.contentPhase = 'loading'
      const loading = read()
      content.dataset.contentPhase = 'active'
      return { active, loading, restored: read() }
    })
    expect(result.active.blur).toBe('blur(8px)')
    result.active.rgba.forEach((value, i) => expect(Math.abs(value - [20, 30, 50, 199][i]!)).toBeLessThanOrEqual(1))
    expect(result.loading).toEqual({ rgba: [20, 30, 50, 255], blur: 'none' })
    expect(result.restored).toEqual(result.active)
  })
  const red = [255, 0, 0], blue = [0, 0, 255], green = [0, 255, 0]

  it('lets the horizon through the editor surface only for ordinary live chats', async () => {
    await page.evaluate(() => {
      const root = document.documentElement
      root.dataset.agCsComposer = 'on'
      root.style.setProperty('--ag-cs-composer-bg', 'white')
      root.style.setProperty('--ag-cs-sheen', 'linear-gradient(white, white)')
      document.querySelector('textarea')!.style.background = 'transparent'
      const scroll = document.querySelector<HTMLElement>('[data-conversation-scroll]')!
      const height = scroll.querySelector('[data-composer-seat]')!.getBoundingClientRect().height
      scroll.style.setProperty('--dsh-composer-height', `${height}px`)
    })
    const card = page.locator('[data-composer-card]')
    const initial = (await sample(0)).input
    expect(initial[2]).toBeGreaterThan(240)
    expect(initial[1]).toBeGreaterThan(165)
    await paintHorizon('cyan')
    expect((await sample(0)).input[1] - initial[1]).toBeGreaterThan(25)
    const view = page.locator('[data-slot="conversation.view"]')
    const readSurface = () => card.evaluate(el => {
      const style = getComputedStyle(el)
      return [style.backgroundColor, style.backgroundImage, style.backdropFilter]
    })
    const activeSurface = await readSurface()
    await view.evaluate(el => el.setAttribute('data-conversation-composer-overlay', ''))
    expect((await sample(0)).input).toEqual([255, 255, 255])
    const opaque = await readSurface()
    expect(opaque).toEqual(['rgb(255, 255, 255)', expect.stringContaining('linear-gradient'), 'none'])
    await view.evaluate(el => el.removeAttribute('data-conversation-composer-overlay'))
    expect(await readSurface()).toEqual(activeSurface)
    await page.evaluate(() => document.documentElement.dataset.agPrismWallpaper = 'on')
    expect(await readSurface()).toEqual(opaque)
    expect((await sample(0)).input).toEqual([255, 255, 255])
    await page.evaluate(() => { delete document.documentElement.dataset.agPrismWallpaper })
    expect(await readSurface()).toEqual(activeSurface)
    await page.locator('.ag-cs-conv-aura-host').evaluate(el => el.remove())
    expect(await readSurface()).toEqual(opaque)
    expect((await sample(0)).input).toEqual([255, 255, 255])
  })

  it('keeps the fade anchored to the sticky input while scrolling down and back up', async () => {
    for (const top of [0, 540, 1170, 1296, 260]) {
      const pixels = await sample(top)
      expect.soft(pixels, `scrollTop=${top}`).toMatchObject({ seatTop: 504, top: red, above: red, beneath: blue, input: green })
      // At the very bottom the transcript ends at the seat, leaving no overlap to fade.
      if (top < 1296) {
        expect.soft(pixels.fade[0], `red at scrollTop=${top}`).toBeGreaterThan(90)
        expect.soft(pixels.fade[2], `blue at scrollTop=${top}`).toBeGreaterThan(90)
      }
    }
  })

  it('moves the fade with a growing draft and reveals a repainted horizon', async () => {
    expect.soft(await sample(650)).toMatchObject({ seatTop: 504, above: red, beneath: blue, input: green })
    await page.locator('[data-conversation-scroll]').evaluate(scroll => {
      scroll.querySelector('textarea')!.style.height = '148px'
      const height = scroll.querySelector('[data-composer-seat]')!.getBoundingClientRect().height
      scroll.style.setProperty('--dsh-composer-height', `${height}px`)
    })
    await paintHorizon('cyan')
    expect(await sample(650)).toMatchObject({ seatTop: 432, top: red, above: red, beneath: [0, 255, 255], input: green })
  })

  it('leaves the native seat gradient and independent scroll views intact for overlays', async () => {
    const styles = await page.locator('[data-slot="conversation.view"]').evaluate(view => {
      view.setAttribute('data-conversation-composer-overlay', '')
      const seat = document.querySelector('[data-composer-seat]')!
      return [getComputedStyle(view.parentElement!).maskImage, getComputedStyle(seat).backgroundColor]
    })
    expect(styles).toEqual(['none', 'rgb(255, 255, 255)'])
  })

  it('hides the native Inspector launcher in enabled and disabled Prism modes', async () => {
    const result = await page.evaluate(() => {
      const make = (className: string, label: string): HTMLButtonElement => {
        const button = document.createElement('button')
        button.className = className
        button.setAttribute('aria-haspopup', 'menu')
        button.setAttribute('aria-label', label)
        document.body.append(button)
        return button
      }
      const chinese = make('HYtwua_launcher', 'NodeJS 诊断与 Host CPU 采样')
      const english = make('_launcher_1a2bc', 'NodeJS inspector and Host CPU captures')
      const unrelated = make('launcher__control', 'Open settings menu')
      const root = document.documentElement
      const wasNative = root.hasAttribute('data-ag-prism-native')
      root.removeAttribute('data-ag-prism-native')
      try {
        const disabledMode = [chinese, english, unrelated].map(button => getComputedStyle(button).display)
        root.setAttribute('data-ag-prism-native', '')
        const enabledMode = [chinese, english, unrelated].map(button => getComputedStyle(button).display)
        return { disabledMode, enabledMode }
      } finally {
        if (wasNative) root.setAttribute('data-ag-prism-native', '')
        else root.removeAttribute('data-ag-prism-native')
        chinese.remove(); english.remove(); unrelated.remove()
      }
    })
    expect(result).toEqual({
      disabledMode: ['none', 'none', 'inline-block'],
      enabledMode: ['none', 'none', 'inline-block'],
    })
  })

  it('restores the bottom pixels and scroll-linked fade after leaving an independent overlay view', async () => {
    const before = await sample(540)
    expect(before).toMatchObject({ seatTop: 504, top: red, above: red, beneath: blue, bottom: blue, input: green })
    expect(before.fade[0]).toBeGreaterThan(90)
    expect(before.fade[2]).toBeGreaterThan(90)

    const view = page.locator('[data-slot="conversation.view"]')
    const scroll = await view.evaluate(view => {
      const overlay = document.createElement('div')
      overlay.setAttribute('data-conversation-composer-overlay', '')
      const content = document.createElement('div')
      content.style.height = '1800px'
      overlay.append(content)
      view.append(overlay)
      overlay.scrollTop = 360
      return { inner: overlay.scrollTop, outer: view.closest('[data-conversation-scroll]')!.scrollTop }
    })
    expect(scroll).toEqual({ inner: 360, outer: 0 })
    const white = [255, 255, 255]
    expect(await sample(0)).toMatchObject({ seatTop: 504, above: red, beneath: white, bottom: white, input: green })

    await view.locator('[data-conversation-composer-overlay]').evaluate(overlay => overlay.remove())
    expect(await sample(0)).toEqual(before)
    // At the end there is no transcript under the seat. Scrolling back must restore the blend.
    expect(await sample(1296)).toEqual({ ...before, fade: blue })
    expect(await sample(540)).toEqual(before)
  })

  it('leaves the first and last rows intact without a scroll range', async () => {
    await page.locator('[data-slot="conversation.view"]').evaluate(view => { view.style.height = '502px' })
    expect(await page.locator('[data-conversation-scroll]').evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0)
    expect(await sample(0)).toMatchObject({ seatTop: 504, top: red, above: red, beneath: blue, input: green })
  })
})
