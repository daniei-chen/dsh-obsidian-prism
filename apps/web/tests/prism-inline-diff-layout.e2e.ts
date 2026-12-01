/** Verify the Prism diff preview through a real workspace edit and Git diff. */
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { describe, expect, it, onTestFailed } from 'vitest'
import { CallId } from '@deepseek-ai/dsh-llm'
import type { ReplayEntry } from '@deepseek-ai/dsh-llm-replay'
import { compareOrRefreshGolden, launchWebScaffold, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, REPO_ROOT, saveFailureShot } from './support.ts'

const fixture = fileURLToPath(new URL('./snapshots/approval-composer/session.jsonl', import.meta.url))
const filename = 'configuration-with-a-long-but-distinguishable-filename.ts'
const before = 'export const state = "before"\n'
const after = 'export const state = "verified after"\n'

describe('web e2e: Prism inline diff layout', () => {
  it('keeps the title, counters, and actions readable in a narrow light conversation', async () => {
    const artifactRoot = join(REPO_ROOT, '.artifacts')
    await mkdir(artifactRoot, { recursive: true })
    const scriptDirectory = await mkdtemp(join(artifactRoot, 'prism-diff-replay-'))
    const replayOverride = join(scriptDirectory, 'replay.json')
    const text = { type: 'text' as const, text: 'Updated the configuration.' }
    const tool = (name: 'read' | 'edit', args: object): ReplayEntry => {
      const action = { type: 'tool-call' as const, id: CallId(`prism-diff-${name}`), name, arguments: JSON.stringify(args) }
      return { kind: 'chunks', chunks: [
        { type: 'block-start', index: 0, blockType: 'tool-call' },
        { type: 'tool-call-delta', index: 0, id: action.id, name, argumentsDelta: action.arguments },
        { type: 'block-end', index: 0, block: action },
        { type: 'finish', reason: { kind: 'tool-calls' } },
      ] }
    }
    const replay: ReplayEntry[] = [
      tool('read', { file_path: filename }),
      tool('edit', { file_path: filename, old_string: before, new_string: after }),
      { kind: 'chunks', chunks: [
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'text-delta', index: 0, text: text.text },
        { type: 'block-end', index: 0, block: text },
        { type: 'finish', reason: { kind: 'stop' } },
      ] },
    ]
    await writeFile(replayOverride, JSON.stringify(replay))
    const host = await launchWebScaffold({ replayFixture: fixture, replayOverride })
    try {
      const browser = await chromium.launch()
      try {
        const workspace = join(scriptDirectory, 'workspace')
        const file = join(workspace, filename)
        await mkdir(workspace)
        await writeFile(file, before)
        const git = (...args: string[]): void => { execFileSync('git', args, { cwd: workspace, stdio: 'pipe' }) }
        git('init', '--quiet')
        git('add', '--', filename)
        git('-c', 'user.name=Prism Test', '-c', 'user.email=prism-test@example.com', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'seed diff fixture')

        const page = await newEnglishPage(browser)
        onTestFailed(() => saveFailureShot(page, 'prism-inline-diff-layout-failure'))
        await page.goto(host.baseUrl)
        await connectFreshWorkspace(page, scriptDirectory)
        await page.locator('[data-settings-trigger]').click()
        await page.locator('[data-settings-nav-item="general"]').click()
        await page.getByRole('button', { name: 'Light', exact: true }).click()
        await expect.poll(() => page.locator('html').getAttribute('data-ag-cs-theme')).toBe('light')
        await page.keyboard.press('Escape')
        await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
        await page.getByRole('button', { name: /^Access mode, current:/ }).click()
        await page.getByRole('menuitem', { name: 'Workspace Write' }).click()
        const input = page.locator('[data-composer-root] textarea')
        const settled = host.whenTurnSettled(45_000)
        await input.fill('Update the workspace configuration.')
        await input.press('Enter')
        await settled
        await page.screenshot({ path: join(scriptDirectory, 'workspace-edit.png') })
        expect(await readFile(file, 'utf8')).toBe(after)
        const row = page.locator('[data-variant="edit"]').filter({ hasText: filename }).first()
        const [response] = await Promise.all([
          page.waitForResponse(candidate => new URL(candidate.url()).pathname === '/prism-api/inline-diff'),
          row.getByText(filename, { exact: false }).first().click(),
        ])
        const card = page.getByTestId('prism-inline-diff-card')
        await card.waitFor({ timeout: 10_000 })
        const wire = { code: response.status(), request: response.request().postDataJSON() as unknown, body: await response.text() }
        await writeFile(join(scriptDirectory, 'diff-wire.json'), JSON.stringify(wire, null, 2))
        expect(await card.getAttribute('data-diff-status'), await card.innerText()).toBe('git-diff')
        expect(await card.innerText()).toContain('verified after')
        await page.setViewportSize({ width: 320, height: 620 })
        await card.scrollIntoViewIfNeeded()
        await card.screenshot({ path: join(scriptDirectory, 'inline-diff-320.png') })
        const layout = await card.evaluate((el) => {
          const bounds = el.getBoundingClientRect()
          const header = el.querySelector('.ag-cs-inline-diff-header')!
          const name = header.querySelector('.ag-cs-inline-diff-path')!
          const title = name.getBoundingClientRect()
          const stats = header.querySelector('.ag-cs-inline-diff-stats')!
          const hitButtons = [...header.querySelectorAll('button')].every((button) => {
            const rect = button.getBoundingClientRect()
            return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
          })
          const { color, backgroundColor } = getComputedStyle(el)
          const luminance = (rgb: string): number => (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((value, channel, index) => {
            const n = Number(channel) / 255
            return value + [0.2126, 0.7152, 0.0722][index]! * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
          }, 0)
          const ink = luminance(color) + 0.05
          const surface = luminance(backgroundColor) + 0.05
          return { name: name.textContent, stats: stats.textContent, titleWidth: title.width,
            headerFits: header.scrollWidth <= header.clientWidth, hitButtons, contained: bounds.left >= 0 && bounds.right <= innerWidth,
            contrast: Math.max(ink, surface) / Math.min(ink, surface) }
        })
        await writeFile(join(scriptDirectory, 'layout.json'), JSON.stringify(layout, null, 2))
        expect(layout).toMatchObject({ name: filename, stats: '+1 -1', headerFits: true, hitButtons: true, contained: true })
        expect(layout.titleWidth).toBeGreaterThan(80)
        expect(layout.contrast).toBeGreaterThanOrEqual(4.5)
        await card.getByRole('button', { name: 'Close Viewer' }).click()
        await card.waitFor({ state: 'detached' })
        const golden = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-inline-diff-layout/layout.expected.json')
        const { name, stats, headerFits, hitButtons: accessibleActions } = layout
        await compareOrRefreshGolden(golden, JSON.stringify({ name, stats, headerFits, accessibleActions }, null, 2), webSnapshotMode())
      } finally {
        await browser.close()
      }
    } finally {
      await host.close()
    }
  })
})
