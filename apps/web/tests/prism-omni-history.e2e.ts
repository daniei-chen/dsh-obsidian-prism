/** Exercise native transcript highlights and workspace previews against a streaming Host replay. */
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { describe, expect, it, onTestFailed } from 'vitest'
import type { ReplayEntry } from '@deepseek-ai/dsh-llm-replay'
import { compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, REPO_ROOT, saveFailureShot } from './support.ts'

const fixture = fileURLToPath(new URL('./snapshots/live-interactions/session.jsonl', import.meta.url))
const userPath = 'notes/prism-preview.txt'
const assistantPath = 'notes/streamed-preview.txt'
const excludedPath = 'notes/fenced-preview.txt'
const preview = 'Preview from a real workspace file.'

describe('web e2e: Prism Omni native history', () => {
  it('retains native message nodes and opens a real workspace file from a painted range', async () => {
    const artifacts = join(REPO_ROOT, '.artifacts')
    await mkdir(artifacts, { recursive: true })
    const directory = await mkdtemp(join(artifacts, 'prism-omni-history-'))
    await mkdir(join(directory, 'workspace', 'notes'), { recursive: true })
    await writeFile(join(directory, 'workspace', userPath), preview)
    const replayOverride = join(directory, 'replay.json')
    const parts = [
      `The companion reference is \`${assistantPath}\`.\n\n`,
      ...Array.from({ length: 8 }, (_, i) => `Streaming paragraph ${i + 1}.\n\n`),
      `\`\`\`text\n${excludedPath}\n\`\`\``,
    ]
    const entries: ReplayEntry[] = [{ kind: 'chunks', chunks: [
      { type: 'block-start', index: 0, blockType: 'text' },
      ...parts.map(text => ({ type: 'text-delta' as const, index: 0, text })),
      { type: 'block-end', index: 0, block: { type: 'text', text: parts.join('') } },
      { type: 'finish', reason: { kind: 'stop' } },
    ] }]
    await writeFile(replayOverride, JSON.stringify(entries))
    const host = await launchWebScaffold({ replayFixture: fixture, replayOverride, paceMs: 350 })
    try {
      const browser = await chromium.launch()
      try {
        const page = await newEnglishPage(browser)
        await page.emulateMedia({ colorScheme: 'light' })
        const consoleState = watchConsole(page)
        onTestFailed(() => saveFailureShot(page, 'prism-omni-history-failure'))
        await page.goto(host.baseUrl)
        await connectFreshWorkspace(page, directory)
        const composer = page.locator('[data-composer-root] textarea')
        const settled = host.whenTurnSettled(45_000)
        await composer.fill(`Inspect ${userPath} while you stream the answer.`)
        await composer.press('Enter')
        await expect.poll(() => page.evaluate((path) => {
          const ranges = [...(CSS.highlights.get('ag-omni-link') ?? [])]
          return ranges.some(range => range instanceof Range && range.toString() === path)
            && document.querySelector('[data-assistant-markdown][data-streaming]') !== null
        }, assistantPath), { timeout: 15_000 }).toBe(true)
        const historicalRange = await page.evaluateHandle(path =>
          [...(CSS.highlights.get('ag-omni-link') ?? [])].find(range => range instanceof Range && range.toString() === path), userPath)
        await settled
        await page.locator('[data-assistant-markdown][data-streaming]').waitFor({ state: 'detached' })
        const observed = await page.evaluate(({ stored, paths }) => {
          const ranges = [...(CSS.highlights.get('ag-omni-link') ?? [])]
          return {
            targets: paths.filter(path => ranges.some(range => range instanceof Range && range.toString() === path)),
            retained: ranges.includes(stored!),
            insideNativeBubble: !!stored?.startContainer.parentElement?.closest('[data-user-bubble]'),
            fallbackSpans: document.querySelectorAll('.ag-omni-autolink').length,
          }
        }, { stored: historicalRange, paths: [userPath, assistantPath, excludedPath] })
        expect(observed).toEqual({ targets: [userPath, assistantPath], retained: true, insideNativeBubble: true, fallbackSpans: 0 })

        await page.locator('[data-user-bubble]').filter({ hasText: userPath }).scrollIntoViewIfNeeded()
        const { x, y } = await historicalRange.evaluate((range) => {
          const rect = (range as Range).getBoundingClientRect()
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        })
        await page.mouse.click(x, y)
        const pane = page.getByTestId('prism-omni-side-pane')
        await pane.waitFor({ timeout: 10_000 })
        await expect.poll(() => pane.innerText({ timeout: 1_000 }), { timeout: 10_000 }).toContain(preview)
        expect(await pane.getByTestId('prism-omni-text-pre').innerText()).toBe(preview)
        const readPaneLayout = () => pane.evaluate((element) => {
          const box = element.getBoundingClientRect()
          const background = getComputedStyle(element).backgroundColor.match(/\d+/g)?.slice(0, 3).map(Number) ?? []
          const buttons = [...element.querySelectorAll('header button')].map((button) => {
            const b = button.getBoundingClientRect()
            return button.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))
          })
          return { background, buttons, contained: box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight }
        })
        const light = await readPaneLayout()
        expect(light.background[0]).toBeGreaterThan(200)
        expect(light.buttons).toEqual([true, true])
        await page.screenshot({ path: join(directory, 'native-omni-light.png') })
        await page.setViewportSize({ width: 320, height: 620 })
        await page.emulateMedia({ colorScheme: 'dark' })
        await expect.poll(async () => (await readPaneLayout()).background[0]).toBeLessThan(80)
        expect(await readPaneLayout()).toMatchObject({ buttons: [true, true], contained: true })
        expect(await pane.getByText('prism-preview.txt', { exact: true }).isVisible()).toBe(true)
        await page.screenshot({ path: join(directory, 'native-omni-dark-narrow.png') })
        await pane.getByTestId('prism-omni-close').click()
        await pane.waitFor({ state: 'detached' })
        await historicalRange.dispose()
        expect(consoleState.pageErrors).toEqual([])
        const golden = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-omni-history/history.expected.json')
        await compareOrRefreshGolden(golden, JSON.stringify({ ...observed, preview }, null, 2), webSnapshotMode())
      } finally {
        await browser.close()
      }
    } finally {
      await host.close()
    }
  })
})
