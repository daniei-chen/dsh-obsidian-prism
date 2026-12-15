/**
 * Optional native Home Studio dashboard (`Overview` / `Models` / `Quotas`
 * tabs, `All` / `Current` workspace scope toggle, 7x26 contribution heatmap
 * with anchor tooltip, stacked bar + trend line SVG chart using `--_d0..--_d9`,
 * 5h/weekly quota cards, skeleton shimmer, and honest empty states).
 */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import homeExpand from '../runtime/upstream-home-expand.cjs'
import clsx from 'clsx'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismMotionLevel } from '../../shared/schema.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { HomeStudioHeatmap } from './HomeStudioHeatmap.tsx'
import { HomeStudioModels } from './HomeStudioModels.tsx'
import { formatCacheHitRate } from '../runtime/cache-rate-format.ts'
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
import type { UsageCollectorSnapshot } from '../runtime/usage-collector.ts'
import css from './HomeStudio.module.css'

/** Props for {@link HomeStudioPanel}. */
export interface HomeStudioPanelProps {
  /** Published usage and quota data supplied by the parent entry. */
  snapshot: UsageCollectorSnapshot
  /** Only supplied when the host has a live quota provider. */
  refreshQuotas?: (() => Promise<void>) | undefined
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

const RANGE_KEY_MAP: Readonly<Record<HomeRangeId, PrismI18nKey>> = {
  '7d': 'homeRange7d',
  '14d': 'homeRange14d',
  '30d': 'homeRange30d',
  '60d': 'homeRange60d',
  '90d': 'homeRange90d',
  all: 'homeRangeAll',
}

function navigateChoices(event: KeyboardEvent<HTMLDivElement>) {
  if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
  const index = choices.findIndex(choice => choice === event.target)
  if (index < 0) return
  let next: number
  if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = choices.length - 1
  else if (event.key === 'ArrowRight') next = (index + 1) % choices.length
  else if (event.key === 'ArrowLeft') next = (index + choices.length - 1) % choices.length
  else return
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
        node?.querySelector('[data-ag-hs-expand]')?.setAttribute('aria-expanded', String(expandedTarget.current))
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
  const [tab, setTab] = useState<StudioTab>('overview')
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
  const updatedAt = tab === 'quotas' ? snapshot.quotaSnapshot?.updatedAt ?? 0 : snapshot.lastUpdatedAt
  const updatedDate = updatedAt > 0 && Number.isFinite(new Date(updatedAt).getTime()) ? new Date(updatedAt) : null
  const updatedLabel = loading
    ? tab === 'quotas' ? homeExpand.getExpandStrings(localeCode).loading : t('homeLoading')
    : updatedDate !== null
      ? new Intl.DateTimeFormat(localeCode, { hour: '2-digit', minute: '2-digit' }).format(updatedDate)
      : ''
  const updatedDescription = updatedDate === null ? '' : `${t('homeLastUpdated')}: ${new Intl.DateTimeFormat(localeCode, {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(updatedDate)}`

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
          <span className={css.panelUpdated} data-state={loading ? 'loading' : 'ready'}>
            <span className={css.statusDot} aria-hidden="true" />
            {loading || updatedDate === null ? <span>{updatedLabel}</span> : (
              <time dateTime={updatedDate.toISOString()} title={updatedDescription} aria-label={updatedDescription}>
                {updatedLabel}
              </time>
            )}
          </span>
        )}
      </div>

      <div className={css.head}>
        <div className={css.tabs} role="tablist" aria-label={t('homeStudioLabel')} onKeyDown={navigateChoices}>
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
              onClick={() => { setTab(id) }}
            >
              <AnimatedIcon name={iconName} size={13} motionLevel={motionLevel} />
              <span>{t(labelKey)}</span>
            </button>
          ))}
        </div>

        <div className={css.controls}>
          <button type="button" className={css.closeBtn} data-prism-home-expand="" data-ag-hs-expand=""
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
              onClick={() => { setScope('all') }}
            >
              {t('homeScopeAll')}
            </button>
            <button
              type="button"
              className={clsx(css.pillBtn, scope === 'current' && css.pillBtnActive)}
              data-prism-home-scope="current"
              aria-pressed={scope === 'current'}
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
                  <HomeStudioModels models={aggregated.models} days={aggregated.modelDays} palette={modelPalette} localeCode={localeCode} />
                )
              )}

              {tab === 'quotas' && <HomeStudioQuotas snapshot={snapshot} refreshQuotas={refreshQuotas} localeCode={localeCode} />}
            </>
          )}
        </div>
      ))}
      {expanded && tab === 'overview' && <div role="region" className={clsx(css.expandedSide, 'ag-cs-hs-side')} data-prism-home-quota-side="" aria-label={t('homeTabQuotas')}>
        <div className={css.heatHeader}><strong>{t('homeTabQuotas')}</strong></div>
        <HomeStudioQuotas snapshot={snapshot} refreshQuotas={refreshQuotas} localeCode={localeCode} />
        <button type="button" className={css.refreshBtn} data-ag-hs-inspect="" aria-controls={`${tabsId}-quotas-panel`} onClick={() => {
          setTab('quotas')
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
function HomeStudioQuotas({ snapshot, refreshQuotas, localeCode }: Pick<HomeStudioPanelProps, 'snapshot' | 'refreshQuotas' | 'localeCode'>) {
  const t = (key: PrismI18nKey) => translatePrism(localeCode, key)
  const [refreshing, setRefreshing] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef(0)
  const refreshingRef = useRef(false)
  useEffect(() => {
    request.current += 1
    refreshingRef.current = false
    setRefreshing(false); setFailed(false)
    return () => { request.current += 1 }
  }, [refreshQuotas])
  const refresh = async () => {
    if (!refreshQuotas || refreshingRef.current || snapshot.quotaLoading) return
    refreshingRef.current = true
    const seq = ++request.current
    setRefreshing(true); setFailed(false)
    try { await refreshQuotas() } catch { if (request.current === seq) setFailed(true) } finally {
      if (request.current === seq) { refreshingRef.current = false; setRefreshing(false) }
    }
  }
  const now = Date.now()
  const pools = (snapshot.quotaSnapshot?.groups ?? []).map(group => ({ group, tracks: quotaWindows(group, now) }))
    .filter(pool => pool.tracks.length > 0)
  const strings = homeExpand.getExpandStrings(localeCode)
  return <div aria-busy={refreshing || snapshot.quotaLoading}>
    {failed && <p role="alert">{t('operationError')}</p>}
    {refreshQuotas !== undefined && <button type="button" className={css.refreshBtn} data-ag-hs-sync=""
      disabled={refreshing || snapshot.quotaLoading} onClick={() => { void refresh() }}>
      {t('homeQuotaRefresh')}
    </button>}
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
