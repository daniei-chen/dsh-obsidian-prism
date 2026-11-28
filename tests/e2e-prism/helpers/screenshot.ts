import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from './browser.ts'
import { REPO_ROOT } from './dsh-process.ts'

export interface ScreenshotManifestEntry {
  readonly name: string
  readonly path: string
  readonly viewport: { readonly width: number; readonly height: number } | null
  readonly theme: string | null
  readonly capturedAt: string
  readonly url: string
}

export function artifactsRunDir(runId = 'default'): string {
  const dir = join(REPO_ROOT, 'tests', 'e2e-prism', '.artifacts', runId)
  mkdirSync(dir, { recursive: true })
  return dir
}

export function resetArtifactsRunDir(runId = 'default'): string {
  const dir = join(REPO_ROOT, 'tests', 'e2e-prism', '.artifacts', runId)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

export async function waitForRenderSettle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve()
        })
      })
    })
  })
}

export async function capturePrismScreenshot(
  page: Page,
  name: string,
  options: { readonly runId?: string; readonly fullPage?: boolean; readonly theme?: string } = {},
): Promise<string> {
  const runId = options.runId ?? 'default'
  const dir = artifactsRunDir(runId)
  const safeName = name.replace(/[^a-zA-Z0-9._-]+/g, '-')
  const fileName = safeName.endsWith('.png') ? safeName : `${safeName}.png`
  const filePath = join(dir, fileName)

  await waitForRenderSettle(page)
  await page.screenshot({
    path: filePath,
    fullPage: options.fullPage ?? false,
  })

  const indexPath = join(dir, 'index.json')
  let entries: ScreenshotManifestEntry[] = []
  if (existsSync(indexPath)) {
    try {
      const parsed = JSON.parse(readFileSync(indexPath, 'utf8')) as unknown
      if (Array.isArray(parsed)) {
        entries = parsed as ScreenshotManifestEntry[]
      }
    } catch {
      entries = []
    }
  }

  const detectedTheme = options.theme ?? (await page.evaluate(() => {
    const html = document.documentElement
    const p = html.getAttribute('data-ag-cs-palette')
    const t = html.getAttribute('data-ag-cs-theme')
    if (p !== null || t !== null) return `${p ?? 'default'}:${t ?? 'default'}`
    return document.body.hasAttribute('data-ds-dark-theme') ? 'host:dark' : 'host:light'
  }))

  const entry: ScreenshotManifestEntry = {
    name: safeName,
    path: filePath,
    viewport: page.viewportSize(),
    theme: detectedTheme,
    capturedAt: new Date().toISOString(),
    url: page.url(),
  }
  entries.push(entry)
  writeFileSync(indexPath, JSON.stringify(entries, null, 2), 'utf8')
  return filePath
}
