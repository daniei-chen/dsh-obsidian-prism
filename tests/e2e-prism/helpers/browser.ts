import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type {
  Browser,
  BrowserContext,
  ConsoleMessage,
  LaunchOptions,
  Locator,
  Page,
  Response,
  Route,
} from '../../../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.d.ts'
import { REPO_ROOT } from './dsh-process.ts'

export type { Browser, BrowserContext, ConsoleMessage, LaunchOptions, Locator, Page, Response, Route }

const requireFromWeb = createRequire(join(REPO_ROOT, 'apps', 'web', 'package.json'))
const playwrightModule = requireFromWeb('playwright') as typeof import('../../../node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.d.ts')

export interface BrowserLaunchConfig {
  readonly extraArgs?: readonly string[]
  readonly headless?: boolean
}

export interface PageOpenConfig {
  readonly viewport?: { readonly width: number; readonly height: number }
  readonly locale?: string
  readonly reducedMotion?: 'reduce' | 'no-preference'
  readonly colorScheme?: 'dark' | 'light' | 'no-preference'
}

export async function launchPrismBrowser(config: BrowserLaunchConfig = {}): Promise<Browser> {
  const { chromium } = playwrightModule
  const args = config.extraArgs !== undefined ? [...config.extraArgs] : []
  const baseOptions: LaunchOptions = {
    headless: config.headless ?? true,
  }
  if (args.length > 0) {
    baseOptions.args = args
  }

  const envExecutable = process.env.DSH_E2E_BROWSER_EXECUTABLE
  if (envExecutable !== undefined && envExecutable !== '' && existsSync(envExecutable)) {
    return await chromium.launch({ ...baseOptions, executablePath: envExecutable })
  }

  try {
    const defaultExecutable = chromium.executablePath()
    if (defaultExecutable !== '' && existsSync(defaultExecutable)) {
      return await chromium.launch(baseOptions)
    }
  } catch {
    // Fall through to system channels.
  }

  for (const channel of ['chrome', 'msedge'] as const) {
    try {
      return await chromium.launch({ ...baseOptions, channel })
    } catch {
      // Try next channel.
    }
  }

  return await chromium.launch(baseOptions)
}

export async function openPrismPage(
  browser: Browser,
  config: PageOpenConfig = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const viewport = config.viewport ?? { width: 1440, height: 900 }
  const requestedLocale = config.locale ?? 'en-US'
  const cdpValidLocale = requestedLocale === 'zh-yue' ? 'en-US' : requestedLocale
  const contextOptions: NonNullable<Parameters<Browser['newContext']>[0]> = {
    viewport: { width: viewport.width, height: viewport.height },
    locale: cdpValidLocale,
  }
  if (config.reducedMotion !== undefined) {
    contextOptions.reducedMotion = config.reducedMotion
  }
  if (config.colorScheme !== undefined) {
    contextOptions.colorScheme = config.colorScheme
  }
  const context = await browser.newContext(contextOptions)
  if (requestedLocale === 'zh-yue') {
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'language', {
        get: () => 'zh-yue',
        configurable: true,
      })
      Object.defineProperty(Navigator.prototype, 'languages', {
        get: () => ['zh-yue', 'en-US'],
        configurable: true,
      })
    })
  }
  const page = await context.newPage()
  return { context, page }
}
