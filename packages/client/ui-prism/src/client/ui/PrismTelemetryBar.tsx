/**
 * Context water vial and telemetry (`#ag-prism-pulse-bar`), registered
 * into the native 28px `conversation.input.context` seat. Adapts upstream `pulse-vial-bridge.js` &
 * `inline-fallback.js` using live DSH session projections (`contextPressure`,
 * `contextBreakdown`, `tokenUsage`, `sessionStats`), published usage quota/subagent
 * splits, switchable `Vial` (`396px`) / `Bar` (`304px`) popover, 3 interactive
 * layer slices, `/compact` quick-insert button (`>=80%`), and `targetFps` / `0fps`
 * idle governance.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import type { HostObservable, InjectFace, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { translatePrism, type PrismI18nKey } from '../../shared/i18n.ts'
import { PrismFrameClock, subscribePrismFrames, type PrismFrameSubscription } from '../runtime/frame-clock.ts'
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
  type TelemetrySessionStats,
  type TelemetryTokenUsage,
} from '../runtime/telemetry-core.ts'
import type { UsageQuotaBucket, UsageQuotaGroup } from '../runtime/usage-core.ts'
import { deriveUsageSubagentSplit, type UsageCollectorSnapshot } from '../runtime/usage-collector.ts'
import { mountPhysicalWaterVial, type PhysicalWaterVialHandle } from '../runtime/vial-core.ts'
import { useTelemetryPopoverPosition } from './useTelemetryPopoverPosition.ts'
import css from './PrismTelemetryBar.module.css'

/** `localStorage` key persisting `'vial' | 'bar'` popover mode. */
export const VIAL_MODE_STORAGE_KEY = 'agCs.pulseVialMode.v1'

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

type VialDisplayMode = 'vial' | 'bar'
type OpenCardKind = 'none' | 'speed' | 'context'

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

function readStoredVialMode(): VialDisplayMode {
  try {
    /* v8 ignore next -- SSR localStorage guard */
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(VIAL_MODE_STORAGE_KEY)
    return raw === 'bar' ? 'bar' : 'vial'
  } catch {
    return 'vial'
  }
}

function writeStoredVialMode(mode: VialDisplayMode): void {
  try {
    /* v8 ignore next -- SSR localStorage guard */
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VIAL_MODE_STORAGE_KEY, mode)
    }
  } catch {
    /* v8 ignore next -- storage quota fallback */
  }
}

function parseResetMs(raw: number | string | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string' && raw !== '') {
    const parsed = Date.parse(raw)
    /* v8 ignore next -- malformed ISO reset date guard */
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function readWindowRemaining(win: UsageQuotaBucket | undefined): number | null {
  if (win === undefined || win.available === false) return null
  if (win.expired === true) return 1
  if (typeof win.remaining !== 'number' || !Number.isFinite(win.remaining)) return null
  return Math.max(0, Math.min(1, win.remaining))
}

function resolveGroupWindows(
  group: UsageQuotaGroup,
  quotaMode: 'compact' | 'both',
): Array<{ kind: '5h' | 'weekly'; remaining: number; resetInMs: number }> {
  const rows: Array<{ kind: '5h' | 'weekly'; remaining: number; resetInMs: number }> = []
  const w5Bucket = group.fiveHour ?? group.windows?.['5h']
  const w5 = readWindowRemaining(w5Bucket)
  /* v8 ignore next -- w5Bucket defined whenever w5 !== null */
  if (w5 !== null && w5Bucket !== undefined) {
    rows.push({
      kind: '5h',
      remaining: w5,
      resetInMs: Math.max(0, parseResetMs(w5Bucket.resetAt ?? w5Bucket.resetTime) - Date.now()),
    })
  }
  const wwBucket = group.weekly ?? group.windows?.weekly
  const ww = readWindowRemaining(wwBucket)
  /* v8 ignore next -- wwBucket defined whenever ww !== null */
  if (ww !== null && wwBucket !== undefined) {
    rows.push({
      kind: 'weekly',
      remaining: ww,
      resetInMs: Math.max(0, parseResetMs(wwBucket.resetAt ?? wwBucket.resetTime) - Date.now()),
    })
  }
  if (quotaMode === 'compact' && rows.length > 1) {
    const sorted = [...rows].sort((a, b) => a.remaining - b.remaining)
    /* v8 ignore next -- rows.length > 1 guarantees sorted[0] */
    return sorted[0] !== undefined ? [sorted[0]] : rows.slice(0, 1)
  }
  return rows
}

/**
 * Render a native-sized context trigger and a physical vial using the actual model capacity.
 * @param props - Session slot props, Prism store hooks, and renderer-bound usage hook.
 * @returns Telemetry trigger or `null` when disabled or context is unavailable.
 */
export function PrismTelemetryBar({
  sessionId,
  useSession,
  useProjection,
  inputActions,
  useStore,
  useUsage,
}: PrismTelemetryBarProps) {
  const settings = useStore(s => s.settings)
  const locale = useStore(s => s.localeCode)
  const colorScheme = useStore(s => s.colorScheme)
  const osReducedMotion = useStore(s => s.osReducedMotion)

  const nodes = useSession(s => s.chat.legacy.nodes)
  const running = useSession(s => s.running)
  const composerPhase = useSession(s => s.composerPhase)

  const readProjection = useProjection as (key: never) => unknown
  const contextPressure = readProjection('contextPressure' as never) as TelemetryContextPressure | undefined
  const contextBreakdown = readProjection('contextBreakdown' as never) as TelemetryContextBreakdown | undefined
  const tokenUsage = readProjection('tokenUsage' as never) as TelemetryTokenUsage | undefined
  const sessionStats = readProjection('sessionStats' as never) as TelemetrySessionStats | undefined

  const usage = useUsage(snapshot => snapshot)

  const [vialMode, setVialMode] = useState<VialDisplayMode>(() => readStoredVialMode())
  const [openCard, setOpenCard] = useState<OpenCardKind>('none')
  const [hoveredSlice, setHoveredSlice] = useState<number>(-1)
  const [selectedQuotaGroupId, setSelectedQuotaGroupId] = useState<string>('')
  const [compactFeedback, setCompactFeedback] = useState<string | null>(null)
  const [draggingHeader, setDraggingHeader] = useState(false)
  const [domModelLabel, setDomModelLabel] = useState('')

  const hostRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const vialRef = useRef<PhysicalWaterVialHandle | null>(null)
  const prevWarnRef = useRef(false)
  const compactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragXRef = useRef<number | null>(null)

  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion)
  const sampledContext = contextPressure?.sampledContext
  const capacity = sampledContext === undefined ? contextPressure?.contextWindow : sampledContext.contextWindow
  const hiddenByState =
    !settings.enabled
    || settings.telemetryModule === 'off'
    || composerPhase === 'blank'
    || (contextPressure?.projectedTokens ?? contextPressure?.pressureTokens) === undefined
    || capacity === undefined

  const panelPosition = useTelemetryPopoverPosition({
    open: !hiddenByState && openCard !== 'none',
    anchorRef: triggerRef,
    panelRef,
    layoutKey: `${openCard}:${vialMode}`,
  })

  useEffect(() => {
    if (hiddenByState) setOpenCard('none')
  }, [hiddenByState])

  useEffect(() => {
    if (openCard !== 'none') panelRef.current?.focus()
  }, [openCard])

  const subagentSplit = useMemo(
    () => deriveUsageSubagentSplit(usage.records, sessionId),
    [usage.records, sessionId],
  )

  const telemetry = useMemo(() => {
    const next = deriveSessionTelemetry({
      nodes,
      running,
      contextPressure,
      contextBreakdown,
      tokenUsage,
      sessionStats,
      subagentSplit,
      activeModelLabel: domModelLabel,
      previousWarning: prevWarnRef.current,
    })
    prevWarnRef.current = next.warning
    return next
  }, [
    nodes,
    running,
    contextPressure,
    contextBreakdown,
    tokenUsage,
    sessionStats,
    subagentSplit,
    domModelLabel,
  ])

  const liveVialStateRef = useRef({
    isDark: colorScheme === 'dark',
    lightPreset: settings.lightPreset,
    accentTone: settings.accentTone,
    palette: settings.palette,
    critical: telemetry.critical,
    fill: telemetry.usedFraction,
    maxTokens: telemetry.maxTokens,
    hoveredSlice,
    streaming: telemetry.streaming,
    ratios: telemetry.ratios,
    targetFps: settings.targetFps,
    reduceMotion: effectiveMotion === 'off',
  })
  liveVialStateRef.current = {
    isDark: colorScheme === 'dark',
    lightPreset: settings.lightPreset,
    accentTone: settings.accentTone,
    palette: settings.palette,
    critical: telemetry.critical,
    fill: telemetry.usedFraction,
    maxTokens: telemetry.maxTokens,
    hoveredSlice,
    streaming: telemetry.streaming,
    ratios: telemetry.ratios,
    targetFps: settings.targetFps,
    reduceMotion: effectiveMotion === 'off',
  }

  useEffect(() => {
    if (hiddenByState || typeof document === 'undefined') return
    const readActiveModelDom = (): void => {
      const el = document.querySelector('[data-model-selector-root] [data-model-label]')
      const txt = el !== null ? el.textContent.trim() : ''
      if (txt !== '') setDomModelLabel(txt)
    }
    readActiveModelDom()
    const onModelState = (): void => { readActiveModelDom() }
    document.addEventListener('dsh:prism:model-state', onModelState)
    return () => { document.removeEventListener('dsh:prism:model-state', onModelState) }
  }, [hiddenByState])

  useEffect(() => {
    /* v8 ignore next -- SSR document guard */
    if (hiddenByState || openCard === 'none' || typeof document === 'undefined') return
    const onPointerDown = (e: PointerEvent): void => {
      if (e.target instanceof Node && (hostRef.current?.contains(e.target) === true
        || panelRef.current?.contains(e.target) === true)) return
      setOpenCard('none')
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpenCard('none')
        const opener = openerRef.current ?? triggerRef.current
        opener?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [openCard, hiddenByState])

  useEffect(() => {
    const canvas = canvasRef.current
    if (hiddenByState || openCard !== 'context' || vialMode !== 'vial' || canvas === null) {
      vialRef.current?.dispose()
      vialRef.current = null
      return
    }

    const view = canvas.ownerDocument.defaultView
    if (view === null) return
    let frameSubscription: PrismFrameSubscription | undefined
    const frameClock = new PrismFrameClock()
    let disposed = false
    let windowBlurred = document.documentElement.getAttribute('data-ag-cs-win-blur') === '1'

    const isPaused = (): boolean =>
      disposed
      || document.hidden
      || windowBlurred
      || document.documentElement.getAttribute('data-ag-cs-win-blur') === '1'

    const scheduleLoop = (): void => {
      if (frameSubscription?.active || isPaused() || liveVialStateRef.current.reduceMotion
        || vialRef.current === null || vialRef.current.isSettled()) return
      frameSubscription = subscribePrismFrames(view, {
        clock: frameClock,
        targetFps: () => liveVialStateRef.current.targetFps,
        onFrame: (elapsed) => {
          const handle = vialRef.current
          if (handle === null || isPaused() || liveVialStateRef.current.reduceMotion) return false
          handle.step(elapsed > 0 ? Math.max(0.004, Math.min(0.05, elapsed)) : 0.016)
          return !handle.isSettled()
        },
      })
    }

    const vial = mountPhysicalWaterVial(canvas, {
      fill: liveVialStateRef.current.fill,
      isDark: liveVialStateRef.current.isDark,
      streaming: liveVialStateRef.current.streaming,
      reduceMotion: liveVialStateRef.current.reduceMotion,
      maxTokens: liveVialStateRef.current.maxTokens,
      onWake: scheduleLoop,
      getState: () => ({
        isDark: liveVialStateRef.current.isDark,
        lightPreset: liveVialStateRef.current.lightPreset,
        accentTone: liveVialStateRef.current.accentTone,
        palette: liveVialStateRef.current.palette,
        camp: 'deepseek',
        critical: liveVialStateRef.current.critical,
        fill: liveVialStateRef.current.fill,
        maxTokens: liveVialStateRef.current.maxTokens,
        hoveredSlice: liveVialStateRef.current.hoveredSlice,
        streaming: liveVialStateRef.current.streaming,
        ratios: liveVialStateRef.current.ratios,
      }),
    })
    vialRef.current = vial
    scheduleLoop()

    const redraw = (): void => {
      if (isPaused()) return
      vial.step(0.016)
      scheduleLoop()
    }
    const onVisibility = (): void => {
      if (isPaused()) {
        frameSubscription?.stop()
        frameSubscription = undefined
        frameClock.reset()
      } else {
        vial.wake()
        redraw()
      }
    }
    const onBlur = (): void => { windowBlurred = true; onVisibility() }
    const onFocus = (): void => { windowBlurred = false; onVisibility() }
    document.addEventListener('visibilitychange', onVisibility)
    view.addEventListener('blur', onBlur)
    view.addEventListener('focus', onFocus)
    view.addEventListener('resize', redraw)

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      view.removeEventListener('blur', onBlur)
      view.removeEventListener('focus', onFocus)
      view.removeEventListener('resize', redraw)
      frameSubscription?.stop()
      vial.dispose()
      vialRef.current = null
    }
  }, [hiddenByState, openCard, vialMode, effectiveMotion === 'off'])

  useEffect(() => {
    const vial = vialRef.current
    if (vial === null) return
    if (
      liveVialStateRef.current.reduceMotion
      && !document.hidden
      && document.documentElement.getAttribute('data-ag-cs-win-blur') !== '1'
    ) {
      vial.step(0.016)
      return
    }
    vial.wake()
  }, [
    telemetry.usedFraction,
    telemetry.ratios,
    telemetry.streaming,
    hoveredSlice,
    colorScheme,
    settings.accentTone,
    settings.palette,
    settings.lightPreset,
  ])

  useEffect(() => () => {
    if (compactTimerRef.current !== null) clearTimeout(compactTimerRef.current)
  }, [])

  if (hiddenByState) return null

  const t = (key: PrismI18nKey): string => translatePrism(locale, key)
  const usedPercent = formatContextPercent(telemetry.usedFraction)
  const freePercent = formatContextPercent(telemetry.usedFraction, true)
  const usedAngle = `${(telemetry.usedFraction * 360).toFixed(1)}deg`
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

  const toggleCard = (kind: Exclude<OpenCardKind, 'none'>): void => {
    setOpenCard(prev => prev === kind ? 'none' : kind)
  }

  const toggleVialMode = (): void => {
    const next: VialDisplayMode = vialMode === 'vial' ? 'bar' : 'vial'
    setVialMode(next)
    writeStoredVialMode(next)
  }

  const handleInsertCompact = (): void => {
    let inserted = false
    if (typeof inputActions.setDraft === 'function') {
      inputActions.setDraft('/compact')
      inserted = true
    }
    const ta = document.querySelector<HTMLTextAreaElement>('[data-composer-card] textarea')
    if (ta !== null) {
      if (!inserted) {
        ta.value = '/compact'
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        inserted = true
      }
      ta.focus()
    }
    try {
      const clip = navigator.clipboard as Clipboard | undefined
      /* v8 ignore next -- missing writeText method guard */
      if (clip !== undefined && typeof clip.writeText === 'function') {
        void clip.writeText('/compact')
      }
    } catch {
      // Clipboard may be unavailable in headless environments.
    }
    if (compactTimerRef.current !== null) clearTimeout(compactTimerRef.current)
    setCompactFeedback(t(inserted ? 'vialCompactInserted' : 'vialCompactCopied'))
    compactTimerRef.current = setTimeout(() => {
      compactTimerRef.current = null
      setCompactFeedback(null)
    }, 1400)
  }

  const sliceNames = [
    t('vialLayerSystem'),
    t('vialLayerMessages'),
    t('vialLayerTool'),
  ] as const

  const hoveredRatio = hoveredSlice >= 0 && hoveredSlice <= 2 ? telemetry.ratios[hoveredSlice as 0 | 1 | 2] : 0
  const leftReadout =
    hoveredSlice >= 0 && hoveredSlice <= 2
      ? `${sliceNames[hoveredSlice as 0 | 1 | 2]} · ~${formatTelemetryTokens(Math.round(hoveredRatio * telemetry.maxTokens))} (${(hoveredRatio * 100).toFixed(1)}%)`
      : `TTFT ${formatTtftSeconds(telemetry.ttftSeconds)} · TPS ${formatTpsRate(telemetry.latestTps ?? telemetry.tps)}`
  const rightReadout = `${telemetry.usedTokens !== null ? formatTelemetryTokens(telemetry.usedTokens) : usedPercent} / ${formatTelemetryTokens(telemetry.maxTokens)}`

  const quotaGroups = (usage.quotaSnapshot?.groups ?? []).filter(
    g => resolveGroupWindows(g, settings.telemetryQuotaMode).length > 0,
  )
  const activeQuotaGroup =
    quotaGroups.find(g => g.id === selectedQuotaGroupId) ?? quotaGroups[0] ?? null
  const activeWindows = activeQuotaGroup !== null
    ? resolveGroupWindows(activeQuotaGroup, settings.telemetryQuotaMode)
    : []
  let minRemaining = 2
  for (const w of activeWindows) {
    if (w.remaining < minRemaining) minRemaining = w.remaining
  }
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
  const cachePctText = formatCacheHitRate(telemetry.cacheHitRate)

  return (
    <div
      ref={hostRef}
      id="ag-prism-pulse-bar"
      className={css.host}
      data-ag-prism-pulse-bar="true"
      data-ag-prism-fallback="1"
      data-ag-prism-owned="1"
      data-pv-mode={vialMode}
      data-pv-warn={telemetry.warning ? '1' : undefined}
      data-pv-crit={telemetry.critical ? '1' : undefined}
    >
      <button
        type="button"
        className={css.inlineTelemetry}
        data-ag-prism-inline-telemetry=""
        aria-label={`${t('vialCardSpeedTitle')} ${formatTpsRate(telemetry.latestTps ?? telemetry.tps)} · ${t('vialChipCache')} ${cachePctText}`}
        aria-haspopup="dialog"
        aria-expanded={openCard === 'speed'}
        onClick={(event) => { openerRef.current = event.currentTarget; toggleCard('speed') }}
      >
        <span className={css.inlineRate}>{formatTpsRate(telemetry.latestTps ?? telemetry.tps)}</span>
        <span className={css.inlineDivider} aria-hidden="true">·</span>
        <span className={css.inlineCache}>{t('vialChipCache')} <strong>{cachePctText}</strong></span>
      </button>
      <button
        ref={triggerRef}
        type="button"
        className={css.nativeTrigger}
        data-card="context"
        aria-label={`${t('vialCardContextWindow')} ${usedPercent}`}
        title={`${t('vialCardContextWindow')} ${usedPercent}`}
        aria-haspopup="dialog"
        aria-expanded={openCard === 'context'}
        onClick={(event) => { openerRef.current = event.currentTarget; toggleCard('context') }}
      >
        <span
          className={css.contextRing}
          style={{ ['--used-angle' as string]: usedAngle }}
          aria-hidden="true"
        />
        <span className={css.inlinePercent}>{usedPercent}</span>
      </button>

      {openCard === 'speed' && createPortal(
        <div ref={panelRef} tabIndex={-1} id="speed-card" className={css.speedCard} style={panelPosition ?? { visibility: 'hidden' }} role="dialog" aria-label={t('vialCardSpeedTitle')}>
          <div className={css.heading}>
            <h2 className={css.headingTitle}>{t('vialCardSpeedTitle')}</h2>
            <button type="button" className={css.pvBtn} onClick={() => { toggleCard('context') }}>
              {t('vialCardContextWindow')}
            </button>
          </div>
          <div className={css.metaRow}>
            <span>{t('vialCardTtft')}</span>
            <span className={css.metaValue}>{formatTtftSeconds(telemetry.ttftSeconds)}</span>
          </div>
          <div className={css.metaRow}>
            <span>{t('vialCardLatestRate')}</span>
            <span className={css.metaValue}>{formatTpsRate(telemetry.latestTps)}</span>
          </div>
          <div className={css.metaRow}>
            <span>TPS</span>
            <span className={css.metaValue}>{formatTpsRate(telemetry.tps)}</span>
          </div>
          <div className={css.metaRow}>
            <span>{t('homeKpiTokens')}</span>
            <span className={css.metaValue}>{formatTelemetryTokens(telemetry.totalTokens)}</span>
          </div>
          <div className={css.metaRow}>
            <span>{t('vialChipCache')}</span>
            <span className={css.metaValue}>{cachePctText}</span>
          </div>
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
          data-ag-pulse-vial-mode={vialMode}
          data-ag-pulse-card-width={vialMode === 'vial' ? '396' : '304'}
        >
          {vialMode === 'vial' && (
            <aside className={css.pvRail} data-ag-pulse-vial-rail="">
              <div className={css.pvWell}>
                <div
                  className={css.pvHd}
                  data-dragging={draggingHeader ? '1' : undefined}
                  onPointerDown={(e) => {
                    dragXRef.current = e.clientX
                    setDraggingHeader(true)
                  }}
                  onPointerMove={(e) => {
                    if (dragXRef.current === null) return
                    const dx = e.clientX - dragXRef.current
                    dragXRef.current = e.clientX
                    if (Math.abs(dx) >= 1) {
                      vialRef.current?.impulse(Math.max(-3.2, Math.min(3.2, dx * 0.16)))
                    }
                  }}
                  onPointerUp={() => {
                    dragXRef.current = null
                    setDraggingHeader(false)
                  }}
                  onPointerCancel={() => {
                    dragXRef.current = null
                    setDraggingHeader(false)
                  }}
                >
                  <span>CTX</span>
                  <strong className={css.pvPct} data-warn={telemetry.critical ? '1' : undefined}>
                    {usedPercent}
                  </strong>
                </div>
                <div className={css.pvSlot}>
                  <canvas
                    ref={canvasRef}
                    className={css.pvCv}
                    data-vial-canvas="true"
                    width={96}
                    height={220}
                  />
                </div>
                <div className={css.pvFt}>
                  {formatTpsRate(telemetry.latestTps ?? telemetry.tps)}
                </div>
              </div>
            </aside>
          )}

          <div className={css.pvMain}>
            <div className={css.heading}>
              <h2 className={css.headingTitle}>{t('vialCardContextWindow')}</h2>
              <span className={css.pvActs}>
                <button
                  type="button"
                  className={css.pvCmp}
                  data-ag-pulse-compact="1"
                  hidden={telemetry.usedFraction < 0.8}
                  title={t('vialCompactTooltip')}
                  onClick={handleInsertCompact}
                >
                  {compactFeedback ?? '/compact'}
                </button>
                <button
                  type="button"
                  className={css.pvBtn}
                  data-mode={vialMode}
                  aria-pressed={vialMode === 'vial'}
                  onClick={toggleVialMode}
                >
                  {t(vialMode === 'vial' ? 'vialModeVial' : 'vialModeBar')}
                </button>
              </span>
            </div>

            <div className={css.summary}>
              <strong>{`${usedPercent} ${t('vialCardUsed')} · ${freePercent} ${t('vialCardFree')}`}</strong>
              <span>{`${rightReadout} tok`}</span>
            </div>

            <div className={css.pvBw} data-warn={telemetry.critical ? '1' : undefined}>
              <div className={css.pvTrk}>
                {([0, 1, 2] as const).map((idx) => {
                  const ratio = telemetry.ratios[idx]
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={css.pvSeg}
                      data-layer-slice={idx}
                      data-active={ratio > 0.002 ? '1' : '0'}
                      data-hover={hoveredSlice === idx ? '1' : '0'}
                      aria-label={sliceNames[idx]}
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
              <div className={css.pvTl}>
                <span data-ag-pulse-telemetry-left="">{leftReadout}</span>
                <span>{rightReadout}</span>
              </div>
            </div>

            <div className={css.contextDetails}>
              <div className={css.metaRow}>
                <span>{t('vialCardUsageModel')}</span>
                <span className={css.metaValue}>{telemetry.model !== '' ? telemetry.model : '—'}</span>
              </div>
              <button type="button" className={clsx(css.metaRow, css.detailButton)} data-card="speed" onClick={() => { toggleCard('speed') }}>
                <span>{t('vialCardSpeedTitle')}</span>
                <span className={css.metaValue}>{formatTpsRate(telemetry.tps)}</span>
              </button>
              <button type="button" className={clsx(css.metaRow, css.detailButton)} data-card="cache" onClick={() => { toggleCard('speed') }}>
                <span>{t('vialChipCache')}</span>
                <span className={css.metaValue}>{cachePctText}</span>
              </button>
            </div>

            {showQuotaSection && (
              <section className={css.pvQt} data-ag-pulse-quotas="">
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
                      const warnTier = w.remaining <= 0.15 ? 2 : w.remaining <= 0.35 ? 1 : 0
                      return (
                        <div
                          key={w.kind}
                          className={css.pvQrow}
                          data-window={w.kind}
                          data-warn={warnTier}
                        >
                          <span>{t(w.kind === 'weekly' ? 'homeQuotaWeekly' : 'homeQuota5h')}</span>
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
                  <div className={css.pvQtask}>
                    {`${t('vialSubMain')} ${formatTelemetryTokens(telemetry.ownTokens)} · ${t('vialSubSwarm')}(${telemetry.subagents}) ${formatTelemetryTokens(telemetry.delegatedTokens)}`}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>, document.body,
      )}
    </div>
  )
}
