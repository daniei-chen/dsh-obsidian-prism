/**
 * Optional native Home Studio dashboard (`Overview` / `Models` / `Quotas`
 * tabs, `All` / `Current` workspace scope toggle, 7x26 contribution heatmap
 * with anchor tooltip, stacked bar + trend line SVG chart using `--_d0..--_d9`,
 * 5h/weekly quota cards, skeleton shimmer, and honest empty states).
 */

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import homeExpand from '../runtime/upstream-home-expand.cjs'
import clsx from 'clsx'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismMotionLevel } from '../../shared/schema.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { HomeStudioHeatmap } from './HomeStudioHeatmap.tsx'
import { HomeStudioModels } from './HomeStudioModels.tsx'
import { nextRovingChoice } from './home-studio/choice-navigation.ts'
import { formatCacheHitRate } from '../runtime/cache-rate-format.ts'
import { sanitizeHumanErrorText } from '../../shared/human-error.ts'
import {
  aggregateUsageRollup,
  createHomeModelColours,
  formatCompactTokens,
  formatHomeCount,
  groupQuotaPace,
  HOME_MODEL_RANGES,
  HOME_OVERVIEW_RANGES,
  normalizeWorkspaceCwd,
  quotaRemaining,
  quotaForecast,
  quotaWindows,
  type HomeRangeId,
} from '../runtime/usage-core.ts'
import type { UsageCollectorSnapshot, UsageFreshness } from '../runtime/usage-collector.ts'
import css from './HomeStudio.module.css'

/** Props for {@link HomeStudioPanel}. */
export interface HomeStudioPanelProps {
  /** Published usage and quota data supplied by the parent entry. */
  snapshot: UsageCollectorSnapshot
  /** Only supplied when the host has a live quota provider. */
  refreshQuotas?: ((force?: boolean) => Promise<void>) | undefined
  localeCode: PrismLocaleCode
  motionLevel?: PrismMotionLevel | undefined
  /** Persistently hide the dashboard; it can be restored in Harness Settings > Prism. */
  onClose?: (() => void) | undefined
}

const STUDIO_TABS = [
  ['overview', 'homeTabOverview', 'clock-history'],
  ['models', 'homeTabModels', 'layers-stack'],
  ['quotas', 'homeTabQuotas', 'radar-pulse'],
] as const

type StudioTab = typeof STUDIO_TABS[number][0]

const NO_WORKSPACE: Record<PrismLocaleCode, string> = {
  'zh-CN': '当前工作目录不可用，显示全部工作区。',
  'zh-TW': '目前的工作目錄無法使用，顯示所有工作區。',
  en: 'Current directory unavailable. Showing all workspaces.',
  ja: '現在のディレクトリが利用できないため、すべてのワークスペースを表示しています。',
  ko: '현재 디렉터리를 사용할 수 없어 모든 작업 공간을 표시합니다.',
  es: 'Directorio actual no disponible. Se muestran todos los espacios de trabajo.',
  fr: 'Dossier actuel indisponible. Tous les espaces de travail sont affichés.',
  de: 'Aktuelles Verzeichnis nicht verfügbar. Alle Arbeitsbereiche werden angezeigt.',
  tr: 'Geçerli dizin kullanılamıyor. Tüm çalışma alanları gösteriliyor.',
}

const USAGE_STATUS_COPY: Record<PrismLocaleCode, {
  stale: string; offline: string; persistence: string; partial: string; unknown: string
}> = {
  'zh-CN': { stale: '正在显示上次已知统计', offline: '连接离线，显示上次已知统计', persistence: '用量缓存未能保存，当前显示不受影响。',
    partial: '部分用量统计不完整，当前总计为已知下限。', unknown: '部分已知用量没有可用日期，仅计入总计。' },
  'zh-TW': { stale: '正在顯示上次已知統計', offline: '連線離線，顯示上次已知統計', persistence: '用量快取未能儲存，目前顯示不受影響。',
    partial: '部分用量統計不完整，目前總計為已知下限。', unknown: '部分已知用量沒有可用日期，僅計入總計。' },
  en: { stale: 'Showing last known usage', offline: 'Offline — showing last known usage', persistence: 'Usage cache could not be saved. Displayed usage is unaffected.',
    partial: 'Some usage is incomplete; totals show known lower bounds.', unknown: 'Some known usage has no usable date and appears only in totals.' },
  ja: { stale: '最後に確認できた使用量を表示中', offline: 'オフライン — 最後に確認できた使用量を表示中', persistence: '使用量キャッシュを保存できませんでした。表示中の使用量は影響を受けません。',
    partial: '一部の使用量が不完全なため、合計は判明分の下限です。', unknown: '日付が特定できない使用量は合計にのみ含まれます。' },
  ko: { stale: '마지막으로 확인된 사용량 표시 중', offline: '오프라인 — 마지막으로 확인된 사용량 표시 중', persistence: '사용량 캐시를 저장하지 못했습니다. 표시 중인 사용량에는 영향이 없습니다.',
    partial: '일부 사용량이 불완전하여 합계는 확인된 하한값입니다.', unknown: '날짜를 확인할 수 없는 사용량은 합계에만 포함됩니다.' },
  es: { stale: 'Mostrando el último uso conocido', offline: 'Sin conexión: mostrando el último uso conocido', persistence: 'No se pudo guardar la caché de uso. El uso mostrado no se ve afectado.',
    partial: 'Parte del uso está incompleto; los totales muestran los mínimos conocidos.', unknown: 'Parte del uso conocido no tiene una fecha válida y solo aparece en los totales.' },
  fr: { stale: 'Dernière utilisation connue affichée', offline: 'Hors ligne — dernière utilisation connue affichée', persistence: "Le cache d'utilisation n'a pas pu être enregistré. L'utilisation affichée n'est pas affectée.",
    partial: 'Une partie des usages est incomplète ; les totaux indiquent les minimums connus.', unknown: 'Une partie des usages connus n’a pas de date exploitable et apparaît uniquement dans les totaux.' },
  de: { stale: 'Zuletzt bekannte Nutzung wird angezeigt', offline: 'Offline – zuletzt bekannte Nutzung wird angezeigt', persistence: 'Der Nutzungs-Cache konnte nicht gespeichert werden. Die angezeigte Nutzung bleibt unverändert.',
    partial: 'Ein Teil der Nutzung ist unvollständig; Summen zeigen bekannte Mindestwerte.', unknown: 'Ein Teil der bekannten Nutzung hat kein verwendbares Datum und erscheint nur in den Summen.' },
  tr: { stale: 'Bilinen son kullanım gösteriliyor', offline: 'Çevrimdışı — bilinen son kullanım gösteriliyor', persistence: 'Kullanım önbelleği kaydedilemedi. Görüntülenen kullanım etkilenmez.',
    partial: 'Bazı kullanım verileri eksik; toplamlar bilinen alt sınırları gösterir.', unknown: 'Bilinen bazı kullanımların geçerli tarihi yok; yalnızca toplamlarda görünür.' },
}

const QUOTA_STATUS_COPY: Record<PrismLocaleCode, { stale: string; offline: string; requestFailed: string }> = {
  'zh-CN': { stale: '正在显示上次已知配额（可能已过期）', offline: '配额连接离线，暂无可用配额快照', requestFailed: '配额刷新失败' },
  'zh-TW': { stale: '正在顯示上次已知配額（可能已過期）', offline: '配額連線離線，暫無可用配額快照', requestFailed: '配額重新整理失敗' },
  en: { stale: 'Showing last known quota (may be out of date)', offline: 'Quota connection offline — no quota snapshot available', requestFailed: 'Quota refresh failed' },
  ja: { stale: '最後に確認できたクォータを表示中（古い可能性があります）', offline: 'クォータ接続がオフラインのため、スナップショットを取得できません', requestFailed: 'クォータの更新に失敗しました' },
  ko: { stale: '마지막으로 확인된 할당량 표시 중(오래되었을 수 있음)', offline: '할당량 연결이 오프라인 상태라 스냅샷을 사용할 수 없습니다', requestFailed: '할당량 새로고침 실패' },
  es: { stale: 'Mostrando la última cuota conocida (puede estar desactualizada)', offline: 'Conexión de cuotas sin conexión: no hay una instantánea disponible', requestFailed: 'No se pudo actualizar la cuota' },
  fr: { stale: 'Dernier quota connu affiché (peut être obsolète)', offline: 'Connexion des quotas hors ligne — aucune capture disponible', requestFailed: 'Échec de l’actualisation du quota' },
  de: { stale: 'Zuletzt bekanntes Kontingent wird angezeigt (möglicherweise veraltet)', offline: 'Kontingentverbindung offline – kein Schnappschuss verfügbar', requestFailed: 'Kontingent-Aktualisierung fehlgeschlagen' },
  tr: { stale: 'Bilinen son kota gösteriliyor (güncel olmayabilir)', offline: 'Kota bağlantısı çevrimdışı — kullanılabilir anlık görüntü yok', requestFailed: 'Kota yenileme başarısız' },
}

function quotaFreshnessOf(snapshot: UsageCollectorSnapshot): UsageFreshness {
  if (snapshot.quotaFreshness !== undefined) return snapshot.quotaFreshness
  if (snapshot.quotaError) return snapshot.quotaSnapshot !== null ? 'stale' : 'offline'
  return snapshot.quotaSnapshot !== null ? 'live' : 'initial'
}

function useQuotaRefresh(
  refreshQuotas: HomeStudioPanelProps['refreshQuotas'],
  snapshot: UsageCollectorSnapshot,
) {
  const [refreshing, setRefreshing] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef(0)
  const refreshingRef = useRef(false)
  const lastWarmAt = useRef(0)
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot

  useEffect(() => {
    request.current += 1
    refreshingRef.current = false
    lastWarmAt.current = 0
    setRefreshing(false)
    setFailed(false)
    return () => { request.current += 1 }
  }, [refreshQuotas])

  const refresh = useCallback(async (force = true): Promise<void> => {
    const callback = refreshQuotas
    if (!callback || refreshingRef.current || snapshotRef.current.quotaLoading) return
    refreshingRef.current = true
    const seq = ++request.current
    setRefreshing(true)
    setFailed(false)
    try {
      await callback(force)
    } catch {
      if (request.current === seq) setFailed(true)
    } finally {
      if (request.current === seq) {
        refreshingRef.current = false
        setRefreshing(false)
      }
    }
  }, [refreshQuotas])

  const warm = useCallback((): void => {
    const callback = refreshQuotas
    if (!callback || refreshingRef.current || snapshotRef.current.quotaLoading) return
    const current = snapshotRef.current
    const state = quotaFreshnessOf(current)
    const now = Date.now()
    const hasUsableWindows = (current.quotaSnapshot?.groups ?? [])
      .some(group => quotaWindows(group, now).length > 0)
    const resetDue = (current.quotaSnapshot?.groups ?? []).some(group =>
      quotaWindows(group, now).some(([window, bucket]) => {
        const forecast = quotaForecast(bucket, window, now)
        return forecast?.resetAtMs != null
          && forecast.resetAtMs <= now
          && current.quotaSnapshot!.updatedAt < forecast.resetAtMs
      }))
    if (hasUsableWindows && state === 'live' && !resetDue) return
    if (lastWarmAt.current > 0 && now - lastWarmAt.current < 20_000) return
    lastWarmAt.current = now
    void refresh(false)
  }, [refresh, refreshQuotas])

  return { refreshing, failed, refresh, warm }
}

const RANGE_KEY_MAP: Readonly<Record<HomeRangeId, PrismI18nKey>> = {
  '7d': 'homeRange7d',
  '14d': 'homeRange14d',
  '30d': 'homeRange30d',
  '60d': 'homeRange60d',
  '90d': 'homeRange90d',
  all: 'homeRangeAll',
}

function navigateChoices(event: KeyboardEvent<HTMLDivElement>) {
  const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
  const current = choices.findIndex(choice => choice === event.target)
  const next = nextRovingChoice({
    key: event.key,
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    isComposing: event.nativeEvent.isComposing,
    defaultPrevented: event.defaultPrevented,
  }, current, choices.length)
  if (next === null) return
  event.preventDefault()
  choices[next].focus()
  choices[next].click()
}

/**
 * Render the Home Studio usage & quota dashboard card.
 * @param props - Published usage snapshot, refresh callback, and active Prism locale.
 * @returns Home Studio panel tree.
 */
export function HomeStudioPanel({ snapshot, refreshQuotas, localeCode, motionLevel = 'ultra', onClose }: HomeStudioPanelProps) {
  const tabsId = useId()
  const panel = useRef<HTMLElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  const [tab, setTab] = useState<StudioTab>('overview')
  const [modelsExpanded, setModelsExpanded] = useState(false)
  const quotaRefresh = useQuotaRefresh(refreshQuotas, snapshot)
  const [expanded, setExpanded] = useState(() => {
    try { return homeExpand.readExpandedPref(window.localStorage) } catch { return false }
  })
  const expandedTarget = useRef(expanded)
  useEffect(() => {
    const node = panel.current
    const win = node?.ownerDocument.defaultView
    if (!win) return
    const syncPreference = (event: StorageEvent) => {
      if (event.key !== homeExpand.EXPAND_STORAGE_KEY && event.key !== null) return
      try { if (event.storageArea && event.storageArea !== win.localStorage) return } catch { return }
      homeExpand.cancelPanelAnim(node, win)
      try {
        expandedTarget.current = homeExpand.readExpandedPref(win.localStorage)
        setExpanded(expandedTarget.current)
      } catch { /* private storage */ }
    }
    win.addEventListener('storage', syncPreference)
    return () => { win.removeEventListener('storage', syncPreference); homeExpand.cancelPanelAnim(node, win) }
  }, [])
  useEffect(() => {
    const node = panel.current
    if (motionLevel !== 'off' || !node) return
    homeExpand.cancelPanelAnim(node, node.ownerDocument.defaultView)
    if (expanded === expandedTarget.current) return
    setExpanded(expandedTarget.current)
    try { homeExpand.writeExpandedPref(node.ownerDocument.defaultView?.localStorage, expandedTarget.current) } catch { /* private storage */ }
  }, [motionLevel])
  const toggleExpanded = () => {
    const node = panel.current
    if (!node) return
    const next = !expandedTarget.current
    expandedTarget.current = next
    if (next) quotaRefresh.warm()
    const commit = () => {
      flushSync(() => setExpanded(next))
      // An interrupted collapse changes ARIA before React's state changes.
      node.querySelector('[data-ag-hs-expand]')?.setAttribute('aria-expanded', String(next))
      try { homeExpand.writeExpandedPref(node.ownerDocument.defaultView?.localStorage, next) } catch { /* keep the current view usable */ }
    }
    if (motionLevel === 'off') {
      homeExpand.cancelPanelAnim(node, node.ownerDocument.defaultView)
      commit()
    } else homeExpand.animatePanelToggle(node, next, commit, node.ownerDocument, node.ownerDocument.defaultView)
  }
  const tabRefs = useRef<Record<StudioTab, HTMLButtonElement | null>>({ overview: null, models: null, quotas: null })
  const [selectedScope, setScope] = useState<'all' | 'current'>('all')
  const allButton = useRef<HTMLButtonElement>(null)
  const currentFocused = useRef(false)
  const activeCwd = normalizeWorkspaceCwd(snapshot.activeCwd)
  const hasActiveCwd = activeCwd !== ''
  const scope = hasActiveCwd ? selectedScope : 'all'
  useLayoutEffect(() => {
    if (hasActiveCwd) return
    setScope('all')
    // Disabling a focused button can move focus to the document before layout effects run.
    if (currentFocused.current) {
      currentFocused.current = false
      allButton.current?.focus()
    }
  }, [hasActiveCwd])
  const [overviewRange, setOverviewRange] = useState<HomeRangeId>('all')
  const [modelsRange, setModelsRange] = useState<HomeRangeId>('30d')

  const t = (key: PrismI18nKey): string => translatePrism(localeCode, key)
  const assignColours = useMemo(() => createHomeModelColours(), [])

  const activeRange = tab === 'models' ? modelsRange : overviewRange
  const aggregated = useMemo(
    () => aggregateUsageRollup(snapshot.records, {
      scope,
      activeCwd,
      rangeId: activeRange,
    }),
    [snapshot.records, activeCwd, scope, activeRange],
  )

  const modelPalette = useMemo(
    () => assignColours([...aggregated.models.map(m => m.id), ...aggregated.modelDays.flatMap(day => Object.keys(day.models))]),
    [assignColours, aggregated.models, aggregated.modelDays],
  )

  const loading = tab === 'quotas' ? snapshot.quotaLoading : snapshot.loading
  const showSkeleton = tab !== 'quotas' && loading && snapshot.records.length === 0
  const usageFreshness = snapshot.freshness ?? (loading ? 'initial' : 'live')
  const usageStatus = USAGE_STATUS_COPY[localeCode]
  const usageError = sanitizeHumanErrorText(snapshot.error)
  const persistenceError = sanitizeHumanErrorText(snapshot.persistenceError)
  const quotaFreshness = quotaFreshnessOf(snapshot)
  const usageState = usageFreshness === 'stale' || usageFreshness === 'offline' ? usageFreshness : null
  const hasUsageState = tab !== 'quotas' && usageState !== null
  const usageStateLabel = usageState === null ? '' : usageStatus[usageState]
  const effectiveQuotaFreshness: UsageFreshness = quotaRefresh.failed && quotaFreshness !== 'stale' && quotaFreshness !== 'offline'
    ? snapshot.quotaSnapshot !== null ? 'stale' : 'offline'
    : quotaFreshness
  const hasQuotaState = tab === 'quotas' && (effectiveQuotaFreshness === 'stale' || effectiveQuotaFreshness === 'offline')
  const statusState = loading
    ? 'loading'
    : tab === 'quotas'
      ? hasQuotaState ? effectiveQuotaFreshness : 'ready'
      : hasUsageState ? usageFreshness : 'ready'
  const updatedAt = tab === 'quotas' ? snapshot.quotaSnapshot?.updatedAt ?? 0 : snapshot.lastUpdatedAt
  const updatedDate = updatedAt > 0 && Number.isFinite(new Date(updatedAt).getTime()) ? new Date(updatedAt) : null
  const updatedLabel = loading
    ? tab === 'quotas' ? homeExpand.getExpandStrings(localeCode).loading : t('homeLoading')
    : hasUsageState
      ? usageStateLabel
      : updatedDate !== null
        ? new Intl.DateTimeFormat(localeCode, { hour: '2-digit', minute: '2-digit' }).format(updatedDate)
        : ''
  const updatedDescription = updatedDate === null ? '' : `${t('homeLastUpdated')}: ${new Intl.DateTimeFormat(localeCode, {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(updatedDate)}`
  const updatedTitle = tab === 'quotas'
    ? hasQuotaState ? (sanitizeHumanErrorText(snapshot.quotaError) || updatedDescription || undefined) : (updatedDescription || undefined)
    : (usageError || updatedDescription || undefined)
  const freshnessDetail = usageError ? `${usageStateLabel}: ${usageError}` : usageStateLabel

  return (
    <section
      ref={panel}
      className={clsx(css.panel, 'ag-cs-home-panel')}
      data-ag-cs-home-panel=""
      data-motion={motionLevel}
      data-expanded={expanded ? '1' : undefined}
      aria-label={t('homeStudioLabel')}
    >
      <div className={css.panelIntro}>
        <div className={css.panelIdentity}>
          <span className={css.panelKicker}>{t('navTitle')}</span>
          <span className={css.panelTitle} data-prism-home-title="" title={t('homeStudioLabel')}>{t('homeStudioLabel')}</span>
        </div>
        {updatedLabel !== '' && (
          <span className={css.panelUpdated} data-state={statusState}>
            <span className={css.statusDot} aria-hidden="true" />
            {loading || hasUsageState || updatedDate === null ? <span title={updatedTitle}>{updatedLabel}</span> : (
              <time dateTime={updatedDate.toISOString()} title={updatedDescription} aria-label={updatedDescription}>
                {updatedLabel}
              </time>
            )}
          </span>
        )}
      </div>

      <div className={css.head}>
        <div className={css.tabs} role="tablist" aria-label={t('homeStudioLabel')} aria-orientation="horizontal" onKeyDown={navigateChoices}>
          {STUDIO_TABS.map(([id, labelKey, iconName]) => (
            <button
              key={id}
              ref={(element) => { tabRefs.current[id] = element }}
              id={`${tabsId}-${id}-tab`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls={`${tabsId}-${id}-panel`}
              tabIndex={tab === id ? 0 : -1}
              className={clsx(css.tabBtn, 'ag-cs-home-tab', tab === id && css.tabBtnActive)}
              data-prism-home-tab={id}
              onClick={() => {
                setTab(id)
                if (id === 'quotas') quotaRefresh.warm()
              }}
            >
              <AnimatedIcon name={iconName} size={13} motionLevel={motionLevel} />
              <span>{t(labelKey)}</span>
            </button>
          ))}
        </div>

        <div className={css.controls}>
          <button ref={expandButton} type="button" className={css.closeBtn} data-prism-home-expand="" data-ag-hs-expand=""
            aria-expanded={expanded} aria-controls={`${tabsId}-body`} title={t(expanded ? 'homeCollapseView' : 'homeExpandView')}
            aria-label={t(expanded ? 'homeCollapseView' : 'homeExpandView')} onClick={toggleExpanded}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d={expanded ? 'M9 4v5H4m16 6h-5v5M4 9l5-5m6 16 5-5' : 'M8 3H3v5m13 13h5v-5M3 3l6 6m6 6 6 6'} />
            </svg>
          </button>
          {tab !== 'quotas' && <div className={css.pillGroup} role="group" aria-label={t('homeScopeLabel')} onKeyDown={navigateChoices}>
            <button
              ref={allButton}
              type="button"
              className={clsx(css.pillBtn, scope === 'all' && css.pillBtnActive)}
              data-prism-home-scope="all"
              aria-pressed={scope === 'all'}
              tabIndex={scope === 'all' ? 0 : -1}
              onClick={() => { setScope('all') }}
            >
              {t('homeScopeAll')}
            </button>
            <button
              type="button"
              className={clsx(css.pillBtn, scope === 'current' && css.pillBtnActive)}
              data-prism-home-scope="current"
              aria-pressed={scope === 'current'}
              tabIndex={scope === 'current' ? 0 : -1}
              disabled={!hasActiveCwd}
              aria-describedby={hasActiveCwd ? undefined : `${tabsId}-scope-note`}
              onFocus={() => { currentFocused.current = true }}
              onBlur={event => { if (!event.currentTarget.disabled) currentFocused.current = false }}
              onClick={() => { setScope('current') }}
            >
              {t('homeScopeCurrent')}
            </button>
          </div>}

          {tab !== 'quotas' && (
            <div className={css.pillGroup} role="group" aria-label={t('homeRangeLabel')} onKeyDown={navigateChoices}>
              {(tab === 'models' ? HOME_MODEL_RANGES : HOME_OVERVIEW_RANGES).map(rId => (
                <button
                  key={rId}
                  type="button"
                  className={clsx(css.pillBtn, activeRange === rId && css.pillBtnActive)}
                  data-prism-home-range={rId}
                  aria-pressed={activeRange === rId}
                  tabIndex={activeRange === rId ? 0 : -1}
                  onClick={() => {
                    if (tab === 'models') setModelsRange(rId)
                    else setOverviewRange(rId)
                  }}
                >
                  {t(RANGE_KEY_MAP[rId])}
                </button>
              ))}
            </div>
          )}
          {onClose !== undefined && (
            <button
              type="button"
              className={css.closeBtn}
              aria-label={t('homeCloseDashboard')}
              title={t('homeCloseDashboard')}
              data-prism-home-close=""
              onClick={onClose}
            >
              <AnimatedIcon name="x-close" size={14} motionLevel={motionLevel} />
            </button>
          )}
        </div>
      </div>

      {hasUsageState && (
        <span className={css.scopeNote} data-prism-home-freshness={usageFreshness}
          data-prism-home-error={usageError ? 'true' : undefined} title={usageError || undefined}>
          {freshnessDetail}
        </span>
      )}
      {tab !== 'quotas' && persistenceError && (
        <span className={css.scopeNote} data-prism-home-persistence="failed" title={persistenceError || undefined}>
          {usageStatus.persistence}
        </span>
      )}
      {tab !== 'quotas' && aggregated.partialSessions > 0 && (
        <span className={css.scopeNote} data-prism-home-usage-partial="true"
          data-prism-home-partial-sessions={aggregated.partialSessions}>
          {usageStatus.partial}
        </span>
      )}
      {tab !== 'quotas' && aggregated.unknownTokens > 0 && (
        <span className={css.scopeNote} data-prism-home-usage-unknown="true"
          data-prism-home-unknown-tokens={aggregated.unknownTokens}>
          {usageStatus.unknown}
        </span>
      )}
      {tab !== 'quotas' && !hasActiveCwd && <span id={`${tabsId}-scope-note`} className={css.scopeNote} role="status">
        {NO_WORKSPACE[localeCode]}
      </span>}
      <div id={`${tabsId}-body`} className={clsx(css.studioBody, expanded && tab === 'overview' && css.expandedBody)} data-prism-home-body="">
      {STUDIO_TABS.map(([id]) => (
        <div
          key={id}
          id={`${tabsId}-${id}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabsId}-${id}-tab`}
          aria-busy={tab === id && (showSkeleton || (id === 'quotas' && snapshot.quotaLoading))}
          hidden={tab !== id}
          tabIndex={0}
          style={tab === id ? { display: 'flex', flexDirection: 'column', gap: 'inherit' } : undefined}
        >
          {tab === id && (
            <>
              {showSkeleton && (
                <div className={css.skeletonBox} data-prism-home-skeleton="" aria-label={t('homeLoading')} />
              )}

              {!showSkeleton && tab === 'overview' && (
                aggregated.isEmpty ? (
                  <div className={css.emptyState} data-prism-home-empty="overview">
                    <span className={css.emptyIcon} aria-hidden="true">
                      <AnimatedIcon name="layers-stack" size={22} motionLevel={motionLevel} />
                    </span>
                    <strong>{t('homeEmptyUsage')}</strong>
                    <span className={css.emptySub}>{t('homeEmptyUsageHint')}</span>
                  </div>
                ) : (
                  <>
                    <div className={css.kpiGrid}>
                      <div className={css.kpiCard}>
                        <span className={css.kpiLabel}>{t('homeKpiTokens')}</span>
                        <span className={css.kpiValue}>{formatCompactTokens(aggregated.tokens)}</span>
                        <span className={css.kpiSub}>{formatHomeCount(aggregated.tokens)}</span>
                      </div>
                      <div className={css.kpiCard}>
                        <span className={css.kpiLabel}>{t('homeKpiSessions')}</span>
                        <span className={css.kpiValue}>{formatHomeCount(aggregated.sessions)}</span>
                        <span className={css.kpiSub}>{`${t('homeKpiActiveDays')}: ${aggregated.activeDays}`}</span>
                      </div>
                      <div className={css.kpiCard}>
                        <span className={css.kpiLabel}>{t('homeKpiTurns')}</span>
                        <span className={css.kpiValue}>{formatHomeCount(aggregated.calls)}</span>
                        <span className={css.kpiSub}>
                          {aggregated.peakHour !== null ? `${t('homeKpiPeakHour')}: ${aggregated.peakHour}:00` : '--'}
                        </span>
                      </div>
                      <div className={css.kpiCard}>
                        <span className={css.kpiLabel}>{t('homeKpiCacheRate')}</span>
                        <span className={css.kpiValue}>
                          {formatCacheHitRate(aggregated.cacheHitRate, '--')}
                        </span>
                        <span className={css.kpiSub}>{aggregated.topModel ?? '--'}</span>
                      </div>
                    </div>

                    <HomeStudioHeatmap cells={aggregated.grid.cells} localeCode={localeCode} />
                  </>
                )
              )}

              {!showSkeleton && tab === 'models' && (
                aggregated.models.length === 0 ? (
                  <div className={css.emptyState} data-prism-home-empty="models">
                    <span className={css.emptyIcon} aria-hidden="true">
                      <AnimatedIcon name="layers-stack" size={22} motionLevel={motionLevel} />
                    </span>
                    <strong>{t('homeEmptyUsage')}</strong>
                    <span className={css.emptySub}>{t('homeEmptyUsageHint')}</span>
                  </div>
                ) : (
                  <HomeStudioModels models={aggregated.models} days={aggregated.modelDays} palette={modelPalette} localeCode={localeCode}
                    expanded={modelsExpanded} onExpandedChange={setModelsExpanded} />
                )
              )}

              {tab === 'quotas' && <HomeStudioQuotas
                snapshot={snapshot}
                refreshQuotas={refreshQuotas}
                localeCode={localeCode}
                refreshing={quotaRefresh.refreshing}
                failed={quotaRefresh.failed}
                onRefresh={quotaRefresh.refresh}
              />}
            </>
          )}
        </div>
      ))}
      {expanded && tab === 'overview' && <div role="region" className={clsx(css.expandedSide, 'ag-cs-hs-side')} data-prism-home-quota-side=""
        aria-label={t('homeTabQuotas')} onKeyDown={event => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing
            || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          event.preventDefault()
          event.stopPropagation()
          toggleExpanded()
          expandButton.current?.focus()
        }}>
        <div className={css.heatHeader}><strong>{t('homeTabQuotas')}</strong></div>
        <HomeStudioQuotas
          snapshot={snapshot}
          refreshQuotas={refreshQuotas}
          localeCode={localeCode}
          refreshing={quotaRefresh.refreshing}
          failed={quotaRefresh.failed}
          onRefresh={quotaRefresh.refresh}
        />
        <button type="button" className={css.refreshBtn} data-ag-hs-inspect="" aria-controls={`${tabsId}-quotas-panel`} onClick={() => {
          setTab('quotas')
          quotaRefresh.warm()
          tabRefs.current.quotas?.focus()
        }}>{homeExpand.getExpandStrings(localeCode).inspect}</button>
      </div>}
      </div>
    </section>
  )
}

function quotaResetEta(ms: number, locale: PrismLocaleCode): string {
  const unit = ms >= 86_400_000 ? 'day' : ms >= 3_600_000 ? 'hour' : 'minute'
  const divisor = unit === 'day' ? 86_400_000 : unit === 'hour' ? 3_600_000 : 60_000
  return new Intl.RelativeTimeFormat(locale, { style: 'narrow', numeric: 'always' }).format(Math.ceil(ms / divisor), unit)
}

/** Shared live quota surface for the compact tab and expanded side column. */
function HomeStudioQuotas({
  snapshot,
  refreshQuotas,
  localeCode,
  refreshing,
  failed,
  onRefresh,
}: Pick<HomeStudioPanelProps, 'snapshot' | 'refreshQuotas' | 'localeCode'> & {
  refreshing: boolean
  failed: boolean
  onRefresh: (force?: boolean) => Promise<void>
}) {
  const t = (key: PrismI18nKey) => translatePrism(localeCode, key)
  const [clockTick, setClockTick] = useState(0)
  const now = Date.now()
  const pools = (snapshot.quotaSnapshot?.groups ?? []).map(group => ({ group, tracks: quotaWindows(group, now) }))
    .filter(pool => pool.tracks.length > 0)
  const hasPools = pools.length > 0
  useEffect(() => {
    if (!hasPools) return
    const current = Date.now()
    const nextResetAt = pools
      .flatMap(pool => pool.tracks)
      .map(([window, bucket]) => quotaForecast(bucket, window, current)?.resetAtMs)
      .filter((resetAt): resetAt is number => resetAt != null && resetAt > current)
      .reduce<number | null>((nearest, resetAt) => nearest === null || resetAt < nearest ? resetAt : nearest, null)
    const delay = nextResetAt === null ? 30_000 : Math.max(1, Math.min(30_000, nextResetAt - current + 1))
    const timer = window.setTimeout(() => setClockTick(tick => tick + 1), delay)
    return () => { window.clearTimeout(timer) }
  }, [clockTick, hasPools, snapshot.quotaSnapshot])
  const quotaState = quotaFreshnessOf(snapshot)
  const effectiveState: UsageFreshness = failed && quotaState !== 'stale' && quotaState !== 'offline'
    ? snapshot.quotaSnapshot !== null ? 'stale' : 'offline'
    : quotaState
  const quotaStatus = QUOTA_STATUS_COPY[localeCode]
  const sanitizedQuotaError = sanitizeHumanErrorText(snapshot.quotaError)
  const quotaError = failed ? sanitizedQuotaError || quotaStatus.requestFailed : sanitizedQuotaError || null
  const staleOrOffline = effectiveState === 'stale' || effectiveState === 'offline'
  const statusLabel = effectiveState === 'stale' ? quotaStatus.stale : effectiveState === 'offline' ? quotaStatus.offline : ''
  const statusDetail = staleOrOffline ? (quotaError ? `${statusLabel}: ${quotaError}` : statusLabel) : ''
  const updatedAt = snapshot.quotaSnapshot?.updatedAt ?? 0
  const strings = homeExpand.getExpandStrings(localeCode)
  return <div aria-busy={refreshing || snapshot.quotaLoading}
    data-prism-home-quota-freshness={effectiveState}
    data-prism-quota-stale={staleOrOffline ? '1' : undefined}
    data-prism-home-quota-updated-at={updatedAt > 0 ? String(updatedAt) : undefined}>
    {staleOrOffline && <p className={css.quotaStatus}
      role={quotaError ? 'alert' : 'status'}
      data-prism-home-quota-error={quotaError ? 'true' : undefined}
      title={quotaError ?? undefined}>
      {statusDetail}
    </p>}
    {refreshQuotas !== undefined && <div className={css.quotaToolbar}>
      <button type="button" className={css.refreshBtn} data-ag-hs-sync=""
        data-prism-home-quota-retry={staleOrOffline ? '' : undefined}
        disabled={refreshing || snapshot.quotaLoading} onClick={() => { void onRefresh() }}>
        {t('homeQuotaRefresh')}
      </button>
    </div>}
    {pools.length === 0 ? (
      <div className={css.emptyState} data-prism-home-empty="quotas">
        <span>{snapshot.quotaLoading ? strings.loading : refreshQuotas ? strings.empty : t('homeEmptyQuotas')}</span>
        {refreshQuotas === undefined && <span className={css.emptySub}>{t('homeQuotaHint')}</span>}
      </div>
    ) : (
      <div className={css.quotaGrid}>
        {pools.map(({ group, tracks }) => {
          const pace = groupQuotaPace(group, now)
          return <div key={group.id} className={css.quotaCard} data-prism-quota-card={group.id}>
            <div className={css.quotaCardHead}>
              <span className={css.quotaName} title={group.name}>{group.name}</span>
              <span className={css.quotaPace} data-pace={pace.status}>{pace.status}</span>
            </div>
            {tracks.map(([window, bucket]) => {
              const remaining = quotaRemaining(bucket, now)!
              const pct = Math.round(remaining * 100)
              const forecast = quotaForecast(bucket, window, now)
              const reset = forecast?.resetAtMs
              return <div key={window} data-win={window} data-warn={remaining <= .15 ? '2' : remaining <= .35 ? '1' : undefined}>
                <div className={css.quotaWinRow}>
                  <span>{window === '5h' ? t('homeQuota5h') : t('homeQuotaWeekly')}</span>
                  <span>{`${t('homeQuotaRemaining')} ${pct}%`}</span>
                </div>
                {reset != null && (forecast?.resetInMs ?? 0) > 0 && <time className={css.quotaEta}
                  data-prism-quota-reset="" dateTime={new Date(reset).toISOString()}
                  title={new Intl.DateTimeFormat(localeCode, { dateStyle: 'medium', timeStyle: 'short' }).format(reset)}>
                  {quotaResetEta(forecast!.resetInMs, localeCode)}
                </time>}
                <div className={css.quotaTrack} role="meter" aria-label={`${group.name} · ${window === '5h' ? t('homeQuota5h') : t('homeQuotaWeekly')}`}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                  <div className={clsx(css.quotaFill, 'ag-cs-hs-fill')} style={{ width: `${(remaining * 100).toFixed(1)}%` }} />
                </div>
              </div>
            })}
          </div>
        })}
      </div>
    )}
    {pools.length > 0 && <div className={css.quotaSummary} data-prism-home-pool-count="">{strings.poolCount.replace('{n}', String(pools.length))}</div>}
  </div>
}
