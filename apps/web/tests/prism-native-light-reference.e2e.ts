/** Built native light conversation, effort slider and whale context view. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, Locator, Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import yaml from 'js-yaml'
import { launchPrismBrowser } from '../../../tests/e2e-prism/helpers/browser.ts'
import { startDshProcess, REPO_ROOT, type DshProcessHandle } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { connectFreshWorkspace, newEnglishPage, readEnglishComposerPermission, saveFailureShot } from './support.ts'
import { compareOrRefreshGolden, webSnapshotMode } from './scaffold.ts'

interface HorizonGpuAudit {
  programs: number
  draws: number
  lost: number
  restored: number
  failLink: boolean
}

async function assertMenuSurfaceAndHits(page: Page) {
  const panel = page.locator('[data-model-selector-panel]')
  const paint = await panel.evaluate(el => getComputedStyle(el).backgroundColor)
  expect(paint).toMatch(/^rgb\(/)
  const interactive = panel.getByRole('menuitem').or(panel.getByRole('menuitemradio')).or(panel.getByRole('slider'))
  const hits = await interactive.evaluateAll(nodes => nodes.map((el) => {
    const rect = el.getBoundingClientRect()
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return { role: el.getAttribute('role'), text: el.textContent, hit: el.contains(hit), covering: hit?.tagName }
  }))
  expect(hits.length).toBeGreaterThan(0)
  expect(hits.filter(item => !item.hit)).toEqual([])
  return { paint, hits }
}

describe('web e2e: Prism native light reference surfaces', () => {
  let host: DshProcessHandle
  let browser: Browser
  let page: Page
  const errors: string[] = []
  const captures = join(REPO_ROOT, '.artifacts', 'prism-user-reference-20261130')
  async function populateConversation(): Promise<void> {
    const composer = page.locator('[data-composer-root] textarea')
    await composer.fill('Showcase markdown, tables, alerts, and long TypeScript code')
    await composer.press('Enter')
    await expect.poll(async () => await page.locator('[data-assistant-markdown]').last().innerText(), { timeout: 30_000 })
      .toContain('pnpm run dev:mock')
    await page.locator('[data-composer-stop]').waitFor({ state: 'detached' })
  }

  async function savePrismChoice(button: Locator, field: string, value: string): Promise<void> {
    const saved = () => (yaml.load(readFileSync(join(host.dshHome, 'settings.yaml'), 'utf8')) as
      Record<string, Record<string, unknown>>)['ui-prism']?.[field]
    if (await button.getAttribute('aria-pressed') !== 'true') {
      const [response] = await Promise.all([
        page.waitForResponse((candidate) => {
          if (new URL(candidate.url()).pathname !== '/api/settings.mutate') return false
          const { payload } = candidate.request().postDataJSON() as {
            payload: { ns: string; ops: { op: string; path: string[]; value?: unknown }[] }
          }
          return payload.ns === 'ui-prism' && payload.ops.some(operation =>
            operation.op === 'set' && operation.path.length === 1 && operation.path[0] === field && operation.value === value)
        }),
        button.click(),
      ])
      const reply = await response.json() as { result: { ok: boolean; value?: { value: Record<string, unknown> } } }
      expect(response.ok()).toBe(true)
      expect(reply.result.ok).toBe(true)
      expect(reply.result.value?.value[field]).toBe(value)
      expect(saved()).toBe(value)
    }
    await expect.poll(() => button.getAttribute('aria-pressed')).toBe('true')
  }

  beforeAll(async () => {
    mkdirSync(captures, { recursive: true })
    host = await startDshProcess({
      useMock: true, useMockGtxProxy: false, themePreference: 'light', chunkDelayMs: 0,
      uiPrismSeed: {
        enabled: true, homeLayout: 'classic', palette: 'obsidian', lightPreset: 'crystal',
        homeRipple: true, homeGlow: true, effortSliderModule: 'on', mascotHabitat: 'crystal', hostLocalization: 'off',
        convRipple: 'medium', targetFps: '60',
      },
    })
    browser = await launchPrismBrowser()
    page = await newEnglishPage(browser)
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('pageerror', (error) => { errors.push(error.message) })
    await page.goto(host.baseUrl)
    await connectFreshWorkspace(page, host.workspaceCwd, 'light-reference')
  })

  afterAll(async () => {
    await browser?.close()
    await host?.stop()
  })

  it('keeps both home effects visible when the canvases sleep and reduced motion is requested', async () => {
    onTestFailed(async () => {
      const evidence = await page.evaluate(() => ({
        hasFocus: document.hasFocus(),
        visibility: document.visibilityState,
        blurAttribute: document.documentElement.getAttribute('data-ag-cs-win-blur'),
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      }))
      writeFileSync(join(captures, 'implementation-home-backdrop-failure.json'), JSON.stringify({ evidence, errors }, null, 2))
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    const home = page.locator('.ag-cs-ripple-host')
    const composer = page.locator('[data-composer-root] textarea')
    const draft = 'Native draft above the home background'
    const state = () => home.evaluate((element) => {
      const canvases = [...element.querySelectorAll('canvas')]
      return {
        layers: (getComputedStyle(element).backgroundImage.match(/data:image\/png/g) ?? []).length,
        hasLiveBacking: canvases.some(canvas => canvas.width > 0),
      }
    })
    await composer.fill(draft)
    const resting = { layers: 2, hasLiveBacking: false }
    await expect.poll(state, { timeout: 8_000 }).toEqual(resting)
    const idle = await state()
    const field = home.locator('canvas.ag-cs-ripple-canvas')
    const { sampled: [quietNearby, quietDistant, litNearby, litDistant], pointer, bounds } = await field.evaluate(async (element) => {
      const canvas = element as HTMLCanvasElement
      const hero = canvas.closest('[data-phase="hero"]')!
      const ctx = canvas.getContext('2d')!
      const currentTime = Date.now
      const clock = Math.floor(currentTime() / 500) * 500
      let time = clock
      const bounds = canvas.getBoundingClientRect()
      const target = { x: Math.round(bounds.width / 3), y: Math.round(bounds.height * 0.3) }
      const sampled: number[] = []
      Date.now = () => time
      try {
        hero.dispatchEvent(new PointerEvent('pointermove', { clientX: bounds.x + target.x, clientY: bounds.y + target.y }))
        const pointer = {
          layers: (getComputedStyle(canvas.parentElement!).backgroundImage.match(/data:image\/png/g) ?? []).length,
          hasLiveBacking: canvas.width > 0,
        }
        for (const lit of [false, true]) {
          if (lit) {
            hero.dispatchEvent(new PointerEvent('pointermove', { clientX: bounds.x + target.x, clientY: bounds.y + target.y }))
            time = clock + 200
          } else {
            hero.dispatchEvent(new PointerEvent('pointerleave'))
          }
          for (let frame = 0; frame < 3; frame++) await new Promise(resolve => requestAnimationFrame(resolve))
          const scale = canvas.width / canvas.clientWidth
          for (const shift of [0, 280]) {
            const pixels = ctx.getImageData(Math.round((target.x + shift - 28) * scale), Math.round((target.y - 28) * scale),
              Math.round(56 * scale), Math.round(56 * scale)).data
            let alpha = 0
            for (let i = 3; i < pixels.length; i += 4) alpha += pixels[i]!
            sampled.push(alpha)
          }
        }
        return { sampled, pointer, bounds: bounds.toJSON() as { x: number; y: number; width: number; height: number } }
      } finally {
        Date.now = currentTime
      }
    })
    expect(pointer).toEqual({ layers: 0, hasLiveBacking: true })
    writeFileSync(join(captures, 'implementation-home-pointer-samples.json'), JSON.stringify({
      quietNearby, quietDistant, litNearby, litDistant,
    }, null, 2))
    expect(litNearby!).toBeGreaterThan(quietNearby! * 1.35)
    expect(Math.abs(litDistant! - quietDistant!)).toBeLessThan(quietDistant! * 0.2)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    try {
      await expect.poll(state).toEqual(resting)
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
      await page.setViewportSize({ width: 520, height: 800 })
      await expect.poll(state).toEqual(resting)
      const reduced = await state()
      expect(await composer.inputValue()).toBe(draft)
      const directory = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-home-backdrop')
      const mode = webSnapshotMode()
      if (mode === 'refresh') mkdirSync(directory, { recursive: true })
      await compareOrRefreshGolden(join(directory, 'resting.expected.json'), JSON.stringify({
        idle, pointer, localGlyphLift: true, reduced, draftRetained: await composer.inputValue() === draft,
      }, null, 2), mode)
    } finally {
      await composer.fill('')
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.setViewportSize({ width: 1680, height: 1000 })
    }
  })

  it('keeps the native light conversation, effort interaction and live context card usable', async () => {
    onTestFailed(async () => { await saveFailureShot(page, 'prism-native-light-reference-failure') })
    await populateConversation()
    await page.setViewportSize({ width: 1920, height: 1032 })
    const horizon = page.locator('.ag-cs-conv-aura-host')
    await horizon.waitFor({ timeout: 5000 })
    await expect.poll(() => horizon.locator('canvas').first().evaluate(el => (el as HTMLCanvasElement).width), { timeout: 6000 }).toBe(0)
    expect(await horizon.evaluate(el => getComputedStyle(el).backgroundImage)).not.toBe('none')
    const composerSeat = page.locator('[data-phase="active"] [data-composer-seat]')
    const horizonPaint = await horizon.evaluate(el => getComputedStyle(el).backgroundImage)
    const snapshot = await horizon.evaluate(async (el) => {
      const image = new Image()
      image.src = getComputedStyle(el).backgroundImage.slice(5, -2)
      await image.decode()
      const probe = document.createElement('canvas')
      probe.width = image.naturalWidth
      probe.height = image.naturalHeight
      const context = probe.getContext('2d')!
      context.drawImage(image, 0, 0)
      const data = context.getImageData(0, 0, probe.width, probe.height).data
      let visible = 0
      const colors = new Set<string>()
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! > 0) { visible++; colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`) }
      }
      return { width: probe.width, height: probe.height, visible, colors: colors.size }
    })
    expect(snapshot.width).toBeGreaterThan(0)
    expect(snapshot.visible).toBeGreaterThan(100)
    expect(snapshot.colors).toBeGreaterThan(16)
    expect(await horizon.locator('canvas').count()).toBe(1)
    expect(await composerSeat.evaluate(el => getComputedStyle(el, '::before').backgroundImage)).toBe(horizonPaint)
    expect(await composerSeat.evaluate(el => getComputedStyle(el, '::before').maskImage)).toContain('36px')
    await page.screenshot({ path: join(captures, 'implementation-light-conversation.png') })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => horizon.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('data:image/png')
    expect(await horizon.locator('canvas').first().evaluate(el => (el as HTMLCanvasElement).width)).toBe(0)
    await page.screenshot({ path: join(captures, 'implementation-light-reduced-motion.png') })
    await page.emulateMedia({ reducedMotion: 'no-preference' })

    const trigger = page.getByTestId('model-selector-trigger')
    await trigger.click()
    const panel = page.locator('[data-model-selector-panel]')
    const slider = panel.getByRole('slider')
    await slider.waitFor()
    expect(await panel.locator('[data-effort-material="starfield"]').count()).toBe(1)
    expect(await panel.locator('canvas').count()).toBe(0)
    const tiers = []
    for (const [key, effort, position, stars] of [
      ['Home', 'off', 0, 0], ['ArrowRight', 'low', 1 / 3, 0], ['ArrowRight', 'high', 2 / 3, 11], ['End', 'max', 1, 22],
    ] as const) {
      await slider.press(key)
      await expect.poll(() => trigger.getAttribute('data-effort-id')).toBe(effort)
      await expect.poll(() => panel.getAttribute('aria-busy')).toBe('false')
      const row = panel.locator('[data-effort-material="starfield"]')
      const fill = slider.locator('.ces-fill')
      await expect.poll(() => fill.evaluate((el, fraction) => {
        const track = el.parentElement!.getBoundingClientRect()
        const width = el.getBoundingClientRect().width
        const target = 14 + (track.width - 28) * fraction
        return Math.abs(width - target)
      }, position)).toBeLessThan(1)
      const visibleStars = await slider.locator('.ces-star:not([hidden])').count()
      const filled = await fill.evaluate(el => getComputedStyle(el).visibility === 'visible')
      const glow = await row.getAttribute('data-ces-max') !== null
      expect([filled, glow, visibleStars]).toEqual([effort !== 'off', effort === 'max', stars])
      tiers.push({ effort, filled, glow, visibleStars })
      await panel.screenshot({ path: join(captures, `implementation-effort-${effort}.png`) })
    }
    await compareOrRefreshGolden(join(REPO_ROOT, 'apps/web/tests/snapshots/prism-effort-starfield/tiers.expected.json'),
      JSON.stringify(tiers, null, 2), webSnapshotMode())
    writeFileSync(join(captures, 'implementation-model-effort-starfield-default.aria.md'), `${await panel.ariaSnapshot()}\n`)
    await panel.screenshot({ path: join(captures, 'implementation-model-effort-starfield-default.png') })
    await slider.press('Escape')
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-settings-nav-item="prism"]').click()
    await page.locator('[data-prism-tab="modules"]').click()
    await page.locator('[data-prism-effort-material-opt="crystal"]').click()
    await page.keyboard.press('Escape')
    await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
    await trigger.click()
    await panel.locator('[data-effort-material="crystal"] canvas').waitFor()
    await panel.screenshot({ path: join(captures, 'implementation-model-effort-crystal.png') })
    await slider.press('Escape')
    await panel.waitFor({ state: 'detached' })

    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-settings-nav-item="prism"]').click()
    await page.locator('[data-prism-tab="modules"]').click()
    const starfieldChoice = page.locator('[data-prism-effort-material-opt="starfield"]')
    await starfieldChoice.click()
    await expect.poll(() => starfieldChoice.getAttribute('aria-pressed')).toBe('true')
    await expect.poll(() => {
      const saved = yaml.load(readFileSync(join(host.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>
      return saved['ui-prism']?.['effortSliderMaterial']
    }).toBe('starfield')
    await page.keyboard.press('Escape')
    await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
    await page.reload()
    await trigger.waitFor()
    await trigger.click()
    await slider.waitFor()
    expect(await panel.locator('[data-effort-material="starfield"]').count()).toBe(1)
    expect(await panel.locator('canvas').count()).toBe(0)
    await slider.press('Home')
    await expect.poll(() => slider.getAttribute('aria-valuenow')).toBe('0')
    await slider.press('End')
    await expect.poll(() => trigger.getAttribute('data-effort-id')).toBe('max')
    expect(await panel.locator('.ces-star').count()).toBe(22)
    const trackBounds = await slider.boundingBox()
    expect(trackBounds).not.toBeNull()
    await slider.click({ position: { x: trackBounds!.width - 14, y: 14 } })
    await panel.screenshot({ path: join(captures, 'implementation-model-effort-menu.png') })
    const knobColor = await panel.locator('.ces-knob').evaluate(el => getComputedStyle(el).backgroundColor)
    expect(knobColor).toBe('rgb(255, 255, 255)')
    const effort = await slider.getAttribute('aria-valuetext')
    await slider.press('Escape')
    await panel.waitFor({ state: 'detached' })

    await page.locator('[data-ag-prism-pulse-bar] [data-card="context"]').click()
    const card = page.locator('#context-card[data-prism-context-view="ocean"]')
    await card.waitFor()
    const ocean = card.locator('[data-prism-context-ocean]')
    await ocean.waitFor()
    expect(await card.locator('canvas').count()).toBe(0)
    await expect.poll(() => ocean.locator('img').first().evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(128)
    const depth = await ocean.evaluate(el => Number.parseFloat((el as HTMLElement).style.getPropertyValue('--prism-depth')))
    const used = await card.locator('strong').first().innerText()
    expect(depth).toBeGreaterThan(0)
    expect(used).toContain(depth < 0.05 ? '<0.1%' : `${Math.round(depth * 10) / 10}%`)
    const bounds = await card.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.width).toBeLessThanOrEqual(340)
    expect(bounds!.x).toBeGreaterThanOrEqual(12)
    expect(bounds!.y).toBeGreaterThanOrEqual(12)
    const paint = await card.evaluate((el) => {
      const chip = el.querySelector('[data-card="speed"]')!
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      const rgba = (color: string) => {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
        return [...ctx.getImageData(0, 0, 1, 1).data].map(value => value / 255)
      }
      const composite = (front: number[], back: number[]) => back.slice(0, 3)
        .map((value, i) => front[i]! * front[3]! + value * (1 - front[3]!))
      const barBackground = getComputedStyle(chip.parentElement!).backgroundColor
      const cardBackground = getComputedStyle(el).backgroundColor
      const background = composite(rgba(barBackground), composite(rgba(cardBackground), [1, 1, 1]))
      const ink = composite(rgba(getComputedStyle(chip).color), background)
      const luminance = (color: number[]) => color.reduce((sum, value, i) => {
        const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        return sum + linear * [0.2126, 0.7152, 0.0722][i]!
      }, 0)
      const a = luminance(ink)
      const b = luminance(background)
      return { cardBackground, barBackground, chipContrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }
    })
    expect(paint.chipContrast).toBeGreaterThanOrEqual(4.5)
    expect(paint.cardBackground).toMatch(/^rgb\(/)
    expect(await card.innerText()).not.toContain('0% used · 100% free')
    await card.getByRole('heading', { name: 'Context Window' }).waitFor()
    const cache = card.getByRole('button', { name: /^Cache / })
    const contextCache = await cache.innerText()
    await card.screenshot({ path: join(captures, 'implementation-context-whale.png') })
    await cache.click()
    const speed = page.getByRole('dialog', { name: 'Throughput' })
    await speed.waitFor()
    const contextTrigger = page.locator('[data-ag-prism-pulse-bar] [data-card="context"]')
    expect(await contextTrigger.getAttribute('aria-expanded')).toBe('false')
    expect(await speed.innerText()).toContain(contextCache.split('\n').at(-1))
    await contextTrigger.click()
    await card.waitFor()
    expect(await contextTrigger.getAttribute('aria-expanded')).toBe('true')
    const directory = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-context-details')
    const mode = webSnapshotMode()
    if (mode === 'refresh') mkdirSync(directory, { recursive: true })
    await compareOrRefreshGolden(join(directory, 'navigation.expected.json'), JSON.stringify({
      heading: await card.getByRole('heading').innerText(),
      model: await trigger.getAttribute('data-model-id'),
      cache: contextCache.replace(/\s+/g, ' '),
      whaleViewAfterReopen: await card.getByRole('button', { name: 'Whale view' }).getAttribute('aria-pressed') === 'true',
      calmWaterAtLowUsage: await ocean.getAttribute('data-calm') === '1',
      contextReopened: await contextTrigger.getAttribute('aria-expanded') === 'true',
    }, null, 2), mode)
    writeFileSync(join(captures, 'implementation-measurements.json'), JSON.stringify({
      viewport: page.viewportSize(), dpr: await page.evaluate(() => devicePixelRatio),
      model: await trigger.getAttribute('data-model-id'), effort, effortMaterial: 'starfield', knobColor,
      context: await card.innerText(), bounds, paint, snapshot, errors,
    }, null, 2))
    expect(errors).toEqual([])
  })

  it('retains both effort materials across native palettes and reduced-motion narrow layouts', async () => {
    onTestFailed(async () => {
      await saveFailureShot(page, 'prism-effort-material-matrix-failure')
      writeFileSync(join(captures, 'material-failure-events.json'), JSON.stringify(await page.evaluate(() =>
        (window as unknown as { prismEffortTrace: unknown[] }).prismEffortTrace), null, 2))
    })
    if (await page.locator('[data-assistant-markdown]').count() === 0) await populateConversation()
    await page.evaluate(() => {
      const trace: unknown[] = []
      const traceWindow = window as unknown as { prismEffortTrace: unknown[] }
      traceWindow.prismEffortTrace = trace
      for (const type of ['dsh:prism:model-state', 'dsh:prism:select-model']) document.addEventListener(type, (event) => {
        const detail = (event as CustomEvent<Record<string, unknown>>).detail
        trace.push({ type, at: performance.now(), current: detail['current'], effort: detail['effectiveEffort'],
          selection: detail['reasoningEffort'], locked: detail['locked'], open: detail['open'], pane: detail['pane'] })
      }, true)
      document.addEventListener('keydown', (event) => {
        if (['Home', 'End'].includes(event.key)) trace.push({ type: 'key', key: event.key, at: performance.now(),
          tag: (event.target as Element).tagName, classes: (event.target as Element).className })
      }, true)
    })
    await page.keyboard.press('Escape')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const composer = page.locator('[data-composer-root] textarea')
    const trigger = page.getByTestId('model-selector-trigger')
    const permission = await readEnglishComposerPermission(page)
    const model = await trigger.getAttribute('data-model-id')
    await composer.fill('Resident draft across effort materials')
    const records = []
    for (const state of [
      { scheme: 'dark', palette: 'obsidian', preset: 'crystal' },
      { scheme: 'dark', palette: 'warm', preset: 'crystal' },
      { scheme: 'light', palette: 'obsidian', preset: 'crystal' },
      { scheme: 'light', palette: 'obsidian', preset: 'alabaster' },
    ] as const) {
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-settings-nav-item="general"]').click()
      await page.getByRole('button', { name: state.scheme === 'light' ? 'Light' : 'Dark', exact: true }).click()
      await expect.poll(() => page.locator('html').getAttribute('data-ag-cs-theme')).toBe(state.scheme)
      await page.locator('[data-settings-nav-item="prism"]').click()
      await page.locator('[data-prism-tab="appearance"]').click()
      await savePrismChoice(page.locator(`[data-prism-palette-opt="${state.palette}"]`), 'palette', state.palette)
      await savePrismChoice(page.getByRole('button', {
        name: state.preset === 'crystal' ? 'Daylight Crystal' : 'Warm Alabaster', exact: true,
      }), 'lightPreset', state.preset)
      await page.keyboard.press('Escape')
      for (const material of ['crystal', 'starfield'] as const) {
        await page.locator('[data-settings-trigger]').click()
        await page.locator('[data-settings-nav-item="prism"]').click()
        await page.locator('[data-prism-tab="modules"]').click()
        await savePrismChoice(page.locator(`[data-prism-effort-material-opt="${material}"]`), 'effortSliderMaterial', material)
        await page.keyboard.press('Escape')
        await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
        await trigger.click()
        const panel = page.locator('[data-model-selector-panel]')
        const slider = panel.getByRole('slider')
        await slider.waitFor()
        await expect.poll(() => panel.getAttribute('aria-busy')).toBe('false')
        expect(await panel.locator(`[data-effort-material="${material}"]`).count()).toBe(1)
        expect(await panel.locator('canvas').count()).toBe(material === 'crystal' ? 1 : 0)
        if (material === 'starfield') {
          expect(await panel.locator('.ces-star').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none')
          expect(await panel.locator('.ces-energy-sheen').evaluate(el => getComputedStyle(el).display)).toBe('none')
        }
        await slider.press('Home')
        await slider.press('End')
        await expect.poll(() => panel.getAttribute('aria-busy')).toBe('false')
        await expect.poll(() => trigger.getAttribute('data-effort-id')).toBe('max')
        await expect.poll(() => slider.getAttribute('aria-valuetext')).toBe('Max')
        await slider.press('ArrowLeft')
        expect(await slider.evaluate(el => el === document.activeElement)).toBe(true)
        await slider.press('ArrowRight')
        expect(await slider.evaluate(el => el === document.activeElement)).toBe(true)
        await expect.poll(() => trigger.getAttribute('data-effort-id')).toBe('max')
        if (material === 'starfield') expect(await panel.locator('.ces-star').count()).toBe(22)
        await panel.screenshot({ path: join(captures, `material-${state.scheme}-${state.palette}-${state.preset}-${material}.png`) })
        const surface = await assertMenuSurfaceAndHits(page)
        records.push({ ...state, material, surface, valueColor: await panel.locator('.ces-ag-effort-value').evaluate(el => getComputedStyle(el).color) })
        await slider.press('Escape')
        await expect.poll(() => trigger.evaluate(el => el === document.activeElement)).toBe(true)
        expect(await composer.inputValue()).toBe('Resident draft across effort materials')
        expect(await readEnglishComposerPermission(page)).toBe(permission)
        expect(await trigger.getAttribute('data-model-id')).toBe(model)
      }
    }
    await page.setViewportSize({ width: 320, height: 568 })
    await expect.poll(() => trigger.evaluate((el) => {
      const button = el.getBoundingClientRect()
      const icon = el.querySelector('[data-model-brand-icon]')!.getBoundingClientRect()
      const centered = Math.abs((icon.left + icon.right) - (button.left + button.right)) <= 1
      return { width: button.width, height: button.height, centered }
    })).toEqual({ width: 28, height: 28, centered: true })
    expect(await trigger.getAttribute('aria-label')).toContain('DeepSeek-V4-Flash')
    expect(await trigger.getAttribute('aria-label')).toContain('Max')
    await trigger.click()
    const panel = page.locator('[data-model-selector-panel]')
    await panel.getByRole('slider').waitFor()
    const bounds = await panel.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320)
    expect(bounds!.y).toBeGreaterThanOrEqual(0)
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(568)
    await page.locator('[data-conversation-scroll]').evaluate((el) => { el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight - 120) })
    await page.locator('[data-scroll-to-bottom]').waitFor()
    const narrowSurface = await assertMenuSurfaceAndHits(page)
    expect(await page.locator('[data-composer-seat]').evaluate(el => getComputedStyle(el).zIndex)).toBe('9')
    await page.screenshot({ path: join(captures, 'material-starfield-narrow-320.png') })
    async function checkNativePane(label: RegExp, pane: 'model' | 'effort'): Promise<void> {
      await panel.getByRole('menuitem', { name: label }).click()
      await expect.poll(() => panel.getAttribute('data-model-selector-pane')).toBe(pane)
      await expect.poll(async () => (await panel.boundingBox())!.x).toBeGreaterThanOrEqual(12)
      const paneBounds = await panel.boundingBox()
      expect(paneBounds!.x + paneBounds!.width).toBeLessThanOrEqual(308)
      const scrollBounds = await page.locator('[data-conversation-scroll]').boundingBox()
      expect(paneBounds!.x).toBeGreaterThanOrEqual(scrollBounds!.x + 12)
      expect(await panel.getByRole('menuitemradio').first().evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(rect.left + 4, rect.top + rect.height / 2))
      })).toBe(true)
      await page.keyboard.press('Escape')
      await expect.poll(() => panel.getAttribute('data-model-selector-pane')).toBe('root')
    }
    await checkNativePane(/^Provider/, 'model')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(async () => (await panel.boundingBox())!.x).toBeGreaterThanOrEqual(12)
    await page.setViewportSize({ width: 320, height: 240 })
    await expect.poll(async () => (await panel.boundingBox())!.x).toBeGreaterThanOrEqual(12)
    const shortBounds = await panel.boundingBox()
    expect(shortBounds!.y).toBeGreaterThanOrEqual(0)
    expect(shortBounds!.y + shortBounds!.height).toBeLessThanOrEqual(240)
    expect(await panel.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
    await panel.getByRole('menuitem', { name: /^Provider/ }).focus()
    for (let index = 0; index < await panel.getByRole('menuitemradio').count(); index++) {
      await page.keyboard.press('ArrowDown')
    }
    const lastModel = panel.getByRole('menuitemradio').last()
    expect(await lastModel.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return document.activeElement === el && el.contains(hit)
    })).toBe(true)
    await page.screenshot({ path: join(captures, 'material-starfield-short-320.png') })
    await panel.getByRole('slider').press('Escape')
    await expect.poll(() => page.locator('[data-composer-seat]').evaluate(el => getComputedStyle(el).zIndex)).toBe('7')
    await page.setViewportSize({ width: 320, height: 568 })
    async function setPrismEffortSlider(mode: 'on' | 'off'): Promise<void> {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-settings-nav-item="prism"]').click()
      await page.locator('[data-prism-tab="modules"]').click()
      await page.locator(`[data-prism-effort-slider-opt="${mode}"]`).click()
      await expect.poll(() => {
        const saved = yaml.load(readFileSync(join(host.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>
        return saved['ui-prism']?.['effortSliderModule']
      }).toBe(mode)
      await page.keyboard.press('Escape')
      await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
    }
    await setPrismEffortSlider('off')
    await trigger.click()
    await checkNativePane(/^Effort/, 'effort')
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached' })
    await setPrismEffortSlider('on')
    writeFileSync(join(captures, 'material-matrix.json'), JSON.stringify({ records, bounds, narrowSurface, errors }, null, 2))
    writeFileSync(join(captures, 'material-selection-events.json'), JSON.stringify(await page.evaluate(() =>
      (window as unknown as { prismEffortTrace: unknown[] }).prismEffortTrace), null, 2))
    expect(errors).toEqual([])
  })

  it('defers native horizon restoration while asleep and rebuilds only on wake', async () => {
    onTestFailed(async () => { await saveFailureShot(page, 'prism-native-horizon-restoration-failure') })
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const horizon = page.locator('.ag-cs-conv-aura-host')
    const composer = page.locator('[data-composer-root] textarea')
    const draft = 'Resident draft across native context restoration'
    await composer.fill(draft)
    const backing = () => horizon.locator('canvas').evaluateAll(nodes => nodes.map((node) => {
      const canvas = node as HTMLCanvasElement
      return [canvas.width, canvas.height]
    }))
    await expect.poll(backing).toEqual([[0, 0]])
    await horizon.locator('canvas').first().evaluate((canvas) => {
      const gl = (canvas as HTMLCanvasElement).getContext('webgl2')!
      const loss = gl.getExtension('WEBGL_lose_context')
      if (!loss) throw new Error('WebGL context loss extension is required')
      const audit: HorizonGpuAudit = { programs: 0, draws: 0, lost: 0, restored: 0, failLink: false }
      const createProgram = gl.createProgram.bind(gl)
      const drawArrays = gl.drawArrays.bind(gl)
      const getProgramParameter = gl.getProgramParameter.bind(gl)
      gl.createProgram = () => { audit.programs++; return createProgram() }
      gl.drawArrays = (...args) => { audit.draws++; drawArrays(...args) }
      gl.getProgramParameter = (program, name) => audit.failLink && name === gl.LINK_STATUS
        ? false : getProgramParameter(program, name) as unknown
      canvas.addEventListener('webglcontextlost', () => { audit.lost++ })
      canvas.addEventListener('webglcontextrestored', () => { audit.restored++ })
      Object.assign(window, { prismHorizonGpuAudit: audit, prismHorizonContextLoss: loss })
    })
    const sample = () => page.evaluate(() => (window as unknown as { prismHorizonGpuAudit: HorizonGpuAudit }).prismHorizonGpuAudit)
    const records = []
    const lifecycle = []
    for (const failLink of [false, true, false]) {
      await page.evaluate((fail) => {
        (window as unknown as { prismHorizonGpuAudit: HorizonGpuAudit }).prismHorizonGpuAudit.failLink = fail
      }, failLink)
      const before = await sample()
      const sleepingPaint = await horizon.evaluate(el => getComputedStyle(el).backgroundImage)
      await page.evaluate(() => {
        (window as unknown as { prismHorizonContextLoss: WEBGL_lose_context }).prismHorizonContextLoss.loseContext()
      })
      await expect.poll(async () => (await sample()).lost).toBe(before.lost + 1)
      await page.evaluate(() => {
        (window as unknown as { prismHorizonContextLoss: WEBGL_lose_context }).prismHorizonContextLoss.restoreContext()
      })
      await expect.poll(async () => (await sample()).restored).toBe(before.restored + 1)
      const sleeping = await sample()
      expect(sleeping.programs).toBe(before.programs)
      expect(sleeping.draws).toBe(before.draws)
      expect(await backing()).toEqual([[0, 0]])
      expect(await horizon.evaluate(el => getComputedStyle(el).backgroundImage)).toBe(sleepingPaint)
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await expect.poll(async () => (await sample()).programs).toBe(before.programs + 1)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await expect.poll(backing).toEqual(failLink ? [[0, 0], [0, 0]] : [[0, 0]])
      const staticImage = (await horizon.evaluate(el => getComputedStyle(el).backgroundImage)).includes('data:image/png')
      expect(staticImage).toBe(true)
      expect(await composer.inputValue()).toBe(draft)
      const awake = await sample()
      const contexts = await horizon.locator('canvas').evaluateAll(nodes => nodes.map(node =>
        (node as HTMLCanvasElement).getContext('2d') === null ? 'webgl2' : '2d'))
      lifecycle.push({
        failLink, sleepingPrograms: sleeping.programs - before.programs, sleepingDraws: sleeping.draws - before.draws,
        wakePrograms: awake.programs - sleeping.programs, contexts, backing: await backing(), staticImage,
        draftRetained: await composer.inputValue() === draft,
      })
      records.push({ failLink, before, sleeping, awake })
      await page.screenshot({ path: join(captures, `implementation-restored-${records.length}-${failLink ? '2d' : 'webgl'}.png`) })
    }
    writeFileSync(join(captures, 'implementation-restoration-measurements.json'), JSON.stringify({ records, errors }, null, 2))
    const snapshotDirectory = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-horizon-restoration')
    const mode = webSnapshotMode()
    if (mode === 'refresh') mkdirSync(snapshotDirectory, { recursive: true })
    await compareOrRefreshGolden(join(snapshotDirectory, 'lifecycle.expected.json'), JSON.stringify({
      lifecycle, draft: await composer.inputValue(),
      model: await page.getByTestId('model-selector-trigger').getAttribute('data-model-id'),
      effort: await page.getByTestId('model-selector-trigger').getAttribute('data-effort-id'),
      permission: await readEnglishComposerPermission(page),
    }, null, 2), mode)
    expect(errors).toEqual([])
  })

  it('keeps the native conversation and static spectrum usable without WebGL', async () => {
    onTestFailed(async () => { await saveFailureShot(page, 'prism-native-canvas2d-failure') })
    await page.setViewportSize({ width: 1280, height: 720 })
    const draft = 'Keep this draft through Canvas 2D startup and resize'
    const composer = page.locator('[data-composer-root] textarea')
    await composer.fill(draft)
    await page.addInitScript(() => {
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext')!.value as HTMLCanvasElement['getContext']
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
        if (kind === 'webgl2' || kind === 'webgl' || kind === 'experimental-webgl') return null
        return Reflect.apply(original, this, [kind, options])
      } as typeof original
    })
    await page.reload()
    await expect.poll(() => composer.inputValue()).toBe(draft)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const horizon = page.locator('.ag-cs-conv-aura-host')
    await expect.poll(() => horizon.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('data:image/png')
    const snapshot = await horizon.evaluate(async (el) => {
      const image = new Image()
      image.src = getComputedStyle(el).backgroundImage.slice(5, -2)
      await image.decode()
      const probe = document.createElement('canvas')
      probe.width = image.naturalWidth
      probe.height = image.naturalHeight
      const context = probe.getContext('2d')!
      context.drawImage(image, 0, 0)
      const pixels = context.getImageData(0, 0, probe.width, probe.height).data
      const colors = new Set<number>()
      let visiblePixels = 0
      for (let offset = 0; offset < pixels.length; offset += 4) {
        if (pixels[offset + 3] === 0) continue
        visiblePixels += 1
        colors.add((pixels[offset]! << 16) | (pixels[offset + 1]! << 8) | pixels[offset + 2]!)
      }
      const canvas = el.querySelector('canvas')!
      return {
        cssWidth: el.clientWidth, cssHeight: el.clientHeight, width: probe.width, height: probe.height,
        canvasWidth: canvas.width, canvasHeight: canvas.height, is2D: canvas.getContext('2d') !== null,
        colors: colors.size, visiblePixels,
      }
    })
    expect(snapshot.is2D).toBe(true)
    expect(snapshot.colors).toBeGreaterThan(16)
    expect(snapshot.visiblePixels).toBeGreaterThan(100)
    expect([snapshot.canvasWidth, snapshot.canvasHeight]).toEqual([0, 0])
    await page.screenshot({ path: join(captures, 'implementation-2d-conversation.png') })
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await composer.inputValue()).toBe(draft)
    const trigger = page.getByTestId('model-selector-trigger')
    await trigger.click()
    await page.locator('[data-model-selector-panel]').getByRole('slider').waitFor()
    await assertMenuSurfaceAndHits(page)
    await page.screenshot({ path: join(captures, 'implementation-2d-narrow-menu.png') })
    await page.keyboard.press('Escape')
    await expect.poll(() => horizon.locator('canvas').first().evaluate(el => (el as HTMLCanvasElement).width)).toBe(0)
    expect(await horizon.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('data:image/png')
    expect(await composer.inputValue()).toBe(draft)
    writeFileSync(join(captures, 'implementation-2d-measurements.json'), JSON.stringify({ snapshot, errors }, null, 2))
    expect(errors).toEqual([])
  })

  it('tracks the wrapped native caret and yields to the Chromium IME', async () => {
    onTestFailed(() => saveFailureShot(page, 'prism-native-caret-failure'))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.setViewportSize({ width: 1400, height: 850 })
    const composer = page.locator('[data-composer-root] textarea')
    const draft = 'Draft with wide and narrow glyphs, 中文标点, and wrapping. '.repeat(4)
    await composer.fill(draft)
    await composer.press('Control+Home')
    const before = await composer.evaluate(element => (element as HTMLTextAreaElement).selectionStart)
    expect(before).toBe(0)
    await composer.press('Control+End')
    const caret = page.locator('[data-ag-cs-caret-visible="1"]')
    await caret.waitFor()
    const measure = () => composer.evaluate((element) => {
      const input = element as HTMLTextAreaElement
      const text = input.parentElement!.querySelector('[data-input-mirror]')!.firstChild!
      const range = document.createRange()
      range.setStart(text, input.selectionStart)
      range.collapse(true)
      const target = range.getBoundingClientRect()
      const painted = input.parentElement!.querySelector<HTMLElement>('[data-ag-cs-caret-visible="1"]')
      const drawn = painted?.getBoundingClientRect()
      return { y: target.top, x: target.left, dx: Math.abs(target.left - (drawn?.left ?? -1000)),
        dy: Math.abs(target.top - (drawn?.top ?? -1000)), transform: painted?.style.transform,
        measuredTransform: getComputedStyle(painted ?? input).transform, selection: input.selectionStart,
        hostLeft: input.parentElement!.getBoundingClientRect().left, drawnLeft: drawn?.left }
    })
    await expect.poll(async () => (await measure()).dx).toBeLessThan(2)
    const wide = await measure()
    await page.setViewportSize({ width: 520, height: 800 })
    const narrow = await measure()
    expect(Math.abs(narrow.x - wide.x) + Math.abs(narrow.y - wide.y)).toBeGreaterThan(32)
    try {
      await expect.poll(async () => (await measure()).dx).toBeLessThan(2)
      await expect.poll(async () => (await measure()).dy).toBeLessThan(2)
    } finally {
      const measurements = { wide, narrow, settled: await measure() }
      writeFileSync(join(captures, 'native-caret-measurements.json'), JSON.stringify(measurements, null, 2))
    }
    const cdp = await page.context().newCDPSession(page)
    try {
      await cdp.send('Input.imeSetComposition', { text: '拟', selectionStart: 1, selectionEnd: 1 })
      await expect.poll(() => composer.getAttribute('data-ag-cs-smooth-caret')).toBeNull()
      await cdp.send('Input.insertText', { text: '鲸' })
    } finally {
      await cdp.detach()
    }
    await expect.poll(() => composer.inputValue()).toBe(`${draft}鲸`)
    await caret.waitFor()
    await expect.poll(async () => (await measure()).dx).toBeLessThan(2)
    const directory = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-native-caret')
    const mode = webSnapshotMode()
    if (mode === 'refresh') mkdirSync(directory, { recursive: true })
    const state = { reflowTracksCaret: true, yieldsToIme: true, committedDraft: await composer.inputValue() }
    await compareOrRefreshGolden(join(directory, 'ime.expected.json'), JSON.stringify(state, null, 2), mode)
    await composer.fill('')
  })

  it('keeps context tied to the model that supplied usage until the new model reports', async () => {
    const composer = page.locator('[data-composer-root] textarea')
    const model = page.getByTestId('model-selector-trigger')
    const assistant = page.locator('[data-assistant-markdown]')
    const meter = page.locator('[data-ag-prism-pulse-bar] [data-card="context"]')
    const card = page.getByRole('dialog', { name: 'Context Window' })
    const usageModel = async () => {
      await meter.click()
      const row = card.getByText('Usage Model', { exact: true }).locator('..')
      const value = await row.locator('span').last().innerText()
      await page.keyboard.press('Escape')
      await card.waitFor({ state: 'detached' })
      return value
    }
    const send = async (text: string) => {
      const prior = await assistant.count()
      await composer.fill(text)
      await composer.press('Enter')
      await expect.poll(() => assistant.count(), { timeout: 30_000 }).toBeGreaterThan(prior)
      await page.locator('[data-composer-stop]').waitFor({ state: 'detached' })
    }
    const initial = await model.getAttribute('data-model-id')
    expect(initial).toBe('deepseek-v4-flash')
    await send('Showcase markdown, tables, alerts, and long TypeScript code')
    const beforeSelection = await usageModel()
    await model.click()
    const pro = page.locator('[data-model-selector-panel]').getByRole('menuitemradio', { name: /DeepSeek-V4-Pro/i })
    await pro.click()
    await expect.poll(() => model.getAttribute('data-model-id')).toBe('deepseek-v4-pro')
    await page.keyboard.press('Escape')
    await page.locator('[data-model-selector-panel]').waitFor({ state: 'detached' })
    const afterSelection = await usageModel()
    await send('Continue the example')
    const afterUsage = await usageModel()
    expect([beforeSelection, afterSelection, afterUsage]).toEqual(['deepseek-v4-flash', 'deepseek-v4-flash', 'deepseek-v4-pro'])
    const directory = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-context-details')
    const mode = webSnapshotMode()
    if (mode === 'refresh') mkdirSync(directory, { recursive: true })
    await compareOrRefreshGolden(join(directory, 'usage-model.expected.json'), JSON.stringify({
      beforeSelection, afterSelection, afterUsage,
    }, null, 2), mode)
  }, 90_000)
})
