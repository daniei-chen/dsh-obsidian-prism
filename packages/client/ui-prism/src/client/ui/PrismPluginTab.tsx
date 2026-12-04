import { useEffect, useRef, useState } from 'react'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { PRISM_RELEASE, PRISM_RELEASES_URL, type PrismUpdateStatus } from '../../shared/prism-release.ts'
import { DEEPY_WHALE_ART_URL } from '../assets/deepy-whale.ts'
import { callPrismApi } from '../runtime/prism-api.ts'
import type { createPrismStore } from '../store.ts'
import css from './PrismPluginTab.module.css'

const copy = {
  'zh-CN': {
    description: '适配 DeepSeek Harness 的光学主题，带有地平线光效、像素伙伴、原生模型选择和行内使用信息。',
    version: '当前版本', channel: '升级渠道', preview: '预览版', stable: '正式版',
    releases: '发行记录', check: '检查更新', checking: '正在检查…', install: '安装更新', installing: '正在安装…',
    verified: '已是当前渠道的最新版。', available: '可更新至', ready: '新版已安装。', readyRestart: '新版已安装，重启 Harness 后生效。',
    failure: '更新操作失败，请重试。', download: '下载更新包',
  },
  'zh-TW': {
    description: '為 DeepSeek Harness 打造的光學主題，包含 DeepSeek 藍色小鯨、可選桌寵、原生推理滑桿和上下文海浪。',
    version: '目前版本', channel: '更新管道', preview: '預覽版', stable: '正式版',
    releases: '發行紀錄', check: '檢查更新', checking: '正在檢查…', install: '安裝更新', installing: '正在安裝…',
    verified: '已是目前管道的最新版。', available: '可更新至', ready: '新版已安裝。', readyRestart: '新版已安裝，重新啟動 Harness 後生效。',
    failure: '更新操作失敗，請重試。', download: '下載更新套件',
  },
  en: {
    description: 'An optical theme for DeepSeek Harness, with the DeepSeek-blue whale, selectable companions, native reasoning slider, and context wave.',
    version: 'Installed version', channel: 'Update channel', preview: 'Preview', stable: 'Stable',
    releases: 'Release notes', check: 'Check for updates', checking: 'Checking…', install: 'Install update', installing: 'Installing…',
    verified: 'You have the latest version for this channel.', available: 'Update available', ready: 'Update installed.', readyRestart: 'Update installed. Restart Harness to use it.',
    failure: 'The update could not be completed. Try again.', download: 'Download update',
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
  check: (currentVersion: string) => Promise<PrismUpdateStatus>
  install: (version: string) => Promise<{ version: string; restartRequired: boolean }>
}

/**
 * Show the installed release and native in-place update actions.
 * @param props - Locale, installed version, native package operations and entry-time check policy.
 * @returns Release status and update controls; installing always requires the person's action.
 */
export function PrismReleaseCard({ locale, version = PRISM_RELEASE, releaseActions, autoCheck = false }: {
  locale: PrismLocaleCode
  version?: string | undefined
  releaseActions?: PrismReleaseActions | undefined
  autoCheck?: boolean | undefined
}) {
  const text = locale === 'zh-CN' || locale === 'zh-TW' ? copy[locale] : copy.en
  const [status, setStatus] = useState<PrismUpdateStatus>()
  const [operation, setOperation] = useState<'checking' | 'installing' | null>(null)
  const [failed, setFailed] = useState(false)
  const [restartRequired, setRestartRequired] = useState(false)
  const pending = status?.pendingVersion
  const candidate = status?.candidate
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!autoCheck) return
    let cancelled = false
    setOperation('checking')
    const read = releaseActions === undefined
      ? callPrismApi<PrismUpdateStatus>('/prism-api/update/check')
      : releaseActions.check(version)
    void read.then((value) => { if (!cancelled) setStatus(value) })
      .catch(() => { if (!cancelled) setFailed(true) })
      .finally(() => { if (!cancelled) setOperation(null) })
    return () => { cancelled = true }
  }, [autoCheck, releaseActions, version])

  async function check() {
    setOperation('checking')
    setFailed(false)
    try {
      const result = releaseActions === undefined
        ? await callPrismApi<PrismUpdateStatus>('/prism-api/update/check')
        : await releaseActions.check(version)
      if (mounted.current) setStatus(result)
    } catch {
      if (mounted.current) setFailed(true)
    } finally {
      if (mounted.current) setOperation(null)
    }
  }

  async function install(version: string) {
    setOperation('installing')
    setFailed(false)
    try {
      if (releaseActions === undefined) {
        const updated = await callPrismApi<{ version: string }>('/prism-api/update/install', { body: { version } })
        setRestartRequired(true)
        setStatus({ candidate: null, pendingVersion: updated.version, managed: true })
      } else {
        const updated = await releaseActions.install(version)
        setRestartRequired(updated.restartRequired)
        setStatus({ candidate: null, pendingVersion: updated.version, managed: true })
      }
    } catch {
      setFailed(true)
    } finally {
      setOperation(null)
    }
  }

  return (
    <article className={css.card} data-prism-plugin-card="" aria-label="DSH Obsidian Prism">
      <header className={css.header}>
        <div className={css.whale} aria-hidden="true">
          <img src={DEEPY_WHALE_ART_URL} alt="" width={64} height={32} />
        </div>
        <div className={css.identity}>
          <h3>DSH Obsidian Prism</h3>
          <p>{text.description}</p>
        </div>
      </header>
      <div className={css.footer}>
        <dl className={css.meta}>
          <div><dt>{text.version}</dt><dd data-prism-release="">{version}</dd></div>
          <div><dt>{text.channel}</dt><dd><span className={css.channel}>{version.includes('-') ? text.preview : text.stable}</span></dd></div>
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
          {failed ? <p role="alert">{text.failure}</p>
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
    </article>
  )
}
