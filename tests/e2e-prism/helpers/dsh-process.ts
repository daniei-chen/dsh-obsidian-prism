import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as yaml from 'js-yaml'
import {
  startMockLlmServer,
  type MockLlmBehavior,
  type MockLlmServer,
  type MockLlmServerOptions,
} from '@deepseek-ai/dsh-llm-mock-server'
import {
  startMockGtxProxy,
  startMockUsageRewriteProxy,
  type MockGtxProxyHandle,
  type MockUsageProxyHandle,
} from './mock-gtx-proxy.ts'

export const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
export const CLI_BIN = join(REPO_ROOT, 'apps', 'cli', 'lib', 'bin.js')
export const WEB_DIST_INDEX = join(REPO_ROOT, 'apps', 'web', 'dist', 'index.html')
export const MOCK_PATCH_PATH = join(REPO_ROOT, 'scripts', 'mock.cordis.patch.yml')
export const PIN_BROWSE_OVERLAY_PATH = join(
  REPO_ROOT,
  'tests',
  'e2e-prism',
  'overlays',
  'pin-browse-picker.overlay.yml',
)
export const SAMPLE_WORKSPACE_FIXTURE = join(
  REPO_ROOT,
  'tests',
  'e2e-prism',
  'fixtures',
  'sample-workspace',
)
export const WELCOME_NOTICE_VERSION = '2026-08-13.1'
export const MOCK_API_KEY = 'sk-mock-local-deepseek-harness'

export interface DshProcessOptions {
  /** Whether to start the local mock LLM server and attach `mock.cordis.patch.yml`. Default: `true`. */
  readonly useMock?: boolean
  /** Ordered mock behaviors when `useMock` is true. Default: `['interactive']`. */
  readonly sequence?: readonly MockLlmBehavior[]
  /** Reuse final mock behavior after `sequence` is consumed. Default: `true`. */
  readonly repeatLast?: boolean
  readonly retryAfterMs?: number
  readonly disconnectDelayMs?: number
  readonly chunkSize?: number
  readonly chunkDelayMs?: number
  readonly enableAnthropicSearch?: boolean
  readonly successText?: string
  readonly partialText?: string
  readonly reasoningText?: string
  /** Seed `ui-onboarding.welcomeNoticeVersion` in `settings.yaml`. Default: `true`. */
  readonly seedWelcomeNotice?: boolean
  /** Seed `DSH_HOME/.credentials.yaml` with mock API key. Default: `true`. */
  readonly seedCredentials?: boolean
  /** Optional initial `ui-theme.preference` written to `settings.yaml`. */
  readonly themePreference?: 'dark' | 'light' | 'system'
  /** Optional initial `ui-prism` section written to `settings.yaml`. */
  readonly uiPrismSeed?: Record<string, unknown>
  /** Optional raw content to overwrite `settings.yaml` (e.g. corrupt config tests). */
  readonly rawSettingsContent?: string
  /** Additional `--patch` files passed after `web`. */
  readonly extraPatches?: readonly string[]
  /** Override host passed to `dsh web --host`. Default: `'127.0.0.1'`. */
  readonly host?: string
  /** Override port passed to `dsh web --port`. Default: `0`. */
  readonly port?: number
  /** Extra environment variables for child process. */
  readonly extraEnv?: Record<string, string | undefined>
  /** Route translate.googleapis.com through local hermetic mock GTX proxy. Default: `useMock`. */
  readonly useMockGtxProxy?: boolean
  /** Override `usage.prompt_tokens` returned by mock SSE responses (e.g. `850_000` for >=80% context). */
  readonly mockPromptTokens?: number
}

export interface DshProcessHandle {
  readonly baseUrl: string
  readonly port: number
  readonly tempRoot: string
  readonly workspaceCwd: string
  readonly dshHome: string
  readonly dshAgentsHome: string
  readonly dshBundledSkillDir: string
  readonly mockServer: MockLlmServer | undefined
  readonly mockGtxProxy: MockGtxProxyHandle | undefined
  readonly child: ChildProcess
  getLogs(): string
  /** Restart the Host on the same origin, retaining durable files and mock services; await before stopping. */
  restart(): Promise<void>
  stop(): Promise<void>
}

export function assertBuiltArtifactsExist(): void {
  if (!existsSync(CLI_BIN)) {
    throw new Error(`Missing built CLI entrypoint: ${CLI_BIN}. Run "pnpm run build" first.`)
  }
  if (!existsSync(WEB_DIST_INDEX)) {
    throw new Error(`Missing built web dist: ${WEB_DIST_INDEX}. Run "pnpm run build" first.`)
  }
}

async function stopChildTree(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return

  if (process.platform === 'win32' && child.pid !== undefined) {
    try {
      child.kill('SIGTERM')
    } catch {
      // Ignore if already exiting.
    }
    const exitedOnTerm = await new Promise<boolean>((resolveExit) => {
      const timer = setTimeout(() => { resolveExit(false) }, 3_000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolveExit(true)
      })
    })
    if (exitedOnTerm || child.exitCode !== null) return

    await new Promise<void>((resolveKill) => {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      killer.once('exit', () => { resolveKill() })
      killer.once('error', () => { resolveKill() })
    })
    return
  }

  child.kill('SIGTERM')
  await new Promise<void>((resolveExit) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        // Ignore
      }
      resolveExit()
    }, 5_000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolveExit()
    })
  })
}

async function waitForBootUrl(
  child: ChildProcess,
  getLogs: () => string,
  timeoutMs = 90_000,
): Promise<string> {
  const regex = /dsh web:\s*(http:\/\/[^\s]+)/
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const match = regex.exec(getLogs())
    if (match?.[1] !== undefined) {
      return match[1].replace(/\/+$/, '')
    }
    if (child.exitCode !== null) {
      throw new Error(
        `dsh web exited prematurely with code ${String(child.exitCode)}. Logs:\n${getLogs()}`,
      )
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 100))
  }
  throw new Error(`Timed out after ${String(timeoutMs)}ms waiting for "dsh web:" URL. Logs:\n${getLogs()}`)
}

async function verifyRootBootHtml(baseUrl: string): Promise<void> {
  const response = await fetch(`${baseUrl}/`)
  if (response.status !== 200) {
    throw new Error(`GET ${baseUrl}/ returned HTTP ${String(response.status)}`)
  }
  const html = await response.text()
  if (!html.includes('__DSH_BOOT__')) {
    throw new Error(`GET ${baseUrl}/ did not include __DSH_BOOT__ script`)
  }
}

export async function startDshProcess(options: DshProcessOptions = {}): Promise<DshProcessHandle> {
  assertBuiltArtifactsExist()

  const useMock = options.useMock ?? true
  let mockServer: MockLlmServer | undefined
  if (useMock) {
    const mockOptions: MockLlmServerOptions = {
      host: '127.0.0.1',
      port: 0,
      sequence: options.sequence ?? ['interactive'],
      repeatLast: options.repeatLast ?? true,
      enableAnthropicSearch: options.enableAnthropicSearch ?? true,
      chunkSize: options.chunkSize ?? 12,
      chunkDelayMs: options.chunkDelayMs ?? 2,
    }
    if (options.retryAfterMs !== undefined) {
      (mockOptions as { retryAfterMs: number }).retryAfterMs = options.retryAfterMs
    }
    if (options.disconnectDelayMs !== undefined) {
      (mockOptions as { disconnectDelayMs: number }).disconnectDelayMs = options.disconnectDelayMs
    }
    if (options.successText !== undefined) {
      (mockOptions as { successText: string }).successText = options.successText
    }
    if (options.partialText !== undefined) {
      (mockOptions as { partialText: string }).partialText = options.partialText
    }
    if (options.reasoningText !== undefined) {
      (mockOptions as { reasoningText: string }).reasoningText = options.reasoningText
    }
    mockServer = await startMockLlmServer(mockOptions)
  }

  const tempRoot = mkdtempSync(join(tmpdir(), 'dsh-prism-e2e-'))
  const workspaceCwd = join(tempRoot, 'workspace')
  const dshHome = join(tempRoot, 'dsh-home')
  const dshAgentsHome = join(tempRoot, 'dsh-agents-home')
  const dshBundledSkillDir = join(tempRoot, 'dsh-bundled-skills')

  let usageProxy: MockUsageProxyHandle | undefined
  if (useMock && mockServer !== undefined && options.mockPromptTokens !== undefined) {
    usageProxy = await startMockUsageRewriteProxy(mockServer.baseURL, options.mockPromptTokens)
  }

  let mockGtxProxy: MockGtxProxyHandle | undefined
  if (options.useMockGtxProxy ?? useMock) {
    mockGtxProxy = await startMockGtxProxy(tempRoot)
  }

  mkdirSync(workspaceCwd, { recursive: true })
  mkdirSync(dshHome, { recursive: true })
  mkdirSync(dshAgentsHome, { recursive: true })
  mkdirSync(dshBundledSkillDir, { recursive: true })
  cpSync(SAMPLE_WORKSPACE_FIXTURE, workspaceCwd, { recursive: true })

  const settingsPath = join(dshHome, 'settings.yaml')
  if (options.rawSettingsContent !== undefined) {
    writeFileSync(settingsPath, options.rawSettingsContent, 'utf8')
  } else {
    const settings: Record<string, unknown> = {}
    if (options.seedWelcomeNotice ?? true) {
      settings['ui-onboarding'] = { welcomeNoticeVersion: WELCOME_NOTICE_VERSION }
    }
    if (options.themePreference !== undefined) {
      settings['ui-theme'] = { preference: options.themePreference }
    }
    if (options.uiPrismSeed !== undefined) {
      settings['ui-prism'] = options.uiPrismSeed
    }
    if (Object.keys(settings).length > 0) {
      writeFileSync(settingsPath, yaml.dump(settings, { lineWidth: -1 }), 'utf8')
    }
  }

  if (options.seedCredentials ?? true) {
    const credentialsPath = join(dshHome, '.credentials.yaml')
    const creds = {
      version: 1,
      refs: {
        DEEPSEEK_API_KEY: MOCK_API_KEY,
      },
    }
    writeFileSync(credentialsPath, yaml.dump(creds, { lineWidth: -1 }), { encoding: 'utf8', mode: 0o600 })
  }

  const childArgs: string[] = [
    CLI_BIN,
    'web',
  ]
  if (useMock) {
    childArgs.push('--patch', MOCK_PATCH_PATH)
  }
  childArgs.push('--patch', PIN_BROWSE_OVERLAY_PATH)
  if (options.extraPatches !== undefined) {
    for (const patchFile of options.extraPatches) {
      childArgs.push('--patch', patchFile)
    }
  }
  childArgs.push(
    '--no-open',
    '--host', options.host ?? '127.0.0.1',
    '--port', String(options.port ?? 0),
  )

  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.DEEPSEEK_API_KEY
  env.DSH_HOME = dshHome
  env.DSH_AGENTS_HOME = dshAgentsHome
  env.DSH_BUNDLED_SKILL_DIR = dshBundledSkillDir
  env.SSH_CONNECTION = '127.0.0.1'
  env.DSH_TELEMETRY_DISABLED = '1'
  if (useMock && mockServer !== undefined) {
    env.DSH_MOCK_LLM = '1'
    env.DEEPSEEK_BASE_URL = usageProxy?.baseUrl ?? mockServer.baseURL
    env.DEEPSEEK_SEARCH_BASE_URL = `${mockServer.baseURL}/anthropic/v1`
  } else {
    delete env.DSH_MOCK_LLM
    delete env.DEEPSEEK_BASE_URL
    delete env.DEEPSEEK_SEARCH_BASE_URL
  }
  if (mockGtxProxy !== undefined) {
    env.HTTPS_PROXY = mockGtxProxy.proxyUrl
    env.https_proxy = mockGtxProxy.proxyUrl
    env.NODE_EXTRA_CA_CERTS = mockGtxProxy.caCertPath
    env.NO_PROXY = '127.0.0.1,localhost'
    env.no_proxy = '127.0.0.1,localhost'
  }
  if (options.extraEnv !== undefined) {
    for (const [k, v] of Object.entries(options.extraEnv)) {
      if (v === undefined) delete env[k]
      else env[k] = v
    }
  }

  let logs = ''
  const spawnHost = (): ChildProcess => {
    const processHandle = spawn(process.execPath, childArgs, {
      cwd: REPO_ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    processHandle.stdout?.on('data', (chunk: Buffer) => { logs += chunk.toString('utf8') })
    processHandle.stderr?.on('data', (chunk: Buffer) => { logs += chunk.toString('utf8') })
    return processHandle
  }
  let child = spawnHost()

  let stopped = false
  const stop = async (): Promise<void> => {
    if (stopped) return
    stopped = true
    await stopChildTree(child)
    if (mockGtxProxy !== undefined) {
      await mockGtxProxy.close()
    }
    if (usageProxy !== undefined) {
      await usageProxy.close()
    }
    if (mockServer !== undefined) {
      await mockServer.close()
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        if (existsSync(tempRoot)) {
          rmSync(tempRoot, { recursive: true, force: true })
        }
        break
      } catch {
        await new Promise(resolveRetry => setTimeout(resolveRetry, 150))
      }
    }
  }

  try {
    const baseUrl = await waitForBootUrl(child, () => logs, 90_000)
    await verifyRootBootHtml(baseUrl)
    const parsedUrl = new URL(baseUrl)
    const port = Number(parsedUrl.port)
    const restart = async (): Promise<void> => {
      if (stopped) throw new Error('Cannot restart a stopped dsh test process')
      await stopChildTree(child)
      childArgs[childArgs.indexOf('--port') + 1] = String(port)
      const logStart = logs.length
      child = spawnHost()
      try {
        const restartedUrl = await waitForBootUrl(child, () => logs.slice(logStart), 90_000)
        if (restartedUrl !== baseUrl) throw new Error('Restarted dsh test process changed origin')
        await verifyRootBootHtml(baseUrl)
      } catch (error) {
        await stop()
        throw error
      }
    }
    return {
      baseUrl,
      port,
      tempRoot,
      workspaceCwd,
      dshHome,
      dshAgentsHome,
      dshBundledSkillDir,
      mockServer,
      mockGtxProxy,
      get child() { return child },
      getLogs: () => logs,
      restart,
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

export function readDshSettingsYaml(dshHome: string): Record<string, unknown> {
  const settingsPath = join(dshHome, 'settings.yaml')
  if (!existsSync(settingsPath)) return {}
  const raw = readFileSync(settingsPath, 'utf8')
  const parsed = yaml.load(raw)
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {}
}
