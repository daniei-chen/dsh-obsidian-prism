import { PrismUpdateError } from './prism-update-error.ts'

/** GitHub distribution version for the standalone Harness plugin. */
export const PRISM_RELEASE = 'v0.0.12'
/** Project release listing, including preview builds. */
export const PRISM_RELEASES_URL = 'https://github.com/daniei-chen/dsh-obsidian-prism/releases'

const releaseCatalog = 'https://api.github.com/repos/daniei-chen/dsh-obsidian-prism/releases?per_page=30'
const releaseTag = /^v(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-(beta|rc)\.(\d{1,6}))?$/u
export type PrismUpdateChannel = 'stable' | 'beta'
const releaseDigest = /^sha256:[a-f0-9]{64}$/u
const releaseSizeLimit = 48 * 1024 * 1024

interface PublicReleaseAsset {
  name?: unknown
  state?: unknown
  browser_download_url?: unknown
  digest?: unknown
  size?: unknown
}

interface PublicRelease {
  tag_name?: unknown
  draft?: unknown
  prerelease?: unknown
  assets?: unknown
}

export function comparePrismReleaseVersion(left: string, right: string): number {
  const a = releaseTag.exec(left)
  const b = releaseTag.exec(right)
  if (a === null || b === null) return 0
  for (const index of [1, 2, 3]) {
    const difference = Number(a[index]) - Number(b[index])
    if (difference !== 0) return difference
  }
  const stage = (match: RegExpExecArray) => match[4] === undefined ? 2 : match[4] === 'rc' ? 1 : 0
  if (stage(a) !== stage(b)) return stage(a) - stage(b)
  const leftRc = a[5] === undefined ? Number.POSITIVE_INFINITY : Number(a[5])
  const rightRc = b[5] === undefined ? Number.POSITIVE_INFINITY : Number(b[5])
  return leftRc === rightRc ? 0 : leftRc > rightRc ? 1 : -1
}

/**
 * Find the newest public plugin tarball that the Harness package manager can install safely.
 * @param currentVersion - Installed release tag.
 * @param fetchRelease - GitHub release-list fetch implementation.
 * @returns The newest verified candidate, or `null` when no newer compatible asset exists.
 */
export async function findPrismPluginUpdate(
  currentVersion: string,
  fetchRelease: typeof fetch = fetch,
  channel: PrismUpdateChannel = currentVersion.includes('-') ? 'beta' : 'stable',
): Promise<PrismUpdateCandidate | null> {
  let response: Response
  try { response = await fetchRelease(releaseCatalog, {
    redirect: 'error',
    cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(12_000),
  }) } catch (error) {
    throw new PrismUpdateError(error instanceof Error && /timeout/i.test(error.name) ? 'timeout' : 'network', 'check', 'The GitHub release catalog could not be reached.')
  }
  if (!response.ok || Number(response.headers.get('content-length')) > 2 * 1024 * 1024) {
    await response.body?.cancel()
    throw new PrismUpdateError(response.status === 403 || response.status === 429 ? 'rate-limit' : 'network', 'check', `GitHub returned HTTP ${response.status}.`)
  }
  let text: string
  try { text = await response.text() } catch (error) {
    throw new PrismUpdateError(error instanceof Error && /timeout/i.test(error.name) ? 'timeout' : 'network', 'check', 'The GitHub release catalog could not be downloaded.')
  }
  if (text.length > 2 * 1024 * 1024) throw new Error('Prism release list is too large')
  const parsed: unknown = JSON.parse(text)
  if (!Array.isArray(parsed)) throw new Error('Invalid Prism release list')

  let selected: PrismUpdateCandidate | null = null
  for (const value of parsed) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue
    const release = value as PublicRelease
    const version = release.tag_name
    if (release.draft !== false || typeof version !== 'string' || releaseTag.exec(version) === null
      || comparePrismReleaseVersion(version, currentVersion) <= 0
      || (channel === 'stable' && (version.includes('-') || release.prerelease === true))
      || (selected !== null && comparePrismReleaseVersion(version, selected.version) <= 0)
      || !Array.isArray(release.assets)) continue

    const assetName = `dsh-obsidian-prism-${version.slice(1)}.tgz`
    const downloadUrl = `${PRISM_RELEASES_URL}/download/${version}/${assetName}`
    const assets = release.assets as unknown[]
    const asset = assets.find((entry: unknown) =>
      entry !== null && typeof entry === 'object' && !Array.isArray(entry)
      && (entry as PublicReleaseAsset).name === assetName)
    if (asset === undefined) continue
    const { state, browser_download_url: downloadedFrom, digest, size } = asset as PublicReleaseAsset
    if (state !== 'uploaded'
      || downloadedFrom !== downloadUrl
      || typeof digest !== 'string'
      || !releaseDigest.test(digest)
      || typeof size !== 'number'
      || !Number.isSafeInteger(size)
      || size <= 0
      || size > releaseSizeLimit) continue
    selected = { version, downloadUrl }
  }
  return selected
}

/** One compatible and verified-by-metadata release candidate. */
export interface PrismUpdateCandidate {
  version: string
  downloadUrl: string
}

/** Status of the app's update channel after an explicit check. */
export interface PrismUpdateStatus {
  candidate: PrismUpdateCandidate | null
  pendingVersion: string | null
  managed: boolean
  restartRequired?: boolean | undefined
}
