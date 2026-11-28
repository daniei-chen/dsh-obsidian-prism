import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import * as yaml from 'js-yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { buildMockChildEnv, parseDevMockArgs, prepareMockDshHome } from './dev-mock.ts'

describe('scripts/dev-mock', () => {
  const tempDirs: string[] = []

  const makeTempDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-dev-mock-spec-'))
    tempDirs.push(dir)
    return dir
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it('refuses ~/.dsh, subpaths under ~/.dsh/*, and --reset on ancestors containing ~/.dsh', () => {
    const realUserDsh = join(homedir(), '.dsh')
    expect(() => { prepareMockDshHome(realUserDsh, false) }).toThrow(/refusing to use real user DSH home/)
    expect(() => { prepareMockDshHome(join(realUserDsh, 'nested', 'sub'), false) }).toThrow(/refusing to use real user DSH home/)
    expect(() => { prepareMockDshHome(homedir(), true) }).toThrow(/refusing to --reset ancestor directory/)
  })

  it('seeds isolated mock DSH_HOME, preserves ui-prism settings, and supports reset', () => {
    const base = makeTempDir()
    const mockHome = join(base, 'mock-home')
    mkdirSync(mockHome, { recursive: true })
    writeFileSync(
      join(mockHome, 'settings.yaml'),
      yaml.dump({ 'ui-prism': { palette: 'warm', mascot: 'whale' } }),
      'utf8',
    )

    prepareMockDshHome(mockHome, false)
    const seeded = yaml.load(readFileSync(join(mockHome, 'settings.yaml'), 'utf8')) as Record<string, unknown>
    expect(seeded['ui-prism']).toEqual({ palette: 'warm', mascot: 'whale' })
    expect(seeded['ui-onboarding']).toEqual({ welcomeNoticeVersion: '2026-08-13.1' })

    const creds = yaml.load(readFileSync(join(mockHome, '.credentials.yaml'), 'utf8')) as Record<string, unknown>
    expect(creds.version).toBe(1)
    expect((creds.refs as Record<string, unknown>).DEEPSEEK_API_KEY).toBe('sk-mock-local-deepseek-harness')

    writeFileSync(join(mockHome, 'stale.txt'), 'stale', 'utf8')
    prepareMockDshHome(mockHome, true)
    expect(existsSync(join(mockHome, 'stale.txt'))).toBe(false)
    expect(existsSync(join(mockHome, 'settings.yaml'))).toBe(true)
  })

  it('parses CLI flags and constructs isolated loopback child env', () => {
    const parsed = parseDevMockArgs(['--', '--port', '4123', '--no-open', '--reset', '--dsh-home', '.dsh-mock/custom'], '/repo')
    expect(parsed.port).toBe(4123)
    expect(parsed.open).toBe(false)
    expect(parsed.reset).toBe(true)

    const env = buildMockChildEnv({ DEEPSEEK_API_KEY: 'sk-real-secret', PATH: 'x' }, '/repo/.dsh-mock', 'http://127.0.0.1:45555')
    expect(env.DEEPSEEK_API_KEY).toBeUndefined()
    expect(env.DSH_MOCK_LLM).toBe('1')
    expect(env.DEEPSEEK_BASE_URL).toBe('http://127.0.0.1:45555')
    expect(env.DEEPSEEK_SEARCH_BASE_URL).toBe('http://127.0.0.1:45555/anthropic/v1')
  })
})
