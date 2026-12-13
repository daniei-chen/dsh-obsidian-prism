import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { PRISM_RELEASE, PRISM_RELEASES_URL, type PrismUpdateStatus } from '../../shared/prism-release.ts'
import { describePrismUpdateError } from '../../shared/prism-update-error.ts'
import { PrismWhaleEmblem } from './PrismWhaleEmblem.tsx'
import { callPrismApi } from '../runtime/prism-api.ts'
import type { createPrismStore } from '../store.ts'
import css from './PrismPluginTab.module.css'

const copy = {
  'zh-CN': {
    description: '柔和光效、像素伙伴与专注的原生对话体验。',
    version: '当前版本', channel: '升级渠道', preview: '预览版', stable: '正式版',
    releases: '发行记录', check: '检查更新', checking: '正在检查…', install: '安装更新', installing: '正在安装…',
    verified: '已是当前渠道的最新版。', available: '可更新至', ready: '新版已安装。', readyRestart: '新版已安装，重启 Harness 后生效。',
    details: '诊断信息', log: '安装日志', download: '下载更新包',
    edition: '为 DeepSeek Harness 原生适配',
    features: ['流动的光', '常驻的伙伴', '原生的工作流', '持续更新'],
    featureDetails: ['字形波纹与柔和地平线', '像素伙伴与季节细节', '模型、工具与权限', '保留配置，原地升级'],
    basedOn: '基于', by: '由', adapted: '创作的上游主题 · 独立 Harness 适配',
  },
  'zh-TW': {
    description: '柔和光效、像素夥伴與專注的原生對話體驗。',
    version: '目前版本', channel: '更新管道', preview: '預覽版', stable: '正式版',
    releases: '發行紀錄', check: '檢查更新', checking: '正在檢查…', install: '安裝更新', installing: '正在安裝…',
    verified: '已是目前管道的最新版。', available: '可更新至', ready: '新版已安裝。', readyRestart: '新版已安裝，重新啟動 Harness 後生效。',
    details: '診斷資訊', log: '安裝記錄', download: '下載更新套件',
    edition: '為 DeepSeek Harness 原生適配',
    features: ['流動的光', '常駐的夥伴', '原生的工作流程', '持續更新'],
    featureDetails: ['字形波紋與柔和地平線', '像素夥伴與季節細節', '模型、工具與權限', '保留設定，原地更新'],
    basedOn: '基於', by: '由', adapted: '創作的上游主題 · 獨立 Harness 適配',
  },
  en: {
    description: 'Soft light, pixel companions, and a focused native conversation experience.',
    version: 'Installed version', channel: 'Update channel', preview: 'Preview', stable: 'Stable',
    releases: 'Release notes', check: 'Check for updates', checking: 'Checking…', install: 'Install update', installing: 'Installing…',
    verified: 'You have the latest version for this channel.', available: 'Update available', ready: 'Update installed.', readyRestart: 'Update installed. Restart Harness to use it.',
    details: 'Diagnostic details', log: 'Installation log', download: 'Download update',
    edition: 'NATIVE EDITION FOR DEEPSEEK HARNESS',
    features: ['A softer light', 'Little companions', 'Native workflow', 'Stay current'],
    featureDetails: ['Glyph ripples and a quiet horizon', 'Pixel friends and seasonal details', 'Your models, tools and permissions', 'In-place updates, settings retained'],
    basedOn: 'Built upon', by: 'by', adapted: '· independently adapted for Harness',
  },
}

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
  const text = locale === 'zh-CN' || locale === 'zh-TW' ? copy[locale] : copy.en
  const [localStatus, setStatus] = useState<PrismUpdateStatus>()
  const sharedStatus = useSyncExternalStore(releaseActions?.subscribe ?? noSubscription, releaseActions?.getStatus ?? noStatus)
  const sharedOperation = useSyncExternalStore(releaseActions?.subscribe ?? noSubscription, releaseActions?.getOperation ?? noOperation)
  const channel = useSyncExternalStore(releaseActions?.subscribe ?? noSubscription, releaseActions?.getChannel ?? stableChannel)
  const sharedFailure = useSyncExternalStore(releaseActions?.subscribe ?? noSubscription, releaseActions?.getFailure ?? noStatus)
  const status = releaseActions?.getStatus ? sharedStatus : localStatus
  const [localOperation, setOperation] = useState<'checking' | 'installing' | null>(null)
  const operation = sharedOperation ?? localOperation
  const [localFailure, setFailed] = useState<ReturnType<typeof describePrismUpdateError> | null>(null)
  const failed = sharedFailure ? describePrismUpdateError(sharedFailure, locale, 'check') : sharedStatus ? null : localFailure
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
      .catch(error => { if (request === readSequence.current) setFailed(describePrismUpdateError(error, locale, 'check')) })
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
      if (mounted.current && request === readSequence.current) setFailed(describePrismUpdateError(error, locale, 'check'))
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
      if (mounted.current) setFailed(describePrismUpdateError(error, locale, 'install'))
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
          {failed ? <div className={css.failure} role="alert"><strong>{failed.title}</strong><p>{failed.reason}</p>
            <details><summary>{text.details}</summary><p>{failed.code}</p>{failed.diagnostic && <p>{failed.diagnostic}</p>}
              {failed.logPath && <p>{text.log} <code>{failed.logPath}</code></p>}
            </details>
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
