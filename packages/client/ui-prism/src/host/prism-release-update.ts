import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { unzipSync } from 'fflate'
import { PRISM_RELEASE, PRISM_RELEASES_URL, type PrismUpdateStatus } from '../shared/prism-release.ts'

const catalog = 'https://api.github.com/repos/daniei-chen/dsh-obsidian-prism/releases?per_page=30'
const tagPattern = /^v(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-rc\.(\d{1,6}))?$/u
const digestPattern = /^sha256:([a-f0-9]{64})$/u
const downloadLimit = 48 * 1024 * 1024
const execute = promisify(execFile)
const cliPath = ['node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'] as const

interface Candidate { version: string; downloadUrl: string; digest: string; size: number }

function newerVersion(left: string, right: string): boolean {
  const a = tagPattern.exec(left)
  const b = tagPattern.exec(right)
  if (a === null || b === null) return false
  for (const i of [1, 2, 3]) {
    const difference = Number(a[i]) - Number(b[i])
    if (difference !== 0) return difference > 0
  }
  return (a[4] === undefined ? Infinity : Number(a[4])) > (b[4] === undefined ? Infinity : Number(b[4]))
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

async function boundedResponse(response: Response, limit: number): Promise<Buffer> {
  if (!response.ok || response.body === null || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new Error('GitHub update response unavailable')
  }
  const reader = response.body.getReader()
  try {
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
      const part = await reader.read()
      if (part.done) return Buffer.concat(chunks, size)
      size += part.value.byteLength
      if (size > limit) throw new Error('GitHub update exceeds its size limit')
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel()
  }
}

function platformSlug(): string | null {
  if (process.arch !== 'x64') return null
  if (process.platform === 'win32') return 'windows-x64'
  return process.platform === 'linux' ? 'linux-x64' : null
}

async function findCandidate(fetchRelease: typeof fetch): Promise<Candidate | null> {
  const platform = platformSlug()
  if (platform === null) return null
  const response = await fetchRelease(catalog, { redirect: 'error', signal: AbortSignal.timeout(12_000) })
  const releases: unknown = JSON.parse((await boundedResponse(response, 2 * 1024 * 1024)).toString('utf8'))
  if (!Array.isArray(releases)) throw new Error('Invalid GitHub release list')
  let selected: Candidate | null = null
  for (const row of releases) {
    const release = object(row)
    const version = release?.tag_name
    if (typeof version !== 'string' || release?.draft !== false || !newerVersion(version, selected?.version ?? PRISM_RELEASE)) continue
    const assetName = `dsh-obsidian-prism-${version}-${platform}.zip`
    const downloadUrl = `${PRISM_RELEASES_URL}/download/${version}/${assetName}`
    const assets: unknown = release.assets
    if (!Array.isArray(assets)) continue
    for (const value of assets) {
      const asset = object(value)
      if (asset?.name !== assetName || asset.state !== 'uploaded' || asset.browser_download_url !== downloadUrl) continue
      const digest = typeof asset.digest === 'string' ? digestPattern.exec(asset.digest)?.[1] : undefined
      const size = asset.size
      if (digest === undefined || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0 || size > downloadLimit) continue
      selected = { version, downloadUrl, digest, size }
      break
    }
  }
  return selected
}

async function download(candidate: Candidate, fetchRelease: typeof fetch): Promise<Buffer> {
  let url = new URL(candidate.downloadUrl)
  const signal = AbortSignal.timeout(90_000)
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetchRelease(url, { redirect: 'manual', signal })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (location === null) throw new Error('Missing update download location')
      url = new URL(location, url)
      if (url.origin !== 'https://release-assets.githubusercontent.com' && url.origin !== 'https://objects.githubusercontent.com') {
        throw new Error('Unexpected update download host')
      }
      continue
    }
    const bytes = await boundedResponse(response, candidate.size)
    if (bytes.length !== candidate.size || createHash('sha256').update(bytes).digest('hex') !== candidate.digest) {
      throw new Error('Update package checksum did not match GitHub')
    }
    return bytes
  }
  throw new Error('Too many update download redirects')
}

async function extractPayload(bytes: Uint8Array, version: string, stage: string): Promise<void> {
  // Only installable files are extracted. Paths are fixed names or flat tarball basenames.
  let total = 0
  const payload = unzipSync(bytes, { filter: (entry) => {
    if (entry.name !== 'package.json' && !/^packages\/[a-z0-9][a-z0-9._-]{0,179}\.tgz$/u.test(entry.name)) return false
    total += entry.originalSize
    if (total > 64 * 1024 * 1024) throw new Error('Update archive exceeds its unpacked limit')
    return true
  } })
  const packedManifest = payload['package.json']
  if (packedManifest === undefined) throw new Error('Update package manifest is missing')
  const manifest = object(JSON.parse(Buffer.from(packedManifest).toString('utf8')))
  const dependencies = object(manifest?.dependencies)
  if (manifest?.name !== 'dsh-obsidian-prism-preview' || `v${String(manifest.version)}` !== version
    || dependencies === undefined || typeof dependencies['@deepseek-ai/dsh'] !== 'string') throw new Error('Invalid update package manifest')

  const files = new Map(Object.entries(payload).filter(([name]) => name.startsWith('packages/')))
  const names = new Set<string>()
  for (const [key, spec] of Object.entries(dependencies)) {
    if (!/^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/u.test(key) || typeof spec !== 'string'
      || !spec.startsWith('file:./') || !files.has(spec.slice(7)) || names.has(spec)) throw new Error('Invalid bundled dependency')
    names.add(spec)
  }
  if (files.size !== names.size) throw new Error('Update bundle contains unreferenced packages')
  await mkdir(join(stage, 'packages'))
  const cleanManifest = { name: manifest.name, version: manifest.version, private: true, dependencies }
  await writeFile(join(stage, 'package.json'), JSON.stringify(cleanManifest), { flag: 'wx' })
  await Promise.all([...files].map(([name, content]) => writeFile(join(stage, name), content, { flag: 'wx' })))
}

async function managedRoot(): Promise<string | null> {
  const root = process.env.DSH_PRISM_MANAGED_ROOT
  if (root === undefined || !isAbsolute(root) || process.env.DSH_HOME !== join(root, '.prism-home')) return null
  try {
    if (await realpath(root) !== root) return null
    const manifest = object(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')))
    return manifest?.name === 'dsh-obsidian-prism-preview' && manifest.private === true ? root : null
  } catch {
    // A source checkout or incomplete packaged install cannot stage an update.
    return null
  }
}

async function pendingVersion(root: string | null): Promise<string | null> {
  if (root === null) return null
  try {
    const selected = object(JSON.parse(await readFile(join(root, '.prism-selected.json'), 'utf8')))
    const version = selected?.version
    return typeof version === 'string' && newerVersion(version, PRISM_RELEASE) ? version : null
  } catch {
    // A base installation has no staged selection yet.
    return null
  }
}

async function installDependencies(stage: string): Promise<void> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    !/(?:TOKEN|API_KEY|NODE_OPTIONS|NODE_PATH|DSH_HOME|DSH_AGENTS_HOME|DSH_PRISM_MANAGED_ROOT)/iu.test(name)))
  const args = ['install', '--no-audit', '--no-fund', '--package-lock=false']
  const npmJs = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const options = { cwd: stage, env, timeout: 5 * 60_000, windowsHide: true }
  if (process.platform === 'win32') await execute(process.execPath, [npmJs, ...args], options)
  else await execute('npm', args, options)
  await execute(process.execPath, [join(stage, ...cliPath), '--version'], options)
}

/** Reads the public release channel and stages a complete local install after explicit selection. */
export class PrismReleaseUpdate {
  private pendingInstall: Promise<string> | undefined

  /**
   * Read the release channel for the current platform.
   * @returns The compatible release, pending update and local installation capability.
   */
  async check(): Promise<PrismUpdateStatus> {
    const root = await managedRoot()
    const [candidate, pending] = await Promise.all([findCandidate(fetch), pendingVersion(root)])
    return {
      candidate: candidate === null ? null : { version: candidate.version, downloadUrl: candidate.downloadUrl },
      pendingVersion: pending,
      managed: root !== null,
    }
  }

  /**
   * Verify and stage a release for the next launch.
   * @param version - Release tag from the most recent update check.
   * @returns The version selected for the next launch.
   */
  async install(version: string): Promise<string> {
    if (this.pendingInstall !== undefined) throw new Error('A Prism update is already installing')
    const job = this.stage(version)
    this.pendingInstall = job
    try { return await job } finally { this.pendingInstall = undefined }
  }

  private async stage(version: string): Promise<string> {
    const root = await managedRoot()
    if (root === null) throw new Error('In-app installation requires a packaged Prism launcher')
    const pending = await pendingVersion(root)
    if (pending === version) return version
    if (pending !== null && !newerVersion(version, pending)) throw new Error('A newer Prism update is already installed')
    const candidate = await findCandidate(fetch)
    if (candidate?.version !== version) throw new Error('The release has changed. Check again for updates.')
    const bytes = await download(candidate, fetch)
    const versions = join(root, '.prism-versions')
    await mkdir(versions, { recursive: true })
    if (resolve(versions) !== await realpath(versions)) throw new Error('Update directory must stay inside the installation')
    const stage = await mkdtemp(join(versions, `${version}-`))
    let selectedForLaunch = false
    try {
      await extractPayload(bytes, version, stage)
      await installDependencies(stage)
      const selection = JSON.stringify({ version, directory: stage.slice(versions.length + 1) })
      const stagedSelection = join(stage, 'selected.json')
      await writeFile(stagedSelection, selection, { flag: 'wx' })
      const lock = join(versions, '.selecting')
      await mkdir(lock)
      try {
        const selected = await pendingVersion(root)
        if (selected !== null && !newerVersion(version, selected)) throw new Error('This update has already been selected')
        await rename(stagedSelection, join(root, '.prism-selected.json'))
        selectedForLaunch = true
      } finally {
        await rmdir(lock)
      }
      return version
    } catch (error) {
      if (!selectedForLaunch) await rm(stage, { recursive: true, force: true })
      throw error
    }
  }
}
