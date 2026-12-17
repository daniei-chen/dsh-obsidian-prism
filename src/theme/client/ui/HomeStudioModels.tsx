import { useId, useLayoutEffect, useRef, useState } from 'react'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import { formatCacheHitRate } from '../runtime/cache-rate-format.ts'
import {
  HOME_MODEL_ROWS, axisMax, formatCompactTokens, formatHomeCount, homeChartTicks,
  type AggregatedModelRow, type DailyModelPoint,
} from '../runtime/usage-core.ts'
import css from './HomeStudio.module.css'

interface ModelsProps {
  models: readonly AggregatedModelRow[]
  days: readonly DailyModelPoint[]
  palette: Record<string, number>
  localeCode: PrismLocaleCode
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
}

const HEIGHT = 120
const GUTTER = 46
const colour = (palette: ModelsProps['palette'], id: string) => `var(--_d${palette[id] ?? 0})`

/** Keep the trend inside each pair of adjacent daily totals, including peaks and valleys. */
function trendPath(points: { x: number; y: number }[], width: number) {
  if (points.length === 1) return `M0 ${points[0].y} H${width}`
  let path = `M${points[0].x} ${points[0].y}`
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1], end = points[i]
    const prev = points[i - 2] ?? start, next = points[i + 1] ?? end
    const bound = (y: number) => Math.max(Math.min(start.y, end.y), Math.min(Math.max(start.y, end.y), y))
    path += ` C${start.x + (end.x - prev.x) / 6} ${bound(start.y + (end.y - prev.y) / 6)}`
    path += ` ${end.x - (next.x - start.x) / 6} ${bound(end.y - (next.y - start.y) / 6)} ${end.x} ${end.y}`
  }
  return path
}

function ModelChart({ days, palette, localeCode }: Omit<ModelsProps, 'models'>) {
  const gradientId = useId()
  const svg = useRef<SVGSVGElement>(null)
  const [width, setWidth] = useState(420)
  useLayoutEffect(() => {
    const node = svg.current
    const win = node?.ownerDocument.defaultView
    if (!node || !win) return
    const measure = () => {
      const available = node.clientWidth - GUTTER
      if (available > 0) setWidth(available)
    }
    measure()
    const observer = win.ResizeObserver && new win.ResizeObserver(measure)
    observer?.observe(node)
    win.addEventListener('resize', measure)
    return () => { observer?.disconnect(); win.removeEventListener('resize', measure) }
  }, [])

  const title = translatePrism(localeCode, 'homeModelChartTitle')
  const formatter = new Intl.DateTimeFormat(localeCode, { month: 'numeric', day: 'numeric' })
  const labels = days.map(({ date }) => formatter.format(new Date(`${date}T12:00:00`)))
  const widths = labels.map(label => Math.max(32, label.length * 6.5))
  const ticks = homeChartTicks(widths, width, 8, 0)
  const peak = Math.max(...days.map(day => day.total))
  const ceiling = axisMax(peak)
  const scale = ceiling > 0 ? HEIGHT / ceiling : 0
  const column = width / days.length
  const barWidth = Math.min(44, column * .8)
  const points = days.map(({ total }, i) => ({ x: (i + .5) * column, y: HEIGHT - total * scale }))
  const line = trendPath(points, width)
  const peakPoint = points[days.findIndex(day => day.total === peak)]

  return <div className={css.chartCard}>
    <div className={css.heatHeader}>{title}</div>
    <svg ref={svg} className={css.chartSvg} viewBox={`${-GUTTER} -8 ${width + GUTTER} ${HEIGHT + 32}`}
      preserveAspectRatio="none" role="img" aria-label={title}>
      <title>{title}</title>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".22" />
          <stop offset="62%" stopColor="currentColor" stopOpacity=".05" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[1, .75, .5, .25, 0].map(fraction => {
        const y = HEIGHT * (1 - fraction)
        return <g key={fraction}>
          <line x1="0" x2={width} y1={y} y2={y} stroke="currentColor" strokeOpacity=".12" />
          <text x={-6} y={y + 4} textAnchor="end">{ceiling > 0 ? formatCompactTokens(fraction * ceiling) : ''}</text>
        </g>
      })}
      {days.map((day, i) => {
        let y = HEIGHT
        const entries = Object.entries(day.models).sort(([a, x], [b, z]) => z - x || a.localeCompare(b))
        return <g key={day.date} data-date={day.date}>
          <title>{`${day.date} · ${formatHomeCount(day.total)}`}</title>
          {entries.map(([id, tokens]) => {
            const height = tokens * scale
            y -= height
            return <rect key={id} data-model-id={id} x={points[i].x - barWidth / 2} y={y} width={barWidth}
              height={height} rx={1} fill={colour(palette, id)} />
          })}
        </g>
      })}
      {peak > 0 && <g pointerEvents="none">
        <path d={`${line} L${days.length === 1 ? width : points.at(-1)!.x} ${HEIGHT} L${days.length === 1 ? 0 : points[0].x} ${HEIGHT} Z`}
          fill={`url(#${gradientId})`} />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        <circle cx={peakPoint.x} cy={peakPoint.y} r="3" fill="currentColor" />
      </g>}
      {ticks.map(({ index, left }) => <text key={days[index].date} data-date={days[index].date}
        x={left + widths[index] / 2} y={HEIGHT + 18} textAnchor="middle">{labels[index]}</text>)}
    </svg>
  </div>
}

/** Chart and table share model IDs and colours even when the list is collapsed. */
export function HomeStudioModels({ models, days, palette, localeCode, expanded: controlledExpanded, onExpandedChange }: ModelsProps) {
  const [localExpanded, setLocalExpanded] = useState(false)
  const tableId = useId()
  const t = (key: PrismI18nKey) => translatePrism(localeCode, key)
  const total = models.reduce((sum, row) => sum + row.tokens, 0)
  const expanded = controlledExpanded ?? localExpanded
  const visible = expanded ? models : models.slice(0, HOME_MODEL_ROWS)
  const toggleExpanded = () => {
    const next = !expanded
    if (controlledExpanded === undefined) setLocalExpanded(next)
    onExpandedChange?.(next)
  }
  return <>
    {days.length > 0 && <ModelChart days={days} palette={palette} localeCode={localeCode} />}
    <div className={css.modelTable} id={tableId} role="table" aria-label={t('homeTabModels')}
      aria-colcount={5} aria-rowcount={models.length + 1}>
      <div role="rowgroup" className={css.modelRowGroup}>
        <div className={css.modelRowHeader} role="row" aria-rowindex={1}>
          <span role="columnheader">{t('homeModelColName')}</span>
          <span role="columnheader" className={css.numCell}>{t('homeModelColInput')}</span>
          <span role="columnheader" className={css.numCell}>{t('homeModelColCache')}</span>
          <span role="columnheader" className={css.numCell}>{t('homeModelColOutput')}</span>
          <span role="columnheader" className={css.numCell}>{t('homeModelColTotal')}</span>
        </div>
      </div>
      <div role="rowgroup" className={css.modelRowGroup}>
      {visible.map((row, index) => {
        const input = row.input + row.cacheRead + row.cacheWrite
        const share = total > 0 ? `${(100 * row.tokens / total).toFixed(1)}%` : '—'
        const details = `${row.id} · ${t('homeKpiSessions')}: ${formatHomeCount(row.sessions)} · ${t('homeKpiCacheRate')}: ${formatCacheHitRate(row.cacheHitRate, '—')}`
        return <div role="row" key={row.id} data-model-id={row.id} className={css.modelRow} title={details} aria-rowindex={index + 2}>
          <span role="rowheader" className={css.modelNameCell} aria-label={details}>
            <span className={css.modelSwatch} aria-hidden="true" style={{ background: colour(palette, row.id) }} />
            <span className={css.modelNameText}>{row.id}</span>
          </span>
          <span role="cell" className={css.numCell} title={formatHomeCount(input)}>{formatCompactTokens(input)}</span>
          <span role="cell" className={css.numCell} title={formatHomeCount(row.cacheRead)}>{formatCompactTokens(row.cacheRead)}</span>
          <span role="cell" className={css.numCell} title={formatHomeCount(row.output)}>{formatCompactTokens(row.output)}</span>
          <span role="cell" className={css.numCell} title={formatHomeCount(row.tokens)}>
            {formatCompactTokens(row.tokens)} <small className={css.modelShare}>{share}</small>
          </span>
        </div>
      })}
      </div>
    </div>
    {models.length > HOME_MODEL_ROWS && <button type="button" className={css.refreshBtn} aria-expanded={expanded}
      aria-controls={tableId} onClick={toggleExpanded}>
      {expanded ? t('organizationShowLess') : `${t('organizationShowMore')} (${models.length - HOME_MODEL_ROWS})`}
    </button>}
  </>
}
