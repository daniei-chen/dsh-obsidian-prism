/** Built Harness integration for the native model catalog, independent glow, and whale scenery. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import * as yaml from 'js-yaml'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { launchPrismBrowser } from '../../../tests/e2e-prism/helpers/browser.ts'
import { startDshProcess, REPO_ROOT, WELCOME_NOTICE_VERSION, type DshProcessHandle } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { compareOrRefreshGolden, launchWebScaffold, seedSession, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, readEnglishComposerPermission, saveFailureShot } from './support.ts'

describe('web e2e: Prism native model catalog and whale habitat', () => {
  let host: DshProcessHandle
  let browser: Browser
  let page: Page
  const errors: string[] = []
  const settingsWire: unknown[] = []
  const pendingSettingsResponses = new Set<Promise<void>>()
  const captures = join(REPO_ROOT, '.artifacts', 'prism-native-whale')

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
  beforeAll(async () => {
    mkdirSync(captures, { recursive: true })
    host = await startDshProcess({
      useMock: true, useMockGtxProxy: false, chunkDelayMs: 0,
      mockPromptTokens: 436_000,
      rawSettingsContent: yaml.dump({
        'ui-onboarding': { welcomeNoticeVersion: WELCOME_NOTICE_VERSION },
        'ui-theme': { preference: 'dark' },
        'ui-prism': { enabled: true, homeRipple: false, homeGlow: true, hostLocalization: 'off', mascotHabitat: 'crystal' },
        'llm-pi-ai': { providers: { 'prism-test-provider': {
          displayName: 'Prism test provider', api: 'openai-completions', baseURL: 'http://127.0.0.1:1/v1',
          models: [{ id: 'prism-test-model', name: 'Prism test model', contextWindow: 32_768, maxTokens: 4_096 }],
        } } },
      }),
    })
    browser = await launchPrismBrowser()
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
  })

  afterAll(async () => {
    await Promise.allSettled(pendingSettingsResponses)
    writeFileSync(join(captures, 'settings-wire.json'), JSON.stringify(settingsWire, null, 2))
    await browser?.close()
    await host?.stop()
  })

  it('selects models through the native catalog and retains the draft and permission', async () => {
    onTestFailed(async () => { await saveFailureShot(page, 'prism-native-models-failure') })
    const composer = page.locator('[data-composer-root] textarea')
    const trigger = page.getByTestId('model-selector-trigger')
    const menu = page.getByTestId('model-selector-panel')
    const option = (id: string) => menu.locator(`[data-model-option][data-model-id="${id}"]`)
    await expect.poll(() => trigger.getAttribute('data-model-id')).toBe('deepseek-v4-flash')
    await composer.fill('Draft across model changes')
    const permission = await readEnglishComposerPermission(page)
    await trigger.press('Alt+m')
    expect(await menu.count()).toBe(0)
    for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 320, height: 240 }]) {
      await page.setViewportSize(viewport)
      await trigger.press('Enter')
      await option('deepseek-v4-flash').waitFor()
      await option('deepseek-v4-pro').waitFor()
      await expect.poll(() => menu.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const viewportBox = el.closest('[data-conversation-scroll]')?.getBoundingClientRect()
        return {
          left: Math.max(0, Math.ceil(Math.max(0, viewportBox?.left ?? 0) - box.left)),
          right: Math.max(0, Math.ceil(box.right - innerWidth)),
          top: Math.max(0, Math.ceil(Math.max(0, viewportBox?.top ?? 0) - box.top)),
          bottom: Math.max(0, Math.ceil(box.bottom - innerHeight)),
        }
      })).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'detached' })
      expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true)
    }
    await page.setViewportSize({ width: 1280, height: 720 })
    await trigger.click()
    await selectModel('deepseek-v4-pro', () => option('deepseek-v4-pro').click())
    await menu.waitFor({ state: 'detached' })
    await trigger.click()
    await menu.locator('[data-model-root-action="model"]').click()
    await menu.locator('[data-provider-option][data-provider-id="prism-test-provider"]').click()
    await selectModel('prism-test-model', () => option('prism-test-model').click())
    await menu.waitFor({ state: 'detached' })
    expect(await composer.inputValue()).toBe('Draft across model changes')
    expect(await readEnglishComposerPermission(page)).toBe(permission)
    await trigger.click()
    await menu.locator('[data-model-root-action="model"]').click()
    await menu.locator('[data-provider-option][data-provider-id="deepseek-official"]').click()
    await selectModel('deepseek-v4-flash', () => option('deepseek-v4-flash').click())
    await menu.waitFor({ state: 'detached' })
    await openSettings('modules')
    expect(await page.locator('[data-prism-periodic-picker-opt], [data-prism-periodic-picker-mode-opt]').count()).toBe(0)
    await closeSettings()
    expect(await page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('periodic-picker')))).toBe(false)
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
      if (mode === 'off') await expect.poll(() => page.locator('[data-composer-card] .ag-v2-habitat-prop').isVisible()).toBe(false)
      else if (mode === 'auto') expect(await page.locator('[data-composer-card] .ag-v2-habitat-prop').getAttribute('data-habitat-mode')).not.toBe('auto')
      else await expect.poll(() => page.locator('[data-composer-card] .ag-v2-habitat-prop').getAttribute('data-habitat-mode')).toBe(mode)
    }
    await saveSetting('mascotHabitat', 'crystal', () => scenery.selectOption('crystal'))
    await closeSettings()
    for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(viewport)
      if (viewport.width <= 600) await expect.poll(() => page.locator('[data-sidebar-root]').getAttribute('data-sidebar-collapsed')).toBe('true')
      await expect.poll(() => page.locator('[data-app-frame]').evaluate(el => el.getAnimations().some(animation => animation.playState === 'running'))).toBe(false)
      await expect.poll(() => page.locator('[data-composer-card] .ag-v2-habitat-prop').evaluate(async (el) => {
        const image = new Image()
        image.src = getComputedStyle(el).backgroundImage.slice(5, -2)
        await image.decode()
        return image.naturalWidth === 24 && image.naturalHeight === 30
      })).toBe(true)
      expect(await page.locator('[data-composer-workspace-row] button').evaluateAll(buttons => buttons.every((button) => {
        const box = button.getBoundingClientRect()
        const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return target === button || button.contains(target)
      }))).toBe(true)
      const prop = await page.locator('[data-composer-card] .ag-v2-habitat-prop').boundingBox()
      expect(prop).not.toBeNull()
      expect(prop!.x).toBeGreaterThanOrEqual(0)
      expect(prop!.x + prop!.width).toBeLessThanOrEqual(viewport.width)
      await capture(`habitat-${viewport.width}`)
    }
    await page.reload()
    await page.locator('[data-composer-root]').waitFor()
    await expect.poll(() => page.locator('[data-composer-card] .ag-v2-habitat-prop').getAttribute('data-habitat-mode')).toBe('crystal')
    expect(await page.locator('.ag-cs-ripple-canvas').count()).toBe(0)
    expect(errors).toEqual([])
  })

  it('lights the native composer scenery in both palettes and holds it still with reduced motion', async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSettings('workspace')
    const scenery = page.locator('[data-prism-habitat-select]')
    await saveSetting('mascotHabitat', 'lamp', () => scenery.selectOption('lamp'))
    await closeSettings()
    const lamp = page.locator('[data-composer-card] .ag-v2-habitat-prop[data-habitat-light="warm"][data-habitat-mode="lamp"]')
    await lamp.waitFor()
    const readLight = () => lamp.evaluate((node) => {
      const readLayer = (pseudo: string) => {
        const css = getComputedStyle(node, pseudo)
        return {
          size: [css.width, css.height], opacity: css.opacity,
          motion: css.animationName === 'none' ? 'static' : 'animated',
          visible: css.backgroundImage.startsWith('radial-gradient('),
        }
      }
      return {
        haloStrength: getComputedStyle(node).getPropertyValue('--ag-prism-ha0').trim(),
        glow: readLayer('::before'), floor: readLayer('::after'),
      }
    })
    const setTheme = async (theme: 'Light' | 'Dark') => {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-settings-nav-item="general"]').click()
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect.poll(() => page.locator('html').getAttribute('data-ag-cs-theme')).toBe(theme.toLowerCase())
      await closeSettings()
    }
    const dark = await readLight()
    await capture('habitat-lamp-dark')
    await setTheme('Light')
    const light = await readLight()
    await capture('habitat-lamp-light')
    expect(dark.glow).toMatchObject({ size: ['48px', '46px'], visible: true, motion: 'static' })
    expect(dark.floor).toMatchObject({ size: ['58px', '8px'], visible: true, motion: 'static' })
    expect(light.glow.motion).toBe('static')
    expect(light.floor.motion).toBe('static')
    expect(Number(light.haloStrength)).toBeGreaterThan(0)
    expect(Number(light.haloStrength)).toBeLessThan(Number(dark.haloStrength))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect.poll(async () => (await readLight()).glow.motion).toBe('animated')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(async () => (await readLight()).floor.motion).toBe('static')
    await openSettings('workspace')
    await saveSetting('mascotHabitat', 'cactus', () => scenery.selectOption('cactus'))
    await closeSettings()
    const cactus = page.locator('[data-composer-card] .ag-v2-habitat-prop[data-habitat-mode="cactus"]')
    expect(await cactus.evaluate(node => getComputedStyle(node, '::before').content)).toBe('none')
    await compareOrRefreshGolden(join(REPO_ROOT, 'apps/web/tests/snapshots/prism-context-details/habitat-light.expected.json'),
      JSON.stringify({ dark, light }, null, 2), webSnapshotMode())
    await setTheme('Dark')
  })

  it('positions the whale from the host sample and keeps numeric context visible in compact mode', async () => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.setViewportSize({ width: 1280, height: 720 })
    const editor = page.locator('[data-composer-root] textarea')
    await editor.fill('Reply with a short greeting')
    await editor.press('Enter')
    const meter = page.locator('[data-ag-prism-pulse-bar] [data-card="context"]')
    await meter.waitFor()
    await page.locator('[data-composer-stop]').waitFor({ state: 'detached' })
    await meter.click()
    const card = page.getByRole('dialog', { name: 'Context Window' })
    const ocean = card.locator('[data-prism-context-ocean]')
    const wave = ocean.locator('[data-prism-context-wave]')
    const whale = ocean.locator('[data-prism-context-whale]')
    const summary = card.locator('strong').first()
    const readDepth = () => ocean.evaluate(el => Number.parseFloat((el as HTMLElement).style.getPropertyValue('--prism-depth')))
    await expect.poll(readDepth).toBeGreaterThanOrEqual(43.6)
    const depth = await readDepth()
    expect(depth).toBeGreaterThanOrEqual(43.6)
    expect(depth).toBeLessThan(44)
    const text = await summary.innerText()
    expect(text).toContain(`${Math.round(depth * 10) / 10}% used`)
    const waveEdge = () => wave.evaluate((el) => {
      const water = el.getBoundingClientRect()
      const stage = el.parentElement!
      return Math.abs(water.width - stage.clientWidth * Number.parseFloat(stage.style.getPropertyValue('--prism-depth')) / 100)
    })
    await expect.poll(waveEdge).toBeLessThan(1)
    const motion = await whale.evaluate((el) => {
      const body = el.querySelector('img')!
      const tail = el.querySelector<HTMLElement>('[data-prism-context-tail]')!
      const arrival = el.getAnimations()[0]!
      const stroke = tail.getAnimations()[0]!
      const arrivalTiming = arrival.effect!.getComputedTiming()
      const strokeTiming = stroke.effect!.getComputedTiming()
      arrival.pause()
      stroke.pause()
      const sample = (progress: number) => {
        arrival.currentTime = (arrivalTiming.delay ?? 0) + Number(arrivalTiming.duration) * progress
        return el.getBoundingClientRect()
      }
      const start = sample(0.15)
      const middle = sample(0.5)
      const end = sample(1)
      const strokeTip = (progress: number) => {
        stroke.currentTime = (strokeTiming.delay ?? 0) + Number(strokeTiming.duration) * progress
        const style = getComputedStyle(tail)
        const tipX = tail.clientWidth * (11 / 128)
        return new DOMMatrix(style.transform).b * (tipX - Number.parseFloat(style.transformOrigin))
      }
      return {
        facesRight: new DOMMatrix(getComputedStyle(body).transform).a < 0,
        swimsRight: start.x < middle.x && middle.x < end.x,
        glide: end.x - start.x,
        dip: Math.abs(start.y - end.y),
        strokeRange: Math.abs(strokeTip(0.35) - strokeTip(0.65)),
      }
    })
    expect(motion.facesRight).toBe(true)
    expect(motion.swimsRight).toBe(true)
    expect(motion.glide).toBeGreaterThan(1)
    expect(motion.glide).toBeLessThan(8)
    expect(motion.dip).toBeLessThan(2)
    expect(motion.strokeRange).toBeGreaterThan(1)
    expect(motion.strokeRange).toBeLessThan(3)
    expect(await waveEdge()).toBeLessThan(1)
    const tools = card.getByRole('button', { name: /^Tool schemas · ~/ })
    await tools.focus()
    const toolEstimate = await tools.getAttribute('aria-label')
    expect(toolEstimate).toMatch(/^Tool schemas · ~[\d.]+[kM]? tok$/)
    expect(await card.locator('[data-ag-pulse-telemetry-left]').innerText()).toBe(toolEstimate)
    await card.screenshot({ path: join(captures, 'context-whale-dark.png') })
    await page.setViewportSize({ width: 320, height: 568 })
    await expect.poll(() => card.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight
        && el.scrollWidth <= el.clientWidth
    })).toBe(true)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const staticScene = await ocean.evaluate(el => el.getAnimations({ subtree: true }).length === 0)
    expect(staticScene).toBe(true)
    expect(await waveEdge()).toBeLessThan(1)
    expect(await whale.evaluate(el => Number.parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.001)
    await card.screenshot({ path: join(captures, 'context-whale-narrow.png') })
    await compareOrRefreshGolden(join(REPO_ROOT, 'apps/web/tests/snapshots/prism-context-details/swim.expected.json'), JSON.stringify({
      facesRight: motion.facesRight, swimsRight: motion.swimsRight, staticWithReducedMotion: staticScene,
    }, null, 2), webSnapshotMode())
    const showWhale = card.getByRole('button', { name: 'Whale view' })
    await showWhale.click()
    await ocean.waitFor({ state: 'detached' })
    expect(await summary.innerText()).toBe(text)
    expect(await showWhale.getAttribute('aria-pressed')).toBe('false')
    await page.keyboard.press('Escape')
    await meter.click()
    expect(await showWhale.getAttribute('aria-pressed')).toBe('false')
    await showWhale.click()
    await ocean.waitFor()
    expect(errors).toEqual([])
  })

  it.each([
    { scenario: 'missing-capacity', sampledModel: 'sampled-without-capacity' },
    { scenario: 'unattributed-sample', sampledModel: '—' },
  ])('keeps sampled usage visible for $scenario', async ({ scenario, sampledModel }) => {
    const fixture = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-context-details')
    const seeded = await launchWebScaffold()
    let replay: Page | undefined
    try {
      await seeded.ctx.settings.mutate(settingsNamespace('ui-prism'), [{ op: 'set', path: ['enabled'], value: true }])
      const id = await seedSession(seeded, readFileSync(join(fixture, `${scenario}.jsonl`), 'utf8'), `prism-${scenario}`)
      replay = await newEnglishPage(browser, 720)
      await replay.goto(seeded.baseUrl)
      const ungrouped = replay.getByRole('treeitem', { name: 'Ungrouped', exact: true })
      if (await ungrouped.getAttribute('aria-expanded') === 'false') await ungrouped.click()
      await replay.locator(`[data-session-row][data-session-id="${id}"]`).click({ timeout: 10_000 })
      await replay.getByText('Sample received.', { exact: true }).waitFor({ timeout: 10_000 })
      await replay.setViewportSize({ width: 390, height: 700 })
      await expect.poll(() => replay!.locator('[data-sidebar-col]').evaluate(node =>
        Math.round(node.getBoundingClientRect().width))).toBe(56)
      const meter = replay.getByRole('button', { name: 'Context Window Context capacity unavailable' })
      await meter.press('Enter', { timeout: 10_000 })
      const card = replay.getByRole('dialog', { name: 'Context Window' })
      await card.waitFor()
      await expect.poll(() => card.evaluate((node) => {
        const rect = node.getBoundingClientRect()
        return rect.top >= 11 && rect.left >= 11 && rect.right <= window.innerWidth - 11
          && rect.bottom <= window.innerHeight - 11
      })).toBe(true)
      const report = {
        summary: await card.locator('strong').first().innerText(),
        knownUsage: await card.getByText('12.4k tok · used').count() === 1,
        sampledModel: await card.getByText('Usage Model', { exact: true }).locator('..').locator('span').last().innerText(),
        cache: await card.locator('[data-card=cache] span').last().innerText(),
        occupancyDecorations: await card.locator('[data-prism-context-ocean], [data-layer-slice], [data-ag-pulse-compact]').count(),
      }
      expect(report).toEqual({
        summary: 'Context capacity unavailable', knownUsage: true, sampledModel, cache: '—', occupancyDecorations: 0,
      })
      await compareOrRefreshGolden(join(fixture, `${scenario}.expected.json`), JSON.stringify(report, null, 2), webSnapshotMode())
      await replay.screenshot({ path: join(captures, `context-${scenario}.png`) })
      await replay.keyboard.press('Escape')
      await card.waitFor({ state: 'detached' })
      expect(await meter.evaluate(node => document.activeElement === node)).toBe(true)
    } catch (error) {
      if (replay !== undefined) await saveFailureShot(replay, `prism-native-${scenario}-failure`)
      throw error
    } finally {
      await replay?.close()
      await seeded.close()
    }
  })
})
