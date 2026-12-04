/** One native update lane shared by settings and plugin details. The Host owns all package writes. */
import { comparePrismReleaseVersion, findPrismPluginUpdate, type PrismUpdateStatus } from './theme/shared/prism-release.ts'
import { nativeUpdateFailure, PrismUpdateError } from './theme/shared/prism-update-error.ts'

type NativeAnswer<T> = { ok: true; value: T } | { ok: false; error: { message: string; code?: string } }
interface NativeChange {
  changed: boolean
  application: string
  bundle?: string
  version?: string
  stage?: string
  error?: { code?: string; diagnostic?: string }
  packageResult?: { output?: string; kind?: string; logPath?: string; incompatible?: unknown[]; unmet?: string }
}
interface NativeManager {
  listBundles(): Promise<NativeAnswer<{ name: string; version?: string; installed: boolean; error?: unknown }[]>>
  installBundle(url: string, options: { enabled: boolean; saveExact: boolean; expected: { name: string; version: string } }): Promise<NativeAnswer<NativeChange>>
}
const PACKAGE = 'dsh-obsidian-prism'

export function createNativeReleaseActions({ currentVersion, manager, discover = findPrismPluginUpdate }: {
  currentVersion: string
  manager: NativeManager
  discover?: typeof findPrismPluginUpdate
}) {
  const listeners = new Set<() => void>()
  let operation: 'checking' | 'installing' | null = null
  let read: Promise<PrismUpdateStatus> | undefined
  let installing: Promise<{ version: string; restartRequired: boolean }> | undefined
  let cached: PrismUpdateStatus | undefined
  let checkedAt = 0
  const emit = () => { for (const listener of listeners) listener() }
  async function installed() {
    const answer = await manager.listBundles()
    if (!answer.ok) throw new PrismUpdateError(answer.error.code ?? 'unknown', 'check', answer.error.message)
    return answer.value.find(bundle => bundle.name === PACKAGE && bundle.installed)
  }
  const actions = {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    getOperation: () => operation,
    getStatus: () => cached,
    async check(_version = currentVersion, force = false): Promise<PrismUpdateStatus> {
      if (installing) {
        const update = await installing
        return { candidate: null, pendingVersion: update.version, restartRequired: update.restartRequired, managed: true }
      }
      if (read) return read
      if (!force && cached && Date.now() - checkedAt < 60_000) return cached
      operation = 'checking'; emit()
      read = (async () => {
        const bundle = await installed()
        // The manifest on disk is authoritative even after this plugin's own module is reloaded.
        if (bundle?.version && !bundle.error && comparePrismReleaseVersion(`v${bundle.version}`, currentVersion) > 0) {
          return { candidate: null, pendingVersion: `v${bundle.version}`, restartRequired: true, managed: true }
        }
        return { candidate: await discover(currentVersion), pendingVersion: null, managed: true }
      })()
      try { cached = await read; checkedAt = Date.now(); return cached }
      finally { read = undefined; if (!installing) operation = null; emit() }
    },
    install(version: string) {
      if (installing) return installing
      operation = 'installing'; emit()
      installing = (async () => {
        // A read already in progress may finish, but must not replace the installation's final status.
        await read?.catch(() => undefined)
        const candidate = await discover(currentVersion)
        if (candidate?.version !== version) throw new PrismUpdateError('release-changed', 'check', 'The available release changed.')
        const packageVersion = version.slice(1)
        const answer = await manager.installBundle(candidate.downloadUrl, {
          enabled: true, saveExact: true, expected: { name: PACKAGE, version: packageVersion },
        })
        if (!answer.ok) throw new PrismUpdateError(answer.error.code ?? 'unknown', 'install', answer.error.message)
        const result = answer.value
        if (result.application === 'cancelled') throw new PrismUpdateError('cancelled', 'install', 'Installation was cancelled.')
        if (!['applied', 'restart-required'].includes(result.application)) throw nativeUpdateFailure(result)
        if (result.bundle !== PACKAGE || result.version !== packageVersion) throw new PrismUpdateError('verification', 'install', 'The target package was not confirmed.')
        const bundle = await installed()
        if (bundle?.version !== packageVersion || bundle.error) throw new PrismUpdateError('verification', 'install', 'The installed manifest did not match the target release.')
        const restartRequired = result.application === 'restart-required'
        cached = { candidate: null, pendingVersion: version, restartRequired, managed: true }
        checkedAt = Date.now()
        return { version, restartRequired }
      })().finally(() => { installing = undefined; operation = null; emit() })
      return installing
    },
  }
  return actions
}
