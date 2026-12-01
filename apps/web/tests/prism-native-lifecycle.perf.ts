/** Opt-in native Chrome lifecycle checks without Playwright focus or visibility emulation. */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as yaml from 'js-yaml'
import { startDshProcess, REPO_ROOT, type DshProcessHandle } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { compareOrRefreshGolden, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace } from './support.ts'

interface CanvasSample {
  id: number
  kind: string
  connected: boolean
  width: number
  height: number
  draws: number
  resources: number
}

interface RenderSample {
  now: number
  visibility: DocumentVisibilityState
  focused: boolean
  dpr: number
  viewport: number[]
  draft: string | undefined
  composerRetained: boolean
  model: string | null | undefined
  effort: string | null | undefined
  canvases: CanvasSample[]
}

describe('native Prism browser lifecycle', () => {
  let host: DshProcessHandle | undefined
  let child: ChildProcess | undefined
  let exited: Promise<void> | undefined
  let browser: Browser | undefined
  let context: BrowserContext
  let page: Page
  let control: Page
  const errors: string[] = []
  const measurements: Array<{ phase: string; sample: RenderSample }> = []
  const captures = join(REPO_ROOT, '.artifacts', 'prism-native-lifecycle')
  const draft = 'Resident draft through real native tab suspension'
  const sample = async (phase: string): Promise<RenderSample> => {
    const value = await page.evaluate(() => (window as unknown as { prismNativeSample: () => RenderSample }).prismNativeSample())
    measurements.push({ phase, sample: value })
    return value
  }
  const background = (value: RenderSample) => value.canvases.filter(canvas => canvas.connected && canvas.kind === 'home')
  const keyboard = (value: RenderSample) => value.canvases.filter(canvas => canvas.kind === 'keyboard')
  const draws = (value: RenderSample) => value.canvases.reduce((total, canvas) => total + canvas.draws, 0)
  const resources = (value: RenderSample) => value.canvases.reduce((total, canvas) => total + canvas.resources, 0)
  const saveSetting = async (field: string, value: unknown, selector: string) => {
    const pressed = value === false ? 'false' : 'true'
    if (await page.locator(selector).getAttribute('aria-pressed') === pressed) return
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => {
        if (new URL(candidate.url()).pathname !== '/api/settings.mutate') return false
        const request = JSON.parse(candidate.request().postData() ?? 'null') as {
          payload: { ns: string; ops: Array<{ path: string[]; value?: unknown }> }
        }
        return request.payload.ns === 'ui-prism' && request.payload.ops.some(op => op.path[0] === field && op.value === value)
      }),
      page.locator(selector).click(),
    ])
    const result = await response.json() as { result: { ok: boolean; value?: { value: Record<string, unknown> } } }
    expect(response.ok()).toBe(true)
    expect(result.result.ok).toBe(true)
    expect(result.result.value?.value[field]).toEqual(value)
    const saved = yaml.load(readFileSync(join(host!.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>
    expect(saved['ui-prism']?.[field]).toEqual(value)
    await page.waitForFunction(({ selector, pressed }) =>
      document.querySelector(selector)?.getAttribute('aria-pressed') === pressed, { selector, pressed })
  }

  beforeAll(async () => {
    const executable = process.env['PRISM_NATIVE_CHROMIUM_PATH'] ?? chromium.executablePath()
    if (!existsSync(executable)) throw new Error('Install full Playwright Chromium or set PRISM_NATIVE_CHROMIUM_PATH to an installed Chrome executable')
    mkdirSync(captures, { recursive: true })
    host = await startDshProcess({
      useMock: true, useMockGtxProxy: false, themePreference: 'dark', chunkDelayMs: 0,
      uiPrismSeed: { enabled: true, homeGlow: true, homeRipple: true, hostLocalization: 'off',
        effortSliderModule: 'on', effortSliderMaterial: 'crystal', effortMemory: 'off' },
    })
    const profile = join(host.tempRoot, 'native-chromium')
    child = spawn(executable, [
      `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
      '--lang=en-US', '--window-size=1440,1000',
      ...(process.env['PRISM_NATIVE_BROWSER_HEADED'] === '1' ? [] : ['--headless=new']), 'about:blank',
    ], { stdio: 'ignore', windowsHide: true })
    exited = new Promise<void>((resolve) => { child!.once('exit', () => { resolve() }) })
    const portFile = join(profile, 'DevToolsActivePort')
    const deadline = Date.now() + 10_000
    while (!existsSync(portFile)) {
      if (child.exitCode !== null || Date.now() > deadline) throw new Error('Native Chromium did not expose its DevTools port')
      await pause(100)
    }
    const port = readFileSync(portFile, 'utf8').split('\n')[0]
    // Ordinary Playwright contexts emulate focus and can report visible after a genuine tab switch.
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true })
    context = browser.contexts()[0]!
    page = context.pages()[0] ?? await context.newPage()
    page.on('pageerror', (error) => { errors.push(error.message) })
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    await page.addInitScript(() => {
      let composer: HTMLTextAreaElement | null = null
      const live = new Map<object, HTMLCanvasElement>()
      const canvases = new Map<HTMLCanvasElement, number>()
      const paints = new Map<HTMLCanvasElement, number>()
      const track = (canvas: HTMLCanvasElement) => {
        if (canvases.has(canvas)) return
        canvases.set(canvas, canvases.size)
        canvas.addEventListener('webglcontextlost', () => {
          for (const [resource, owner] of live) if (owner === canvas) live.delete(resource)
        })
      }
      for (const original of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
        const prototype = original as unknown as Record<string, (...args: unknown[]) => unknown>
        for (const kind of ['Buffer', 'Program', 'Texture', 'Shader']) {
          const create = `create${kind}`
          const remove = `delete${kind}`
          const make = prototype[create]!
          const drop = prototype[remove]!
          prototype[create] = function (this: WebGLRenderingContext | WebGL2RenderingContext, ...args: unknown[]) {
            const result = Reflect.apply(make, this, args)
            if (result !== null && this.canvas instanceof HTMLCanvasElement) {
              track(this.canvas)
              live.set(result as object, this.canvas)
            }
            return result
          }
          prototype[remove] = function (this: WebGLRenderingContext | WebGL2RenderingContext, ...args: unknown[]) {
            live.delete(args[0] as object)
            return Reflect.apply(drop, this, args)
          }
        }
        for (const name of ['drawArrays', 'drawElements']) {
          const draw = prototype[name]!
          prototype[name] = function (this: WebGLRenderingContext | WebGL2RenderingContext, ...args: unknown[]) {
            if (this.canvas instanceof HTMLCanvasElement) {
              track(this.canvas)
              paints.set(this.canvas, (paints.get(this.canvas) ?? 0) + 1)
            }
            return Reflect.apply(draw, this, args)
          }
        }
      }
      const raster = CanvasRenderingContext2D.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
      for (const name of ['putImageData', 'drawImage', 'fillRect', 'fillText', 'strokeRect']) {
        const draw = raster[name]!
        raster[name] = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
          track(this.canvas)
          paints.set(this.canvas, (paints.get(this.canvas) ?? 0) + 1)
          return Reflect.apply(draw, this, args)
        }
      }
      Object.assign(window, {
        prismNativeSample: () => {
          composer ??= document.querySelector<HTMLTextAreaElement>('[data-composer-root] textarea')
          return {
            now: performance.now(), visibility: document.visibilityState, focused: document.hasFocus(),
            dpr: devicePixelRatio, viewport: [innerWidth, innerHeight],
            draft: document.querySelector<HTMLTextAreaElement>('[data-composer-root] textarea')?.value,
            composerRetained: composer !== null && composer === document.querySelector('[data-composer-root] textarea'),
            model: document.querySelector('[data-testid="model-selector-trigger"]')?.getAttribute('data-model-id'),
            effort: document.querySelector('[data-testid="model-selector-trigger"]')?.getAttribute('data-effort-id'),
            canvases: [...canvases].map(([canvas, id]) => ({
              id, kind: canvas.hasAttribute('data-periodic-gl-canvas') ? 'keyboard'
                : canvas.matches('.ag-cs-brand-glow, .ag-cs-ripple-canvas') ? 'home'
                  : canvas.matches('.ag-cs-prism-rim-cv') ? 'rim'
                    : canvas.matches('.ag-cs-orch-canvas') ? 'effort' : 'other',
              connected: canvas.isConnected, width: canvas.width, height: canvas.height,
              draws: paints.get(canvas) ?? 0, resources: [...live.values()].filter(owner => owner === canvas).length,
            })),
          }
        },
      })
    })
    await page.goto(host.baseUrl)
    await page.bringToFront()
    await connectFreshWorkspace(page, host.workspaceCwd, 'native-lifecycle')
    await page.locator('[data-composer-root] textarea').fill(draft)
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-settings-nav-item="prism"]').click()
    await page.locator('[data-prism-tab="appearance"]').click()
    await saveSetting('targetFps', '60', '[data-prism-target-fps-opt="60"]')
    await page.locator('[data-prism-tab="modules"]').click()
    await saveSetting('periodicPickerMode', 'keyboard3d', '[data-prism-periodic-picker-mode-opt="keyboard3d"]')
    await page.keyboard.press('Escape')
    await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
    const [opened] = await Promise.all([
      context.waitForEvent('page'), page.evaluate(() => { window.open('about:blank', '_blank') }),
    ])
    control = opened
    await control.setContent('<title>Prism native lifecycle control</title><p>Independent control tab</p>')
    await page.bringToFront()
    writeFileSync(join(captures, 'environment.json'), JSON.stringify({ browser: browser.version(),
      headed: process.env['PRISM_NATIVE_BROWSER_HEADED'] === '1', executable,
      chromePid: child.pid, hostPid: host.child.pid, profile }, null, 2))
  })

  afterAll(async () => {
    writeFileSync(join(captures, 'measurements.json'), JSON.stringify({ measurements, errors }, null, 2))
    if (browser !== undefined) {
      const session = await browser.newBrowserCDPSession().catch(() => undefined)
      await session?.send('Browser.close').catch(() => {})
    }
    await Promise.race([exited, pause(5_000)])
    if (child?.exitCode === null) { child.kill(); await exited }
    await host?.stop()
  })

  it('caps foreground home frames and stops actual hidden-tab painting before restoring the draft', async () => {
    await page.mouse.move(500, 300)
    const active = await sample('home-active')
    expect(active.visibility).toBe('visible')
    expect(background(active).length).toBeGreaterThan(0)
    for (let index = 0; index < 8; index++) {
      await page.mouse.move(500 + index * 12, 300)
      await pause(100)
    }
    const capped = await sample('home-capped')
    const glow = (value: RenderSample) => background(value).filter(canvas => canvas.resources > 0)
      .reduce((sum, canvas) => sum + canvas.draws, 0)
    expect(glow(capped) - glow(active)).toBeGreaterThan(0)
    expect(glow(capped) - glow(active)).toBeLessThanOrEqual(Math.ceil((capped.now - active.now) * 60 / 1000) + 2)
    await control.bringToFront()
    await page.waitForFunction(() => document.visibilityState === 'hidden')
    await expect.poll(async () => background(await sample('home-hidden-poll')).every(canvas => canvas.width === 0 && canvas.height === 0),
      { timeout: 5_000 }).toBe(true)
    const hidden = await sample('home-hidden')
    await pause(1_000)
    const settled = await sample('home-hidden-settled')
    expect(settled.visibility).toBe('hidden')
    expect(draws(settled)).toBe(draws(hidden))
    expect(resources(settled)).toBeLessThanOrEqual(resources(capped))
    await page.bringToFront()
    await page.mouse.move(620, 300)
    await expect.poll(async () => draws(await sample('home-resume-poll'))).toBeGreaterThan(draws(settled))
    const resumed = await sample('home-resumed')
    expect(resumed.visibility).toBe('visible')
    expect(resumed.draft).toBe(draft)
    expect([resumed.model, resumed.effort]).toEqual([active.model, active.effort])
    await page.screenshot({ path: join(captures, 'home-resumed.png') })
    expect(errors).toEqual([])
  })

  it('reclaims the actual background 3D picker and releases each resumed renderer on close', async () => {
    for (let cycle = 0; cycle < 3; cycle++) {
      await page.getByTestId('model-selector-trigger').press('Alt+m')
      await page.locator('[data-periodic-gl-canvas]').waitFor()
      await expect.poll(async () => keyboard(await sample(`picker-${cycle}-open-poll`)).some(canvas => canvas.resources > 0)).toBe(true)
      const opened = await sample(`picker-${cycle}-opened`)
      await control.bringToFront()
      await page.waitForFunction(() => document.visibilityState === 'hidden')
      await expect.poll(async () => keyboard(await sample(`picker-${cycle}-hidden-poll`))
        .every(canvas => canvas.resources === 0 && canvas.width === 0 && canvas.height === 0), { timeout: 5_000 }).toBe(true)
      const hidden = await sample(`picker-${cycle}-hidden`)
      await pause(1_000)
      const settled = await sample(`picker-${cycle}-hidden-settled`)
      expect(settled.visibility).toBe('hidden')
      expect(draws(settled)).toBe(draws(hidden))
      await page.bringToFront()
      await expect.poll(async () => keyboard(await sample(`picker-${cycle}-resume-poll`)).some(canvas => canvas.connected && canvas.resources > 0)).toBe(true)
      const resumed = await sample(`picker-${cycle}-resumed`)
      expect(resources(resumed)).toBeLessThanOrEqual(resources(opened))
      expect(resumed.draft).toBe(draft)
      expect([resumed.model, resumed.effort]).toEqual([opened.model, opened.effort])
      if (cycle === 2) await page.screenshot({ path: join(captures, 'picker-resumed.png') })
      await page.keyboard.press('Escape')
      await page.locator('#ag-prism-periodic-picker-root').waitFor({ state: 'detached' })
      const closed = await sample(`picker-${cycle}-closed`)
      expect(keyboard(closed).every(canvas =>
        !canvas.connected && canvas.resources === 0 && canvas.width === 0 && canvas.height === 0)).toBe(true)
    }
    expect(errors).toEqual([])
  })

  it('releases the cursor rim on actual tab suspension and resumes only on visible input', async () => {
    const card = page.locator('[data-composer-card]')
    await card.hover({ position: { x: 20, y: 20 } })
    const visible = await sample('rim-visible')
    const rim = (value: RenderSample) => value.canvases.filter(canvas => canvas.kind === 'rim')
    expect(rim(visible).some(canvas => canvas.width > 0 && canvas.draws > 0)).toBe(true)
    await control.bringToFront()
    await page.waitForFunction(() => document.visibilityState === 'hidden')
    const hidden = await sample('rim-hidden')
    expect(rim(hidden).every(canvas => canvas.width === 0 && canvas.height === 0)).toBe(true)
    // Hidden queued input must not recreate backing after the visibility listener has released it.
    await card.dispatchEvent('pointermove', { clientX: 200, clientY: 300 })
    const queued = await sample('rim-hidden-queued-input')
    expect(rim(queued)).toEqual(rim(hidden))
    await page.bringToFront()
    await card.hover({ position: { x: 40, y: 20 } })
    const resumed = await sample('rim-resumed')
    expect(rim(resumed).some(canvas => canvas.width > 0
      && canvas.draws > (rim(hidden).find(previous => previous.id === canvas.id)?.draws ?? 0))).toBe(true)
    expect(resumed.draft).toBe(draft)
    expect(resumed.composerRetained).toBe(true)
    const lifecycle = [visible, hidden, queued, resumed].map(value => ({
      visibility: value.visibility, composerRetained: value.composerRetained, draft: value.draft,
      model: value.model, effort: value.effort,
      rimBacking: rim(value).filter(canvas => canvas.connected).map(canvas => canvas.width > 0 && canvas.height > 0),
    }))
    await compareOrRefreshGolden(join(REPO_ROOT, 'apps/web/tests/snapshots/prism-native-lifecycle/rim.expected.json'),
      JSON.stringify(lifecycle, null, 2), webSnapshotMode())
    expect(errors).toEqual([])
  })

  it('caps the crystal under pointer bursts, suspends hidden work and preserves the native effort on resume', async () => {
    const trigger = page.getByTestId('model-selector-trigger')
    await trigger.click()
    const panel = page.locator('[data-model-selector-panel]')
    const track = panel.getByRole('slider')
    await track.waitFor()
    await track.press('Home')
    await page.waitForFunction(() => {
      const current = document.querySelector('[data-model-selector-trigger], [data-testid="model-selector-trigger"]')
      return current?.getAttribute('data-effort-id') === 'off'
    })
    const effort = (value: RenderSample) => value.canvases.filter(canvas => canvas.kind === 'effort')
    const paints = (value: RenderSample) => effort(value).reduce((sum, canvas) => sum + canvas.draws, 0)
    await track.hover()
    const active = await sample('effort-active')
    expect(effort(active).some(canvas => canvas.connected && canvas.draws > 0)).toBe(true)
    for (let index = 0; index < 12; index++) {
      await track.dispatchEvent('pointermove', { clientX: 100 + index * 2, clientY: 14 })
      await pause(50)
    }
    const capped = await sample('effort-capped')
    expect(paints(capped)).toBeGreaterThan(paints(active))
    expect(paints(capped) - paints(active)).toBeLessThanOrEqual(Math.ceil((capped.now - active.now) * 60 / 1000) + 2)
    const heldTrack = await track.elementHandle()
    expect(heldTrack).not.toBeNull()
    await control.bringToFront()
    await page.waitForFunction(() => document.visibilityState === 'hidden')
    const hidden = await sample('effort-hidden')
    // The native menu closes on blur; queued input still targets its retired control.
    await heldTrack!.dispatchEvent('pointermove', { clientX: 120, clientY: 14 })
    await pause(500)
    const queued = await sample('effort-hidden-queued-input')
    expect(paints(queued)).toBe(paints(hidden))
    await page.bringToFront()
    await trigger.click()
    await track.hover()
    await expect.poll(async () => paints(await sample('effort-resume-poll'))).toBeGreaterThan(paints(hidden))
    const resumed = await sample('effort-resumed')
    expect([resumed.model, resumed.effort]).toEqual([active.model, active.effort])
    expect(resumed.composerRetained).toBe(true)
    expect(resumed.draft).toBe(draft)
    await panel.screenshot({ path: join(captures, 'effort-resumed.png') })
    await track.press('Escape')
    await panel.waitFor({ state: 'detached' })
    const closed = await sample('effort-closed')
    expect(effort(closed).every(canvas =>
      !canvas.connected && canvas.resources === 0 && canvas.width === 0 && canvas.height === 0)).toBe(true)
    const lifecycle = [active, hidden, queued, resumed, closed].map(value => ({
      visibility: value.visibility, composerRetained: value.composerRetained, draft: value.draft,
      model: value.model, effort: value.effort,
      connected: effort(value).some(canvas => canvas.connected),
      released: effort(value).every(canvas => canvas.resources === 0 && canvas.width === 0 && canvas.height === 0),
    }))
    await compareOrRefreshGolden(join(REPO_ROOT, 'apps/web/tests/snapshots/prism-native-lifecycle/effort.expected.json'),
      JSON.stringify(lifecycle, null, 2), webSnapshotMode())
    expect(errors).toEqual([])
  })

  it('keeps one engine lifetime through six native settings disable/enable cycles', async () => {
    const initial = await sample('cycles-initial')
    for (let cycle = 0; cycle < 6; cycle++) {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-settings-nav-item="general"]').click()
      await saveSetting('enabled', false, '[data-prism-toggle]')
      const disabled = await sample(`cycle-${cycle}-disabled`)
      expect(resources(disabled)).toBe(0)
      expect(disabled.canvases.every(canvas => !canvas.connected && canvas.width === 0 && canvas.height === 0)).toBe(true)
      expect(disabled.composerRetained).toBe(true)
      expect(disabled.draft).toBe(draft)
      await saveSetting('enabled', true, '[data-prism-toggle]')
      await page.keyboard.press('Escape')
      await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
      await page.mouse.move(500 + cycle * 10, 300)
      await expect.poll(async () => background(await sample(`cycle-${cycle}-enabled-poll`)).length).toBeGreaterThan(0)
      const enabled = await sample(`cycle-${cycle}-enabled`)
      expect(background(enabled)).toHaveLength(background(initial).length)
      expect(resources(enabled)).toBeLessThanOrEqual(resources(initial))
      expect(enabled.composerRetained).toBe(true)
      expect(enabled.draft).toBe(draft)
      expect([enabled.model, enabled.effort]).toEqual([initial.model, initial.effort])
    }
    expect(errors).toEqual([])
  })
})
