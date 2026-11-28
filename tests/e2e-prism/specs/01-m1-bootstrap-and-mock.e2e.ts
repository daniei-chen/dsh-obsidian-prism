import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import { inflateSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchPrismBrowser, openPrismPage, type Browser, type Route } from '../helpers/browser.ts'
import { auditZeroCrabDom } from '../helpers/dom-inspect.ts'
import {
  CLI_BIN,
  REPO_ROOT,
  WEB_DIST_INDEX,
  startDshProcess,
  type DshProcessHandle,
} from '../helpers/dsh-process.ts'
import {
  assertAppReady,
  assertNoCredentialBlocker,
  connectWorkspace,
  sendPrompt,
  waitForSettledReply,
} from '../helpers/onboarding.ts'
import { attachTripwire } from '../helpers/tripwire.ts'

const execFileAsync = promisify(execFile)

async function runCmd(
  command: string,
  args: readonly string[],
  options: { readonly env?: NodeJS.ProcessEnv; readonly cwd?: string } = {},
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
  try {
    const res = await execFileAsync(command, [...args], {
      cwd: options.cwd ?? REPO_ROOT,
      env: options.env ?? process.env,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    })
    return { exitCode: 0, stdout: res.stdout, stderr: res.stderr }
  } catch (err: unknown) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string }
    return {
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? e.message ?? '',
    }
  }
}

/**
 * Decode an uncompressed/deflated 8-bit RGB/RGBA PNG screenshot buffer and sample
 * the pixel at (cx, cy). Used in T2-F02-3 to confirm zero white flash before hydration.
 */
function samplePngCenterPixel(png: Buffer): { readonly r: number; readonly g: number; readonly b: number } {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  if (!png.subarray(0, 8).equals(sig)) {
    throw new Error('Buffer is not a valid PNG')
  }
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idatChunks: Buffer[] = []

  while (offset + 8 <= png.length) {
    const len = png.readUInt32BE(offset)
    const type = png.subarray(offset + 4, offset + 8).toString('ascii')
    const data = png.subarray(offset + 8, offset + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8] ?? 0
      colorType = data[9] ?? 0
    } else if (type === 'IDAT') {
      idatChunks.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset += 12 + len
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${String(bitDepth)}, colorType=${String(colorType)}`)
  }
  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  const raw = inflateSync(Buffer.concat(idatChunks))
  const pixels = Buffer.alloc(height * stride)

  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    if (pa <= pb && pa <= pc) return a
    if (pb <= pc) return b
    return c
  }

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0
    const rowIn = y * (stride + 1) + 1
    const rowOut = y * stride
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + x] ?? 0
      const a = x >= bpp ? (pixels[rowOut + x - bpp] ?? 0) : 0
      const b = y > 0 ? (pixels[(y - 1) * stride + x] ?? 0) : 0
      const c = y > 0 && x >= bpp ? (pixels[(y - 1) * stride + x - bpp] ?? 0) : 0
      let recon = val
      if (filter === 1) recon = (val + a) & 0xff
      else if (filter === 2) recon = (val + b) & 0xff
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff
      else if (filter === 4) recon = (val + paeth(a, b, c)) & 0xff
      pixels[rowOut + x] = recon
    }
  }

  const cx = Math.floor(width / 2)
  const cy = Math.floor(height / 2)
  const idx = cy * stride + cx * bpp
  return {
    r: pixels[idx] ?? 255,
    g: pixels[idx + 1] ?? 255,
    b: pixels[idx + 2] ?? 255,
  }
}

describe('M1 Bootstrap, Core Hooks & Offline Mock E2E (Features #1–#3)', () => {
  describe('Feature #1: Workspace Bootstrap & No-Publish Hygiene', () => {
    it('T1-F01-1: git history descends from b150a55 and workspace covers packages/*/*', async () => {
      const ancestor = await runCmd('git', ['merge-base', '--is-ancestor', 'b150a55', 'HEAD'])
      expect(ancestor.exitCode).toBe(0)

      const workspaceYaml = readFileSync(join(REPO_ROOT, 'pnpm-workspace.yaml'), 'utf8')
      expect(workspaceYaml).toContain('packages/*/*')

      const uiPrismDir = join(REPO_ROOT, 'packages', 'client', 'ui-prism')
      if (existsSync(uiPrismDir)) {
        expect(existsSync(join(uiPrismDir, 'package.json'))).toBe(true)
      }
    })

    it('T1-F01-2: required built CLI, host, and client dist artifacts exist on disk', () => {
      expect(existsSync(CLI_BIN)).toBe(true)
      expect(existsSync(WEB_DIST_INDEX)).toBe(true)
      expect(existsSync(join(REPO_ROOT, 'packages', 'bundle', 'web-app', 'lib', 'index.js'))).toBe(true)
      expect(existsSync(join(REPO_ROOT, 'packages', 'client', 'ui-theme', 'lib', 'client.js'))).toBe(true)

      const uiPrismDir = join(REPO_ROOT, 'packages', 'client', 'ui-prism')
      if (existsSync(uiPrismDir)) {
        expect(existsSync(join(uiPrismDir, 'lib', 'client.js'))).toBe(true)
      }
    })

    it('T1-F01-3: git remote -v has zero external push remotes configured (R3)', async () => {
      const remotes = await runCmd('git', ['remote', '-v'])
      expect(remotes.exitCode).toBe(0)
      expect(remotes.stdout.trim()).toBe('')
    })

    it('T1-F01-4: dsh CLI --help exits 0 and lists web subcommand', async () => {
      const help = await runCmd(process.execPath, [CLI_BIN, '--help'])
      expect(help.exitCode).toBe(0)
      expect(help.stdout).toMatch(/\bweb\b/)
    })

    it('T1-F01-5: client bundle purity spec passes', async () => {
      const vitestBin = join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs')
      const purity = await runCmd(
        process.execPath,
        [vitestBin, 'run', 'scripts/client-bundle-purity.spec.ts'],
        { env: { ...process.env } },
      )
      expect(purity.exitCode, `${purity.stdout}\n${purity.stderr}`).toBe(0)
    }, 60_000)

    it('T2-F01-1: git push --dry-run fails cleanly with no configured remote (R3)', async () => {
      const push = await runCmd('git', ['push', '--dry-run'])
      expect(push.exitCode).not.toBe(0)
    })

    it('T2-F01-2: release:publish script rejects without DSH_ALLOW_EXTERNAL_PUBLISH=1 and no tracked .env exists', async () => {
      const tracked = await runCmd('git', ['ls-files'])
      expect(tracked.exitCode).toBe(0)
      const trackedLines = tracked.stdout.split(/\r?\n/)
      expect(trackedLines.some(line => /(?:^|\/)\.env(?:\.|$)/.test(line))).toBe(false)

      const cleanEnv: NodeJS.ProcessEnv = { ...process.env }
      delete cleanEnv.DSH_ALLOW_EXTERNAL_PUBLISH
      const tsxLoaderUrl = pathToFileURL(join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href
      const pub = await runCmd(
        process.execPath,
        ['--import', tsxLoaderUrl, join(REPO_ROOT, 'scripts', 'release', 'publish.ts'), '--family', 'dsh', '--from', '.'],
        { env: cleanEnv },
      )
      expect(pub.exitCode).not.toBe(0)
      expect(`${pub.stdout}\n${pub.stderr}`).toMatch(/R3 no-publish policy/i)
    })

    it('T2-F01-3: built package export entrypoints exist on disk (incl. ui-prism when present)', () => {
      const checkPackageExports = (pkgDir: string): void => {
        const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
          exports?: Record<string, string | { default?: string; import?: string }>
        }
        if (pkg.exports === undefined) return
        for (const [subpath, target] of Object.entries(pkg.exports)) {
          if (subpath === './package.json' || subpath.includes('*')) continue
          const rel = typeof target === 'string' ? target : (target.import ?? target.default)
          if (rel !== undefined) {
            expect(existsSync(join(pkgDir, rel))).toBe(true)
          }
        }
      }

      checkPackageExports(join(REPO_ROOT, 'packages', 'client', 'ui-theme'))
      checkPackageExports(join(REPO_ROOT, 'packages', 'client', 'ui-layout'))
      const uiPrismDir = join(REPO_ROOT, 'packages', 'client', 'ui-prism')
      if (existsSync(uiPrismDir)) {
        checkPackageExports(uiPrismDir)
      }
    })

    it('T2-F01-4: working tree has no .agents/teamwork directory and dsh web rejects --host 0.0.0.0', async () => {
      expect(existsSync(join(REPO_ROOT, '.agents', 'teamwork'))).toBe(false)

      const hostReject = await runCmd(process.execPath, [
        CLI_BIN,
        'web',
        '--no-open',
        '--host',
        '0.0.0.0',
        '--port',
        '0',
      ])
      expect(hostReject.exitCode).not.toBe(0)
      expect(`${hostReject.stdout}\n${hostReject.stderr}`).toContain('0.0.0.0')
    })

    it('T2-F01-5: dsh unknown-cmd-xyz exits non-zero with concise stderr error', async () => {
      const unknown = await runCmd(process.execPath, [CLI_BIN, 'unknown-cmd-xyz'])
      expect(unknown.exitCode).not.toBe(0)
      expect(unknown.stderr.length).toBeGreaterThan(0)
    })
  })

  describe('Feature #2: DSH Core Hooks & Pre-Boot Theme Anti-Flash', () => {
    let browser: Browser
    let darkProc: DshProcessHandle
    let lightProc: DshProcessHandle

    beforeAll(async () => {
      browser = await launchPrismBrowser()
      darkProc = await startDshProcess({ themePreference: 'dark' })
      lightProc = await startDshProcess({ themePreference: 'light' })
    }, 120_000)

    afterAll(async () => {
      await browser?.close()
      await darkProc?.stop()
      await lightProc?.stop()
    }, 60_000)

    it('T1-F02-1: GET / returns 200 HTML with __DSH_BOOT__ in head and bootThemeScript in body before #root', async () => {
      const res = await fetch(`${darkProc.baseUrl}/`)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('text/html')
      const html = await res.text()
      expect(html).toContain('globalThis["__DSH_BOOT__"]')

      const bodyIdx = html.indexOf('<body')
      const bootIdx = html.indexOf('data-ds-dark-theme')
      const rootIdx = html.indexOf('<div id="root">')
      expect(bodyIdx).toBeGreaterThan(-1)
      expect(bootIdx).toBeGreaterThan(bodyIdx)
      expect(rootIdx).toBeGreaterThan(bootIdx)
      expect(html).toContain('const preference = "dark"')
    })

    it('T1-F02-2: dark persisted theme sets colorScheme="dark" and body[data-ds-dark-theme] at domcontentloaded', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(darkProc.baseUrl, { waitUntil: 'domcontentloaded' })
        const bootState = await page.evaluate(() => ({
          colorScheme: document.documentElement.style.colorScheme,
          hasDarkAttr: document.body.hasAttribute('data-ds-dark-theme'),
        }))
        expect(bootState.colorScheme).toBe('dark')
        expect(bootState.hasDarkAttr).toBe(true)

        await assertAppReady(page)
        const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
        expect(bg).not.toBe('rgb(255, 255, 255)')
      } finally {
        await context.close()
      }
    })

    it('T1-F02-3: light persisted theme sets colorScheme="light" and omits body[data-ds-dark-theme]', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(lightProc.baseUrl, { waitUntil: 'domcontentloaded' })
        const bootState = await page.evaluate(() => ({
          colorScheme: document.documentElement.style.colorScheme,
          hasDarkAttr: document.body.hasAttribute('data-ds-dark-theme'),
        }))
        expect(bootState.colorScheme).toBe('light')
        expect(bootState.hasDarkAttr).toBe(false)

        await assertAppReady(page)
        const prismAttr = await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-style'))
        if (prismAttr !== null) {
          const prismTheme = await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-theme'))
          expect(prismTheme).toBe('light')
        }
      } finally {
        await context.close()
      }
    })

    it('T1-F02-4: ThemePresenter syncs meta[name="theme-color"] with body background and M1 data-* hooks mount cleanly', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(darkProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const metaAndTokens = await page.evaluate(() => {
          const meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
          const bodyStyle = getComputedStyle(document.body)
          return {
            metaContent: meta?.content ?? null,
            bodyBg: bodyStyle.backgroundColor,
            dswBgBase: bodyStyle.getPropertyValue('--dsw-alias-bg-base').trim(),
            dswBrandPrimary: bodyStyle.getPropertyValue('--dsw-alias-brand-primary').trim(),
            hasAppFrame: document.querySelector('[data-app-frame]') !== null,
            hasSidebarRoot: document.querySelector('[data-sidebar-root]') !== null,
            hasComposerRoot: document.querySelector('[data-composer-root]') !== null,
            hasSettingsTrigger: document.querySelector('[data-settings-trigger]') !== null,
          }
        })
        expect(metaAndTokens.metaContent).toBe(metaAndTokens.bodyBg)
        expect(metaAndTokens.dswBgBase.length).toBeGreaterThan(0)
        expect(metaAndTokens.dswBrandPrimary.length).toBeGreaterThan(0)
        expect(metaAndTokens.hasAppFrame).toBe(true)
        expect(metaAndTokens.hasSidebarRoot).toBe(true)
        expect(metaAndTokens.hasComposerRoot).toBe(true)
        expect(metaAndTokens.hasSettingsTrigger).toBe(true)

        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T1-F02-5: toggling Appearance theme in Settings updates ThemePresenter and retracts dark attribute without errors', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(darkProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        await page.locator('[data-settings-trigger]').click()
        const dialog = page.locator('[data-settings-panel]')
        await dialog.waitFor({ state: 'visible', timeout: 10_000 })

        await dialog.getByRole('button', { name: /^(Light|浅色)$/i }).click()
        await expect
          .poll(async () => await page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme')), {
            timeout: 10_000,
          })
          .toBe(false)

        const lightState = await page.evaluate(() => ({
          colorScheme: document.documentElement.style.colorScheme,
          meta: document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content ?? null,
          bodyBg: getComputedStyle(document.body).backgroundColor,
        }))
        expect(lightState.colorScheme).toBe('light')
        expect(lightState.meta).toBe(lightState.bodyBg)

        await dialog.getByRole('button', { name: /^(Dark|深色)$/i }).click()
        await expect
          .poll(async () => await page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme')), {
            timeout: 10_000,
          })
          .toBe(true)

        await page.keyboard.press('Escape')
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T2-F02-1: system preference resolves prefers-color-scheme: dark synchronously at domcontentloaded', async () => {
      const sysProc = await startDshProcess({ themePreference: 'system' })
      const { context, page } = await openPrismPage(browser, { colorScheme: 'dark' })
      try {
        await page.goto(sysProc.baseUrl, { waitUntil: 'domcontentloaded' })
        const boot = await page.evaluate(() => ({
          colorScheme: document.documentElement.style.colorScheme,
          hasDark: document.body.hasAttribute('data-ds-dark-theme'),
        }))
        expect(boot.colorScheme).toBe('dark')
        expect(boot.hasDark).toBe(true)
      } finally {
        await context.close()
        await sysProc.stop()
      }
    })

    it('T2-F02-2: corrupt/unknown ui-theme and ui-prism settings fall back safely without blank screen or crash', async () => {
      const corruptProc = await startDshProcess({
        rawSettingsContent: [
          'ui-onboarding:',
          '  welcomeNoticeVersion: "2026-08-13.1"',
          'ui-theme:',
          '  preference: "totally-invalid-theme-mode"',
          'ui-prism:',
          '  palette: "invalid-bogus-palette"',
          '  motionLevel: "bogus-level"',
          '',
        ].join('\n'),
      })
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(corruptProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await assertNoCredentialBlocker(page)
        await tripwire.assertClean()
      } finally {
        await context.close()
        await corruptProc.stop()
      }
    })

    it('T2-F02-3: pre-hydration dark mode frame renders dark pixels with zero white flash', async () => {
      const { context, page } = await openPrismPage(browser)
      const themePluginRe = /\/plugins\/@deepseek-ai\/dsh-client-ui-theme\/client\.js(?:\?.*)?$/
      let releasePlugin = (): void => {}
      const pluginHeld = new Promise<void>((resolve) => { releasePlugin = resolve })
      await page.route(themePluginRe, async (route: Route) => {
        await pluginHeld
        await route.continue().catch(() => {})
      })

      try {
        await page.goto(darkProc.baseUrl, { waitUntil: 'domcontentloaded' })
        await page.getByText('Loading plugins…', { exact: true }).waitFor({ state: 'visible', timeout: 10_000 })

        const cdp = await context.newCDPSession(page)
        const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
        const centerPixel = samplePngCenterPixel(Buffer.from(data, 'base64'))
        expect(centerPixel.r).toBeLessThan(40)
        expect(centerPixel.g).toBeLessThan(40)
        expect(centerPixel.b).toBeLessThan(40)

        releasePlugin()
        await page.unroute(themePluginRe)
        await assertAppReady(page)
      } finally {
        releasePlugin()
        await context.close()
      }
    })

    it('T2-F02-4: foreign body attribute data-custom-flag="1" survives theme toggles untouched', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(darkProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await page.evaluate(() => { document.body.setAttribute('data-custom-flag', '1') })

        await page.locator('[data-settings-trigger]').click()
        const dialog = page.locator('[data-settings-panel]')
        await dialog.waitFor({ state: 'visible', timeout: 10_000 })
        await dialog.getByRole('button', { name: /^(Light|浅色)$/i }).click()
        await dialog.getByRole('button', { name: /^(Dark|深色)$/i }).click()
        await page.keyboard.press('Escape')

        const flag = await page.evaluate(() => document.body.getAttribute('data-custom-flag'))
        expect(flag).toBe('1')
      } finally {
        await context.close()
      }
    })

    it('T2-F02-5: rapid 6x Light/Dark toggles settle deterministically on final selected theme', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(darkProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        await page.locator('[data-settings-trigger]').click()
        const dialog = page.locator('[data-settings-panel]')
        await dialog.waitFor({ state: 'visible', timeout: 10_000 })
        const lightBtn = dialog.getByRole('button', { name: /^(Light|浅色)$/i })
        const darkBtn = dialog.getByRole('button', { name: /^(Dark|深色)$/i })

        // 6 rapid clicks ending on Light
        await lightBtn.click()
        await darkBtn.click()
        await lightBtn.click()
        await darkBtn.click()
        await lightBtn.click()
        await darkBtn.click()
        await lightBtn.click()

        await expect
          .poll(
            async () =>
              await page.evaluate(() => ({
                darkAttr: document.body.hasAttribute('data-ds-dark-theme'),
                colorScheme: document.documentElement.style.colorScheme,
                meta: document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content ?? '',
                bg: getComputedStyle(document.body).backgroundColor,
              })),
            { timeout: 10_000 },
          )
          .toEqual({
            darkAttr: false,
            colorScheme: 'light',
            meta: expect.any(String),
            bg: expect.any(String),
          })

        const finalState = await page.evaluate(() => ({
          meta: document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content ?? '',
          bg: getComputedStyle(document.body).backgroundColor,
        }))
        expect(finalState.meta).toBe(finalState.bg)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #3: Offline Local Simulation Backend — R4', () => {
    let browser: Browser
    let mockProc: DshProcessHandle

    beforeAll(async () => {
      browser = await launchPrismBrowser()
      mockProc = await startDshProcess({ useMock: true, sequence: ['interactive'], repeatLast: true })
    }, 120_000)

    afterAll(async () => {
      await browser?.close()
      await mockProc?.stop()
    }, 60_000)

    it('T1-F03-1: local mock server + dsh web binds strictly to 127.0.0.1 and serves HTTP 200 without DEEPSEEK_API_KEY', async () => {
      const parsed = new URL(mockProc.baseUrl)
      expect(parsed.hostname).toBe('127.0.0.1')
      const res = await fetch(`${mockProc.baseUrl}/`)
      expect(res.status).toBe(200)
    })

    it('T1-F03-2: fresh browser session auto-bypasses onboarding and API key blocker', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(mockProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await assertNoCredentialBlocker(page)
        const zeroCrab = await auditZeroCrabDom(page)
        expect(zeroCrab.violations).toEqual([])
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T1-F03-3: streams showcase markdown with collapsible reasoning and fenced code block', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(mockProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, mockProc.workspaceCwd)

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        const firstReply = await waitForSettledReply(page, 45_000)
        const firstText = await firstReply.innerText()
        expect(firstText).toContain('DeepSeek Harness Prism')
        expect(firstText).toContain('Model Comparison Table')
        expect(await page.locator('[data-variant="think"]').count()).toBeGreaterThan(0)
        expect(await page.locator('.md-code-block').count()).toBeGreaterThan(0)

        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T1-F03-4: session-title-llm updates sidebar session tree with contextual title', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(mockProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, mockProc.workspaceCwd)

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        await expect
          .poll(async () => await page.locator('[data-sidebar-workspaces]').innerText(), {
            timeout: 15_000,
          })
          .toContain('Prism Markdown Showcase')

        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T1-F03-5: executes simulated glob & web_search tools and reflects /model switch to deepseek-v4-pro', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(mockProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, mockProc.workspaceCwd)

        await sendPrompt(page, 'List workspace files using glob')
        const globReply = await waitForSettledReply(page, 45_000)
        expect(await globReply.innerText()).toContain('Tool Execution Summary')
        expect(await page.locator('[data-tool="glob"][data-state="ok"]').count()).toBeGreaterThan(0)

        await sendPrompt(page, 'Use web_search to look up DeepSeek V4')
        const searchReply = await waitForSettledReply(page, 45_000)
        expect(await searchReply.innerText()).toContain('Tool Execution Summary')
        expect(await page.locator('[data-tool="web_search"][data-state="ok"]').count()).toBeGreaterThan(0)

        await page.getByRole('button', { name: /^Select model/i }).click()
        await page.getByRole('menuitem', { name: /Model/i }).click()
        await page.getByRole('menuitemradio', { name: 'DeepSeek-V4-Pro' }).click()

        await sendPrompt(page, 'Which model is active?')
        const modelReply = await waitForSettledReply(page, 45_000)
        expect(await modelReply.innerText()).toContain('deepseek-v4-pro')

        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T2-F03-1: non-mock mode without credentials keeps real onboarding and API key dialog intact', async () => {
      const noCredProc = await startDshProcess({
        useMock: false,
        seedCredentials: false,
        seedWelcomeNotice: true,
      })
      const noWelcomeProc = await startDshProcess({
        useMock: false,
        seedCredentials: false,
        seedWelcomeNotice: false,
      })

      try {
        // 1. Missing .credentials.yaml -> API key dialog shown, #root inert
        const { context: c1, page: p1 } = await openPrismPage(browser)
        try {
          await p1.goto(noCredProc.baseUrl, { waitUntil: 'load' })
          await assertAppReady(p1)
          const keyDialog = p1.getByRole('dialog', {
            name: /add an api key to get started|添加一个 API Key 开始使用/i,
          })
          await keyDialog.waitFor({ state: 'visible', timeout: 15_000 })
          expect(await p1.locator('#root').evaluate(el => (el as HTMLElement).inert)).toBe(true)
        } finally {
          await c1.close()
        }

        // 2. Unseeded welcomeNoticeVersion -> Internal Testing Notice shown first
        const { context: c2, page: p2 } = await openPrismPage(browser)
        try {
          await p2.goto(noWelcomeProc.baseUrl, { waitUntil: 'load' })
          await assertAppReady(p2)
          const welcomeDialog = p2.getByRole('dialog', {
            name: /Internal Testing Notice|内测声明/i,
          })
          await welcomeDialog.waitFor({ state: 'visible', timeout: 15_000 })
        } finally {
          await c2.close()
        }
      } finally {
        await noCredProc.stop()
        await noWelcomeProc.stop()
      }
    })

    it('T2-F03-2: whitespace-only prompt is a disabled no-op and fires zero mock LLM requests', async () => {
      const isolatedProc = await startDshProcess({ useMock: true, sequence: ['interactive'] })
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(isolatedProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, isolatedProc.workspaceCwd)

        const beforeRequests = isolatedProc.mockServer?.requests.length ?? 0
        const textarea = page.locator('[data-composer-root] textarea').first()
        await textarea.fill('   \n   \t  ')
        const submitBtn = page.locator('[data-composer-submit]').first()
        expect(await submitBtn.isDisabled()).toBe(true)

        await textarea.press('Enter')
        await page.waitForTimeout(300)
        expect(isolatedProc.mockServer?.requests.length ?? 0).toBe(beforeRequests)
        expect(await page.locator('[data-user-message]').count()).toBe(0)
        await tripwire.assertClean()
      } finally {
        await context.close()
        await isolatedProc.stop()
      }
    })

    it('T2-F03-3: rate_limit recovery (1 retry) succeeds cleanly while exhausted rate_limit surfaces recoverable error', async () => {
      // Case A: single rate_limit followed by interactive -> mock.cordis.patch retryPolicy maxRetries: 1 recovers automatically
      const recoverProc = await startDshProcess({
        useMock: true,
        sequence: ['rate_limit', 'interactive'],
        repeatLast: true,
        retryAfterMs: 100,
      })
      try {
        const { context, page } = await openPrismPage(browser)
        const tripwire = attachTripwire(page, {
          allowHttpResponse: (_url, status) => status === 429,
        })
        try {
          await page.goto(recoverProc.baseUrl, { waitUntil: 'load' })
          await assertAppReady(page)
          await connectWorkspace(page, recoverProc.workspaceCwd)
          await sendPrompt(page, 'Hello after single rate limit')
          const reply = await waitForSettledReply(page, 45_000)
          expect((await reply.innerText()).length).toBeGreaterThan(0)
          expect(recoverProc.mockServer?.requests.some(r => r.behavior === 'rate_limit')).toBe(true)
          expect(recoverProc.mockServer?.requests.some(r => r.behavior === 'interactive')).toBe(true)
          expect(tripwire.pageErrors).toEqual([])
        } finally {
          await context.close()
        }
      } finally {
        await recoverProc.stop()
      }

      // Case B: consecutive rate_limit exhausts maxRetries: 1 -> surfaces error, composer unlocks
      const exhaustProc = await startDshProcess({
        useMock: true,
        sequence: ['rate_limit', 'rate_limit'],
        repeatLast: true,
        retryAfterMs: 100,
      })
      try {
        const { context, page } = await openPrismPage(browser)
        const tripwire = attachTripwire(page, {
          allowHttpResponse: (_url, status) => status === 429,
          allowConsoleError: () => true,
        })
        try {
          await page.goto(exhaustProc.baseUrl, { waitUntil: 'load' })
          await assertAppReady(page)
          await connectWorkspace(page, exhaustProc.workspaceCwd)
          await sendPrompt(page, 'Trigger exhausted rate limit')

          await expect
            .poll(
              () => exhaustProc.mockServer?.requests.filter(r => r.behavior === 'rate_limit').length ?? 0,
              { timeout: 25_000 },
            )
            .toBeGreaterThanOrEqual(2)
          await expect
            .poll(async () => await page.locator('[data-composer-stop="true"]').count(), { timeout: 15_000 })
            .toBe(0)
          expect(await page.locator('[data-composer-root] textarea').first().isEnabled()).toBe(true)
          expect(tripwire.pageErrors).toEqual([])
        } finally {
          await context.close()
        }
      } finally {
        await exhaustProc.stop()
      }
    })

    it('T2-F03-4: mid-stream partial_disconnect unlocks composer gracefully without pageerror', async () => {
      const disconnectProc = await startDshProcess({
        useMock: true,
        sequence: ['partial_disconnect', 'partial_disconnect', 'interactive'],
        repeatLast: true,
        disconnectDelayMs: 25,
      })
      try {
        const { context, page } = await openPrismPage(browser)
        const tripwire = attachTripwire(page, {
          allowConsoleError: () => true,
        })
        try {
          await page.goto(disconnectProc.baseUrl, { waitUntil: 'load' })
          await assertAppReady(page)
          await connectWorkspace(page, disconnectProc.workspaceCwd)

          await sendPrompt(page, 'Trigger stream disconnect')
          await expect
            .poll(
              () => disconnectProc.mockServer?.requests.some(r => r.behavior === 'partial_disconnect') ?? false,
              { timeout: 25_000 },
            )
            .toBe(true)
          await expect
            .poll(async () => await page.locator('[data-composer-stop="true"]').count(), { timeout: 15_000 })
            .toBe(0)
          expect(await page.locator('[data-composer-root] textarea').first().isEnabled()).toBe(true)
          expect(tripwire.pageErrors).toEqual([])
        } finally {
          await context.close()
        }
      } finally {
        await disconnectProc.stop()
      }
    })

    it('T2-F03-5: very long 8,000+ character CJK + code prompt submits and completes without truncation or overflow', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(mockProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, mockProc.workspaceCwd)

        const segment = '中文棱镜测试片段 Prism Optics Verification `const lambda = 532;`\n'
        const longPrompt = `${segment.repeat(140)}\n\`\`\`ts\nexport const check = true\n\`\`\``
        expect(longPrompt.length).toBeGreaterThan(8000)

        await sendPrompt(page, longPrompt)
        const reply = await waitForSettledReply(page, 45_000)
        expect((await reply.innerText()).length).toBeGreaterThan(0)

        const hasOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        )
        expect(hasOverflow).toBe(false)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })
  })
})
