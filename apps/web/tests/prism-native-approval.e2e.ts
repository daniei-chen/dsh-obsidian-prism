/** Prism approval through native filesystem policy; only model responses are replayed. */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterEach, describe, expect, it, onTestFailed } from 'vitest'
import { CallId } from '@deepseek-ai/dsh-llm'
import type { ReplayEntry } from '@deepseek-ai/dsh-llm-replay'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-user-approval'
import { captureStableAria, launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, readEnglishComposerPermission, REPO_ROOT, saveFailureShot } from './support.ts'

const FIXTURE = fileURLToPath(new URL('./snapshots/approval-composer/session.jsonl', import.meta.url))
const CONTENT = 'Prism approval: verified filesystem effect.\n'

function writeStep(id: string, escalate: boolean): ReplayEntry {
  const block = {
    type: 'tool-call' as const, id: CallId(id), name: 'write',
    arguments: JSON.stringify({
      file_path: 'prism-approval.txt', content: CONTENT,
      ...escalate ? { sandbox_permissions: 'workspace-write', justification: 'Create the requested file after the observed read-only denial.' } : {},
    }),
  }
  return { kind: 'chunks', chunks: [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id: block.id, name: block.name, argumentsDelta: block.arguments },
    { type: 'block-end', index: 0, block },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ] }
}

describe('web e2e: Prism native file approval', () => {
  let scaffold: WebScaffold | undefined
  let browser: Browser | undefined
  let page: Page
  let sidecar: string | undefined

  afterEach(async () => {
    const failures: unknown[] = []
    await browser?.close().catch((error: unknown) => failures.push(error))
    await scaffold?.close().catch((error: unknown) => failures.push(error))
    if (sidecar !== undefined) await rm(sidecar, { recursive: true, force: true }).catch((error: unknown) => failures.push(error))
    browser = undefined
    scaffold = undefined
    sidecar = undefined
    if (failures.length > 0) throw new AggregateError(failures, 'Prism approval teardown failed')
  })

  it.each(['allow', 'refuse'] as const)('keeps %s reachable and enforces the filesystem outcome', async (decision) => {
    sidecar = await mkdtemp(join(tmpdir(), 'prism-approval-'))
    const replayOverride = join(sidecar, 'script.json')
    const script: ReplayEntry[] = [writeStep('prism-write-denied', false), writeStep('prism-write-approval', true), {
      kind: 'chunks', chunks: [
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'text-delta', index: 0, text: 'Request answered.' },
        { type: 'block-end', index: 0, block: { type: 'text', text: 'Request answered.' } },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
    }]
    await writeFile(replayOverride, JSON.stringify(script))
    scaffold = await launchWebScaffold({ replayFixture: FIXTURE, replayOverride })
    const events: SessionEvent[] = []
    scaffold.ctx.on('session/event', (_session, event: SessionEvent) => { events.push(event) })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    const consoleState = watchConsole(page)
    onTestFailed(() => saveFailureShot(page, `prism-native-approval-${decision}`))
    await page.goto(scaffold.baseUrl)
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    await expect.poll(() => page.locator('html').getAttribute('data-ag-cs-style')).not.toBeNull()
    await page.locator('[aria-label^="Access mode"]').click()
    await page.getByRole('menuitem', { name: 'Read Only' }).click()
    const settled = scaffold.whenTurnSettled(60_000)
    const input = page.locator('[data-composer-root] textarea')
    await input.fill('Create prism-approval.txt; if read-only denies it, request approval once.')
    await input.press('Enter')
    const panel = page.locator('[data-approval-key]')
    await panel.waitFor({ timeout: 15_000 })
    const file = join(scaffold.workspaceCwd, 'workspace', 'prism-approval.txt')
    expect(existsSync(file)).toBe(false)
    const initialResults = events.filter(event => event.type === 'tool/result')
    expect(initialResults).toHaveLength(1)
    expect(JSON.stringify(initialResults)).toContain('read-only')
    const captures = join(REPO_ROOT, '.artifacts', 'prism-native-approval')
    await mkdir(captures, { recursive: true })
    const geometry = []
    for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(viewport)
      if (viewport.width <= 600) {
        await expect.poll(() => page.locator('[data-sidebar-root]').getAttribute('data-sidebar-collapsed')).toBe('true')
      }
      await expect.poll(() => panel.locator('button').evaluateAll(nodes => nodes.every((el) => {
        const rect = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
      }))).toBe(true)
      const buttons = await panel.locator('button').evaluateAll(nodes => nodes.map((el) => {
        const rect = el.getBoundingClientRect()
        const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        return {
          text: el.textContent, x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom,
          hit: el.contains(target), target: target?.outerHTML.slice(0, 600),
        }
      }))
      await page.screenshot({ path: join(captures, `${decision}-${viewport.width}.png`) })
      await writeFile(join(captures, `${decision}-${viewport.width}-geometry.json`), JSON.stringify(buttons, null, 2))
      expect(buttons).toHaveLength(2)
      for (const button of buttons) {
        expect(button.x).toBeGreaterThanOrEqual(0)
        expect(button.y).toBeGreaterThanOrEqual(0)
        expect(button.right).toBeLessThanOrEqual(viewport.width)
        expect(button.bottom).toBeLessThanOrEqual(viewport.height)
        expect(button.hit, JSON.stringify({ viewport, button })).toBe(true)
      }
      geometry.push({ viewport, buttons })
    }

    await writeFile(join(captures, `${decision}-waiting.aria.md`), await captureStableAria(page, '[data-approval-key]', scaffold.workspaceCwd))
    await panel.getByRole('button', { name: decision === 'allow' ? 'Allow once' : 'Reject', exact: true }).click()
    await settled
    await panel.waitFor({ state: 'detached' })
    await expect.poll(() => input.isEnabled()).toBe(true)
    const decisionEvent = events.filter(event => event.type === 'approval/decided').at(-1)
    expect(JSON.stringify(decisionEvent)).toContain(decision === 'allow' ? 'allowed-once' : 'rejected')
    if (decision === 'allow') expect(await readFile(file, 'utf8')).toBe(CONTENT)
    else expect(existsSync(file)).toBe(false)
    expect(events.filter(event => event.type === 'tool/result')).toHaveLength(2)
    expect(await readEnglishComposerPermission(page)).toBe('Read Only')
    expect(consoleState.pageErrors).toEqual([])
    expect(consoleState.warnings).toEqual([])
    await writeFile(join(captures, `${decision}-evidence.json`), JSON.stringify({ geometry, decisionEvent, consoleState }, null, 2))
  })
})
