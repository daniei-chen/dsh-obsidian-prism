/**
 * Optional native Home Studio dashboard (`Overview` / `Models` / `Quotas`
 * tabs, `All` / `Current` workspace scope toggle, 7x26 contribution heatmap
 * with anchor tooltip, stacked bar + trend line SVG chart using `--_d0..--_d9`,
 * 5h/weekly quota cards, skeleton shimmer, and honest empty states).
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import homeExpand from '../runtime/upstream-home-expand.cjs'
import clsx from 'clsx'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismMotionLevel } from '../../shared/schema.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { formatCacheHitRate } from '../runtime/cache-rate-format.ts'
import {
  aggregateUsageRollup,
  axisMax,
  createHomeModelColours,
  formatCompactTokens,
  formatHomeCount,
  groupQuotaPace,
  HOME_MODEL_ROWS,
  HOME_MODEL_RANGES,
  HOME_OVERVIEW_RANGES,
  quotaRemaining,
  quotaForecast,
  quotaWindows,
  type HeatmapCell,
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

const SERIES_VARS = [
  'var(--_d0)',
  'var(--_d1)',
  'var(--_d2)',
  'var(--_d3)',
  'var(--_d4)',
  'var(--_d5)',
  'var(--_d6)',
  'var(--_d7)',
  'var(--_d8)',
  'var(--_d9)',
] as const

function seriesColorAt(idx: number): string {
  /* v8 ignore next -- modulo bounded by SERIES_VARS.length */
  return SERIES_VARS[idx % SERIES_VARS.length] ?? 'var(--_d0)'
}

const RANGE_KEY_MAP: Readonly<Record<HomeRangeId, PrismI18nKey>> = {
  '7d': 'homeRange7d',
  '14d': 'homeRange14d',
  '30d': 'homeRange30d',
  '60d': 'homeRange60d',
  '90d': 'homeRange90d',
  all: 'homeRangeAll',
}

interface HoveredHeat {
  cell: HeatmapCell
  left: number
  top: number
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
  const [scope, setScope] = useState<'all' | 'current'>('all')
  const [overviewRange, setOverviewRange] = useState<HomeRangeId>('all')
  const [modelsRange, setModelsRange] = useState<HomeRangeId>('30d')
  const [hoveredHeat, setHoveredHeat] = useState<HoveredHeat | null>(null)
  const [focusedDate, setFocusedDate] = useState<string | null>(null)
  const heatRefs = useRef(new Map<string, HTMLButtonElement>())

  const t = (key: PrismI18nKey): string => translatePrism(localeCode, key)
  const assignColours = useMemo(() => createHomeModelColours(), [])

  const activeRange = tab === 'models' ? modelsRange : overviewRange
  const aggregated = useMemo(
    () => aggregateUsageRollup(snapshot.records, {
      scope,
      activeCwd: snapshot.activeCwd,
      rangeId: activeRange,
    }),
    [snapshot.records, snapshot.activeCwd, scope, activeRange],
  )

  const modelPalette = useMemo(
    () => assignColours(aggregated.models.map(m => m.id)),
    [assignColours, aggregated.models],
  )

  const showSkeleton = snapshot.loading && snapshot.records.length === 0
  const hasActiveCwd = snapshot.activeCwd !== ''
  const updatedDate = snapshot.lastUpdatedAt > 0 ? new Date(snapshot.lastUpdatedAt) : null
  const updatedLabel = snapshot.loading
    ? t('homeLoading')
    : updatedDate !== null
      ? new Intl.DateTimeFormat(localeCode, { hour: '2-digit', minute: '2-digit' }).format(updatedDate)
      : ''
  const updatedDescription = updatedDate === null ? '' : `${t('homeLastUpdated')}: ${new Intl.DateTimeFormat(localeCode, {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(updatedDate)}`
  const heatTabDate = aggregated.grid.cells.some(cell => cell.date === focusedDate)
    ? focusedDate
    : aggregated.grid.cells.at(-1)?.date

  const chartGeometry = useMemo(() => {
    const days = aggregated.modelDays
    if (days.length === 0) return null
    const peak = days.reduce((mx, d) => Math.max(mx, d.total), 0)
    const ceil = Math.max(1, axisMax(peak))
    const width = 460
    const height = 104
    const padX = 8
    const padY = 8
    const usableW = width - padX * 2
    const usableH = height - padY * 2
    const colW = usableW / Math.max(1, days.length)
    const barW = Math.max(2, Math.min(18, colW * 0.68))

    const bars = days.map((day, idx) => {
      const cx = padX + idx * colW + colW / 2
      const x = cx - barW / 2
      let yCursor = height - padY
      const segments: Array<{ modelId: string; y: number; h: number; color: string }> = []
      for (const [mId, mTokens] of Object.entries(day.models)) {
        if (mTokens <= 0) continue
        const segH = (mTokens / ceil) * usableH
        yCursor -= segH
        /* v8 ignore next -- modelPalette keys match aggregated models */
        const cIdx = modelPalette[mId] ?? 0
        segments.push({
          modelId: mId,
          y: yCursor,
          h: Math.max(1, segH),
          color: seriesColorAt(cIdx),
        })
      }
      const lineY = height - padY - (day.total / ceil) * usableH
      return { date: day.date, cx, x, barW, lineY, segments }
    })

    const linePoints = bars.map(b => `${b.cx.toFixed(1)},${b.lineY.toFixed(1)}`).join(' ')
    return { width, height, bars, linePoints }
  }, [aggregated.modelDays, modelPalette])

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
          <span className={css.panelUpdated} data-state={snapshot.loading ? 'loading' : 'ready'}>
            <span className={css.statusDot} aria-hidden="true" />
            {snapshot.loading || updatedDate === null ? <span>{updatedLabel}</span> : (
              <time dateTime={updatedDate.toISOString()} title={updatedDescription} aria-label={updatedDescription}>
                {updatedLabel}
              </time>
            )}
          </span>
        )}
      </div>

      <div className={css.head}>
        <div className={css.tabs} role="tablist">
          {STUDIO_TABS.map(([id, labelKey, iconName], index) => (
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
              onKeyDown={(event) => {
                let target: typeof STUDIO_TABS[number] | undefined
                if (event.key === 'ArrowRight') target = STUDIO_TABS[(index + 1) % STUDIO_TABS.length]
                else if (event.key === 'ArrowLeft') target = STUDIO_TABS[(index + STUDIO_TABS.length - 1) % STUDIO_TABS.length]
                else if (event.key === 'Home') target = STUDIO_TABS[0]
                else if (event.key === 'End') target = STUDIO_TABS[STUDIO_TABS.length - 1]
                if (target === undefined) return
                event.preventDefault()
                setTab(target[0])
                tabRefs.current[target[0]]?.focus()
              }}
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
          <div className={css.pillGroup} role="group" aria-label={t('homeScopeLabel')}>
            <button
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
              onClick={() => { setScope('current') }}
            >
              {t('homeScopeCurrent')}
            </button>
          </div>

          {tab !== 'quotas' && (
            <div className={css.pillGroup} role="group" aria-label={t('homeRangeLabel')}>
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

                    <div className={css.heatSection}>
                      <div className={css.heatHeader}>
                        <span>{t('homeHeatmapTitle')}</span>
                        <span className={css.heatLegend}>
                          <span>{t('homeHeatmapLess')}</span>
                          {[0, 1, 2, 3, 4, 5].map(lvl => (
                            <span
                              key={lvl}
                              className={css.heatLegendSwatch}
                              style={lvl > 0 ? { background: `color-mix(in srgb, var(--dsw-alias-brand-primary, #4F8BFF) ${20 + lvl * 16}%, transparent)` } : undefined}
                            />
                          ))}
                          <span>{t('homeHeatmapMore')}</span>
                        </span>
                      </div>

                      <div
                        className={clsx(css.heatGrid, 'ag-cs-home-heat')}
                        data-ag-cs-home-heat=""
                        role="group"
                        aria-label={t('homeHeatmapTitle')}
                      >
                        {aggregated.grid.cells.map((cell, index) => (
                          <button
                            key={cell.date}
                            ref={(element) => {
                              if (element === null) heatRefs.current.delete(cell.date)
                              else heatRefs.current.set(cell.date, element)
                            }}
                            type="button"
                            tabIndex={cell.date === heatTabDate ? 0 : -1}
                            className={css.heatCell}
                            data-level={cell.level}
                            data-date={cell.date}
                            aria-label={`${cell.date}: ${formatHomeCount(cell.tokens)}`}
                            onMouseEnter={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect()
                              setHoveredHeat({
                                cell,
                                left: rect.left + rect.width / 2,
                                top: rect.top - 6,
                              })
                            }}
                            onFocus={(e) => {
                              setFocusedDate(cell.date)
                              const rect = e.currentTarget.getBoundingClientRect()
                              setHoveredHeat({
                                cell,
                                left: rect.left + rect.width / 2,
                                top: rect.top - 6,
                              })
                            }}
                            onMouseLeave={() => { setHoveredHeat(null) }}
                            onBlur={() => { setHoveredHeat(null) }}
                            onKeyDown={(event) => {
                              if (event.nativeEvent.isComposing || event.defaultPrevented) return
                              if (event.key === 'Escape') {
                                event.preventDefault()
                                setHoveredHeat(null)
                                return
                              }
                              const last = aggregated.grid.cells.length - 1
                              const columnStart = Math.floor(index / 7) * 7
                              let target: number
                              if (event.key === 'ArrowLeft') target = index >= 7 ? index - 7 : index
                              else if (event.key === 'ArrowRight') target = index + 7 <= last ? index + 7 : index
                              else if (event.key === 'ArrowUp') target = index % 7 > 0 ? index - 1 : index
                              else if (event.key === 'ArrowDown') target = index % 7 < 6 && index < last ? index + 1 : index
                              else if (event.key === 'Home') target = event.ctrlKey || event.metaKey ? 0 : columnStart
                              else if (event.key === 'End') target = event.ctrlKey || event.metaKey ? last : columnStart + 6
                              else return
                              event.preventDefault()
                              const next = aggregated.grid.cells[Math.max(0, Math.min(last, target))]
                              if (next !== undefined) heatRefs.current.get(next.date)?.focus()
                            }}
                          />
                        ))}
                      </div>

                      {hoveredHeat !== null && (
                        <div
                          className={css.heatTooltip}
                          role="tooltip"
                          style={{ left: `${Math.round(hoveredHeat.left)}px`, top: `${Math.round(hoveredHeat.top)}px` }}
                        >
                          {`${hoveredHeat.cell.date} · ${formatCompactTokens(hoveredHeat.cell.tokens)}`}
                        </div>
                      )}
                    </div>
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
                  <>
                    {chartGeometry !== null && (
                      <div className={css.chartCard}>
                        <div className={css.heatHeader}>
                          <span>{t('homeModelChartTitle')}</span>
                        </div>
                        <svg
                          className={css.chartSvg}
                          viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                          role="img"
                          aria-label={t('homeModelChartTitle')}
                        >
                          {chartGeometry.bars.map(bar => (
                            <g key={bar.date}>
                              {bar.segments.map(seg => (
                                <rect
                                  key={`${bar.date}-${seg.modelId}`}
                                  x={bar.x}
                                  y={seg.y}
                                  width={bar.barW}
                                  height={seg.h}
                                  rx={1.5}
                                  fill={seg.color}
                                />
                              ))}
                            </g>
                          ))}
                          {chartGeometry.bars.length > 1 && (
                            <polyline
                              fill="none"
                              stroke="var(--dsw-alias-label-primary, #F2F2F5)"
                              strokeWidth="1.5"
                              strokeOpacity="0.65"
                              points={chartGeometry.linePoints}
                            />
                          )}
                        </svg>
                      </div>
                    )}

                    <div className={css.modelTable}>
                      <div className={css.modelRowHeader}>
                        <span>{t('homeModelColName')}</span>
                        <span className={css.numCell}>{t('homeModelColInput')}</span>
                        <span className={css.numCell}>{t('homeModelColCache')}</span>
                        <span className={css.numCell}>{t('homeModelColOutput')}</span>
                        <span className={css.numCell}>{t('homeModelColTotal')}</span>
                      </div>
                      {aggregated.models.slice(0, HOME_MODEL_ROWS).map((row) => {
                        /* v8 ignore next -- modelPalette keys match aggregated models */
                        const cIdx = modelPalette[row.id] ?? 0
                        return (
                          <div key={row.id} className={css.modelRow}>
                            <span className={css.modelNameCell}>
                              <span
                                className={css.modelSwatch}
                                style={{ background: seriesColorAt(cIdx) }}
                              />
                              <span className={css.modelNameText}>{row.id}</span>
                            </span>
                            <span className={css.numCell}>{formatCompactTokens(row.input)}</span>
                            <span className={css.numCell}>{formatCompactTokens(row.cacheRead)}</span>
                            <span className={css.numCell}>{formatCompactTokens(row.output)}</span>
                            <span className={css.numCell}>{formatCompactTokens(row.tokens)}</span>
                          </div>
                        )
                      })}
                    </div>
                  </>
                )
              )}

              {!showSkeleton && tab === 'quotas' && <HomeStudioQuotas snapshot={snapshot} refreshQuotas={refreshQuotas} localeCode={localeCode} />}
            </>
          )}
        </div>
      ))}
      {expanded && tab === 'overview' && <div role="region" className={clsx(css.expandedSide, 'ag-cs-hs-side')} data-prism-home-quota-side="" aria-label={t('homeTabQuotas')}>
        <div className={css.heatHeader}><strong>{t('homeTabQuotas')}</strong></div>
        <HomeStudioQuotas snapshot={snapshot} refreshQuotas={refreshQuotas} localeCode={localeCode} />
        <button type="button" className={css.refreshBtn} data-ag-hs-inspect="" onClick={() => {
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
