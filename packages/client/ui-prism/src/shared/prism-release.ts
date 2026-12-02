/** GitHub distribution version, independent of the bundled Harness CLI version. */
export const PRISM_RELEASE = 'v0.0.1-rc.2'
/** Project release listing, including preview builds. */
export const PRISM_RELEASES_URL = 'https://github.com/daniei-chen/dsh-obsidian-prism/releases'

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
}
