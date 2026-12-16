import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import type { HumanErrorCode } from '../../shared/human-error.ts'
import { PRISM_RELEASE, PRISM_RELEASES_URL, type PrismUpdateStatus } from '../../shared/prism-release.ts'
import { describeReleaseCardError, RELEASE_CARD_COPY } from './release-card-copy.ts'
import { PrismWhaleEmblem } from './PrismWhaleEmblem.tsx'
import { callPrismApi } from '../runtime/prism-api.ts'
import type { createPrismStore } from '../store.ts'
import css from './PrismPluginTab.module.css'

type PrismPluginTabProps = PropsRuntime<'settings.plugins.tab'>
  & PropsStore<ReturnType<typeof createPrismStore>>
  & { releaseActions?: PrismReleaseActions | undefined }

export function PrismPluginTab({ useStore, releaseActions }: PrismPluginTabProps) {
  const locale = useStore(state => state.localeCode)
  return <PrismReleaseCard locale={locale} releaseActions={releaseActions} autoCheck={releaseActions !== undefined} />
}

/** Native profile install and update operations supplied by the Harness plugin manager. */
export interface PrismReleaseActions {
  check: (currentVersion: string, force?: boolean) => Promise<PrismUpdateStatus>
  install: (version: string) => Promise<{ version: string; restartRequired: boolean }>
  subscribe?: (listener: () => void) => () => void
  getOperation?: () => 'checking' | 'installing' | null
  getStatus?: () => PrismUpdateStatus | undefined
  getChannel?: () => 'stable' | 'beta'
  getFailure?: () => unknown
}

const noSubscription = () => () => {}
const noOperation = () => null
const noStatus = () => undefined
const stableChannel = () => 'stable' as const

const RELEASE_HUMAN_ERROR_CODES: Readonly<Record<string, HumanErrorCode>> = {
  network: 'network_unreachable',
  timeout: 'timeout',
  'rate-limit': 'rate_limited',
  'disk-full': 'config_write_failed',
  permission: 'config_write_failed',
}

function releaseHumanErrorCode(code: string): HumanErrorCode {
  return Object.prototype.hasOwnProperty.call(RELEASE_HUMAN_ERROR_CODES, code)
    ? RELEASE_HUMAN_ERROR_CODES[code]!
    : 'unknown_error'
}

/**
 * Show the installed release and native in-place update actions.
 * @param props - Locale, installed version, native package operations and entry-time check policy.
 * @returns Release status and update controls; installing always requires the person's action.
 */
export function PrismReleaseCard({ locale, version = PRISM_RELEASE, releaseActions, autoCheck = false, detailed = false }: {
  locale: PrismLocaleCode
  version?: string | undefined
  releaseActions?: PrismReleaseActions | undefined
  autoCheck?: boolean | undefined
  /** The native detail page has room for the README's visual introduction. */
  detailed?: boolean | undefined
}) {
  const text = RELEASE_CARD_COPY[locale]
  const [localStatus, setStatus] = useState<PrismUpdateStatus>()
  const sharedStatus = useSyncExternalStore(releaseActions?.subscribe ?? noSubscription, releaseActions?.getStatus ?? noStatus)
  const sharedOperation = useSyncExternalStore(releaseActions?.subscribe ?? noSubscription, releaseActions?.getOperation ?? noOperation)
  const channel = useSyncExternalStore(releaseActions?.subscribe ?? noSubscription, releaseActions?.getChannel ?? stableChannel)
  const sharedFailure = useSyncExternalStore(releaseActions?.subscribe ?? noSubscription, releaseActions?.getFailure ?? noStatus)
  const status = releaseActions?.getStatus ? sharedStatus : localStatus
  const [localOperation, setOperation] = useState<'checking' | 'installing' | null>(null)
  const operation = sharedOperation ?? localOperation
  const [localFailure, setFailed] = useState<ReturnType<typeof describeReleaseCardError> | null>(null)
  const failed = sharedFailure ? describeReleaseCardError(sharedFailure, locale, 'check') : sharedStatus ? null : localFailure
  const [restartRequired, setRestartRequired] = useState(false)
  const pending = status?.pendingVersion
  const candidate = status?.candidate
  const mounted = useRef(true)
  const readSequence = useRef(0)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!autoCheck) return
    const request = ++readSequence.current
    setStatus(undefined)
    setFailed(null)
    setOperation('checking')
    const read = releaseActions === undefined
      ? callPrismApi<PrismUpdateStatus>('/prism-api/update/check')
      : releaseActions.check(version)
    void read.then((value) => { if (request === readSequence.current) setStatus(value) })
      .catch(error => { if (request === readSequence.current) setFailed(describeReleaseCardError(error, locale, 'check')) })
      .finally(() => { if (request === readSequence.current) setOperation(null) })
    return () => { readSequence.current++ }
  }, [autoCheck, releaseActions, version, locale, channel])

  async function check() {
    const request = ++readSequence.current
    setOperation('checking')
    setFailed(null)
    try {
      const result = releaseActions === undefined
        ? await callPrismApi<PrismUpdateStatus>('/prism-api/update/check')
        : await releaseActions.check(version, true)
      if (mounted.current && request === readSequence.current) setStatus(result)
    } catch (error) {
      if (mounted.current && request === readSequence.current) setFailed(describeReleaseCardError(error, locale, 'check'))
    } finally {
      if (mounted.current && request === readSequence.current) setOperation(null)
    }
  }

  async function install(version: string) {
    setOperation('installing')
    setFailed(null)
    try {
      if (releaseActions === undefined) {
        const updated = await callPrismApi<{ version: string }>('/prism-api/update/install', { body: { version } })
        if (!mounted.current) return
        setRestartRequired(true)
        setStatus({ candidate: null, pendingVersion: updated.version, managed: true })
      } else {
        const updated = await releaseActions.install(version)
        if (!mounted.current) return
        setRestartRequired(updated.restartRequired)
        setStatus({ candidate: null, pendingVersion: updated.version, managed: true })
      }
    } catch (error) {
      if (mounted.current) setFailed(describeReleaseCardError(error, locale, 'install'))
    } finally {
      if (mounted.current) setOperation(null)
    }
  }

  return (
    <article className={css.card} data-prism-plugin-card="" data-prism-plugin-detailed={detailed ? '' : undefined} aria-label="DSH Obsidian Prism">
      <header className={css.header}>
        <div className={css.whale} aria-hidden="true">
          <PrismWhaleEmblem size={36} />
        </div>
        <div className={css.identity}>
          {detailed && <span className={css.edition}>{text.edition}</span>}
          <h3>DSH Obsidian Prism</h3>
          <p>{text.description}</p>
        </div>
      </header>
      {detailed && <dl className={css.features}>
        {text.features.map((feature, index) => <div key={index}><dt>{feature}</dt><dd>{text.featureDetails[index]}</dd></div>)}
      </dl>}
      <div className={css.footer}>
        <dl className={css.meta}>
          <div><dt>{text.version}</dt><dd data-prism-release="">{version}</dd></div>
          <div><dt>{text.channel}</dt><dd><span className={css.channel}>{channel === 'beta' ? text.preview : text.stable}</span></dd></div>
        </dl>
        <div className={css.actions}>
          <div className={css.buttons}>
            <button className={css.link} type="button" disabled={operation !== null} onClick={() => { void check() }}>
              {operation === 'checking' ? text.checking : text.check}
            </button>
            <a className={css.link} href={PRISM_RELEASES_URL} target="_blank" rel="noopener noreferrer">
              {text.releases}<span aria-hidden="true">↗</span>
            </a>
          </div>
          {failed ? <div className={css.failure} role="alert" data-error-code={releaseHumanErrorCode(failed.code)} data-prism-release-error="">
            <strong>{failed.title}</strong><p>{failed.reason}</p>
          </div>
            : pending ? <p role="status">{pending} · {restartRequired || status.restartRequired ? text.readyRestart : text.ready}</p>
              : status?.candidate === null ? <p role="status">{text.verified}</p> : null}
          {candidate && !pending && <div className={css.buttons}>
            <span role="status">{text.available} {candidate.version}</span>
            {status.managed
              ? <button className={css.link} type="button" disabled={operation !== null} onClick={() => { void install(candidate.version) }}>
                {operation === 'installing' ? text.installing : text.install}
              </button>
              : <a className={css.link} href={candidate.downloadUrl}>{text.download}</a>}
          </div>}
        </div>
      </div>
      {detailed && <p className={css.credit}>{text.basedOn} <a href="https://github.com/RMvdesi/obsidian-prism" target="_blank" rel="noopener noreferrer">Obsidian Prism</a> {text.by} <a href="https://github.com/RMvdesi" target="_blank" rel="noopener noreferrer">@RMvdesi</a> {text.adapted} · GPL-3.0</p>}
    </article>
  )
}
