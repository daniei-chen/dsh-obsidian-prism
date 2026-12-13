/** One native update lane shared by settings and plugin details. The Host owns all package writes. */
import { comparePrismReleaseVersion, findPrismPluginUpdate, type PrismUpdateStatus, type PrismUpdateChannel } from './theme/shared/prism-release.ts'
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
  listBundles(options?: { names?: string[] }): Promise<NativeAnswer<{ name: string; version?: string; installed: boolean; enabled?: boolean; error?: { code?: string; diagnostic?: string } }[]>>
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
  let appliedVersion: string | undefined
  let channel: PrismUpdateChannel = 'stable'
  let generation = 0
  let failure: unknown
  let legacyListing = false
  const emit = () => { for (const listener of listeners) listener() }
  const invalidate = () => { cached = undefined; checkedAt = 0 }
  async function installed() {
    // 0.3 requires one options object, 0.2 rejects any arguments. Only
    // retry a read on the old client's specific local arity diagnostic.
    let answer: Awaited<ReturnType<NativeManager['listBundles']>>
    try {
      answer = await (legacyListing ? manager.listBundles() : manager.listBundles({ names: [PACKAGE] }))
    } catch (error) {
      if (legacyListing || !(error instanceof Error)
        || !/^client api: pluginManager\/listBundles expected 0 argument\(s\), got 1$/.test(error.message)) throw error
      legacyListing = true
      answer = await manager.listBundles()
    }
    if (!answer.ok) throw new PrismUpdateError(answer.error.code ?? 'unknown', 'check', answer.error.message)
    return answer.value.find(bundle => bundle.name === PACKAGE && bundle.installed)
  }
  const actions = {
    getChannel: () => channel,
    getFailure: () => failure,
    configure(next: { channel: PrismUpdateChannel }) {
      if (next.channel === channel) return
      channel = next.channel
      generation++
      // The old read may still finish. New subscribers must never join its
      // channel or inherit its failure; an installation retains its own lock.
      read = undefined
      if (!installing) operation = null
      invalidate()
      failure = undefined
      emit()
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    getOperation: () => operation,
    getStatus: () => cached,
    check(_version = currentVersion, force = false): Promise<PrismUpdateStatus> {
      if (installing) {
        return installing.then(update => ({ candidate: null, pendingVersion: update.version, restartRequired: update.restartRequired, managed: true }))
      }
      if (read) return read
      if (!force && cached && Date.now() - checkedAt < 60_000) return Promise.resolve(cached)
      operation = 'checking'
      failure = undefined
      const stamp = generation
      const requestedChannel = channel
      const request = Promise.resolve().then(async (): Promise<PrismUpdateStatus> => {
        const bundle = await installed()
        // The manifest on disk is authoritative even after this plugin's own module is reloaded.
        if (bundle?.version && !bundle.error && comparePrismReleaseVersion(`v${bundle.version}`, currentVersion) > 0) {
          return { candidate: null, pendingVersion: `v${bundle.version}`, restartRequired: appliedVersion !== bundle.version, managed: true }
        }
        const candidate = await discover(currentVersion, undefined, requestedChannel)
        // A newer release may repair a broken bundle; its existing load error is not a successful "latest" check.
        if (bundle?.error && (!candidate || !bundle.version || comparePrismReleaseVersion(candidate.version, `v${bundle.version}`) <= 0)) {
          throw nativeUpdateFailure({ stage: 'check', error: bundle.error })
        }
        return { candidate, pendingVersion: null, managed: true }
      }).then(status => {
        if (stamp !== generation) throw new PrismUpdateError('release-changed', 'check', 'The update channel changed. Check again.')
        cached = status; checkedAt = Date.now(); return status
      })
        .catch(error => {
          if (stamp !== generation) throw new PrismUpdateError('release-changed', 'check', 'The update channel changed. Check again.')
          invalidate(); failure = error; throw error
        })
        .finally(() => {
          if (stamp !== generation) return
          read = undefined
          if (!installing) operation = null
          emit()
        })
      read = request
      emit()
      return request
    },
    install(version: string, permit?: () => boolean) {
      if (installing) return installing
      operation = 'installing'
      failure = undefined
      const stamp = generation
      const requestedChannel = channel
      invalidate()
      installing = Promise.resolve().then(async () => {
        // A read already in progress may finish, but must not replace the installation's final status.
        await read?.catch(() => undefined)
        const candidate = await discover(currentVersion, undefined, requestedChannel)
        if (candidate?.version !== version) throw new PrismUpdateError('release-changed', 'check', 'The available release changed.')
        const before = await installed()
        if (!before || before.enabled === false) throw new PrismUpdateError('cancelled', 'install', 'The plugin was disabled or removed.')
        if (stamp !== generation) throw new PrismUpdateError('release-changed', 'check', 'The update channel changed. Check again.')
        // Another entry may have installed this release (or a newer one) since the card was checked.
        if (before?.version && comparePrismReleaseVersion(`v${before.version}`, version) >= 0) {
          throw new PrismUpdateError('release-changed', 'check', 'The installed release changed. Check for updates again.')
        }
        if (permit && !permit()) throw new PrismUpdateError('cancelled', 'install', 'The application became busy. The automatic update will retry while idle.')
        const packageVersion = version.slice(1)
        let answer: NativeAnswer<NativeChange>
        try {
          answer = await manager.installBundle(candidate.downloadUrl, {
            enabled: true, saveExact: true, expected: { name: PACKAGE, version: packageVersion },
          })
        } catch (error) {
          throw new PrismUpdateError('unknown', 'install', error instanceof Error ? error.message : 'Native installation request failed.')
        }
        if (!answer.ok) throw new PrismUpdateError(answer.error.code ?? 'unknown', 'install', answer.error.message)
        const result = answer.value
        if (result.application === 'cancelled') throw new PrismUpdateError('cancelled', 'install', 'Installation was cancelled.')
        // On Harness hosts that cannot hot-swap an already loaded client bundle,
        // the package transaction can finish successfully before its enable step
        // reports failure. If the host confirms the exact changed bundle/version
        // and names the failed stage as enable, report the installed release as
        // pending restart. Do not tell the user to retry an update already on disk.
        const activationNeedsRestart = legacyListing && result.changed
          && result.application === 'failed'
          && result.stage === 'enable'
          && result.bundle === PACKAGE
          && result.version === packageVersion
          && nativeUpdateFailure(result).code === 'operation-error' && !result.error?.diagnostic
        if (!['applied', 'restart-required'].includes(result.application) && !activationNeedsRestart) {
          throw nativeUpdateFailure(result)
        }
        if (result.bundle !== PACKAGE || result.version !== packageVersion) throw new PrismUpdateError('verification', 'install', 'The target package was not confirmed.')
        const bundle = await installed()
        if (bundle?.version !== packageVersion || bundle.error || bundle.enabled === false) throw new PrismUpdateError('verification', 'install', 'The installed manifest did not match the target release.')
        const restartRequired = activationNeedsRestart || result.application === 'restart-required'
        appliedVersion = restartRequired ? undefined : packageVersion
        cached = { candidate: null, pendingVersion: version, restartRequired, managed: true }
        checkedAt = Date.now()
        return { version, restartRequired }
      }).catch(error => { invalidate(); failure = error; throw error })
        .finally(() => { installing = undefined; operation = null; emit() })
      emit()
      return installing
    },
  }
  return actions
}
