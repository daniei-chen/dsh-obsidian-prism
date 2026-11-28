/**
 * Home Studio Dashboard Panel (`<= 520px`, `Overview` / `Models` / `Quotas`
 * tabs, `All` / `Current` workspace scope toggle, 7x26 contribution heatmap
 * with anchor tooltip, stacked bar + trend line SVG chart using `--_d0..--_d9`,
 * 5h/weekly quota cards, skeleton shimmer, and honest empty states).
 */

import { useMemo, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismMotionLevel } from '../../shared/schema.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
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
  quotaWindows,
  type HeatmapCell,
  type HomeRangeId,
} from '../runtime/usage-core.ts'
import type { UsageCollector, UsageCollectorSnapshot } from '../runtime/usage-collector.ts'
import css from './HomeStudio.module.css'

/** Props for {@link HomeStudioPanel}. */
export interface HomeStudioPanelProps {
  collector: UsageCollector
  localeCode: PrismLocaleCode
  motionLevel?: PrismMotionLevel | undefined
}

type StudioTab = 'overview' | 'models' | 'quotas'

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
 * @param props - Live usage collector & active Prism locale.
 * @returns Home Studio panel tree.
 */
export function HomeStudioPanel({ collector, localeCode, motionLevel = 'ultra' }: HomeStudioPanelProps) {
  const snapshot: UsageCollectorSnapshot = useSyncExternalStore(
    cb => collector.subscribe(cb),
    () => collector.getSnapshot(),
    /* v8 ignore next -- SSR server snapshot fallback */
    () => collector.getSnapshot(),
  )

  const [tab, setTab] = useState<StudioTab>('overview')
  const [scope, setScope] = useState<'all' | 'current'>('all')
  const [overviewRange, setOverviewRange] = useState<HomeRangeId>('all')
  const [modelsRange, setModelsRange] = useState<HomeRangeId>('30d')
  const [hoveredHeat, setHoveredHeat] = useState<HoveredHeat | null>(null)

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
      className={clsx(css.panel, 'ag-cs-home-panel')}
      data-ag-cs-home-panel=""
      aria-label="Home Studio Dashboard"
    >
      <div className={css.head}>
        <div className={css.tabs} role="tablist">
          {([
            ['overview', 'homeTabOverview', 'clock-history'],
            ['models', 'homeTabModels', 'layers-stack'],
            ['quotas', 'homeTabQuotas', 'radar-pulse'],
          ] as const).map(([id, labelKey, iconName]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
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
          <div className={css.pillGroup} role="group" aria-label="Workspace scope">
            <button
              type="button"
              className={clsx(css.pillBtn, scope === 'all' && css.pillBtnActive)}
              data-prism-home-scope="all"
              onClick={() => { setScope('all') }}
            >
              {t('homeScopeAll')}
            </button>
            <button
              type="button"
              className={clsx(css.pillBtn, scope === 'current' && css.pillBtnActive)}
              data-prism-home-scope="current"
              disabled={!hasActiveCwd}
              onClick={() => { setScope('current') }}
            >
              {t('homeScopeCurrent')}
            </button>
          </div>

          {tab !== 'quotas' && (
            <div className={css.pillGroup} role="group" aria-label="Date range">
              {(tab === 'models' ? HOME_MODEL_RANGES : HOME_OVERVIEW_RANGES).map(rId => (
                <button
                  key={rId}
                  type="button"
                  className={clsx(css.pillBtn, activeRange === rId && css.pillBtnActive)}
                  data-prism-home-range={rId}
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
        </div>
      </div>

      {showSkeleton && (
        <div className={css.skeletonBox} data-prism-home-skeleton="" aria-label={t('homeLoading')} />
      )}

      {!showSkeleton && tab === 'overview' && (
        aggregated.isEmpty ? (
          <div className={css.emptyState} data-prism-home-empty="overview">
            <span>{t('homeEmptyUsage')}</span>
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
                  {aggregated.cacheHitRate !== null ? `${Math.round(aggregated.cacheHitRate * 100)}%` : '--'}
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

              <div className={clsx(css.heatGrid, 'ag-cs-home-heat')} data-ag-cs-home-heat="">
                {aggregated.grid.cells.map(cell => (
                  <button
                    key={cell.date}
                    type="button"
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
                      const rect = e.currentTarget.getBoundingClientRect()
                      setHoveredHeat({
                        cell,
                        left: rect.left + rect.width / 2,
                        top: rect.top - 6,
                      })
                    }}
                    onMouseLeave={() => { setHoveredHeat(null) }}
                    onBlur={() => { setHoveredHeat(null) }}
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
            <span>{t('homeEmptyUsage')}</span>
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

      {!showSkeleton && tab === 'quotas' && (
        snapshot.quotaSnapshot === null || snapshot.quotaSnapshot.groups.length === 0 ? (
          <div className={css.emptyState} data-prism-home-empty="quotas">
            <span>{t('homeEmptyQuotas')}</span>
            <span className={css.emptySub}>{t('homeQuotaHint')}</span>
            <button
              type="button"
              className={css.refreshBtn}
              onClick={() => { void collector.refreshQuotas() }}
            >
              {t('homeQuotaRefresh')}
            </button>
          </div>
        ) : (
          <div className={css.quotaGrid}>
            {snapshot.quotaSnapshot.groups.map((group) => {
              const pace = groupQuotaPace(group)
              const wins = quotaWindows(group)
              return (
                <div key={group.id} className={css.quotaCard} data-prism-quota-card={group.id}>
                  <div className={css.quotaCardHead}>
                    <span className={css.quotaName}>{group.name}</span>
                    <span className={css.quotaPace} data-pace={pace.status}>{pace.status}</span>
                  </div>
                  {wins.map(([wk, bucket]) => {
                    /* v8 ignore next -- quotaWindows pre-filters non-null remaining */
                    const rem = quotaRemaining(bucket) ?? 0
                    const pct = Math.round(rem * 100)
                    return (
                      <div key={wk}>
                        <div className={css.quotaWinRow}>
                          <span>{wk === '5h' ? t('homeQuota5h') : t('homeQuotaWeekly')}</span>
                          <span>{`${t('homeQuotaRemaining')} ${pct}%`}</span>
                        </div>
                        <div className={css.quotaTrack}>
                          <div className={css.quotaFill} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )
      )}
    </section>
  )
}
