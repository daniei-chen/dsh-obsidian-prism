/** Prism integration with native cancellation, redacted failures, retry and durable replay. */
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterEach, describe, expect, it, onTestFailed } from 'vitest'
import { deriveReplayScript, parseSessionLog, type ReplayOverrideDoc } from '@deepseek-ai/dsh-llm-replay'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { fixtureUserPrompts, launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

const FIXTURE = fileURLToPath(new URL('./snapshots/live-interactions/session.jsonl', import.meta.url))

describe('web e2e: Prism preserves native recovery', () => {
  let scaffold: WebScaffold | undefined
  let browser: Browser | undefined
  let page: Page
  let sidecarDir: string | undefined
  let consoleState: ReturnType<typeof watchConsole>
  let events: SessionEvent[]

  afterEach(async () => {
    const failures: unknown[] = []
    await browser?.close().catch((error: unknown) => failures.push(error))
    browser = undefined
    await scaffold?.close().catch((error: unknown) => failures.push(error))
    scaffold = undefined
    if (sidecarDir !== undefined) await rm(sidecarDir, { recursive: true, force: true }).catch((error: unknown) => failures.push(error))
    sidecarDir = undefined
    if (failures.length > 0) throw new AggregateError(failures, 'Prism recovery teardown failed')
  })

  async function launch(override: (directory: string) => ReplayOverrideDoc): Promise<void> {
    events = []
    sidecarDir = await mkdtemp(join(tmpdir(), 'prism-recovery-'))
    const replayOverride = join(sidecarDir, 'override.json')
    await writeFile(replayOverride, JSON.stringify(override(sidecarDir)))
    scaffold = await launchWebScaffold({ replayFixture: FIXTURE, replayOverride })
    scaffold.ctx.on('session/event', (_session, event: SessionEvent) => { events.push(event) })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    consoleState = watchConsole(page)
    await page.goto(scaffold.baseUrl)
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    await expect.poll(() => page.locator('html').getAttribute('data-ag-cs-style')).not.toBeNull()
    onTestFailed(() => saveFailureShot(page, 'prism-native-recovery'))
  }

  async function send(): Promise<{ settled: ReturnType<WebScaffold['whenTurnSettled']> }> {
    const prompts = fixtureUserPrompts(await readFile(FIXTURE, 'utf8'))
    expect(prompts).toHaveLength(1)
    const settled = scaffold!.whenTurnSettled(60_000)
    const composer = page.locator('[data-composer-root] textarea')
    await composer.fill(prompts[0]!)
    await composer.press('Enter')
    return { settled }
  }

  function lastReason(): string | undefined {
    const event = events.filter(event => event.type === 'turn/end').at(-1)
    return event?.type === 'turn/end' ? event.data.reason.kind : undefined
  }

  async function expectRecovered(): Promise<void> {
    await expect.poll(() => page.locator('[data-composer-root] textarea').isEnabled()).toBe(true)
    await expect.poll(() => page.locator('[data-streaming="true"]').count()).toBe(0)
    expect(consoleState.pageErrors).toEqual([])
    expect(consoleState.warnings).toEqual([])
  }

  it('cancels a confirmed pending request and restores the native composer', async () => {
    let marker = ''
    await launch((directory) => {
      marker = join(directory, 'hang-ready')
      return { patches: [{ at: 0, entry: { kind: 'hang', readyFile: marker } }] }
    })
    const { settled } = await send()
    await expect.poll(() => existsSync(marker), { timeout: 15_000 }).toBe(true)
    await page.getByRole('button', { name: 'Stop generating' }).click()
    await settled
    expect(lastReason()).toBe('aborted')
    await expectRecovered()
    await page.locator('[data-composer-root] textarea').fill('Draft after native cancellation')
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-settings-nav-item="general"]').click()
    for (const theme of ['Dark', 'Light']) {
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect.poll(() => page.locator('html').getAttribute('data-ag-cs-theme')).toBe(theme.toLowerCase())
    }
    await page.keyboard.press('Escape')
    await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
    expect(await page.locator('[data-composer-root] textarea').inputValue()).toBe('Draft after native cancellation')
  })

  it('shows a terminal AUTH failure and redacts the provider key', async () => {
    await launch(() => ({ patches: [{ at: 0, entry: {
      kind: 'throw', chunks: [], code: 'AUTH',
      message: 'Authentication Fails, Your api key: sk-preview-secret is invalid',
    } }] }))
    const { settled } = await send()
    await settled
    expect(lastReason()).toBe('error')
    expect(events.filter(event => event.type === 'llm/retry')).toHaveLength(0)
    await page.getByRole('status').filter({ hasText: 'This turn failed' }).waitFor()
    expect(await page.locator('body').innerText()).not.toContain('sk-preview-secret')
    await expectRecovered()
  })

  it('retries a transient failure and restores the answer from the durable log on reload', async () => {
    const script = deriveReplayScript(parseSessionLog(await readFile(FIXTURE, 'utf8')))
    expect(script).toHaveLength(1)
    await launch(() => ({ patches: [
      { at: 0, entry: { kind: 'throw', chunks: [], code: 'SERVER', message: 'upstream 503' } },
      { at: 1, entry: script[0]! },
    ] }))
    const { settled } = await send()
    await settled
    expect(lastReason()).toBe('completed')
    expect(events.filter(event => event.type === 'llm/retry').length).toBeGreaterThan(0)
    const answer = page.locator('[data-assistant-markdown]').last()
    await expect.poll(() => answer.innerText()).toContain('event sourcing')
    const text = await answer.innerText()
    const completedEvents = events.length
    await page.reload()
    await expect.poll(() => page.locator('[data-assistant-markdown]').last().innerText()).toBe(text)
    expect(events).toHaveLength(completedEvents)
    await expectRecovered()
  })
})
