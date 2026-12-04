import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismReleaseUpdate } from '../src/host/prism-release-update.ts'
import { findPrismPluginUpdate, PRISM_RELEASES_URL } from '../src/shared/prism-release.ts'

const release = 'v0.0.2-rc.300'
const target = process.platform === 'win32' ? 'windows-x64' : 'linux-x64'
const supported = process.arch === 'x64' && (process.platform === 'win32' || process.platform === 'linux')
const file = `dsh-obsidian-prism-${release}-${target}.zip`
const downloadUrl = `${PRISM_RELEASES_URL}/download/${release}/${file}`
const launcher = fileURLToPath(new URL('../../../../scripts/release/launch-prism-preview.mjs', import.meta.url))
const roots: string[] = []

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

function github(releaseBytes: Uint8Array, checksum = createHash('sha256').update(releaseBytes).digest('hex')) {
  const response = {
    draft: false, tag_name: release,
    assets: [{ name: file, state: 'uploaded', browser_download_url: downloadUrl, digest: `sha256:${checksum}`, size: releaseBytes.byteLength }],
  }
  const network = vi.fn(async (url: URL | string | Request) => {
    const requestUrl = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    if (requestUrl.startsWith('https://api.github.com/')) {
      return Response.json([{ ...response, draft: true }, { ...response, tag_name: 'v0.0.0' }, response])
    }
    if (requestUrl === downloadUrl) return new Response(Uint8Array.from(releaseBytes))
    throw new Error('Unexpected network request')
  })
  vi.stubGlobal('fetch', network)
  return network
}

async function managedInstall() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'prism-update-')))
  roots.push(root)
  const home = join(root, '.prism-home')
  vi.stubEnv('DSH_PRISM_MANAGED_ROOT', root)
  vi.stubEnv('DSH_HOME', home)
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'dsh-obsidian-prism-preview', private: true }))
  await mkdir(home)
  await writeFile(join(home, 'session.txt'), 'old session')
  return { root, home }
}

async function packFixture(root: string): Promise<Uint8Array> {
  const source = join(root, 'fixture')
  const npmArgs = ['pack', '--ignore-scripts', '--pack-destination', root]
  await mkdir(join(source, 'lib'), { recursive: true })
  await writeFile(join(source, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.0.0', bin: { dsh: 'lib/bin.js' } }))
  await writeFile(join(source, 'lib', 'bin.js'), 'console.log(JSON.stringify({ version: "fixture", home: process.env.DSH_HOME }))\n')
  if (process.platform === 'win32') {
    const npm = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
    execFileSync(process.execPath, [npm, ...npmArgs], { cwd: source, stdio: 'pipe' })
  } else {
    execFileSync('npm', npmArgs, { cwd: source, stdio: 'pipe' })
  }
  const filename = 'deepseek-ai-dsh-0.0.0.tgz'
  return zipSync({
    'package.json': Buffer.from(JSON.stringify({
      name: 'dsh-obsidian-prism-preview', version: release.slice(1),
      dependencies: { '@deepseek-ai/dsh': `file:./packages/${filename}` },
    })),
    [`packages/${filename}`]: await readFile(join(root, filename)),
  })
}

describe('Prism plugin release discovery', () => {
  it('upgrades an installed rc to stable without downgrading a stable install to an rc', async () => {
    const release = (version: string) => ({
      draft: false, tag_name: version,
      assets: [{
        name: `dsh-obsidian-prism-${version.slice(1)}.tgz`, state: 'uploaded',
        browser_download_url: `${PRISM_RELEASES_URL}/download/${version}/dsh-obsidian-prism-${version.slice(1)}.tgz`,
        digest: `sha256:${'a'.repeat(64)}`, size: 1024,
      }],
    })
    const fetchRelease = vi.fn(async () => Response.json([release('v0.0.1-rc.9'), release('v0.0.1')]))
    await expect(findPrismPluginUpdate('v0.0.1-rc.7', fetchRelease as unknown as typeof fetch))
      .resolves.toMatchObject({ version: 'v0.0.1' })
    await expect(findPrismPluginUpdate('v0.0.1', fetchRelease as unknown as typeof fetch)).resolves.toBeNull()
    const nextStable = vi.fn(async () => Response.json([release('v0.0.1'), release('v0.0.2')]))
    await expect(findPrismPluginUpdate('v0.0.1', nextStable as unknown as typeof fetch))
      .resolves.toMatchObject({ version: 'v0.0.2' })
  })

  it('selects the newest public GitHub tarball with a valid digest', async () => {
    const assetName = 'dsh-obsidian-prism-0.0.1-rc.5.tgz'
    const downloadUrl = `${PRISM_RELEASES_URL}/download/v0.0.1-rc.5/${assetName}`
    const fetchRelease = vi.fn(async () => Response.json([
      {
        draft: false,
        tag_name: 'v0.0.1-rc.5',
        assets: [{
          name: assetName,
          state: 'uploaded',
          browser_download_url: downloadUrl,
          digest: `sha256:${'a'.repeat(64)}`,
          size: 1024,
        }],
      },
      {
        draft: false,
        tag_name: 'v0.0.1-rc.4',
        assets: [],
      },
    ]))

    await expect(findPrismPluginUpdate('v0.0.1-rc.3', fetchRelease as unknown as typeof fetch))
      .resolves.toEqual({ version: 'v0.0.1-rc.5', downloadUrl })
    expect(fetchRelease).toHaveBeenCalledOnce()
  })

  it('skips draft releases and assets without a usable SHA-256 digest', async () => {
    const assetName = 'dsh-obsidian-prism-0.0.1-rc.5.tgz'
    const downloadUrl = `${PRISM_RELEASES_URL}/download/v0.0.1-rc.5/${assetName}`
    const fetchRelease = vi.fn(async () => Response.json([
      {
        draft: true,
        tag_name: 'v0.0.1-rc.6',
        assets: [{
          name: 'dsh-obsidian-prism-0.0.1-rc.6.tgz',
          state: 'uploaded',
          browser_download_url: `${PRISM_RELEASES_URL}/download/v0.0.1-rc.6/dsh-obsidian-prism-0.0.1-rc.6.tgz`,
          digest: `sha256:${'b'.repeat(64)}`,
          size: 1024,
        }],
      },
      {
        draft: false,
        tag_name: 'v0.0.1-rc.5',
        assets: [{
          name: assetName,
          state: 'uploaded',
          browser_download_url: downloadUrl,
          digest: 'sha256:missing',
          size: 1024,
        }],
      },
    ]))

    await expect(findPrismPluginUpdate('v0.0.1-rc.3', fetchRelease as unknown as typeof fetch))
      .resolves.toBeNull()
  })
})

describe.skipIf(!supported)('Prism packaged release updates', () => {
  it('offers a compatible release to a source checkout without downloading it', async () => {
    vi.stubEnv('DSH_PRISM_MANAGED_ROOT', undefined)
    const network = github(new Uint8Array([1]))
    const update = new PrismReleaseUpdate()
    await expect(update.check()).resolves.toEqual({ candidate: { version: release, downloadUrl }, pendingVersion: null, managed: false })
    await expect(update.install(release)).rejects.toThrow(/packaged Prism launcher/u)
    expect(network).toHaveBeenCalledOnce()
  })

  it('rejects altered bytes without selecting a restart target or modifying the existing data', async () => {
    const { root, home } = await managedInstall()
    github(new Uint8Array([3]), '0'.repeat(64))
    const update = new PrismReleaseUpdate()
    await expect(update.install(release)).rejects.toThrow(/checksum/u)
    await expect(readFile(join(root, '.prism-selected.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(join(home, 'session.txt'), 'utf8')).resolves.toBe('old session')
  })

  it('installs an isolated package and starts it through the launcher with the original data directory', async () => {
    const { root, home } = await managedInstall()
    const bytes = await packFixture(root)
    github(bytes)
    const update = new PrismReleaseUpdate()
    await expect(update.install(release)).resolves.toBe(release)
    await expect(update.check()).resolves.toMatchObject({ managed: true, pendingVersion: release })
    const launchFile = join(root, 'launch.mjs')
    await writeFile(launchFile, await readFile(launcher))
    const output = execFileSync(process.execPath, [launchFile, '--version'], { cwd: root, encoding: 'utf8' })
    expect(JSON.parse(output)).toEqual({ version: 'fixture', home })
    await expect(readFile(join(home, 'session.txt'), 'utf8')).resolves.toBe('old session')
  }, 30_000)
})
