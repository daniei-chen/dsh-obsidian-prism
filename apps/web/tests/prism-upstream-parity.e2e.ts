/** Built Harness integration for the native model catalog, independent glow, and whale scenery. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import * as yaml from 'js-yaml'
import { startDshProcess, REPO_ROOT, type DshProcessHandle } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { connectFreshWorkspace, newEnglishPage, readEnglishComposerPermission, saveFailureShot } from './support.ts'

interface KeyboardGpuSample {
  resources: number
  draws: number
  canvases: { connected: boolean; width: number; height: number }[]
}

async function measureSurfaceTextContrast(page: Page, backgroundPath: string, selector = '[data-periodic-oled]') {
  const oled = page.locator(selector)
  const labels = await oled.evaluate((el) => {
    const outer = el.getBoundingClientRect()
    return [...el.querySelectorAll('span')].map((node) => {
      const box = node.getBoundingClientRect()
      return {
        text: node.textContent, foreground: getComputedStyle(node).color,
        x: box.x - outer.x, y: box.y - outer.y, width: box.width, height: box.height,
        visibility: node.style.visibility,
      }
    })
  })
  // A background-only capture samples the gradient and transmitted host content without glyph antialiasing.
  await oled.locator('span').evaluateAll((nodes) => {
    for (const node of nodes) node.style.visibility = 'hidden'
  })
  let png: Buffer
  try { png = await oled.screenshot({ scale: 'css', path: backgroundPath }) }
  finally {
    await oled.locator('span').evaluateAll((nodes, previous) => {
      nodes.forEach((node, index) => { node.style.visibility = previous[index] ?? '' })
    }, labels.map(label => label.visibility))
  }
  return await page.evaluate(async ({ base64, labels }) => {
    const bytes = Uint8Array.from(atob(base64), value => value.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    const luminance = (rgb: readonly number[]) => rgb.reduce((sum, value, index) => {
      const channel = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      return sum + channel * [0.2126, 0.7152, 0.0722][index]!
    }, 0)
    return labels.map((label) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = label.foreground
      context.fillRect(0, 0, 1, 1)
      const foreground = [...context.getImageData(0, 0, 1, 1).data].map(value => value / 255)
      let contrast = Infinity
      for (let y = Math.max(0, Math.ceil(label.y)); y < Math.min(canvas.height, label.y + label.height); y += 2) {
        for (let x = Math.max(0, Math.ceil(label.x)); x < Math.min(canvas.width, label.x + label.width); x += 2) {
          const index = (y * canvas.width + x) * 4
          const background = [pixels[index]!, pixels[index + 1]!, pixels[index + 2]!].map(value => value / 255)
          const ink = background.map((value, i) => foreground[i]! * foreground[3]! + value * (1 - foreground[3]!))
          const a = luminance(ink)
          const b = luminance(background)
          contrast = Math.min(contrast, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05))
        }
      }
      return { text: label.text, contrast }
    })
  }, { base64: png.toString('base64'), labels })
}

describe('web e2e: Prism upstream model views and habitat', () => {
  let host: DshProcessHandle
  let browser: Browser
  let page: Page
  const errors: string[] = []
  const settingsWire: unknown[] = []
  const pendingSettingsResponses = new Set<Promise<void>>()
  const captures = join(REPO_ROOT, '.artifacts', 'prism-upstream-parity')

  const openSettings = async (tab: string) => {
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-settings-nav-item="prism"]').click()
    await page.locator(`[data-prism-tab="${tab}"]`).click()
  }
  const closeSettings = async () => {
    await page.keyboard.press('Escape')
    await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
  }
  const saved = () => (yaml.load(readFileSync(join(host.dshHome, 'settings.yaml'), 'utf8')) as Record<string, Record<string, unknown>>)['ui-prism']
  const saveSetting = async (field: string, value: unknown, change: () => Promise<unknown>) => {
    // A durable write can outlive expect.poll's short default; observe its own acknowledgement first.
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => {
        if (new URL(candidate.url()).pathname !== '/api/settings.mutate') return false
        const request = JSON.parse(candidate.request().postData() ?? 'null') as {
          payload: { ns: string; ops: { op: string; path: string[]; value?: unknown }[] }
        }
        return request.payload.ns === 'ui-prism' && request.payload.ops.some(op =>
          op.op === 'set' && op.path.length === 1 && op.path[0] === field && op.value === value)
      }),
      change(),
    ])
    expect(response.ok()).toBe(true)
    const reply = await response.json() as { result: { ok: boolean; value?: { value: Record<string, unknown> } } }
    expect(reply.result.ok).toBe(true)
    expect(reply.result.value?.value[field]).toEqual(value)
    expect(saved()?.[field]).toEqual(value)
  }
  const selectModel = async (model: string, change: () => Promise<unknown>) => {
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => {
        if (new URL(candidate.url()).pathname !== '/api/session.selectModel') return false
        const request = JSON.parse(candidate.request().postData() ?? 'null') as { payload: { model: string } }
        return request.payload.model === model
      }),
      change(),
    ])
    const reply = await response.json() as { result: { ok: boolean } }
    expect(response.ok()).toBe(true)
    expect(reply.result.ok).toBe(true)
    await expect.poll(() => page.getByTestId('model-selector-trigger').getAttribute('data-model-id')).toBe(model)
  }
  const capture = async (name: string) => { await page.screenshot({ path: join(captures, `${name}.png`) }) }
  const dispatchOwnedShortcut = async (key: 'm' | 'Escape', composing: boolean) => {
    await page.evaluate(({ key, composing }) => {
      const event = new KeyboardEvent('keydown', {
        key, altKey: key === 'm', isComposing: composing, bubbles: true, cancelable: true,
      })
      if (!composing) event.preventDefault()
      document.activeElement?.dispatchEvent(event)
    }, { key, composing })
  }
  const preservePickerOnOwnedEscape = async () => {
    for (const composing of [true, false]) {
      await dispatchOwnedShortcut('Escape', composing)
      expect(await page.locator('#ag-prism-periodic-picker-root').count()).toBe(1)
    }
  }

  beforeAll(async () => {
    mkdirSync(captures, { recursive: true })
    host = await startDshProcess({
      useMock: true, useMockGtxProxy: false, themePreference: 'dark', chunkDelayMs: 0,
      uiPrismSeed: { enabled: true, homeRipple: false, homeGlow: true, hostLocalization: 'off', mascotHabitat: 'crystal' },
    })
    browser = await chromium.launch()
    page = await newEnglishPage(browser, 900)
    page.on('request', (request) => {
      const method = new URL(request.url()).pathname
      if (method === '/api/settings.mutate' || method === '/api/session.selectModel') {
        const payload: unknown = JSON.parse(request.postData() ?? 'null')
        settingsWire.push({ at: Date.now(), phase: 'sent', method, request: payload })
      }
    })
    page.on('response', (response) => {
      const method = new URL(response.url()).pathname
      if (!['/api/settings.mutate', '/api/settings.describe', '/api/session.selectModel'].includes(method)) return
      const pending = (async () => {
        const result: unknown = await response.json()
        const request: unknown = JSON.parse(response.request().postData() ?? 'null')
        settingsWire.push({ at: Date.now(), method, status: response.status(), request, result })
      })().catch((error: unknown) => {
        settingsWire.push({ method, captureError: error instanceof Error ? error.message : String(error) })
      })
      pendingSettingsResponses.add(pending)
      void pending.finally(() => { pendingSettingsResponses.delete(pending) })
    })
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('pageerror', (error) => { errors.push(error.message) })
    await page.goto(host.baseUrl)
    await connectFreshWorkspace(page, host.workspaceCwd, 'parity')
    await page.evaluate(() => {
      const records: unknown[] = []
      ;(window as unknown as { prismParityTrace: unknown[] }).prismParityTrace = records
      for (const type of ['dsh:prism:model-state', 'dsh:prism:select-model']) document.addEventListener(type, (event) => {
        const detail = (event as CustomEvent<Record<string, unknown>>).detail
        records.push({ type, at: performance.now(), current: detail['current'], provider: detail['provider'], model: detail['model'],
          effort: detail['effectiveEffort'] ?? detail['reasoningEffort'], locked: detail['locked'], open: detail['open'] })
      }, true)
    })
  })

  afterAll(async () => {
    await Promise.allSettled(pendingSettingsResponses)
    writeFileSync(join(captures, 'settings-wire.json'), JSON.stringify(settingsWire, null, 2))
    await browser?.close()
    await host?.stop()
  })

  it('uses the native live catalog in both views, contains focus, and preserves draft and permission across narrow layouts', async () => {
    onTestFailed(async () => {
      await saveFailureShot(page, 'prism-parity-models-failure')
      writeFileSync(join(captures, 'model-selection-failure-trace.json'), JSON.stringify(await page.evaluate(() =>
        (window as unknown as { prismParityTrace: unknown[] }).prismParityTrace), null, 2))
    })
    const composer = page.locator('[data-composer-root] textarea')
    const trigger = page.getByTestId('model-selector-trigger')
    await expect.poll(() => trigger.getAttribute('data-model-id')).toBe('deepseek-v4-flash')
    await composer.fill('Resident draft across Prism views')
    const permission = await readEnglishComposerPermission(page)
    await trigger.focus()
    for (const composing of [true, false]) {
      await dispatchOwnedShortcut('m', composing)
      expect(await page.locator('#ag-prism-periodic-picker-root').count()).toBe(0)
    }
    const dimensions = []
    for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(viewport)
      await trigger.focus()
      await page.keyboard.press('Alt+m')
      const picker = page.locator('#ag-prism-periodic-picker-root')
      await picker.waitFor()
      expect(await picker.getAttribute('data-picker-mode')).toBe('standard')
      expect(await picker.locator('canvas').count()).toBe(0)
      expect(await picker.locator('[data-periodic-card]').count()).toBe(3)
      await preservePickerOnOwnedEscape()
      const dialog = picker.getByRole('dialog')
      const bounds = await dialog.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(12)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width - 12)
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await picker.locator('[data-periodic-close]').focus()
      await page.keyboard.press('Shift+Tab')
      const buttons = picker.locator('button:enabled')
      expect(await buttons.last().evaluate(el => el === document.activeElement)).toBe(true)
      await page.keyboard.press('Tab')
      expect(await picker.locator('[data-periodic-close]').evaluate(el => el === document.activeElement)).toBe(true)
      dimensions.push({ viewport, bounds })
      await capture(`2d-${viewport.width}`)
      await page.keyboard.press('Escape')
      await picker.waitFor({ state: 'detached' })
      expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true)
    }

    await trigger.press('Alt+m')
    let picker = page.locator('#ag-prism-periodic-picker-root')
    await picker.locator('[data-periodic-card="deepseek-v4-flash"] [data-periodic-effort="high"]').click()
    await expect.poll(() => trigger.getAttribute('data-effort-id')).toBe('high')
    await selectModel('deepseek-v4-pro', () => picker.locator('[data-periodic-card="deepseek-v4-pro"] button').first().click())
    await page.setViewportSize({ width: 1280, height: 720 })
    await openSettings('modules')
    await page.locator('[data-settings-panel]').press('Alt+m')
    expect(await page.locator('#ag-prism-periodic-picker-root').count()).toBe(0)
    expect(await page.locator('[data-settings-panel]').evaluate(el => el.contains(document.activeElement))).toBe(true)
    await saveSetting('periodicPickerMode', 'keyboard3d', () => page.locator('[data-prism-periodic-picker-mode-opt="keyboard3d"]').click())
    await closeSettings()
    await trigger.press('Alt+m')
    picker = page.locator('#ag-prism-periodic-picker-root')
    await picker.locator('[data-periodic-gl-canvas]').waitFor()
    expect(await picker.getAttribute('data-picker-mode')).toBe('keyboard3d')
    await preservePickerOnOwnedEscape()
    await capture('3d-1280')
    await selectModel('deepseek-v4-flash', () => picker.locator('[data-periodic-card="deepseek-v4-flash"] button').first().click())
    expect(await composer.inputValue()).toBe('Resident draft across Prism views')
    expect(await readEnglishComposerPermission(page)).toBe(permission)
    expect(await page.locator('[data-periodic-gl-canvas]').count()).toBe(0)
    writeFileSync(join(captures, 'picker-measurements.json'), JSON.stringify({ dimensions, permission, errors,
      events: await page.evaluate(() => (window as unknown as { prismParityTrace: unknown[] }).prismParityTrace),
    }, null, 2))
    expect(errors).toEqual([])
  })

  it('persists independent home effects and every native scenery control without covering workspace buttons', async () => {
    onTestFailed(async () => {
      await saveFailureShot(page, 'prism-parity-habitat-failure')
      await Promise.allSettled(pendingSettingsResponses)
      writeFileSync(join(captures, 'habitat-failure-state.json'), JSON.stringify({
        saved: saved(), alerts: await page.getByRole('alert').allTextContents(),
        selected: await page.locator('[data-prism-habitat-select]').inputValue(), settingsWire,
        hostLogs: host.getLogs(),
      }, null, 2))
    })
    await openSettings('appearance')
    await saveSetting('homeGlow', false, () => page.locator('[data-prism-home-glow-opt="false"]').click())
    await closeSettings()
    expect(await page.locator('.ag-cs-ripple-host').count()).toBe(0)
    await openSettings('appearance')
    await saveSetting('homeGlow', true, () => page.locator('[data-prism-home-glow-opt="true"]').click())
    await closeSettings()
    await page.locator('.ag-cs-brand-glow').waitFor({ state: 'attached' })
    expect(await page.locator('.ag-cs-ripple-canvas').count()).toBe(0)
    await openSettings('workspace')
    const scenery = page.locator('[data-prism-habitat-select]')
    for (const mode of ['lamp', 'lantern', 'candle', 'campfire', 'crystal', 'starjar', 'cactus', 'hourglass', 'coffee', 'books', 'vinyl', 'off', 'auto']) {
      await saveSetting('mascotHabitat', mode, () => scenery.selectOption(mode))
      if (mode === 'off') expect(await page.locator('.ag-v2-habitat-prop').count()).toBe(0)
      else if (mode === 'auto') expect(await page.locator('.ag-v2-habitat-prop').getAttribute('data-habitat-mode')).not.toBe('auto')
      else await expect.poll(() => page.locator('.ag-v2-habitat-prop').getAttribute('data-habitat-mode')).toBe(mode)
    }
    await saveSetting('mascotHabitat', 'crystal', () => scenery.selectOption('crystal'))
    await closeSettings()
    for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(viewport)
      if (viewport.width <= 600) await expect.poll(() => page.locator('[data-sidebar-root]').getAttribute('data-sidebar-collapsed')).toBe('true')
      await expect.poll(() => page.locator('[data-app-frame]').evaluate(el => el.getAnimations().some(animation => animation.playState === 'running'))).toBe(false)
      await expect.poll(() => page.locator('.ag-v2-habitat-prop').evaluate(el => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth === 24)).toBe(true)
      expect(await page.locator('[data-composer-workspace-row] button').evaluateAll(buttons => buttons.every((button) => {
        const box = button.getBoundingClientRect()
        const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return target === button || button.contains(target)
      }))).toBe(true)
      const prop = await page.locator('.ag-v2-habitat-prop').boundingBox()
      expect(prop).not.toBeNull()
      expect(prop!.x).toBeGreaterThanOrEqual(0)
      expect(prop!.x + prop!.width).toBeLessThanOrEqual(viewport.width)
      await capture(`habitat-${viewport.width}`)
    }
    await page.reload()
    await page.locator('[data-composer-root]').waitFor()
    await expect.poll(() => page.locator('.ag-v2-habitat-prop').getAttribute('data-habitat-mode')).toBe('crystal')
    expect(await page.locator('.ag-cs-ripple-canvas').count()).toBe(0)
    expect(errors).toEqual([])
  })

  it('keeps both model views usable across palettes, short screens, reduced motion and repeated closure', async () => {
    onTestFailed(async () => { await saveFailureShot(page, 'prism-parity-matrix-failure') })
    const trigger = page.getByTestId('model-selector-trigger')
    const records = []
    const contrastFailures = []
    const states = [
      { scheme: 'dark', palette: 'obsidian', preset: 'crystal' },
      { scheme: 'dark', palette: 'warm', preset: 'crystal' },
      { scheme: 'dark', palette: 'host', preset: 'crystal' },
      { scheme: 'light', palette: 'obsidian', preset: 'crystal' },
      { scheme: 'light', palette: 'obsidian', preset: 'alabaster' },
      { scheme: 'light', palette: 'warm', preset: 'crystal' },
      { scheme: 'light', palette: 'host', preset: 'crystal' },
    ] as const
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.locator('[data-composer-root] textarea').fill('Resident draft across Prism views')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => page.locator('html').getAttribute('data-ag-cs-motion')).toBe('off')
    await expect.poll(() => page.locator('.ag-cs-ripple-host').count()).toBe(0)
    for (const state of states) {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-settings-nav-item="general"]').click()
      await page.getByRole('button', { name: state.scheme === 'light' ? 'Light' : 'Dark', exact: true }).click()
      await expect.poll(() => page.locator('html').getAttribute('data-ag-cs-theme')).toBe(state.scheme)
      await page.locator('[data-settings-nav-item="prism"]').click()
      await page.locator('[data-prism-tab="appearance"]').click()
      await saveSetting('palette', state.palette, () => page.locator(`[data-prism-palette-opt="${state.palette}"]`).click())
      await saveSetting('lightPreset', state.preset, () => page.getByRole('button', {
        name: state.preset === 'crystal' ? 'Daylight Crystal' : 'Warm Alabaster', exact: true,
      }).click())
      await closeSettings()
      for (const mode of ['standard', 'keyboard3d']) {
        await openSettings('modules')
        await saveSetting('periodicPickerMode', mode, () => page.locator(`[data-prism-periodic-picker-mode-opt="${mode}"]`).click())
        await closeSettings()
        for (const viewport of [{ width: 1280, height: 720 }, { width: 320, height: 568 }, { width: 320, height: 240 }]) {
          await page.setViewportSize(viewport)
          await trigger.press('Alt+m')
          const picker = page.locator('#ag-prism-periodic-picker-root')
          const dialog = picker.getByRole('dialog')
          await dialog.waitFor()
          const box = await dialog.boundingBox()
          expect(box).not.toBeNull()
          expect(box!.x).toBeGreaterThanOrEqual(12)
          expect(box!.y).toBeGreaterThanOrEqual(12)
          expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width - 12)
          expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height - 12)
          expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
          expect(await picker.locator('canvas').count()).toBe(mode === 'standard' ? 0 : 1)
          const colors = await dialog.evaluate((el) => {
            const style = getComputedStyle(el)
            const context = document.createElement('canvas').getContext('2d')!
            const parse = (value: string) => {
              context.clearRect(0, 0, 1, 1)
              context.fillStyle = value
              context.fillRect(0, 0, 1, 1)
              return [...context.getImageData(0, 0, 1, 1).data].map(v => v / 255) as [number, number, number, number]
            }
            const background = parse(style.backgroundColor)
            const foreground = parse(style.color)
            type Rgb = readonly [number, number, number]
            const channel = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
            const luminance = ([r, g, b]: Rgb) => channel(r) * 0.2126 + channel(g) * 0.7152 + channel(b) * 0.0722
            const blend = ([r, g, b, a]: readonly [number, number, number, number], bg: Rgb): Rgb =>
              [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)]
            const base = document.documentElement.getAttribute('data-ag-cs-theme') === 'light' ? 1 : 0
            const opaqueBackground = blend(background, [base, base, base])
            const opaqueForeground = blend(foreground, opaqueBackground)
            const contrast = (fg: Rgb, bg: Rgb) => {
              const a = luminance(fg)
              const b = luminance(bg)
              return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
            }
            const textSamples = [...el.querySelectorAll('span, button, div')]
              .filter(node => node.childElementCount === 0 && node.textContent?.trim())
              .flatMap((node) => {
                const layers = []
                for (let parent: Element | null = node; parent !== el && parent !== null; parent = parent.parentElement) {
                  const layer = getComputedStyle(parent)
                  // OLED gradients require pixel sampling; solid card and dialog text can use computed colors.
                  if (layer.backgroundImage !== 'none') return []
                  layers.unshift(layer.backgroundColor)
                }
                let bg = opaqueBackground
                for (const layer of layers) bg = blend(parse(layer), bg)
                const fg = blend(parse(getComputedStyle(node).color), bg)
                return [{ text: node.textContent.trim(), contrast: contrast(fg, bg) }]
              })
            return {
              background: style.backgroundColor, foreground: style.color,
              contrast: contrast(opaqueForeground, opaqueBackground), textSamples,
            }
          })
          expect(colors.contrast, `${state.scheme}/${state.palette}/${mode} dialog text contrast`).toBeGreaterThanOrEqual(4.5)
          contrastFailures.push(...colors.textSamples.filter(sample => sample.contrast < 4.5)
            .map(sample => ({ ...state, mode, viewport, ...sample })))
          if (viewport.height !== 240) await capture(`matrix-${state.scheme}-${state.palette}-${state.preset}-${mode}-${viewport.width}`)
          const oledContrast = mode === 'keyboard3d' && viewport.width === 1280
            ? await measureSurfaceTextContrast(page, join(captures, `oled-background-${state.scheme}-${state.palette}-${state.preset}.png`))
            : []
          contrastFailures.push(...oledContrast.filter(sample => sample.contrast < 4.5)
            .map(sample => ({ ...state, mode, viewport, ...sample })))
          const last = picker.locator('button:enabled').last()
          await last.focus()
          await last.scrollIntoViewIfNeeded()
          expect(await last.evaluate((el) => {
            const r = el.getBoundingClientRect()
            return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          })).toBe(true)
          await page.keyboard.press('Tab')
          expect(await picker.locator('button:enabled').first().evaluate(el => el === document.activeElement)).toBe(true)
          await picker.locator('[data-periodic-close]').scrollIntoViewIfNeeded()
          records.push({ ...state, mode, viewport, box, colors, oledContrast })
          await page.keyboard.press('Escape')
          await picker.waitFor({ state: 'detached' })
          expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true)
          expect(await page.locator('[data-periodic-gl-canvas]').count()).toBe(0)
        }
        await page.setViewportSize({ width: 1280, height: 720 })
      }
      await capture(`home-${state.scheme}-${state.palette}-${state.preset}`)
    }
    expect(await page.locator('[data-composer-root] textarea').inputValue()).toBe('Resident draft across Prism views')
    writeFileSync(join(captures, 'matrix-measurements.json'), JSON.stringify({ records, contrastFailures, reducedMotion: true, errors }, null, 2))
    expect(contrastFailures).toEqual([])
    expect(errors).toEqual([])
  })

  it('renders at emulated DPR 2, restores WebGL loss, sleeps after idle and releases resources on repeated close', async () => {
    if (await page.locator('#ag-prism-periodic-picker-root').count() !== 0) await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1280, height: 720 })
    await openSettings('modules')
    await saveSetting('periodicPickerMode', 'keyboard3d', () => page.locator('[data-prism-periodic-picker-mode-opt="keyboard3d"]').click())
    await closeSettings()
    const selectedModel = await page.getByTestId('model-selector-trigger').getAttribute('data-model-id')
    expect(selectedModel).toBeTruthy()
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', reducedMotion: 'reduce',
    })
    await context.addInitScript(() => {
      const live = new Map<object, WebGL2RenderingContext>()
      const canvases = new Set<HTMLCanvasElement>()
      let draws = 0
      const prototype = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
      const operations = [
        ['createBuffer', 'deleteBuffer'], ['createProgram', 'deleteProgram'],
        ['createTexture', 'deleteTexture'], ['createShader', 'deleteShader'],
      ] as const
      for (const [create, remove] of operations) {
        const make = prototype[create]
        const drop = prototype[remove]
        if (!make || !drop) throw new Error(`WebGL instrumentation unavailable: ${create}/${remove}`)
        prototype[create] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
          const value = Reflect.apply(make, this, args)
          if (this.canvas instanceof HTMLCanvasElement && this.canvas.hasAttribute('data-periodic-gl-canvas') && value !== null) {
            live.set(value as object, this)
            if (!canvases.has(this.canvas)) {
              canvases.add(this.canvas)
              const canvas = this.canvas
              canvas.addEventListener('webglcontextlost', () => {
                // A lost context invalidates its resources without invoking JavaScript delete methods.
                for (const [resource, owner] of live) if (owner.canvas === canvas) live.delete(resource)
              })
            }
          }
          return value
        }
        prototype[remove] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
          live.delete(args[0] as object)
          return Reflect.apply(drop, this, args)
        }
      }
      const draw = prototype.drawArrays
      if (!draw) throw new Error('WebGL draw instrumentation unavailable')
      prototype.drawArrays = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        if (this.canvas instanceof HTMLCanvasElement && this.canvas.hasAttribute('data-periodic-gl-canvas')) draws += 1
        return Reflect.apply(draw, this, args)
      }
      Object.assign(window, {
        prismKeyboardGpuSample: () => ({
          resources: live.size, draws,
          canvases: [...canvases].map(canvas => ({ connected: canvas.isConnected, width: canvas.width, height: canvas.height })),
        }),
      })
    })
    const densityPage = await context.newPage()
    const densityErrors: string[] = []
    densityPage.on('pageerror', (error) => { densityErrors.push(error.message) })
    densityPage.on('console', (message) => { if (message.type() === 'error') densityErrors.push(message.text()) })
    onTestFailed(async () => { await saveFailureShot(densityPage, 'prism-parity-density-failure') })
    const sample = () => densityPage.evaluate(() =>
      (window as unknown as { prismKeyboardGpuSample: () => KeyboardGpuSample }).prismKeyboardGpuSample())
    try {
      await densityPage.goto(host.baseUrl)
      const trigger = densityPage.getByTestId('model-selector-trigger')
      await expect.poll(() => trigger.getAttribute('data-model-id')).toBe(selectedModel)
      const cycles = []
      let standby: {
        elapsedMs: number
        asleep: KeyboardGpuSample
        awake: KeyboardGpuSample
        contrast: { text: string | null; contrast: number }[]
      } | undefined
      for (let cycle = 0; cycle < 10; cycle += 1) {
        await trigger.press('Alt+m')
        const picker = densityPage.locator('#ag-prism-periodic-picker-root')
        const canvas = picker.locator('[data-periodic-gl-canvas]')
        await canvas.waitFor()
        const geometry = await canvas.evaluate((el: HTMLCanvasElement) => ({
          cssWidth: el.clientWidth, cssHeight: el.clientHeight, width: el.width, height: el.height, dpr: devicePixelRatio,
        }))
        expect(geometry.dpr).toBe(2)
        expect(geometry.width).toBe(Math.round(geometry.cssWidth * 2))
        expect(geometry.height).toBe(Math.round(geometry.cssHeight * 2))
        expect((await sample()).resources).toBeGreaterThan(0)
        if (cycle === 0) {
          const loss = await canvas.evaluateHandle((el: HTMLCanvasElement) => {
            const extension = el.getContext('webgl2')?.getExtension('WEBGL_lose_context')
            if (!extension) throw new Error('WebGL loss extension unavailable')
            return extension
          })
          await loss.evaluate((extension) =>{  extension.loseContext() })
          await expect.poll(() => sample().then(value => value.resources)).toBe(0)
          await expect.poll(() => picker.locator('canvas:visible').count()).toBe(1)
          expect(await picker.locator('canvas:visible').evaluate((el: HTMLCanvasElement) => el.width > 0 && el.height > 0)).toBe(true)
          await densityPage.screenshot({ path: join(captures, 'dpr2-context-loss.png') })
          await loss.evaluate((extension) =>{  extension.restoreContext() })
          await expect.poll(() => sample().then(value => value.resources)).toBeGreaterThan(0)
          await expect.poll(() => picker.locator('canvas').count()).toBe(1)
          await densityPage.screenshot({ path: join(captures, 'dpr2-context-restored.png') })
          await loss.dispose()
          const before = await sample()
          await densityPage.waitForTimeout(1_200)
          expect((await sample()).draws).toBe(before.draws)
          const idleStart = performance.now()
          const dormant = picker.locator('[data-periodic-gpu-dormant]')
          await dormant.waitFor({ timeout: 25_000 })
          const asleep = await sample()
          expect(asleep.resources).toBe(0)
          expect(asleep.canvases.every(el => el.width === 0 && el.height === 0)).toBe(true)
          expect(asleep.draws).toBe(before.draws)
          const elapsedMs = performance.now() - idleStart
          const contrast = await measureSurfaceTextContrast(densityPage, join(captures, 'dpr2-standby-background.png'), '[data-periodic-gpu-dormant]')
          expect(contrast).toHaveLength(1)
          expect(contrast[0]!.contrast).toBeGreaterThanOrEqual(4.5)
          await densityPage.screenshot({ path: join(captures, 'dpr2-standby.png') })
          await picker.locator('[data-periodic-close]').hover()
          await expect.poll(() => sample().then(value => value.resources)).toBeGreaterThan(0)
          await dormant.waitFor({ state: 'detached' })
          standby = { elapsedMs, asleep, awake: await sample(), contrast }
        }
        await densityPage.keyboard.press('Escape')
        await picker.waitFor({ state: 'detached' })
        const released = await sample()
        expect(released.resources).toBe(0)
        expect(released.canvases.every(el => !el.connected && el.width === 0 && el.height === 0)).toBe(true)
        cycles.push({ cycle, geometry, released })
      }
      writeFileSync(join(captures, 'dpr2-resource-measurements.json'), JSON.stringify({ cycles, standby, errors: densityErrors }, null, 2))
      expect(densityErrors).toEqual([])
    } finally { await context.close() }
  })
})
