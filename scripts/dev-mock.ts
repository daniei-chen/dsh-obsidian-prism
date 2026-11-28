/**
 * Single-command offline local simulation launcher (`pnpm run dev:mock`).
 * Starts the interactive local mock LLM & search server on `127.0.0.1`,
 * seeds an isolated `DSH_HOME` (default `<repo>/.dsh-mock`) with onboarding
 * acknowledgement and a mock credential ref (never touching `~/.dsh`), and
 * boots `dsh web` with `scripts/mock.cordis.patch.yml` bound strictly to
 * `127.0.0.1`.
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import * as yaml from 'js-yaml'
import { startMockLlmServer } from '../packages/test-support/llm-mock-server/src/index.ts'

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEFAULT_PORT = 3080
const DEFAULT_MOCK_PORT = 0
const DEFAULT_CHUNK_DELAY_MS = 12
const WELCOME_NOTICE_VERSION = '2026-08-13.1'
const MOCK_DEEPSEEK_API_KEY = 'sk-mock-local-deepseek-harness'

/** Parsed options for {@link launchDevMock}. */
export interface DevMockOptions {
  /** Web UI listen port on `127.0.0.1` (default `3080`). */
  readonly port: number
  /** Local mock LLM server port on `127.0.0.1` (`0` = OS-assigned). */
  readonly mockPort: number
  /** Per-chunk SSE streaming delay in milliseconds (default `12`). */
  readonly chunkDelayMs: number
  /** Whether to open the browser after startup (false when `--no-open` is passed). */
  readonly open: boolean
  /** Wipe the isolated mock `DSH_HOME` directory before booting. */
  readonly reset: boolean
  /** Isolated `DSH_HOME` directory (default `<repo>/.dsh-mock`). */
  readonly dshHome: string
}

function parseIntegerFlag(name: string, raw: string, min: number, max: number): number {
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`dev:mock: --${name} must be an integer between ${String(min)} and ${String(max)}, got ${JSON.stringify(raw)}`)
  }
  return value
}

/**
 * Parse CLI arguments for `scripts/dev-mock.ts`.
 * @param argv - Command-line arguments excluding `node` and script path.
 * @param root - Repository root for resolving the default `.dsh-mock` home.
 * @returns Normalized {@link DevMockOptions}.
 */
export function parseDevMockArgs(argv: readonly string[], root = REPO_ROOT): DevMockOptions {
  const normalizedArgs = argv[0] === '--' ? argv.slice(1) : [...argv]
  const { values } = parseArgs({
    args: normalizedArgs,
    options: {
      'port': { type: 'string' },
      'mock-port': { type: 'string' },
      'chunk-delay-ms': { type: 'string' },
      'no-open': { type: 'boolean' },
      'reset': { type: 'boolean' },
      'dsh-home': { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  })

  return {
    port: values.port === undefined ? DEFAULT_PORT : parseIntegerFlag('port', values.port, 0, 65_535),
    mockPort: values['mock-port'] === undefined ? DEFAULT_MOCK_PORT : parseIntegerFlag('mock-port', values['mock-port'], 0, 65_535),
    chunkDelayMs: values['chunk-delay-ms'] === undefined
      ? DEFAULT_CHUNK_DELAY_MS
      : parseIntegerFlag('chunk-delay-ms', values['chunk-delay-ms'], 0, 10_000),
    open: !(values['no-open'] ?? false),
    reset: values.reset ?? false,
    dshHome: values['dsh-home'] === undefined ? join(root, '.dsh-mock') : resolve(root, values['dsh-home']),
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeCaseForPlatform(pathValue: string): string {
  return process.platform === 'win32' || process.platform === 'darwin'
    ? pathValue.toLowerCase()
    : pathValue
}

function canonicalPathWithExistingAncestor(targetPath: string): string {
  const abs = resolve(targetPath)
  const trailing: string[] = []
  let cursor = abs
  while (!existsSync(cursor)) {
    const parent = dirname(cursor)
    if (parent === cursor) return abs
    trailing.unshift(relative(parent, cursor))
    cursor = parent
  }
  const realBase = realpathSync(cursor)
  return trailing.length > 0 ? join(realBase, ...trailing) : realBase
}

function isSameOrWithinPath(candidate: string, base: string): boolean {
  const rel = relative(normalizeCaseForPlatform(base), normalizeCaseForPlatform(candidate))
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * Seed an isolated mock `DSH_HOME` directory with onboarding acknowledgement
 * and local mock credentials, preserving existing settings sections such as `ui-prism`.
 * @param dshHome - Target isolated `DSH_HOME` path (never `~/.dsh` or any subpath/ancestor).
 * @param reset - When true, remove existing `dshHome` contents before seeding.
 */
export function prepareMockDshHome(dshHome: string, reset = false): void {
  const resolvedTarget = canonicalPathWithExistingAncestor(dshHome)
  const realUserDsh = canonicalPathWithExistingAncestor(join(homedir(), '.dsh'))
  if (isSameOrWithinPath(resolvedTarget, realUserDsh)) {
    throw new Error(`dev:mock: refusing to use real user DSH home or subpath under "${realUserDsh}" as mock home`)
  }
  if (reset && isSameOrWithinPath(realUserDsh, resolvedTarget)) {
    throw new Error(`dev:mock: refusing to --reset ancestor directory "${resolvedTarget}" containing real user DSH home "${realUserDsh}"`)
  }
  if (reset && existsSync(resolvedTarget)) {
    rmSync(resolvedTarget, { recursive: true, force: true })
  }
  mkdirSync(resolvedTarget, { recursive: true })

  const settingsPath = join(resolvedTarget, 'settings.yaml')
  let settings: Record<string, unknown> = {}
  if (existsSync(settingsPath)) {
    const parsed = yaml.load(readFileSync(settingsPath, 'utf8'))
    if (isPlainObject(parsed)) settings = { ...parsed }
  }
  const existingOnboarding = isPlainObject(settings['ui-onboarding']) ? settings['ui-onboarding'] : {}
  settings['ui-onboarding'] = {
    ...existingOnboarding,
    welcomeNoticeVersion: WELCOME_NOTICE_VERSION,
  }
  writeFileSync(settingsPath, yaml.dump(settings, { lineWidth: -1 }), 'utf8')

  const credentialsPath = join(resolvedTarget, '.credentials.yaml')
  let credentials: Record<string, unknown> = { version: 1, refs: {} }
  if (existsSync(credentialsPath)) {
    const parsed = yaml.load(readFileSync(credentialsPath, 'utf8'))
    if (isPlainObject(parsed)) credentials = { ...parsed }
  }
  const existingRefs = isPlainObject(credentials.refs) ? credentials.refs : {}
  credentials.version = 1
  credentials.refs = {
    ...existingRefs,
    DEEPSEEK_API_KEY: MOCK_DEEPSEEK_API_KEY,
  }
  writeFileSync(credentialsPath, yaml.dump(credentials, { lineWidth: -1 }), { encoding: 'utf8', mode: 0o600 })
}

/**
 * Construct a child process environment for `dsh web` with isolated `DSH_HOME`,
 * `DSH_MOCK_LLM=1`, `DSH_TELEMETRY_DISABLED=1`, loopback mock URLs, and no
 * ambient `DEEPSEEK_API_KEY`.
 * @param baseEnv - Base process environment.
 * @param dshHome - Isolated mock `DSH_HOME` directory.
 * @param mockBaseUrl - Bound mock server URL on `127.0.0.1`.
 * @returns Isolated environment dictionary for spawning `dsh web`.
 */
export function buildMockChildEnv(
  baseEnv: NodeJS.ProcessEnv,
  dshHome: string,
  mockBaseUrl: string,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv }
  delete env.DEEPSEEK_API_KEY
  env.DSH_HOME = dshHome
  env.DSH_MOCK_LLM = '1'
  env.DSH_TELEMETRY_DISABLED = '1'
  env.DEEPSEEK_BASE_URL = mockBaseUrl
  env.DEEPSEEK_SEARCH_BASE_URL = `${mockBaseUrl}/anthropic/v1`
  return env
}

/**
 * Launch the interactive mock LLM/search server and `dsh web` strictly on `127.0.0.1`.
 * @param options - Parsed dev-mock options.
 * @returns Exit code from the child `dsh web` process.
 */
export async function launchDevMock(options: DevMockOptions): Promise<number> {
  const webDistIndex = join(REPO_ROOT, 'apps', 'web', 'dist', 'index.html')
  const cliBin = join(REPO_ROOT, 'apps', 'cli', 'lib', 'bin.js')
  if (!existsSync(webDistIndex) || !existsSync(cliBin)) {
    throw new Error('dev:mock: built artifacts (apps/web/dist/index.html & apps/cli/lib/bin.js) are missing — run `pnpm run build` first')
  }

  prepareMockDshHome(options.dshHome, options.reset)
  const mockServer = await startMockLlmServer({
    host: '127.0.0.1',
    port: options.mockPort,
    sequence: ['interactive'],
    repeatLast: true,
    chunkSize: 12,
    chunkDelayMs: options.chunkDelayMs,
    enableAnthropicSearch: true,
  })

  const patchPath = join(REPO_ROOT, 'scripts', 'mock.cordis.patch.yml')
  const env = buildMockChildEnv(process.env, options.dshHome, mockServer.baseURL)
  const childArgs = [
    cliBin,
    'web',
    '--patch', patchPath,
    '--host', '127.0.0.1',
    '--port', String(options.port),
    ...options.open ? [] : ['--no-open'],
  ]

  process.stdout.write(
    `dev:mock: mock LLM & search server listening at ${mockServer.baseURL} (DSH_HOME=${options.dshHome})\n`,
  )

  const child = spawn(process.execPath, childArgs, {
    cwd: REPO_ROOT,
    env,
    stdio: 'inherit',
  })

  let shuttingDown = false
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return
    shuttingDown = true
    if (!child.killed && child.exitCode === null) {
      child.kill(signal)
    }
  }
  const onSigint = (): void => { shutdown('SIGINT') }
  const onSigterm = (): void => { shutdown('SIGTERM') }
  process.on('SIGINT', onSigint)
  process.on('SIGTERM', onSigterm)

  try {
    const code = await new Promise<number>((resolveExit, rejectExit) => {
      child.once('error', rejectExit)
      child.once('exit', (exitCode, signal) => {
        if (exitCode !== null) resolveExit(exitCode)
        else if (signal === 'SIGINT') resolveExit(130)
        else if (signal === 'SIGTERM') resolveExit(143)
        else resolveExit(1)
      })
    })
    return code
  } finally {
    process.off('SIGINT', onSigint)
    process.off('SIGTERM', onSigterm)
    await mockServer.close()
  }
}

function isEntry(): boolean {
  const entry = process.argv[1]
  if (entry === undefined) return false
  try {
    return pathToFileURL(realpathSync(entry)).href === import.meta.url
  } catch {
    return pathToFileURL(resolve(entry)).href === import.meta.url
  }
}

if (isEntry()) {
  const options = parseDevMockArgs(process.argv.slice(2))
  const exitCode = await launchDevMock(options)
  process.exitCode = exitCode
}
