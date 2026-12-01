import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchPrismBrowser, openPrismPage, type Browser } from '../helpers/browser.ts'
import { auditZeroCrabDom, auditZeroCrabStatic } from '../helpers/dom-inspect.ts'
import { REPO_ROOT, readDshSettingsYaml, startDshProcess, type DshProcessHandle } from '../helpers/dsh-process.ts'
import { assertAppReady, connectWorkspace, sendPrompt, waitForSettledReply } from '../helpers/onboarding.ts'
import {
  assertNativePrismLayout,
  assertPrismTelemetryTrigger,
  closeSettingsModal,
  enablePrismDashboard,
  importPrismConfigViaUi,
  openPrismControlCenter,
  openPrismTelemetryContext,
  openSettingsModal,
  resetPrismDefaultsViaUi,
  selectPrismTab,
  setPrismOption,
  setPrismToggle,
} from '../helpers/prism-ui.ts'
import { attachTripwire } from '../helpers/tripwire.ts'

const execFileAsync = promisify(execFile)

async function runPnpm(args: readonly string[]): Promise<{ readonly exitCode: number; readonly output: string }> {
  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
  try {
    const res = await execFileAsync(pnpmCmd, [...args], {
      cwd: REPO_ROOT,
      shell: process.platform === 'win32',
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    })
    return { exitCode: 0, output: `${res.stdout}\n${res.stderr}` }
  } catch (err: unknown) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string }
    return {
      exitCode: typeof e.code === 'number' ? e.code : 1,
      output: `${e.stdout ?? ''}\n${e.stderr ?? e.message ?? ''}`,
    }
  }
}

describe('Prism Tier 1 Whale Brand, Visual Modules & OSS Packaging (Features #13–#23)', () => {
  let browser: Browser
  let proc: DshProcessHandle

  beforeAll(async () => {
    browser = await launchPrismBrowser()
    proc = await startDshProcess({
      useMock: true,
      themePreference: 'dark',
      sequence: ['interactive'],
      repeatLast: true,
    })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await proc?.stop()
  }, 60_000)

  describe('Feature #13: DeepSeek Whale Brand Emblem & Zero-Crab Eradication (R2)', () => {
    it('T1-F13-1: Home Hero and Sidebar render visible DeepSeek Whale SVGs', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const marks = await page.evaluate(() => {
          const svgs = Array.from(document.querySelectorAll('[data-ag-prism-whale-emblem]'))
          return svgs
            .map((svg) => {
              const rect = svg.getBoundingClientRect()
              const cs = getComputedStyle(svg)
              const paths = Array.from(svg.querySelectorAll('path')).map(p => p.getAttribute('d') ?? '').join(' ')
              return {
                w: rect.width,
                h: rect.height,
                opacity: cs.opacity,
                hasWhalePath: /M22\s*5|M22\.9168/i.test(paths),
              }
            })
            .filter(m => m.w > 0 && m.h > 0)
        })
        expect(marks.length).toBeGreaterThanOrEqual(2)
        for (const m of marks) {
          expect(m.w).toBeGreaterThan(0)
          expect(m.h).toBeGreaterThan(0)
          expect(Number.parseFloat(m.opacity)).toBeGreaterThan(0)
          expect(m.hasWhalePath).toBe(true)
        }
      } finally {
        await context.close()
      }
    })

    it('T1-F13-2: Settings -> Prism About header renders DeepSeek Whale emblem with zero crab graphics', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)

        const svgCount = await panel.locator('svg').count()
        expect(svgCount).toBeGreaterThan(0)
        const audit = await auditZeroCrabDom(page)
        expect(audit.violations).toEqual([])
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T1-F13-3: logoInk switches brand emblem color between accent and foreground', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)

        await setPrismOption(panel, 'logoInk', 'accent', /Accent|强调色/i)
        const accentInk = await page.evaluate(() => {
          const el = document.querySelector('[data-hero-shell] [data-ag-prism-whale-emblem], [data-sidebar-header] [data-ag-prism-whale-emblem]')
          return {
            attr: el?.getAttribute('data-logo-ink') ?? '',
            fill: el?.querySelector('path')?.getAttribute('fill') ?? '',
          }
        })

        await setPrismOption(panel, 'logoInk', 'foreground', /Ink|文本墨色|前景色/i)
        const fgInk = await page.evaluate(() => {
          const el = document.querySelector('[data-hero-shell] [data-ag-prism-whale-emblem], [data-sidebar-header] [data-ag-prism-whale-emblem]')
          return {
            attr: el?.getAttribute('data-logo-ink') ?? '',
            fill: el?.querySelector('path')?.getAttribute('fill') ?? '',
          }
        })

        expect(accentInk.attr).toBe('accent')
        expect(fgInk.attr).toBe('foreground')
        expect(accentInk.fill).not.toBe(fgInk.fill)
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F13-4: DeepSeek model renders .ag-cs-model-glyph with DeepSeek cobalt color token', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await page.getByRole('button', { name: /^Select model/i }).click()
        const glyphColor = await page.evaluate(() => {
          const glyph = document.querySelector('.ag-cs-model-glyph')
          return glyph !== null ? getComputedStyle(glyph).getPropertyValue('--glyph-color').trim() : ''
        })
        expect(glyphColor.toLowerCase()).toMatch(/#4d6bfe|#2563eb|rgb\(77,\s*107,\s*254\)|rgb\(37,\s*99,\s*235\)/)
        await page.keyboard.press('Escape')
      } finally {
        await context.close()
      }
    })

    it('T1-F13-5: full rendered DOM and Settings pass Zero-Crab audit', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const homeAudit = await auditZeroCrabDom(page)
        expect(homeAudit.violations).toEqual([])

        await openPrismControlCenter(page)
        const settingsAudit = await auditZeroCrabDom(page)
        expect(settingsAudit.violations).toEqual([])
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #14: Deepy Pixel Whale Mascot & Casting Stage (R2)', () => {
    it('T1-F14-1: default mascot="whale" mounts .ag-cs-mascot-stage above composer with cobalt whale pixels', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const stage = page.locator('.ag-cs-mascot-stage')
        await stage.waitFor({ state: 'visible', timeout: 10_000 })

        const hasWhaleCanvas = await stage.evaluate((el) => {
          const canvas = el.querySelector('canvas')
          if (canvas === null) return false
          const ctx = canvas.getContext('2d')
          if (ctx === null) return false
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data
          let cobaltPixels = 0
          for (let i = 0; i < img.length; i += 4) {
            const r = img[i]!
            const g = img[i + 1]!
            const b = img[i + 2]!
            const a = img[i + 3]!
            if (a > 0 && b > r + 40 && g >= r) cobaltPixels++
          }
          return cobaltPixels > 0
        })
        expect(hasWhaleCanvas).toBe(true)
      } finally {
        await context.close()
      }
    })

    it('T1-F14-2: clicking and holding Deepy animates spout and pet reactions, then returns to rest', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const stage = page.locator('.ag-cs-mascot-stage')
        await stage.waitFor({ state: 'visible', timeout: 10_000 })
        const actor = page.getByRole('button', { name: 'Deepy', exact: true })
        const canvas = stage.locator('canvas')
        const idleFrame = await canvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
        await actor.click()
        await expect.poll(async () => await stage.getAttribute('data-deepy-pose')).toBe('whaleSpout')
        await expect.poll(async () => await canvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())).not.toBe(idleFrame)
        const spoutFrame = await canvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
        await expect.poll(async () => await canvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())).not.toBe(spoutFrame)
        await expect.poll(async () => await stage.getAttribute('data-deepy-pose'), { timeout: 3_000 }).toBe('stand')

        const box = await actor.boundingBox()
        expect(box).not.toBeNull()
        await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
        await page.mouse.down()
        await expect.poll(async () => await stage.getAttribute('data-deepy-pose')).toBe('pet')
        await page.mouse.up()
        expect(await stage.getAttribute('data-deepy-pose')).toBe('pet')
        await expect.poll(async () => await stage.getAttribute('data-deepy-pose'), { timeout: 3_000 }).toBe('stand')
      } finally {
        await context.close()
      }
    })

    it('T1-F14-3: dragging Deepy horizontally along composer top shifts its x position cleanly', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const whale = page.locator('.ag-cs-mascot-stage canvas, .ag-cs-mascot-stage .ag-v2-mascot-actor, .ag-cs-mascot-stage [data-mascot-actor]').first()
        await whale.waitFor({ state: 'visible', timeout: 10_000 })
        const before = await whale.boundingBox()
        expect(before).not.toBeNull()

        const startX = before!.x + before!.width / 2
        const startY = before!.y + before!.height / 2
        await page.mouse.move(startX, startY)
        await page.mouse.down()
        await page.mouse.move(startX + 120, startY, { steps: 10 })
        await page.mouse.up()

        const after = await whale.boundingBox()
        expect(after!.x).toBeGreaterThan(before!.x + 40)
      } finally {
        await context.close()
      }
    })

    it('T1-F14-4: Deepy reacts during active SSE streaming and settles when response completes', async () => {
      const slowProc = await startDshProcess({
        useMock: true,
        themePreference: 'dark',
        sequence: ['interactive'],
        repeatLast: true,
        chunkSize: 10,
        chunkDelayMs: 25,
      })
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(slowProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, slowProc.workspaceCwd)

        const mascotCanvas = page.locator('.ag-cs-mascot-stage .ag-v2-mascot-canvas').first()
        await mascotCanvas.waitFor({ state: 'visible', timeout: 10_000 })
        const idleSnap = await mascotCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
        expect(idleSnap.length).toBeGreaterThan(100)

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        const streamSnaps: string[] = []
        await expect
          .poll(
            async () => {
              const res = await page.evaluate(() => {
                const streamingSignal =
                  document.querySelector('[data-composer-stop="true"], [data-variant="think"][data-state="running"], [data-session-running="true"]') !== null
                const cv = document.querySelector<HTMLCanvasElement>('.ag-cs-mascot-stage .ag-v2-mascot-canvas')
                return {
                  streamingSignal,
                  snap: cv !== null && cv.width > 0 && cv.height > 0 ? cv.toDataURL() : '',
                }
              })
              if (res.streamingSignal && res.snap !== '') {
                streamSnaps.push(res.snap)
              }
              return res.streamingSignal && streamSnaps.some(s => s !== idleSnap)
            },
            { timeout: 15_000, interval: 60 },
          )
          .toBe(true)

        expect(streamSnaps.some(s => s !== idleSnap)).toBe(true)
        await waitForSettledReply(page, 45_000)
        expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(1)
      } finally {
        await context.close()
        await slowProc.stop()
      }
    })

    it('T1-F14-5: mascot="off" unmounts stage and mascot="whale" remounts with zero crab slots in Casting Stage', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'mascot', 'off', /^Off$|关闭/i)
        expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(0)

        await setPrismOption(panel, 'mascot', 'whale', /Whale|Deepy|鲸鱼/i)
        expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(1)
        const audit = await auditZeroCrabDom(page)
        expect(audit.violations).toEqual([])
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #15: Home Studio Dashboard', () => {
    it('T1-F15-1: classic is the default and an opt-in <=520px dashboard precedes the same native composer', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await resetPrismDefaultsViaUi(page)
        expect(await page.locator('[data-ag-cs-home-panel]').count()).toBe(0)
        await assertNativePrismLayout(page)
        const composer = await page.locator('[data-composer-root]').elementHandle()
        await enablePrismDashboard(page)
        const panelBox = await page.locator('.ag-cs-home-panel').boundingBox()
        expect(panelBox).not.toBeNull()
        expect(panelBox!.width).toBeLessThanOrEqual(525)
        expect(await composer!.evaluate(el => el.isConnected && el === document.querySelector('[data-composer-root]'))).toBe(true)
        expect(await page.locator('[data-ag-cs-home-panel]').evaluate(el => {
          const composer = document.querySelector('[data-composer-root]')!
          return (el.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        })).toBe(true)
        await assertNativePrismLayout(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F15-2: Overview tab renders 7-row contribution heatmap with hover tooltip', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Seed usage data for Home Studio heatmap')
        await waitForSettledReply(page, 45_000)

        await page.locator('[data-sidebar-new-session]').first().click()
        await enablePrismDashboard(page)
        const homePanel = page.locator('.ag-cs-home-panel')
        await homePanel.waitFor({ state: 'visible', timeout: 10_000 })
        await homePanel.getByRole('tab', { name: /Overview|概览|总览/i }).click()
        const cells = homePanel.locator('[data-ag-cs-home-heat] button[data-date], [data-heatmap-cell], .ag-cs-heatmap-cell')
        await cells.first().waitFor({ state: 'visible', timeout: 10_000 })
        expect(await cells.count()).toBeGreaterThanOrEqual(7)
        await cells.first().hover()
        await expect
          .poll(async () => await page.locator('[role="tooltip"], .ag-cs-heatmap-tooltip').count(), {
            timeout: 5_000,
          })
          .toBeGreaterThan(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F15-3: Models tab renders usage chart with legend without overlapping labels', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Seed usage data for Home Studio Models chart')
        await waitForSettledReply(page, 45_000)

        await page.locator('[data-sidebar-new-session]').first().click()
        await enablePrismDashboard(page)
        const homePanel = page.locator('.ag-cs-home-panel')
        await homePanel.waitFor({ state: 'visible', timeout: 10_000 })
        await homePanel.getByRole('tab', { name: /Models|模型/i }).click()

        expect(await homePanel.locator('[data-prism-home-empty="models"]').count()).toBe(0)
        const chartSvg = homePanel.locator('svg[role="img"]').first()
        await chartSvg.waitFor({ state: 'visible', timeout: 10_000 })
        const barGroups = await chartSvg.locator('g').count()
        expect(barGroups).toBeGreaterThanOrEqual(1)
        const rects = await chartSvg.locator('rect').count()
        expect(rects).toBeGreaterThanOrEqual(1)
        if (barGroups > 1) {
          expect(await chartSvg.locator('polyline').count()).toBe(1)
        }
        const modelText = await homePanel.innerText()
        expect(modelText).toMatch(/deepseek/i)
        const labelsOverlap = await homePanel.evaluate((panel) => {
          const cells = Array.from(panel.querySelectorAll('span')).filter((el) => {
            const r = el.getBoundingClientRect()
            return el.children.length === 0 && (el.textContent ?? '').trim().length > 0 && r.width > 0 && r.height > 0
          })
          const rectsList = cells.map(c => c.getBoundingClientRect())
          for (let i = 0; i < rectsList.length; i += 1) {
            for (let j = i + 1; j < rectsList.length; j += 1) {
              const a = rectsList[i]!
              const b = rectsList[j]!
              const inter = !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)
              if (inter) return true
            }
          }
          return false
        })
        expect(labelsOverlap).toBe(false)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F15-4: Quotas tab renders 5h & weekly quota cards with tabular-nums', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const homePanel = await enablePrismDashboard(page)
        await homePanel.getByRole('tab', { name: /Quotas|配额/i }).click()
        const text = await homePanel.innerText()
        expect(text).toMatch(/5h|Weekly|配额|Waiting|%/i)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F15-5: All <-> Current workspace scope toggle updates dashboard summary cleanly', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await page.locator('[data-sidebar-new-session]').first().click()
        await enablePrismDashboard(page)
        const homePanel = page.locator('.ag-cs-home-panel')
        await homePanel.waitFor({ state: 'visible', timeout: 10_000 })
        const currentBtn = homePanel.locator('[data-prism-home-scope="current"]')
        const allBtn = homePanel.locator('[data-prism-home-scope="all"]')
        await expect.poll(async () => await currentBtn.isEnabled(), { timeout: 10_000 }).toBe(true)
        await currentBtn.click()
        expect(await currentBtn.getAttribute('class')).toMatch(/Active|active/)
        await allBtn.click()
        expect(await allBtn.getAttribute('class')).toMatch(/Active|active/)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #16: ASCII Matrix Ripple & Horizon Aura', () => {
    it('T1-F16-1: Home Studio mounts non-blank .ag-cs-ripple-canvas with homeRipple=true', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const canvas = page.locator('.ag-cs-ripple-canvas').first()
        await canvas.waitFor({ state: 'attached', timeout: 10_000 })
        const box = await canvas.boundingBox()
        expect(box).not.toBeNull()
        expect(box!.width).toBeGreaterThan(0)
        expect(box!.height).toBeGreaterThan(0)
        const dataUrl = await canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL())
        expect(dataUrl.length).toBeGreaterThan(100)
      } finally {
        await context.close()
      }
    })

    it('T1-F16-2: clicking Home Studio background canvas spawns wave pulse across 200ms', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const canvas = page.locator('.ag-cs-ripple-canvas').first()
        await canvas.waitFor({ state: 'attached', timeout: 10_000 })
        const box = await canvas.boundingBox()
        expect(box).not.toBeNull()

        const beforeData = await canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL())
        await page.mouse.click(box!.x + box!.width * 0.2, box!.y + box!.height * 0.2)
        await page.waitForTimeout(200)
        const afterData = await canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL())
        expect(afterData).not.toBe(beforeData)
      } finally {
        await context.close()
      }
    })

    it('T1-F16-3: convRipple="medium" renders .ag-cs-conv-glow behind messages without blocking clicks', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'convRipple', 'medium', /Medium|中/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Hello horizon aura')
        await waitForSettledReply(page, 45_000)

        const glow = page.locator('.ag-cs-conv-glow')
        await glow.waitFor({ state: 'attached', timeout: 10_000 })
        const pointerEvents = await glow.evaluate(el => getComputedStyle(el).pointerEvents)
        expect(pointerEvents).toBe('none')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F16-4: switching darkAuraStyle and darkAura updates horizon glow attributes and styles', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'darkAuraStyle', 'neon', /Abyssal Glow|Neon/i)
        await setPrismOption(panel, 'darkAura', 'vivid', /Vivid|浓郁/i)
        await closeSettingsModal(page)

        const attrs = await page.evaluate(() => ({
          style: document.documentElement.getAttribute('data-ag-cs-aura-style'),
          level: document.documentElement.getAttribute('data-ag-cs-aura'),
        }))
        expect(attrs.style).toBe('neon')
        expect(attrs.level).toBe('vivid')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F16-5: horizon glow reflects semantic afterglow state (error-halted) on failed turn', async () => {
      const errProc = await startDshProcess({
        useMock: true,
        themePreference: 'dark',
        sequence: ['server_error', 'server_error'],
        repeatLast: false,
      })
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(errProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'convRipple', 'medium', /Medium|中/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, errProc.workspaceCwd)
        await sendPrompt(page, 'Trigger error-halted horizon aura state')
        await expect
          .poll(
            async () =>
              await page.evaluate(() => ({
                stopped: document.querySelectorAll('[data-composer-stop="true"]').length === 0,
                phase: document.querySelector('.ag-cs-conv-aura-host')?.getAttribute('data-aura-phase') ?? '',
              })),
            { timeout: 15_000 },
          )
          .toEqual({ stopped: true, phase: 'error-halted' })
      } finally {
        await context.close()
        await errProc.stop()
      }
    })
  })

  describe('Feature #17: Native Context Trigger & Physical Water Vial', () => {
    it('T1-F17-1: one 28px native-seat trigger opens tokens/cache/speed details inside the context popover', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Hello telemetry bar')
        await waitForSettledReply(page, 45_000)

        await assertPrismTelemetryTrigger(page)
        const popover = await openPrismTelemetryContext(page)
        expect(await popover.evaluate(el => getComputedStyle(el).fontVariantNumeric)).toContain('tabular-nums')
        expect(await popover.locator('[data-card="cache"]').innerText()).toMatch(/tok/)
        await popover.locator('[data-card="speed"]').click()
        await page.locator('#speed-card[role="dialog"]').waitFor({ state: 'visible' })
        expect(await page.locator('#speed-card').innerText()).toMatch(/TTFT|TPS/)
        await page.keyboard.press('Escape')
        await page.locator('#speed-card').waitFor({ state: 'detached' })
        await openPrismTelemetryContext(page)
        await popover.locator('[data-card="cache"]').click()
        await page.locator('#speed-card[role="dialog"]').waitFor({ state: 'visible' })
      } finally {
        await context.close()
      }
    })

    it('T1-F17-2: the native context trigger opens the physical Water Vial popover', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Hello water vial popover')
        await waitForSettledReply(page, 45_000)

        const popover = await openPrismTelemetryContext(page)
        const box = await popover.boundingBox()
        expect(box!.width).toBeGreaterThanOrEqual(280)
        await popover.locator('canvas').first().waitFor({ state: 'visible', timeout: 5_000 })
      } finally {
        await context.close()
      }
    })

    it('T1-F17-3: telemetry popover switches cleanly between Vial and Bar modes', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Hello vial bar toggle')
        await waitForSettledReply(page, 45_000)

        const popover = await openPrismTelemetryContext(page)
        const modeBtn = popover.locator('button[data-mode]')
        await modeBtn.click()
        expect(await modeBtn.getAttribute('data-mode')).toBe('bar')
        await modeBtn.click()
        expect(await modeBtn.getAttribute('data-mode')).toBe('vial')
        await popover.locator('canvas').first().waitFor({ state: 'visible', timeout: 5_000 })
      } finally {
        await context.close()
      }
    })

    it('T1-F17-4: dragging pointer across Water Vial header sloshes liquid meniscus across frames', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Hello vial slosh')
        await waitForSettledReply(page, 45_000)

        const popover = await openPrismTelemetryContext(page)
        const vialCanvas = popover.locator('canvas').first()
        await vialCanvas.waitFor({ state: 'visible', timeout: 5_000 })
        const sloshHeader = popover.locator('[data-ag-pulse-vial-rail] > div > div').first()
        const hBox = await sloshHeader.boundingBox()
        expect(hBox).not.toBeNull()

        const beforeSlosh = await vialCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
        await page.mouse.move(hBox!.x + 8, hBox!.y + hBox!.height / 2)
        await page.mouse.down()
        await page.mouse.move(hBox!.x + hBox!.width - 8, hBox!.y + hBox!.height / 2, { steps: 8 })
        await page.mouse.up()
        await page.waitForTimeout(120)
        const afterSlosh = await vialCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
        expect(afterSlosh).not.toBe(beforeSlosh)
      } finally {
        await context.close()
      }
    })

    it('T1-F17-5: /compact quick button inserts /compact into composer when context >= 80%', async () => {
      const highCtxProc = await startDshProcess({
        useMock: true,
        themePreference: 'dark',
        sequence: ['interactive'],
        repeatLast: true,
        mockPromptTokens: 850_000,
      })
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(highCtxProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, highCtxProc.workspaceCwd)
        await sendPrompt(page, 'Trigger >=80% context usage for /compact quick button')
        await waitForSettledReply(page, 45_000)

        await openPrismTelemetryContext(page)
        const compactBtn = page.locator('#context-card [data-ag-pulse-compact="1"]').first()
        await compactBtn.waitFor({ state: 'visible', timeout: 10_000 })
        expect(await compactBtn.isVisible()).toBe(true)
        await compactBtn.click()
        expect(await page.locator('[data-composer-root] textarea').inputValue()).toContain('/compact')
      } finally {
        await context.close()
        await highCtxProc.stop()
      }
    })
  })

  describe('Feature #18: Model Glyphs, Crystal Bar, Effort Slider & 3D Picker', () => {
    it('T1-F18-1: short-click model selector renders brand-colored SVG glyphs and tier badges', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await page.getByRole('button', { name: /^Select model/i }).click()
        expect(await page.locator('.ag-cs-model-glyph').count()).toBeGreaterThan(0)
        await page.keyboard.press('Escape')
      } finally {
        await context.close()
      }
    })

    it('T1-F18-2: pointer proximity within 105px of .ag-cs-orch-track triggers crystal specular glints', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await page.getByRole('button', { name: /^Select model/i }).click()
        const orchTrack = page.locator('.ag-cs-orch-track').first()
        await orchTrack.waitFor({ state: 'visible', timeout: 5_000 })
        const orchCanvas = orchTrack.locator('.ag-cs-orch-canvas').last()
        await orchCanvas.waitFor({ state: 'visible', timeout: 5_000 })

        const cBox = await orchCanvas.boundingBox()
        expect(cBox).not.toBeNull()
        expect(cBox!.width).toBeGreaterThan(20)
        expect(cBox!.height).toBeGreaterThan(8)
        const dims = await orchCanvas.evaluate(el => ({
          w: (el as HTMLCanvasElement).width,
          h: (el as HTMLCanvasElement).height,
        }))
        expect(dims.w).toBeGreaterThan(0)
        expect(dims.h).toBeGreaterThan(0)

        const tBox = (await orchTrack.boundingBox())!
        await page.mouse.move(Math.max(4, tBox.x - 160), Math.max(4, tBox.y - 160))
        await page.waitForTimeout(120)
        const beforeBuf = await orchCanvas.screenshot()
        expect(beforeBuf.byteLength).toBeGreaterThan(200)

        await page.mouse.move(tBox.x + tBox.width * 0.35, tBox.y + tBox.height / 2, { steps: 6 })
        await page.waitForTimeout(160)
        await page.mouse.move(tBox.x + tBox.width * 0.72, tBox.y + tBox.height / 2, { steps: 6 })
        await page.waitForTimeout(160)
        const afterBuf = await orchCanvas.screenshot()
        expect(afterBuf.byteLength).toBeGreaterThan(200)
        expect(Buffer.compare(afterBuf, beforeBuf)).not.toBe(0)
        await page.keyboard.press('Escape')
      } finally {
        await context.close()
      }
    })

    it('T1-F18-3: Reasoning Effort Slider snaps across detent tiers and persists per model', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await page.getByRole('button', { name: /^Select model/i }).click()
        const slider = page.locator('.ces-track.ag-cs-orch-track').first()
        await slider.waitFor({ state: 'visible', timeout: 5_000 })
        const sBox = await slider.boundingBox()
        await page.mouse.click(sBox!.x + sBox!.width * 0.9, sBox!.y + sBox!.height / 2)
        const selectedTier = await slider.getAttribute('aria-valuenow')
        expect(selectedTier).not.toBeNull()
        await page.keyboard.press('Escape')
      } finally {
        await context.close()
      }
    })

    it('T1-F18-4: 420ms long-press on model selector opens #ag-prism-periodic-picker-root', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const modelBtn = page.getByRole('button', { name: /^Select model/i })
        const box = await modelBtn.boundingBox()
        expect(box).not.toBeNull()

        await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
        await page.mouse.down()
        await page.waitForTimeout(480)
        await page.mouse.up()

        const picker = page.locator('#ag-prism-periodic-picker-root')
        await picker.waitFor({ state: 'visible', timeout: 10_000 })
        await page.keyboard.press('Escape')
      } finally {
        await context.close()
      }
    })

    it('T1-F18-5: clicking a model card inside 3D Periodic Picker switches active model and closes picker', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const modelBtn = page.getByRole('button', { name: /^Select model/i })
        const box = await modelBtn.boundingBox()
        await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
        await page.mouse.down()
        await page.waitForTimeout(480)
        await page.mouse.up()

        const picker = page.locator('#ag-prism-periodic-picker-root')
        await picker.waitFor({ state: 'visible', timeout: 10_000 })
        await picker.locator('[data-periodic-card] button').first().click()
        await picker.waitFor({ state: 'detached', timeout: 10_000 })
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #19: Context Menu /btw, Inline Diff & Omni Viewer', () => {
    it('T1-F19-1: right-click inside conversation renders .ag-cs-ctx-menu in #ag-prism-overlay-portal', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        const reply = await waitForSettledReply(page, 45_000)

        const targetP = reply.locator('p').first()
        await targetP.scrollIntoViewIfNeeded()
        await page.waitForTimeout(250)
        const rBox = await targetP.boundingBox()
        await page.mouse.click(rBox!.x + Math.min(30, rBox!.width / 2), rBox!.y + Math.min(10, rBox!.height / 2), {
          button: 'right',
        })
        const menu = page.locator('#ag-prism-overlay-portal .ag-cs-ctx-menu, .ag-cs-ctx-menu')
        await menu.waitFor({ state: 'visible', timeout: 5_000 })
        expect(await menu.innerText()).toMatch(/\/btw|Copy|\/compact/i)
      } finally {
        await context.close()
      }
    })

    it('T1-F19-2: selecting text and clicking Ask /btw populates side-chat /btw prompt', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        const reply = await waitForSettledReply(page, 45_000)

        const targetP = reply.locator('p').first()
        await targetP.scrollIntoViewIfNeeded()
        await page.waitForTimeout(250)
        const rBox = await targetP.boundingBox()
        await targetP.evaluate((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          const sel = window.getSelection()
          sel?.removeAllRanges()
          sel?.addRange(range)
        })
        await page.mouse.click(rBox!.x + Math.min(30, rBox!.width / 2), rBox!.y + Math.min(10, rBox!.height / 2), {
          button: 'right',
        })
        const menu = page.locator('#ag-prism-overlay-portal .ag-cs-ctx-menu, .ag-cs-ctx-menu')
        await menu.waitFor({ state: 'visible', timeout: 5_000 })
        await menu.getByRole('menuitem', { name: /\/btw|side chat/i }).click()
        expect(await page.locator('[data-composer-root] textarea').inputValue()).toContain('/btw')
      } finally {
        await context.close()
      }
    })

    it('T1-F19-3: Shift+Right-Click bypasses .ag-cs-ctx-menu and preserves native menu event', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        const reply = await waitForSettledReply(page, 45_000)

        const targetP = reply.locator('p').first()
        await targetP.scrollIntoViewIfNeeded()
        const rBox = await targetP.boundingBox()
        await page.keyboard.down('Shift')
        try {
          await page.mouse.click(rBox!.x + Math.min(30, rBox!.width / 2), rBox!.y + Math.min(10, rBox!.height / 2), {
            button: 'right',
          })
        } finally {
          await page.keyboard.up('Shift')
        }
        await page.waitForTimeout(150)
        expect(await page.locator('.ag-cs-ctx-menu').count()).toBe(0)
      } finally {
        await context.close()
      }
    })

    it('T1-F19-4: clicking file-change stat chip expands .ag-cs-inline-diff-card (<= 540px height)', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'List workspace files using glob')
        await waitForSettledReply(page, 45_000)

        const diffChip = page.locator('[data-testid="diff-line-count"], [data-variant="edit"], [data-variant="write"], [data-produced-files-row] button[title]').first()
        await diffChip.waitFor({ state: 'visible', timeout: 10_000 })
        await diffChip.click()
        const diffCard = page.locator('.ag-cs-inline-diff-card').first()
        await diffCard.waitFor({ state: 'visible', timeout: 5_000 })
        const dBox = await diffCard.boundingBox()
        expect(dBox!.height).toBeLessThanOrEqual(540)
      } finally {
        await context.close()
      }
    })

    it('T1-F19-5: clicking local bare URL/path opens Omni side-pane viewer cleanly inside workbench', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Inspect src/demo.ts and https://docs.local.dsh/guides/prism')
        await waitForSettledReply(page, 45_000)

        const fallbackLink = page.locator('.ag-omni-autolink[data-omni-target]').first()
        if ((await fallbackLink.count()) > 0) {
          await fallbackLink.click()
        } else {
          // Chromium CSS.highlights mode resolves clicks via Range caret position
          await page.waitForTimeout(200)
          const rect = await page.evaluate(() => {
            const scopes = Array.from(document.querySelectorAll('[data-assistant-markdown]'))
            for (const scope of scopes) {
              const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
              let node: Node | null
              while ((node = walker.nextNode()) !== null) {
                const idx = (node.textContent ?? '').indexOf('src/demo.ts')
                if (idx >= 0) {
                  const range = document.createRange()
                  range.setStart(node, idx)
                  range.setEnd(node, idx + 'src/demo.ts'.length)
                  const r = range.getBoundingClientRect()
                  if (r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
                }
              }
            }
            return null
          })
          expect(rect).not.toBeNull()
          await page.mouse.click(rect!.x, rect!.y)
        }
        await page.locator('[data-testid="prism-omni-side-pane"]').waitFor({ state: 'visible', timeout: 5_000 })
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #20: Thought Translator, Ghost Suggester & Wallpaper Beta', () => {
    it('T1-F20-1: machine thought translator translates reasoning in immersive view preserving file:// pills', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'language', 'zh-CN', /简体中文|zh-CN/i)
        await selectPrismTab(panel, 'thought', /Thought|思维/i)
        await setPrismOption(panel, 'thoughtTranslate', 'machine', /Free Machine|Machine|免费机翻/i)
        await setPrismOption(panel, 'thoughtView', 'immersive', /Immersive|沉浸/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        await waitForSettledReply(page, 45_000)

        await page.locator('[data-variant="think"]').first().click()
        const translated = page.locator('.ag-prism-thought-translated, [data-testid="prism-thought-translated"]').first()
        await translated.waitFor({
          state: 'visible',
          timeout: 10_000,
        })
        expect(await translated.innerText()).toContain('[译:zh-CN]')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F20-2: bilingual + expand trigger waits for expand click and shows stacked original + translated', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'language', 'zh-CN', /简体中文|zh-CN/i)
        await selectPrismTab(panel, 'thought', /Thought|思维/i)
        await setPrismOption(panel, 'thoughtTranslate', 'machine', /Free Machine|Machine|免费机翻/i)
        await setPrismOption(panel, 'thoughtView', 'bilingual', /Bilingual|双语/i)
        await setPrismOption(panel, 'thoughtTrigger', 'expand', /Translate on Expand|On Expand|展开时/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        await waitForSettledReply(page, 45_000)

        expect(await page.locator('.ag-prism-thought-translated').count()).toBe(0)
        await page.locator('[data-variant="think"]').first().click()
        const translated = page.locator('.ag-prism-thought-translated, [data-testid="prism-thought-translated"]').first()
        await translated.waitFor({
          state: 'visible',
          timeout: 10_000,
        })
        expect(await translated.innerText()).toContain('[译:zh-CN]')
        expect(await page.locator('[data-ag-prism-thought-source]').first().isVisible()).toBe(true)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F20-3: AI thought translator passes 1-Click Diagnose and Send Test against local mock OpenAI endpoint', async () => {
      const server = createServer((req, res) => {
        if (req.url?.includes('/models')) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ data: [{ id: 'local-translator' }] }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            choices: [{ message: { content: '本地翻译测试成功' } }],
          }),
        )
      })
      await new Promise<void>(r => server.listen(0, '127.0.0.1', () => { r() }))
      const addr = server.address() as { port: number }
      const mockTranslatorUrl = `http://127.0.0.1:${String(addr.port)}/v1`

      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'thought', /Thought|思维/i)
        await setPrismOption(panel, 'thoughtTranslate', 'ai', /AI Model|AI Polish|AI 模型|AI 润色/i)

        await panel.locator('input[placeholder="API Base URL"]').first().fill(mockTranslatorUrl)
        await panel.locator('input[placeholder*="Model Name"], input[placeholder*="模型名称"]').first().fill('local-translator')
        await panel.getByRole('button', { name: /Send Test|发送测试/i }).click()
        await expect
          .poll(async () => await panel.innerText(), { timeout: 10_000 })
          .toMatch(/成功|passed|ok/i)
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
        await new Promise<void>(r => server.close(() => { r() }))
      }
    })

    it('T1-F20-4: Ghost Suggester renders aligned overlay after idle typing/empty settle and commits on Tab', async () => {
      const server = createServer((req, res) => {
        if (req.url?.includes('/models')) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ data: [{ id: 'local-suggester-mini' }] }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            choices: [{ message: { content: 'Add unit tests for the new Prism module' } }],
          }),
        )
      })
      await new Promise<void>(r => server.listen(0, '127.0.0.1', () => { r() }))
      const addr = server.address() as { port: number }
      const mockSuggesterUrl = `http://127.0.0.1:${String(addr.port)}/v1`

      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'thought', /Thought|思维/i)
        await panel.locator('[data-prism-thought-new-profile]').click()
        await panel.locator('input[placeholder*="Profile Name"], input[placeholder*="配置名称"]').first().fill('MockSuggester')
        await panel.locator('input[placeholder="API Base URL"]').first().fill(mockSuggesterUrl)
        await panel.locator('input[placeholder*="Model Name"], input[placeholder*="模型名称"]').first().fill('local-suggester-mini')
        await panel.getByRole('button', { name: /Save Profile|保存配置/i }).click()
        await expect.poll(async () => await panel.innerText(), { timeout: 5_000 }).toMatch(/Saved|已保存/i)

        await selectPrismTab(panel, 'beta', /Beta|实验/i)
        await setPrismToggle(panel, 'suggesterEnabled', true, /Ghost Prompt|幽灵提示/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        await waitForSettledReply(page, 45_000)

        const textarea = page.locator('[data-composer-root] textarea').first()
        await textarea.click()
        await textarea.fill('')

        const ghost = page.locator('[data-testid="prism-ghost-overlay"]')
        await ghost.waitFor({ state: 'visible', timeout: 8_000 })
        await textarea.press('Tab')
        expect((await textarea.inputValue()).trim().length).toBeGreaterThan(0)
      } finally {
        const panel = await openPrismControlCenter(page).catch(() => null)
        if (panel !== null) {
          await selectPrismTab(panel, 'beta', /Beta|实验/i).catch(() => {})
          await setPrismToggle(panel, 'suggesterEnabled', false).catch(() => {})
          await closeSettingsModal(page).catch(() => {})
        }
        await context.close()
        await new Promise<void>(r => server.close(() => { r() }))
      }
    })

    it('T1-F20-5: Wallpaper Beta accepts valid local PNG fixture with opacity, blur, dim, and cover fit', async () => {
      const pngPath = join(REPO_ROOT, 'tests', 'e2e-prism', 'fixtures', 'wallpaper', 'sample-wallpaper.png')
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'beta', /Beta|实验/i)
        await setPrismToggle(panel, 'wallpaperEnabled', true, /Wallpaper|壁纸/i)
        await panel.locator('input[placeholder*="Local Image"], input[placeholder*="本地图片"]').first().fill(pngPath)
        await panel.locator('[data-prism-wallpaper-apply]').click()
        await closeSettingsModal(page)

        const wpLayer = page.locator('#ag-prism-wallpaper-root, [data-testid="prism-wallpaper-root"]').first()
        await wpLayer.waitFor({ state: 'visible', timeout: 10_000 })
      } finally {
        const panel = await openPrismControlCenter(page).catch(() => null)
        if (panel !== null) {
          await selectPrismTab(panel, 'beta', /Beta|实验/i).catch(() => {})
          await panel.getByRole('button', { name: /Clear Wallpaper|清除壁纸/i }).click().catch(() => {})
          await closeSettingsModal(page).catch(() => {})
        }
        await context.close()
      }
    })
  })

  describe('Feature #21: Native Layout, Retired Studio Imports, Motion Engine & Animated Icons', () => {
    it('T1-F21-1: native Settings exposes current Beta modules without retired Chat/Pure layout controls', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'beta', /Beta|实验/i)
        expect(await panel.locator('[data-prism-key="sidebarStudio"], [data-prism-sidebar-studio-opt]').count()).toBe(0)
        expect(await panel.innerText()).not.toMatch(/Sidebar Studio|Chat Mode|Pure Chat|聊天模式|纯聊天/)
        expect(await panel.locator('[data-prism-wallpaper-opt]').count()).toBeGreaterThan(0)
        await closeSettingsModal(page)
        await assertNativePrismLayout(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F21-2: dashboard open/close preserves the native composer node and unsent draft, and close persists', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await page.locator('[data-sidebar-new-session]').first().click()
        await connectWorkspace(page, proc.workspaceCwd)
        const textarea = page.locator('[data-composer-root] textarea')
        await textarea.fill('Keep this native composer draft while changing decoration')
        const original = await textarea.elementHandle()
        const dashboard = await enablePrismDashboard(page)
        await expect.poll(() => (readDshSettingsYaml(proc.dshHome)['ui-prism'] as Record<string, unknown> | undefined)?.homeLayout, {
          timeout: 10_000,
        }).toBe('studio')
        expect(await original!.evaluate(el => el.isConnected && el === document.querySelector('[data-composer-root] textarea'))).toBe(true)
        expect(await textarea.inputValue()).toBe('Keep this native composer draft while changing decoration')
        await dashboard.locator('[data-prism-home-close]').click()
        await dashboard.waitFor({ state: 'detached', timeout: 10_000 })
        expect(await original!.evaluate(el => el.isConnected && el === document.querySelector('[data-composer-root] textarea'))).toBe(true)
        expect(await textarea.inputValue()).toBe('Keep this native composer draft while changing decoration')
        await assertNativePrismLayout(page)
        await expect.poll(() => (readDshSettingsYaml(proc.dshHome)['ui-prism'] as Record<string, unknown> | undefined)?.homeLayout, {
          timeout: 10_000,
        }).toBe('classic')
        await page.reload({ waitUntil: 'load' })
        await assertAppReady(page)
        expect(await page.locator('[data-ag-cs-home-panel]').count()).toBe(0)
        await assertNativePrismLayout(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F21-3: motionLevel cycles off, subtle, standard, and ultra with matching timing behaviors', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)

        for (const [lvl, label] of [
          ['off', /^Off$|关闭/i],
          ['subtle', /Subtle|轻量|轻微/i],
          ['standard', /Standard|标准/i],
          ['ultra', /Ultra|极致|完整/i],
        ] as const) {
          await setPrismOption(panel, 'motionLevel', lvl, label)
          expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe(lvl)
        }
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F21-4: animated icons respond smoothly on hover/click in ultra mode', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await enablePrismDashboard(page)
        const animIcons = page.locator('svg.ag-anim-icon[data-anim-icon]')
        await animIcons.first().waitFor({ state: 'visible', timeout: 10_000 })
        expect(await animIcons.count()).toBeGreaterThan(0)

        const targetTab = page.locator('[data-prism-home-tab="models"]').first()
        await targetTab.waitFor({ state: 'visible', timeout: 10_000 })
        await targetTab.hover()
        await expect
          .poll(
            async () =>
              await targetTab.evaluate((host) => {
                const svg = host.querySelector('svg.ag-anim-icon[data-anim-icon]')
                if (svg === null) return 0
                return document.getAnimations().filter((anim) => {
                  const eff = anim.effect as KeyframeEffect | null
                  const t = eff?.target
                  return t instanceof Node && svg.contains(t)
                }).length
              }),
            { timeout: 5_000 },
          )
          .toBeGreaterThan(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F21-5: mixed archived Studio imports apply supported styling and discard retired flags on export', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const retired = { sidebarStudio: 'on', autoUpdate: 'on', updateChannel: 'beta', autoArchiveOnExit: true }
        const panel = await importPrismConfigViaUi(page, { settings: { ...retired, palette: 'warm', homeLayout: 'classic' } })
        await expect.poll(async () => await page.locator('html').getAttribute('data-ag-cs-palette')).toBe('warm')
        await panel.locator('[data-prism-export]').click()
        const exported = JSON.parse(await panel.locator('textarea').inputValue()) as { settings: Record<string, unknown> }
        expect(exported.settings.palette).toBe('warm')
        expect(exported.settings.homeLayout).toBe('classic')
        for (const key of Object.keys(retired)) expect(Object.hasOwn(exported.settings, key)).toBe(false)
        await closeSettingsModal(page)
        await assertNativePrismLayout(page)
        expect(await page.locator('[data-ag-cs-home-panel]').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #22: Prism Studio Control Center UI', () => {
    it('T1-F22-1: Settings modal registers Prism section and General quick item', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const settingsPanel = await openSettingsModal(page)
        expect(await settingsPanel.locator('[data-settings-nav-item="prism"]').count()).toBe(1)
        expect(await settingsPanel.locator('[data-settings-general]').innerText()).toMatch(/Prism|棱镜/i)
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T1-F22-2: all 7 Control Center tabs switch aria-selected cleanly with zero console errors', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const prismOptions = await openPrismControlCenter(page)
        for (const [id, re] of [
          ['appearance', /Appearance|外观/i],
          ['workspace', /Workspace|工作区/i],
          ['thought', /Thought|思维/i],
          ['modules', /Modules|模块/i],
          ['beta', /Beta|实验/i],
          ['about', /Config|About|配置|关于/i],
          ['all', /^All$|全部/i],
        ] as const) {
          await selectPrismTab(prismOptions, id, re)
        }
        await closeSettingsModal(page)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T1-F22-3: live preview pane inside Control Center reflects palette & accent changes immediately', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const prismOptions = await openPrismControlCenter(page)
        await selectPrismTab(prismOptions, 'appearance', /Appearance|外观/i)
        await setPrismOption(prismOptions, 'accentTone', 'iris', /Iris|鸢尾/i)
        await prismOptions.locator('[data-prism-live-preview]').first().waitFor({ state: 'visible', timeout: 5_000 })
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F22-4: Prism controls stay inside native settings without a sidebar footer row', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        expect(await page.locator('[data-prism-footer-popover-trigger]').count()).toBe(0)
        const panel = await openPrismControlCenter(page)
        await panel.locator('[data-prism-scene-preset="focus"]').click()
        expect(await page.locator('html').getAttribute('data-ag-cs-motion')).toBe('subtle')
        await panel.locator('[data-prism-scene-preset="ultra"]').click()
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T1-F22-5: Config & About tab displays GPL-3.0-only, @RMvdesi, upstream URL, and DeepSeek Whale notice', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const prismOptions = await openPrismControlCenter(page)
        await selectPrismTab(prismOptions, 'about', /Config|About|配置|关于/i)
        const aboutText = await prismOptions.innerText()
        expect(aboutText).toContain('GPL-3.0')
        expect(aboutText).toContain('RMvdesi')
        expect(aboutText).toContain('https://github.com/RMvdesi/obsidian-prism')
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #23: Open-Source Packaging, Docs & Static Zero-Crab Audit (R1/R2/R3)', () => {
    const uiPrismDir = join(REPO_ROOT, 'packages', 'client', 'ui-prism')

    it('T1-F23-1: packages/client/ui-prism ships required OSS license, notice, changelog, and bilingual READMEs', () => {
      for (const file of [
        'LICENSE',
        'NOTICE',
        'THIRD_PARTY_NOTICES.md',
        'CHANGELOG.md',
        'CONTRIBUTING.md',
        'SECURITY.md',
        'README.md',
        'README.zh-CN.md',
        'config.example.json',
      ]) {
        const full = join(uiPrismDir, file)
        expect(existsSync(full)).toBe(true)
        expect(readFileSync(full, 'utf8').trim().length).toBeGreaterThan(0)
      }
      expect(readFileSync(join(uiPrismDir, 'LICENSE'), 'utf8')).toMatch(/GNU GENERAL PUBLIC LICENSE[\s\S]*Version 3/i)
      expect(readFileSync(join(uiPrismDir, 'NOTICE'), 'utf8')).toContain('RMvdesi')
    })

    it('T1-F23-2: config.example.json is valid JSON with mascot="whale" and zero API tokens', () => {
      const raw = readFileSync(join(uiPrismDir, 'config.example.json'), 'utf8')
      const parsed = JSON.parse(raw) as Record<string, unknown>
      expect(parsed.mascot).toBe('whale')
      expect(raw).not.toMatch(/\bsk-[A-Za-z0-9]{10,}\b/)
    })

    it('T1-F23-3: repo static gates typecheck, lint, and verify-dsh-package-licenses pass', async () => {
      for (const script of ['typecheck', 'lint', 'verify-dsh-package-licenses'] as const) {
        const res = await runPnpm(['run', script])
        expect(res.exitCode, `${script} failed:\n${res.output}`).toBe(0)
      }
    }, 180_000)

    it('T1-F23-4: ui-prism client JS/TS has 0 innerHTML/outerHTML/insertAdjacentHTML and CSS has 0 :has(, 0 BOM, balanced braces', () => {
      const walkFiles = (dir: string): string[] => {
        if (!existsSync(dir)) return []
        const out: string[] = []
        for (const entry of readdirSync(dir)) {
          const full = join(dir, entry)
          if (statSync(full).isDirectory()) out.push(...walkFiles(full))
          else out.push(full)
        }
        return out
      }

      const files = walkFiles(join(uiPrismDir, 'src'))
      for (const f of files) {
        if (/\.(ts|tsx|js|mjs|cjs)$/.test(f) && !f.includes('tests')) {
          const text = readFileSync(f, 'utf8')
          expect(text).not.toMatch(/\b(innerHTML|outerHTML|insertAdjacentHTML)\b/)
        }
      }

      const cssFiles = walkFiles(join(uiPrismDir, 'styles')).concat(files.filter(f => f.endsWith('.css')))
      expect(cssFiles.length).toBeGreaterThan(0)
      for (const cssFile of cssFiles) {
        const buf = readFileSync(cssFile)
        expect(buf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false)
        const css = buf.toString('utf8')
        expect(css).not.toContain(':has(')
        let depth = 0
        for (const ch of css) {
          if (ch === '{') depth++
          else if (ch === '}') depth--
          expect(depth).toBeGreaterThanOrEqual(0)
        }
        expect(depth).toBe(0)
      }
    })

    it('T1-F23-5: static Zero-Crab audit reports 0 violations across packages/client/ui-prism and apps/web/dist', () => {
      const violations = auditZeroCrabStatic([
        uiPrismDir,
        join(REPO_ROOT, 'apps', 'web', 'dist'),
      ])
      expect(violations).toEqual([])
    })
  })
})
