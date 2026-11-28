// End-to-end verification of `pnpm run dev:mock` (`scripts/dev-mock.ts`) on 127.0.0.1:
// boots the isolated mock DSH_HOME + local interactive LLM/search server + real `dsh web`,
// confirms keyless onboarding & welcome notice auto-bypass, streaming markdown/thinking/title,
// tool calls (`glob` & `web_search`), and `/model` switching without touching `~/.dsh`.

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { connectFreshWorkspace, newEnglishPage, probeFreePort, REPO_ROOT, requireDist, saveFailureShot } from './support.ts'

interface ConsoleTripwire {
  readonly warnings: string[]
  readonly pageErrors: string[]
}

function attachConsoleTripwire(page: Page): ConsoleTripwire {
  const warnings: string[] = []
  const pageErrors: string[] = []
  page.on('console', (message) => {
    const type = message.type()
    if (type === 'warning' || type === 'error') {
      const text = message.text()
      if (type === 'warning' && text.includes('Error with Permissions-Policy header: Unrecognized feature:')) return
      warnings.push(`[${type}] ${text}`)
    }
  })
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
  })
  return { warnings, pageErrors }
}

async function waitForHttpReady(url: string, child: ChildProcess, timeoutMs = 45_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`dev:mock exited prematurely with code ${String(child.exitCode)}`)
    }
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Server still binding.
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(`Timed out waiting for ${url} after ${String(timeoutMs)}ms`)
}

async function stopProcessTree(child: ChildProcess | undefined): Promise<void> {
  if (child === undefined || child.exitCode !== null) return
  if (process.platform === 'win32' && child.pid !== undefined) {
    await new Promise<void>((resolve) => {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
      killer.once('exit', () => { resolve() })
      killer.once('error', () => { resolve() })
    })
    return
  }
  child.kill('SIGTERM')
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve()
    }, 5_000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

async function launchChromium(): Promise<Browser> {
  if (existsSync(chromium.executablePath())) {
    return await chromium.launch()
  }
  for (const channel of ['chrome', 'msedge'] as const) {
    try {
      return await chromium.launch({ channel })
    } catch {
      // Try next system Chromium channel.
    }
  }
  return await chromium.launch()
}

describe('web e2e: dev:mock offline local simulation', () => {
  const mockHome = join(REPO_ROOT, '.dsh-mock', `e2e-${String(process.pid)}`)
  const workspaceParent = join(mockHome, 'workspaces')
  let webPort = 0
  let baseUrl = ''
  let devMockProc: ChildProcess | undefined
  let browser: Browser | undefined
  let page: Page | undefined
  let tripwire: ConsoleTripwire | undefined
  let logs = ''

  beforeAll(async () => {
    requireDist()
    webPort = await probeFreePort()
    baseUrl = `http://127.0.0.1:${String(webPort)}`
    mkdirSync(workspaceParent, { recursive: true })

    const devMockScript = join(REPO_ROOT, 'scripts', 'dev-mock.ts')
    const tsxBin = join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs')
    devMockProc = spawn(
      process.execPath,
      [
        tsxBin,
        devMockScript,
        '--port', String(webPort),
        '--mock-port', '0',
        '--chunk-delay-ms', '2',
        '--no-open',
        '--reset',
        '--dsh-home', mockHome,
      ],
      {
        cwd: REPO_ROOT,
        // Force directory-picker-auto to mount the in-browser `browse` dialog so
        // automated Playwright tests can pick a workspace without a Win32 OS modal.
        env: { ...process.env, SSH_CONNECTION: '127.0.0.1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    devMockProc.stdout?.on('data', (chunk: Buffer) => { logs += chunk.toString('utf8') })
    devMockProc.stderr?.on('data', (chunk: Buffer) => { logs += chunk.toString('utf8') })

    await waitForHttpReady(baseUrl, devMockProc)

    browser = await launchChromium()
    page = await newEnglishPage(browser)
    tripwire = attachConsoleTripwire(page)
    await page.goto(baseUrl, { waitUntil: 'load' })
    await page.waitForSelector('[data-app-frame]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await stopProcessTree(devMockProc)
    if (existsSync(mockHome)) {
      rmSync(mockHome, { recursive: true, force: true })
    }
  })

  it('auto-bypasses onboarding, streams markdown/thinking/title, executes tools, and reflects /model switches', async () => {
    const activePage = page!
    onTestFailed(async () => {
      await saveFailureShot(activePage, 'web-e2e-dev-mock')
      if (logs.length > 0) console.error('dev:mock logs:\n', logs)
    })

    // 1. No WelcomeNotice or DeepSeekOnboardingDialog; isolated DSH_HOME seeded properly.
    await activePage.waitForTimeout(500)
    expect(await activePage.getByRole('dialog', { name: '内测声明' }).count()).toBe(0)
    expect(await activePage.getByRole('dialog', { name: 'Internal Testing Notice' }).count()).toBe(0)
    expect(await activePage.getByRole('dialog', { name: '添加一个 API Key 开始使用' }).count()).toBe(0)
    expect(await activePage.getByRole('dialog', { name: 'Add an API Key to get started' }).count()).toBe(0)
    expect(await activePage.locator('#root').evaluate(root => (root as HTMLElement).inert)).toBe(false)

    const seededCreds = readFileSync(join(mockHome, '.credentials.yaml'), 'utf8')
    expect(seededCreds).toContain('sk-mock-local-deepseek-harness')

    // 2. Connect a workspace and verify composer unlocks.
    await connectFreshWorkspace(activePage, workspaceParent, 'prism-mock-ws')
    const composer = activePage.locator('[data-composer-root] textarea')
    await composer.waitFor({ state: 'visible', timeout: 15_000 })

    // 3. Send showcase prompt -> streaming thinking + rich markdown + contextual session title.
    await composer.fill('Showcase markdown, tables, alerts, and long TypeScript code')
    await composer.press('Enter')

    const assistantMarkdown = activePage.locator('[data-assistant-markdown]').last()
    await assistantMarkdown.waitFor({ state: 'visible', timeout: 20_000 })
    await expect.poll(
      async () => await assistantMarkdown.innerText(),
      { timeout: 30_000 },
    ).toContain('pnpm run dev:mock')

    const bodyText = await activePage.locator('body').innerText()
    expect(bodyText).toContain('DeepSeek Harness Prism — Local Simulation Showcase')
    expect(bodyText).toContain('Model Comparison Table')
    expect(bodyText).toContain('deepseek-v4-flash (active)')

    await expect.poll(
      async () => await activePage.locator('[data-sidebar-workspaces]').innerText(),
      { timeout: 15_000 },
    ).toContain('Prism Markdown Showcase')

    // Wait for streaming state to settle before issuing follow-up turns.
    await expect.poll(
      async () => await activePage.locator('[data-assistant-markdown][data-streaming]').count(),
      { timeout: 15_000 },
    ).toBe(0)

    // 4. Send glob prompt -> executes glob tool and terminates cleanly with summary.
    await composer.fill('List workspace files using glob')
    await composer.press('Enter')
    await expect.poll(
      async () => await activePage.locator('[data-assistant-markdown]').last().innerText(),
      { timeout: 30_000 },
    ).toContain('Tool execution finished cleanly on 127.0.0.1 local simulation.')
    expect(await activePage.locator('[data-assistant-markdown]').last().innerText()).toContain('Tool Execution Summary')

    await expect.poll(
      async () => await activePage.locator('[data-assistant-markdown][data-streaming]').count(),
      { timeout: 15_000 },
    ).toBe(0)

    // 5. Send web_search prompt -> executes offline web_search tool from 127.0.0.1.
    await composer.fill('Use web_search to look up DeepSeek V4')
    await composer.press('Enter')
    await expect.poll(
      async () => await activePage.locator('[data-assistant-markdown]').last().innerText(),
      { timeout: 30_000 },
    ).toContain('Tool Execution Summary')
    await expect.poll(
      async () => await activePage.locator('[data-assistant-markdown][data-streaming]').count(),
      { timeout: 15_000 },
    ).toBe(0)

    // 6. Switch model via UI selector -> response reflects deepseek-v4-pro.
    const modelTrigger = activePage.getByRole('button', { name: /^Select model/i })
    await modelTrigger.click()
    await activePage.getByRole('menuitem', { name: /Model/i }).click()
    await activePage.getByRole('menuitemradio', { name: 'DeepSeek-V4-Pro' }).click()

    await composer.fill('Which model is active?')
    await composer.press('Enter')
    await expect.poll(
      async () => await activePage.locator('[data-assistant-markdown]').last().innerText(),
      { timeout: 30_000 },
    ).toContain('deepseek-v4-pro')

    expect(tripwire!.warnings).toEqual([])
    expect(tripwire!.pageErrors).toEqual([])
  }, 120_000)
})
