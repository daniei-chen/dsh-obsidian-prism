// SPDX-License-Identifier: GPL-3.0-only
/** Native Harness projections. Speed rows and quota chips adapted from
 * RMvdesi/obsidian-prism beta.10 telemetry-speed-card.js and capsule-skin.js. */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import type { HostObservable, InjectFace, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { translatePrism, type PrismI18nKey } from '../../shared/i18n.ts'
import { resolveTelemetryBlockOrder, resolveTelemetryMetrics, sanitizeTelemetryBlockOrder, type TelemetryBlockId } from '../../shared/telemetry-presentation.ts'
import { bindTelemetryCardDrag } from '../runtime/telemetry-card-drag.ts'
import { TelemetrySettings, type SaveTelemetryField, type TelemetryField } from './TelemetrySettings.tsx'
import type { PrismSettings } from '../../shared/schema.ts'
import { DEEPY_WHALE_ART_URL } from '../assets/deepy-whale.ts'
import { formatCacheHitRate } from '../runtime/cache-rate-format.ts'
import type { createPrismStore } from '../store.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import {
  deriveSessionTelemetry,
  formatContextPercent,
  formatResetEta,
  formatTelemetryTokens,
  formatTpsRate,
  formatTtftSeconds,
  type TelemetryContextBreakdown,
  type TelemetryContextPressure,
  type TelemetryModelSelection,
  type TelemetrySessionStats,
  type TelemetryTokenUsage,
} from '../runtime/telemetry-core.ts'
import { groupQuotaPace } from '../runtime/usage-core.ts'
import { deriveTelemetrySpeedDetails, TELEMETRY_SPEED_LABELS } from '../runtime/telemetry-speed.ts'
import type { UsageCollectorSnapshot } from '../runtime/usage-collector.ts'
import { deriveUsageSubagentSplit } from '../runtime/native-task-usage.ts'
import { publishNativePeriodicTelemetry } from '../runtime/periodic-telemetry.ts'
import { useTelemetryPopoverPosition } from './useTelemetryPopoverPosition.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { ContextBottle } from './ContextBottle.tsx'
import css from './PrismTelemetryBar.module.css'

/** `localStorage` key persisting `'ocean' | 'bar'` popover mode. */
export const CONTEXT_VIEW_STORAGE_KEY = 'agCs.pulseVialMode.v1'

/** Injected props for {@link PrismTelemetryBar}. */
export interface PrismTelemetryInjected {
  hooks: {
    /** Published usage and quota data bound by the slot renderer as useUsage. */
    usage: HostObservable<UsageCollectorSnapshot>
  }
}

/** Full props for {@link PrismTelemetryBar}. */
export type PrismTelemetryBarProps =
  PropsRuntime<'conversation.input.context'>
  & PropsStore<ReturnType<typeof createPrismStore>>
  & InjectFace<PrismTelemetryInjected>

type ContextView = 'ocean' | 'bar'
type OpenCardKind = 'none' | 'speed' | 'context' | 'cache'

function TelemetrySections({ order, ctx, perf, quota, children, animate, reorder }: Record<TelemetryBlockId, ReactNode> & {
  order: TelemetryBlockId[]; children: ReactNode; animate: boolean; reorder?: (next: TelemetryBlockId[]) => void
}) {
  const deck = useRef<HTMLDivElement>(null)
  const save = useRef(reorder)
  useLayoutEffect(() => { save.current = reorder })
  const enabled = !!reorder, hasQuota = !!quota, hasPerf = !!perf
  useLayoutEffect(() => {
    if (enabled && deck.current) return bindTelemetryCardDrag(deck.current, order, animate, next => save.current?.(next))
  }, [enabled, order, animate, hasQuota, hasPerf])
  const blocks = { ctx, perf, quota }
  return <div ref={deck} className={css.sectionDeck} data-prism-reorderable={enabled || undefined}>{children}{order.map(id => blocks[id] && <section key={id} data-prism-telemetry-block={id}>{blocks[id]}</section>)}</div>
}

const SLICE_PALETTES = {
  cobaltDark: ['#1b49b2', '#3186ff', '#5cc6fc'],
  cobaltLight: ['#1d4ed8', '#2563eb', '#0284c7'],
  irisDark: ['#5b21b6', '#8b5cf6', '#c084fc'],
  irisLight: ['#5b21b6', '#7c3aed', '#a855f7'],
  amberDark: ['#92400e', '#f59e0b', '#fcd34d'],
  amberLight: ['#92400e', '#d97706', '#ea580c'],
  monoDark: ['#475569', '#94a3b8', '#cbd5e1'],
  monoLight: ['#334155', '#475569', '#64748b'],
  critDark: ['#c75714', '#f59e0b', '#ffdb47'],
  critLight: ['#7c3aed', '#ea580c', '#f59e0b'],
} as const

function readStoredContextView(): ContextView {
  try {
    /* v8 ignore next -- SSR localStorage guard */
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(CONTEXT_VIEW_STORAGE_KEY)
    return raw === 'bar' ? 'bar' : 'ocean'
  } catch {
    return 'ocean'
  }
}

function writeStoredContextView(mode: ContextView): void {
  try {
    /* v8 ignore next -- SSR localStorage guard */
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, mode)
    }
  } catch {
    /* v8 ignore next -- storage quota fallback */
  }
}

function quotaWarning(remaining: number) {
  return remaining <= 0.15 ? 2 : remaining <= 0.35 ? 1 : 0
}

/**
 * Render a native-sized context trigger and a whale context view using the actual model capacity.
 * @param props - Session slot props, Prism store hooks, and renderer-bound usage hook.
 * @returns Telemetry trigger or `null` when disabled or context is unavailable.
 */
export function PrismTelemetryBar(props: PrismTelemetryBarProps) {
  const nodes = props.useSession(s => s.chat.legacy.nodes)
  const running = props.useSession(s => s.running)
  const composerPhase = props.useSession(s => s.composerPhase)
  const emptyComposer = props.useInput(input => input.phase === 'plain' && input.draft === '' && input.imageIds.length === 0)
  return <PrismTelemetryView {...props} nodes={nodes} running={running} composerPhase={composerPhase} emptyComposer={emptyComposer} />
}

/** Render sampled projections with lifecycle and editor facts supplied by the owning Harness adapter. */
export function PrismTelemetryView({
  sessionId,
  useProjection,
  inputActions,
  useStore,
  useUsage,
  nodes,
  running,
  composerPhase,
  emptyComposer,
  saveTelemetryField,
  illustratedContext = true,
}: Pick<PrismTelemetryBarProps, 'sessionId' | 'useProjection' | 'inputActions' | 'useStore' | 'useUsage'> & {
  nodes: Parameters<typeof deriveSessionTelemetry>[0]['nodes']
  running: boolean
  composerPhase: string
  emptyComposer: boolean
  saveTelemetryField?: SaveTelemetryField
  /** Older embedded hosts retain the wide ocean; native cards use a compact bottle. */
  illustratedContext?: boolean
}) {
  const settings = useStore(s => s.settings)
  const locale = useStore(s => s.localeCode)
  const colorScheme = useStore(s => s.colorScheme)
  const osReducedMotion = useStore(s => s.osReducedMotion)
  const batterySaving = useStore(s => s.batterySaving)

  const canInsertCompact = emptyComposer && !running

  const readProjection = useProjection as (key: never) => unknown
  const contextPressure = readProjection('contextPressure' as never) as TelemetryContextPressure | undefined
  const modelSelection = readProjection('modelSelection' as never) as TelemetryModelSelection | undefined
  const contextBreakdown = readProjection('contextBreakdown' as never) as TelemetryContextBreakdown | undefined
  const tokenUsage = readProjection('tokenUsage' as never) as TelemetryTokenUsage | undefined
  const sessionStats = readProjection('sessionStats' as never) as TelemetrySessionStats | undefined

  const usage = useUsage(snapshot => snapshot)

  const [storedContextView, setContextView] = useState<ContextView>(() => readStoredContextView())
  const contextView = illustratedContext ? storedContextView : 'bar'
  const [openCard, setOpenCard] = useState<OpenCardKind>('none')
  const [anchorChip, setAnchorChip] = useState('')
  const [hoveredSlice, setHoveredSlice] = useState<number>(-1)
  const [selectedQuotaGroupId, setSelectedQuotaGroupId] = useState<string>('')

  const hostRef = useRef<HTMLDivElement | null>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const prevWarnRef = useRef({ sessionId, warning: false })

  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion, batterySaving)
  const metrics = resolveTelemetryMetrics(settings.telemetryMetrics, settings.telemetryQuotaMode)
  const blockOrder = useMemo(() => resolveTelemetryBlockOrder(settings.telemetryCardOrder), [settings.telemetryCardOrder])
  const [customize, setCustomize] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'ready' | 'saving' | 'failed'>('ready')
  const gear = useRef<HTMLButtonElement>(null)
  const saving = useRef(false)
  const changeTelemetry = <K extends TelemetryField>(key: K, value: PrismSettings[K]) => {
    if (!saveTelemetryField || saving.current || value === settings[key]) return
    saving.current = true
    setSaveStatus('saving')
    void saveTelemetryField(key, value, settings[key]).then(() => setSaveStatus('ready'), () => setSaveStatus('failed'))
      .finally(() => { saving.current = false })
  }
  useEffect(() => { if (openCard !== 'context') setCustomize(false) }, [openCard])
  const performanceTarget = settings.telemetrySpeedCard ? 'speed' : 'context'
  const subagentSplit = useMemo(
    () => deriveUsageSubagentSplit(usage.records, sessionId, usage.loading),
    [usage.records, usage.loading, sessionId],
  )
  const telemetry = useMemo(() => {
    const next = deriveSessionTelemetry({
      nodes, running, contextPressure, modelSelection, contextBreakdown,
      tokenUsage, sessionStats, subagentSplit, previousWarning: prevWarnRef.current.sessionId === sessionId && prevWarnRef.current.warning,
    })
    prevWarnRef.current = { sessionId, warning: next.usedTokens !== null && next.maxTokens !== null && next.warning }
    return next
  }, [sessionId, nodes, running, contextPressure, modelSelection, contextBreakdown, tokenUsage, sessionStats, subagentSplit])
  const speedDetails = useMemo(() => openCard === 'speed'
    ? deriveTelemetrySpeedDetails({ nodes, sessionStats, modelSelection }) : null,
  [openCard, nodes, sessionStats, modelSelection])
  useEffect(() => {
    if (!settings.enabled || settings.telemetryModule === 'off' || typeof window === 'undefined') return
    return publishNativePeriodicTelemetry(window, sessionId, {
      usedTokens: telemetry.usedTokens, maxTokens: telemetry.maxTokens,
      cacheHitRate: telemetry.cacheHitRate, tps: telemetry.tps,
    })
  }, [sessionId, settings.enabled, settings.telemetryModule, telemetry.usedTokens, telemetry.maxTokens, telemetry.cacheHitRate, telemetry.tps])
  const capacity = telemetry.maxTokens
  const reportedTokens = telemetry.usedTokens
  const hasUse = reportedTokens !== null
  const hasCapacity = capacity !== null
  const hasOccupancy = hasUse && hasCapacity
  const now = Date.now()
  const quotaGroups = (usage.quotaSnapshot?.groups ?? []).map(group => ({
    ...group, windows: groupQuotaPace(group, now).forecasts,
  })).filter(group => group.windows.length > 0)
  const quotaFreshness = usage.quotaFreshness
    ?? (usage.quotaError ? (usage.quotaSnapshot !== null ? 'stale' : 'offline') : usage.quotaSnapshot !== null ? 'live' : 'initial')
  const quotaStale = quotaGroups.length > 0 && (quotaFreshness === 'stale' || quotaFreshness === 'offline')
  const activeQuotaGroup = quotaGroups.find(group => group.id === selectedQuotaGroupId) ?? quotaGroups[0] ?? null
  const windows = activeQuotaGroup?.windows ?? []
  const tightest = windows.length ? windows.reduce((lowest, row) => row.remaining < lowest.remaining ? row : lowest) : null
  const autoQuota = metrics.has('auto') && !(metrics.has('five') && metrics.has('week'))
  const inlineWindows = windows.filter(row => autoQuota ? row === tightest : metrics.has(row.window === '5h' ? 'five' : 'week'))
  const activeWindows = settings.telemetryQuotaMode === 'both' || !tightest ? windows
    : inlineWindows.length ? inlineWindows : [tightest]
  const quotaKey = inlineWindows.map(row => row.window).join(',')
  const keepChip = (['context', 'speed', 'ttft', 'tokens', 'cache'] as const).find(key => metrics.has(key)) ?? inlineWindows[0]?.window
  const hiddenByState =
    !settings.enabled
    || settings.telemetryModule === 'off'
    || composerPhase === 'blank'
    || !keepChip
    || (!hasUse && !hasCapacity && !inlineWindows.length && !telemetry.rateSampleCount
      && telemetry.tps === null && telemetry.ttftSeconds === null && telemetry.totalTokens === null)

  useLayoutEffect(() => {
    setOpenCard('none')
    setSelectedQuotaGroupId('')
    setHoveredSlice(-1)
  }, [sessionId])

  useLayoutEffect(() => {
    if (openCard === 'none' || hiddenByState) return
    const reanchor = () => {
      const visible = (button: HTMLButtonElement) => button.isConnected && getComputedStyle(button).display !== 'none'
      if (openerRef.current && visible(openerRef.current)) return
      const buttons = Array.from(hostRef.current?.querySelectorAll<HTMLButtonElement>('[data-prism-metric-chip]') ?? [])
      const next = buttons.find(button => button.dataset.prismMetricChip === 'context' && visible(button)) ?? buttons.find(visible)
      openerRef.current = next ?? null
      setAnchorChip(next?.dataset.prismMetricChip ?? '')
      if (!next) setOpenCard('none')
    }
    reanchor()
    // A container query can hide the current trigger without unmounting it.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reanchor)
    if (openerRef.current) observer?.observe(openerRef.current)
    return () => observer?.disconnect()
  }, [openCard, anchorChip, settings.telemetryMetrics, hiddenByState, quotaKey])
  const panelPosition = useTelemetryPopoverPosition({
    open: !hiddenByState && openCard !== 'none',
    anchorRef: openerRef,
    panelRef,
    layoutKey: `${openCard}:${anchorChip}:${customize}:${contextView}:${hasOccupancy}:${settings.telemetryCardOrder}:${settings.telemetryMetrics}:${settings.telemetrySpeedCard}:${quotaKey}`,
    avoidComposer: !illustratedContext,
  })
  const isPanelPositioned = panelPosition !== null

  useEffect(() => {
    if (hiddenByState) setOpenCard('none')
  }, [hiddenByState])

  useEffect(() => {
    if (!settings.telemetrySpeedCard) setOpenCard(previous => previous === 'speed' ? 'context' : previous)
  }, [settings.telemetrySpeedCard])

  useLayoutEffect(() => {
    if (openCard !== 'none' && isPanelPositioned) panelRef.current?.focus({ preventScroll: true })
  }, [openCard, anchorChip, isPanelPositioned])

  useEffect(() => {
    /* v8 ignore next -- SSR document guard */
    if (hiddenByState || openCard === 'none' || typeof document === 'undefined') return
    const onPointerDown = (e: PointerEvent): void => {
      if (e.target instanceof Node && (hostRef.current?.contains(e.target) === true
        || panelRef.current?.contains(e.target) === true)) return
      setOpenCard('none')
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [openCard, hiddenByState])

  if (hiddenByState) return null

  const t = (key: PrismI18nKey): string => translatePrism(locale, key)
  const usedPercent = formatContextPercent(telemetry.usedFraction)
  const freePercent = formatContextPercent(telemetry.usedFraction, true)
  const usedAngle = `${(telemetry.usedFraction * 360).toFixed(1)}deg`
  const missingContext = t(hasUse ? 'contextCapacityUnavailable' : 'contextUsageUnavailable')
  const contextLabel = `${t('vialCardContextWindow')} ${hasOccupancy ? usedPercent : missingContext}`
  const isDark = colorScheme === 'dark'

  const sliceKey = telemetry.critical
    ? (isDark ? 'critDark' : 'critLight')
    : settings.accentTone === 'mono'
      ? (isDark ? 'monoDark' : 'monoLight')
      : settings.accentTone === 'iris'
        ? (isDark ? 'irisDark' : 'irisLight')
        : settings.accentTone === 'amber' || (settings.palette === 'warm' && settings.accentTone === 'follow')
          ? (isDark ? 'amberDark' : 'amberLight')
          : (isDark ? 'cobaltDark' : 'cobaltLight')
  const sliceColors = SLICE_PALETTES[sliceKey]

  const chipProps = (chip: string, kind: Exclude<OpenCardKind, 'none'>) => {
    const expanded = openCard !== 'none' && anchorChip === chip
    return {
      'data-prism-metric-chip': chip,
      'data-prism-keep': keepChip === chip ? '' : undefined,
      'aria-haspopup': 'dialog' as const,
      'aria-expanded': expanded,
      'aria-controls': expanded ? `${openCard}-card` : undefined,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        openerRef.current = event.currentTarget
        setAnchorChip(chip)
        setOpenCard(expanded && openCard === kind ? 'none' : kind)
      },
    }
  }
  const closeCard = (): void => {
    setOpenCard('none')
    openerRef.current?.focus({ preventScroll: true })
  }

  const toggleContextView = (): void => {
    const next: ContextView = contextView === 'ocean' ? 'bar' : 'ocean'
    setContextView(next)
    writeStoredContextView(next)
  }

  const handleInsertCompact = (): void => {
    if (!canInsertCompact) return
    const card = hostRef.current?.closest('[data-composer-card], [data-composer-root]')
    const editor = card?.querySelector<HTMLElement>('[data-composer-input][contenteditable="true"], textarea')
    if (!editor || editor.hasAttribute('disabled') || editor.hasAttribute('readonly') || editor.getAttribute('aria-disabled') === 'true') return
    if (editor instanceof HTMLTextAreaElement ? editor.value !== '' : (editor.textContent ?? '').trim() !== '') return
    inputActions.setDraft('/compact')
    setOpenCard('none')
    editor.focus()
  }

  const sliceNames = [
    t('vialLayerSystem'),
    t('vialLayerMessages'),
    t('vialLayerTool'),
  ] as const

  const composition = telemetry.composition
  const hoveredTokens = composition?.tokens[hoveredSlice]
  const leftReadout = hoveredTokens === undefined
    ? `TTFT ${formatTtftSeconds(telemetry.ttftSeconds)} · TPS ${formatTpsRate(telemetry.latestTpsUnreliable ? null : telemetry.latestTps ?? telemetry.tps)}`
    : `${sliceNames[hoveredSlice]} · ~${formatTelemetryTokens(hoveredTokens)} tok`
  const rightReadout = `${telemetry.usedTokens !== null ? formatTelemetryTokens(telemetry.usedTokens) : usedPercent} / ${formatTelemetryTokens(telemetry.maxTokens)}`

  const minRemaining = tightest?.remaining ?? 2
  const paceKey: 'idle' | 'low' | 'tight' | 'ok' =
    minRemaining > 1 ? 'idle' : minRemaining <= 0.15 ? 'low' : minRemaining <= 0.35 ? 'tight' : 'ok'
  const paceLabel =
    paceKey === 'low'
      ? t('vialPaceLow')
      : paceKey === 'tight'
        ? t('vialPaceTight')
        : paceKey === 'ok'
          ? t('vialPaceOk')
          : t('vialPaceIdle')

  const showQuotaSection = quotaGroups.length > 0 || telemetry.subagents > 0
  const showRate = !settings.telemetryMetrics || metrics.has('speed')
  const showTtft = !settings.telemetryMetrics || metrics.has('ttft')
  const showCache = !settings.telemetryMetrics || metrics.has('cache') || metrics.has('tokens')
  const cachePctText = formatCacheHitRate(telemetry.cacheHitRate)
  const speedLabels = TELEMETRY_SPEED_LABELS[locale]
  const subLabel = telemetry.subagents > 0 ? `${t('vialSubSwarm')} ${telemetry.subagents}` : ''
  const subBadge = subLabel && <span className={css.subBadge} data-prism-subagents="">{subLabel}</span>
  const combinedCache = illustratedContext && metrics.has('speed') && metrics.has('cache')
  const rate = formatTpsRate(telemetry.latestTpsUnreliable ? null : telemetry.latestTps ?? telemetry.tps)
  const inputTokens = tokenUsage === undefined ? null
    : tokenUsage.uncachedInputTokens + tokenUsage.cacheReadTokens + tokenUsage.cacheWriteTokens
  const metricClose = !illustratedContext && <button type="button" className={css.closeCard}
    aria-label={t('metricsClose')} onClick={closeCard}><AnimatedIcon name="x-close" size={12} motionLevel="off" /></button>

  return (
    <div
      ref={hostRef}
      id="ag-prism-pulse-bar"
      className={css.host}
      data-ag-prism-pulse-bar="true"
      data-ag-prism-fallback="1"
      data-ag-prism-owned="1"
      data-prism-context-view={contextView}
      data-prism-metrics-only={illustratedContext ? undefined : ''}
      data-prism-explicit-speed={settings.telemetryMetrics && metrics.has('speed') ? '1' : undefined}
      data-motion={effectiveMotion}
      data-pv-warn={hasOccupancy && telemetry.warning ? '1' : undefined}
      data-pv-crit={hasOccupancy && telemetry.critical ? '1' : undefined}
      data-prism-rate-quality={telemetry.latestTpsUnreliable ? 'unreliable' : undefined}
      data-prism-rate-reasons={telemetry.latestTpsReasons.length ? telemetry.latestTpsReasons.join(' ') : undefined}
      data-prism-rate-outlier={telemetry.latestTpsOutlier ? '1' : undefined}
      data-prism-rate-samples={telemetry.rateSampleCount || undefined}
      data-prism-rate-source={telemetry.rateSampleCount > 0 ? 'assistant-nodes' : telemetry.tps !== null ? 'session-stats' : 'none'}
      data-prism-quota-freshness={quotaGroups.length > 0 ? quotaFreshness : undefined}
      data-prism-quota-stale={quotaStale ? '1' : undefined}
      onKeyDown={(event) => {
        if (openCard === 'none' || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
        event.stopPropagation()
        event.preventDefault()
        if (customize) { setCustomize(false); gear.current?.focus({ preventScroll: true }); return }
        closeCard()
      }}
    >
      {inlineWindows.map(row => {
        const label = t(row.window === '5h' ? 'homeQuota5h' : 'homeQuotaWeekly')
        const percent = `${Math.round(row.remaining * 100)}%`
        const eta = row.resetInMs > 0 ? formatResetEta(row.resetInMs, t('vialQuotaRefreshing')) : ''
        const description = [activeQuotaGroup?.name || activeQuotaGroup?.id, `${label} ${percent}`, eta].filter(Boolean).join(' · ')
        return <button key={row.window} type="button" className={css.inlineTelemetry} {...chipProps(row.window, 'context')}
          data-warn={quotaWarning(row.remaining) || undefined} aria-label={description} title={openCard === 'none' ? description : undefined}>
          <span>{label}</span><strong>{percent}</strong>
        </button>
      })}
      {metrics.has('speed') && <button
        type="button"
        className={css.inlineTelemetry}
        data-ag-prism-inline-telemetry=""
        {...chipProps('speed', performanceTarget)}
        aria-label={`${t('vialCardSpeedTitle')} ${rate}${combinedCache ? ` · ${t('vialChipCache')} ${cachePctText}` : ''}`}
      >
        <span className={css.inlineRate}>{illustratedContext ? rate : <><strong>{rate.replace(' tok/s', '')}</strong>{rate.includes('tok/s') && <small>tok/s</small>}</>}</span>
        {combinedCache && <><span className={css.inlineDivider} aria-hidden="true">·</span>
          <span className={css.inlineCache}>{t('vialChipCache')} <strong>{cachePctText}</strong></span></>}
      </button>}
      {metrics.has('ttft') && <button type="button" className={css.inlineTelemetry} {...chipProps('ttft', performanceTarget)}
        aria-label={`${t('vialCardTtft')} ${formatTtftSeconds(telemetry.ttftSeconds)}`}>
        TTFT <strong>{formatTtftSeconds(telemetry.ttftSeconds)}</strong>
      </button>}
      {metrics.has('tokens') && <button type="button" className={css.inlineTelemetry} {...chipProps('tokens', 'context')}
        aria-label={`${t('homeKpiTokens')} ${formatTelemetryTokens(telemetry.totalTokens)}${subLabel ? ` · ${subLabel}` : ''}`}>
        <strong>{formatTelemetryTokens(telemetry.totalTokens)}</strong> tok {subBadge}
      </button>}
      {metrics.has('cache') && !combinedCache && <button type="button" className={clsx(css.inlineTelemetry, css.cacheTrigger)} data-ag-prism-inline-telemetry=""
        {...chipProps('cache', 'cache')} aria-label={`${t('homeKpiCacheRate')} ${cachePctText}${!metrics.has('tokens') && subLabel ? ` · ${subLabel}` : ''}`}>
        {!metrics.has('tokens') && subBadge}<span>{t('vialChipCache')}</span><strong>{cachePctText}</strong>
      </button>}
      {metrics.has('context') && <button
        type="button"
        className={css.nativeTrigger}
        data-card="context"
        {...chipProps('context', 'context')}
        data-context-unavailable={hasOccupancy ? undefined : '1'}
        aria-label={contextLabel}
        title={openCard === 'none' ? contextLabel : undefined}
      >
        <span
          className={css.contextRing}
          style={hasOccupancy ? { ['--used-angle' as string]: usedAngle } : undefined}
          aria-hidden="true"
        />
        <span className={css.inlinePercent}>{hasOccupancy ? usedPercent : illustratedContext ? null : '—'}</span>
      </button>}

      {openCard === 'speed' && createPortal(
        <div ref={panelRef} tabIndex={-1} id="speed-card" data-prism-metrics-only={illustratedContext ? undefined : ''} data-prism-metric="speed" className={css.speedCard} style={panelPosition ?? { visibility: 'hidden' }} role="dialog" aria-label={t('vialCardSpeedTitle')}>
          <div className={css.heading}>
            <h2 className={css.headingTitle}>{!illustratedContext && <AnimatedIcon name="zap-bolt" size={12} motionLevel="off" />}{t('vialCardSpeedTitle')}</h2>
            {metricClose}
            {illustratedContext && <button type="button" className={css.pvBtn} onClick={() => setOpenCard('context')}>
              {t('vialCardContextWindow')}
            </button>}
          </div>
          {!illustratedContext && <div className={css.metricHero}><strong>{rate.replace(' tok/s', '')}</strong>{rate.includes('tok/s') && <span>tok/s</span>}</div>}
          <dl className={css.speedRows}>
            <dt>{t('vialCardTtft')}</dt><dd>{formatTtftSeconds(telemetry.ttftSeconds)}</dd>
            <dt>{t('vialCardLatestRate')}</dt><dd>{formatTpsRate(speedDetails?.latestTps)}</dd>
            <dt>{speedLabels.window}</dt><dd>{formatTpsRate(speedDetails?.windowTps)}</dd>
            <dt>{speedLabels.session}</dt><dd>{formatTpsRate(speedDetails?.sessionTps)}</dd>
            <dt>{t('homeKpiCacheRate')}</dt><dd>{cachePctText}</dd>
            <dt>{t('homeKpiTokens')}</dt><dd>{formatTelemetryTokens(telemetry.totalTokens)}</dd>
          </dl>
        </div>, document.body,
      )}

      {openCard === 'cache' && createPortal(
        <div ref={panelRef} tabIndex={-1} id="cache-card" data-prism-metrics-only="" data-prism-metric="cache" className={css.speedCard}
          style={panelPosition ?? { visibility: 'hidden' }} role="dialog" aria-label={t('homeKpiCacheRate')}>
          <div className={css.heading}>
            <h2 className={css.headingTitle}><AnimatedIcon name="layers-stack" size={12} motionLevel="off" />{t('homeKpiCacheRate')}</h2>
            {metricClose}
          </div>
          <div className={css.metricHero}><strong>{cachePctText}</strong></div>
          {telemetry.cacheHitRate !== null && <div className={css.cacheTrack} aria-hidden="true"><span style={{ width: `${telemetry.cacheHitRate * 100}%` }} /></div>}
          <div className={css.metaRow}><span>{t('homeModelColCache')}</span><span className={css.metaValue}>{formatTelemetryTokens(tokenUsage?.cacheReadTokens)} <small>tok</small></span></div>
          <div className={css.metaRow}><span>{t('homeModelColInput')}</span><span className={css.metaValue}>{formatTelemetryTokens(inputTokens)} <small>tok</small></span></div>
          <div className={css.metaRow}><span>{t('homeModelColOutput')}</span><span className={css.metaValue}>{formatTelemetryTokens(tokenUsage?.outputTokens)} <small>tok</small></span></div>
        </div>, document.body,
      )}

      {openCard === 'context' && createPortal(
        <div
          ref={panelRef}
          tabIndex={-1}
          id="context-card"
          className={css.popoverCard}
          style={panelPosition ?? { visibility: 'hidden' }}
          role="dialog"
          aria-label={t('vialCardContextWindow')}
          data-prism-context-view={contextView}
          data-prism-metrics-only={illustratedContext ? undefined : ''}
          data-prism-metric="context"
        >
          <div className={css.pvMain}>
            <div className={css.heading} data-prism-has-gear={saveTelemetryField ? '' : undefined}>
              <h2 className={css.headingTitle}>{!illustratedContext && <AnimatedIcon name="radar-pulse" size={12} motionLevel="off" />}{t('vialCardContextWindow')}</h2>
              <span className={css.pvActs}>
                {saveTelemetryField && <button type="button" ref={gear} className={css.closeCard} data-prism-telemetry-gear=""
                  aria-expanded={customize} aria-label={t('telemetrySettingsLabel')} title={t('telemetryLayoutHint')}
                  onClick={event => {
                    if (event.shiftKey) changeTelemetry('telemetryCardOrder', '')
                    else setCustomize(value => !value)
                  }}>
                  <AnimatedIcon name="settings-gear" size={14} motionLevel="off" />
                </button>}
                {hasOccupancy && <button
                  type="button"
                  className={css.pvCmp}
                  data-ag-pulse-compact="1"
                  hidden={telemetry.usedFraction < 0.8}
                  disabled={!canInsertCompact}
                  aria-disabled={!canInsertCompact}
                  aria-label={t(canInsertCompact ? 'vialCompactTooltip' : 'vialCompactUnavailable')}
                  title={t(canInsertCompact ? 'vialCompactTooltip' : 'vialCompactUnavailable')}
                  onClick={handleInsertCompact}
                >
                  /compact
                </button>}
                {illustratedContext && <button
                  type="button"
                  className={css.pvBtn}
                  data-mode={contextView}
                  aria-pressed={contextView === 'ocean'}
                  onClick={toggleContextView}
                >
                  {t('contextOceanView')}
                </button>}
                {metricClose}
              </span>
            </div>

            {customize && <div className={css.quickSettings} data-prism-telemetry-settings="">
              <TelemetrySettings settings={settings} locale={locale} nativeHost setField={changeTelemetry} saving={saveStatus === 'saving'} />
              <small>{t('telemetryLayoutHint')}</small>
            </div>}
            {saveStatus === 'failed' && <div role="alert">{t('operationError')}</div>}
            <TelemetrySections order={blockOrder} animate={effectiveMotion === 'standard' || effectiveMotion === 'ultra'}
              reorder={saveTelemetryField && saveStatus !== 'saving' ? next => changeTelemetry('telemetryCardOrder', sanitizeTelemetryBlockOrder(next) ?? '') : undefined} ctx={<>
            {illustratedContext ? <div className={css.summary}>
              <strong>{hasOccupancy ? `${usedPercent} ${t('vialCardUsed')} · ${freePercent} ${t('vialCardFree')}` : missingContext}</strong>
              {hasOccupancy && <span>{`${rightReadout} tok`}</span>}
              {!hasOccupancy && hasUse && <span>{`${formatTelemetryTokens(reportedTokens)} tok · ${t('vialCardUsed')}`}</span>}
            </div> : <div className={css.bottleSummary}>
              <div className={css.summary} data-context-known={hasOccupancy ? 'true' : 'false'}>
              {hasOccupancy ? <>
                <div className={css.metricHero}><strong>{usedPercent}</strong><span>{t('vialCardUsed')}</span></div>
                <div className={css.capacityDetail}><span>{`${rightReadout} tok`}</span><span>{`${freePercent} ${t('vialCardFree')}`}</span></div>
              </> : <>
                {hasUse && <div className={css.metricHero}><strong>{formatTelemetryTokens(reportedTokens)}</strong><span>{`tok · ${t('vialCardUsed')}`}</span></div>}
                <strong>{missingContext}</strong>
              </>}
              </div>
            </div>}

            {illustratedContext && hasOccupancy && contextView === 'ocean' && (
              <div
                aria-hidden="true"
                className={css.ocean}
                data-prism-context-ocean=""
                data-motion={effectiveMotion}
                data-calm={telemetry.usedFraction < 0.1 ? '1' : undefined}
                data-critical={telemetry.critical ? '1' : undefined}
                style={{ '--prism-depth': `${telemetry.usedFraction * 100}%` } as CSSProperties}
              >
                <div className={css.oceanWater} data-prism-context-wave="">
                  <span className={css.oceanWake} />
                  <span className={css.oceanCrest} />
                </div>
                <span className={css.oceanWhale} data-prism-context-whale="">
                  <img className={css.oceanWhaleBody} src={DEEPY_WHALE_ART_URL} alt="" draggable={false} />
                  <span className={css.oceanWhaleTail} data-prism-context-tail="">
                    <img src={DEEPY_WHALE_ART_URL} alt="" draggable={false} />
                  </span>
                </span>
              </div>
            )}

            {illustratedContext && hasOccupancy && <div className={css.pvBw} data-warn={telemetry.critical ? '1' : undefined}>
              <div className={css.pvTrk}>
                {composition === null ? (
                  <span aria-hidden="true" className={css.pvUsed} data-prism-context-used=""
                    style={{ width: `${telemetry.usedFraction * 100}%`, ['--sc' as string]: sliceColors[1] }} />
                ) : ([0, 1, 2] as const).map((idx) => {
                  const ratio = composition.ratios[idx]
                  if (ratio === 0) return null
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={css.pvSeg}
                      data-layer-slice={idx}
                      data-active={ratio > 0.002 ? '1' : '0'}
                      data-hover={hoveredSlice === idx ? '1' : '0'}
                      aria-label={`${sliceNames[idx]} · ~${formatTelemetryTokens(composition.tokens[idx])} tok`}
                      style={{
                        width: `${(ratio * 100).toFixed(2)}%`,
                        ['--sc' as string]: sliceColors[idx],
                      }}
                      onPointerEnter={() => { setHoveredSlice(idx) }}
                      onPointerLeave={() => { setHoveredSlice(prev => (prev === idx ? -1 : prev)) }}
                      onFocus={() => { setHoveredSlice(idx) }}
                      onBlur={() => { setHoveredSlice(prev => (prev === idx ? -1 : prev)) }}
                    />
                  )
                })}
                <i className={css.pvTh} data-ag-pulse-threshold="85" aria-hidden="true" />
              </div>
              {illustratedContext && <div className={css.pvTl}>
                <span data-ag-pulse-telemetry-left="">{leftReadout}</span>
                <span>{rightReadout}</span>
              </div>}
            </div>}
              {!illustratedContext && composition && <div data-prism-context-composition="">
                {([0, 1, 2] as const).map(idx => <button key={idx} type="button"
                  className={clsx(css.metaRow, css.detailButton)} data-layer-slice={idx}
                  onPointerEnter={() => setHoveredSlice(idx)} onPointerLeave={() => setHoveredSlice(-1)}
                  onFocus={() => setHoveredSlice(idx)} onBlur={() => setHoveredSlice(-1)}>
                  <span>{sliceNames[idx]}</span><span className={css.metaValue}>~{formatTelemetryTokens(composition.tokens[idx])} tok</span>
                </button>)}
              </div>}
              <div className={css.metaRow}>
                <span>{t('vialCardUsageModel')}</span>
                <span className={css.metaValue} title={telemetry.model !== '' ? telemetry.model : undefined}>{telemetry.model !== '' ? telemetry.model : '—'}</span>
              </div>
            </>} perf={(showRate || showTtft || showCache) && <div className={css.contextDetails}>
              {showRate && (settings.telemetrySpeedCard ? <button type="button" className={clsx(css.metaRow, css.detailButton)} data-card="speed" onClick={() => setOpenCard('speed')}>
                <span>{t('vialCardSpeedTitle')}</span>
                <span className={css.metaValue}>{rate}</span>
              </button> :
                <div className={css.metaRow}><span>{t('vialCardSpeedTitle')}</span><span className={css.metaValue}>{rate}</span></div>
              )}
              {showTtft && (settings.telemetrySpeedCard ? <button type="button" className={clsx(css.metaRow, css.detailButton)} data-card="ttft" onClick={() => setOpenCard('speed')}>
                <span>{t('vialCardTtft')}</span><span className={css.metaValue}>{formatTtftSeconds(telemetry.ttftSeconds)}</span>
              </button> : <div className={css.metaRow}><span>{t('vialCardTtft')}</span><span className={css.metaValue}>{formatTtftSeconds(telemetry.ttftSeconds)}</span></div>)}
              {(!settings.telemetrySpeedCard || metrics.has('tokens')) && <>
                <div className={css.metaRow}><span>{t('homeKpiTokens')}</span><span className={css.metaValue}>{formatTelemetryTokens(telemetry.totalTokens)}</span></div>
              </>}
              {showCache && <button type="button" className={clsx(css.metaRow, css.detailButton)} data-card="cache" onClick={() => setOpenCard('cache')}>
                <span>{t('vialChipCache')}</span>
                <span className={css.metaValue}>{cachePctText}</span>
              </button>}
            </div>} quota={showQuotaSection && (
              <section className={css.pvQt} data-ag-pulse-quotas=""
                data-prism-quota-freshness={quotaGroups.length > 0 ? quotaFreshness : undefined}
                data-prism-quota-error={usage.quotaError ? 'true' : undefined}>
                {activeQuotaGroup !== null && (
                  <>
                    <div className={css.pvQh}>
                      <span className={css.pvQtitle}>
                        <span>{activeQuotaGroup.name || activeQuotaGroup.id || t('vialModelQuotaTitle')}</span>
                        <span className={css.pvPace} data-pace={paceKey}>
                          {paceLabel}
                        </span>
                      </span>
                      {quotaGroups.length > 1 && (
                        <div className={css.pvQtabs}>
                          {quotaGroups.map(group => (
                            <button
                              key={group.id}
                              type="button"
                              className={css.pvQtab}
                              aria-pressed={group.id === activeQuotaGroup.id}
                              onClick={() => { setSelectedQuotaGroupId(group.id) }}
                            >
                              {group.name || group.id}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {activeWindows.map((w) => {
                      const remPct = Math.round(w.remaining * 100)
                      const warnTier = quotaWarning(w.remaining)
                      return (
                        <div
                          key={w.window}
                          className={css.pvQrow}
                          data-window={w.window}
                          data-warn={warnTier}
                        >
                          <span>{t(w.window === 'weekly' ? 'homeQuotaWeekly' : 'homeQuota5h')}</span>
                          <div className={css.pvQbar}>
                            <i className={css.pvQs} style={{ width: `${remPct}%` }} />
                          </div>
                          <span>
                            {w.resetInMs > 0
                              ? `${remPct}% · ${formatResetEta(w.resetInMs, t('vialQuotaRefreshing'))}`
                              : `${remPct}%`}
                          </span>
                        </div>
                      )
                    })}
                  </>
                )}

                {telemetry.subagents > 0 && (
                  <div className={css.pvQtask} data-prism-task-state={subagentSplit.state}
                    data-prism-task-loaded={subagentSplit.loadedSubagents} data-prism-task-total={subagentSplit.subagents}
                    data-prism-task-own={subagentSplit.ownTokens ?? 'unknown'} data-prism-task-delegated={subagentSplit.delegatedTokens ?? 'unknown'}>
                    {`${t('vialSubMain')} ${!subagentSplit.ownComplete && telemetry.ownTokens !== null ? '≥' : ''}${formatTelemetryTokens(telemetry.ownTokens)} · ${t('vialSubSwarm')}(${subagentSplit.loadedSubagents}/${telemetry.subagents}) ${!subagentSplit.delegatedComplete && telemetry.delegatedTokens !== null ? '≥' : ''}${formatTelemetryTokens(telemetry.delegatedTokens)}`}
                    {subagentSplit.state !== 'ready' && <span role="status"> · {t(subagentSplit.state === 'loading' ? 'vialTaskLoading' : 'vialTaskPartial')}</span>}
                  </div>
                )}
              </section>
            )}>
              {!illustratedContext && <ContextBottle fraction={hasOccupancy ? telemetry.usedFraction : null}
                ratios={composition?.ratios} hoveredSlice={hoveredSlice}
                maxTokens={hasOccupancy ? capacity ?? 0 : 0} motion={effectiveMotion} critical={telemetry.critical}
                isDark={isDark} accentTone={settings.accentTone} palette={settings.palette} lightPreset={settings.lightPreset}
                targetFps={settings.targetFps} running={running} />}
            </TelemetrySections>
          </div>
        </div>, document.body,
      )}
    </div>
  )
}
