import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSensitivePath } from '../src/theme/host/path-guard.ts'
import { HARNESS_CREDENTIAL_FILE, PRISM_CONFIG_FILES, harnessHome, isPrivateConfigName,
  prismConfigPath, prismPrivateDirectory } from '../src/theme/host/private-config-paths.ts'

afterEach(() => vi.unstubAllEnvs())
describe('private state is excluded from generic content previews', () => {
  it('protects renamed configs, atomic copies and snapshots without banning workspace YAML', () => {
    for (const file of ['.credentials.yaml', '.credentials.yaml.bak', 'ui-prism-thought.json',
      'ui-prism-thought.json.123.tmp', 'ui-prism-wallpaper.json', 'ui-prism-suggester.json',
      'ui-prism-wallpaper.corrupt-20261212.json', 'ui-prism-thought.json-backup',
      'ui-prism/settings-snapshots/snapshot.json', 'settings-snapshots/snapshot.json', '.dsh/profile/log.jsonl']) {
      expect(isSensitivePath(`/workspace/${file}`), file).toBe(true)
    }
    for (const file of ['workflow.yaml', 'manifest.yml', 'src/app.ts']) {
      expect(isSensitivePath(`/workspace/${file}`), file).toBe(false)
    }
  })

  it('uses the actual relocated DSH_HOME and respects directory boundaries', () => {
    const home = path.resolve('relocated-profile')
    vi.stubEnv('DSH_HOME', home)
    expect(harnessHome()).toBe(home)
    expect(prismConfigPath('thought')).toBe(path.join(home, 'ui-prism-thought.json'))
    expect(prismPrivateDirectory('settings-snapshots')).toBe(path.join(home, 'ui-prism', 'settings-snapshots'))
    expect(isSensitivePath(path.join(home, 'profiles', 'web', 'session.jsonl'))).toBe(true)
    expect(isSensitivePath(path.join(`${home}-workspace`, 'file.yaml'))).toBe(false)
    expect(isSensitivePath(path.join(home, 'media', 'wallpaper.png'), { allowHarnessMedia: true })).toBe(false)
    expect(isSensitivePath(prismConfigPath('thought'), { allowHarnessMedia: true })).toBe(true)
  })

  it.each([HARNESS_CREDENTIAL_FILE, ...Object.values(PRISM_CONFIG_FILES)])(
    'protects the exact leading-dot atomic temporary for %s outside the profile', file => {
      const name = `.${file}.123.abcdef012345.tmp`
      expect(isPrivateConfigName(name)).toBe(true)
      expect(isSensitivePath(`/workspace/${name}`)).toBe(true)
      expect(isSensitivePath(`/workspace/${name}`, { allowHarnessMedia: true })).toBe(true)
      expect(isSensitivePath(`/workspace/${name.toUpperCase()}`)).toBe(true)
    },
  )

  it.each([
    '.ui-prism-thought.json.0.abcdef012345.tmp',
    '.ui-prism-thought.json.0123.abcdef012345.tmp',
    '.ui-prism-thought.json.123.abcdef01234.tmp',
    '.ui-prism-thought.json.123.abcdef0123456.tmp',
    '.ui-prism-thought.json.123.ghijkl012345.tmp',
    '.ui-prism-thought.json.123.abcdef012345.tmp.txt',
    '..ui-prism-thought.json.123.abcdef012345.tmp',
    '.ui-prism-thought-other.json.123.abcdef012345.tmp',
    '.manifest.yml.123.abcdef012345.tmp',
    '.workflow.yaml.123.abcdef012345.tmp',
  ])('does not broaden the generated-name rule to %s', name => {
    expect(isPrivateConfigName(name)).toBe(false)
    expect(isSensitivePath(`/workspace/${name}`)).toBe(false)
  })
})
