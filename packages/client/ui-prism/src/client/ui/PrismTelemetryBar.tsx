/**
 * 512K Physical Water Vial & Telemetry Bar (`#ag-prism-pulse-bar`), registered
 * into `conversation.input.right`. Mirrors upstream `pulse-vial-bridge.js` &
 * `inline-fallback.js` using live DSH session projections (`contextPressure`,
 * `contextBreakdown`, `tokenUsage`, `sessionStats`), `UsageCollector` quota/subagent
 * splits, switchable `Vial` (`396px`) / `Bar` (`304px`) popover, 3 interactive
 * layer slices, `/compact` quick-insert button (`>=80%`), and `targetFps` / `0fps`
 * idle governance.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { translatePrism, type PrismI18nKey } from '../../shared/i18n.ts'
import type { PrismTargetFps } from '../../shared/schema.ts'
import type { createPrismStore } from '../store.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import {
  computeTelemetryTier,
  deriveSessionTelemetry,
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
import type { UsageCollector } from '../runtime/usage-collector.ts'
import { mountPhysicalWaterVial, type PhysicalWaterVialHandle } from '../runtime/vial-core.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import css from './PrismTelemetryBar.module.css'

/** `localStorage` key persisting `'vial' | 'bar'` popover mode. */
export const VIAL_MODE_STORAGE_KEY = 'agCs.pulseVialMode.v1'

/** Injected props for {@link PrismTelemetryBar}. */
export interface PrismTelemetryInjected {
  /** Shared usage collector providing quota snapshots and subagent token splits. */
  collector?: UsageCollector | undefined
}

/** Full props for {@link PrismTelemetryBar}. */
export type PrismTelemetryBarProps =
  PropsRuntime<'conversation.input.right'>
  & PropsStore<ReturnType<typeof createPrismStore>>
  & PrismTelemetryInjected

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

function getTargetFrameIntervalMs(fps: PrismTargetFps): number {
  if (fps === '60') return 15.2
  if (fps === '120') return 7.5
  if (fps === 'native') return 0
  return 4.8
}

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

function detectExternalPulsePlugin(): boolean {
  /* v8 ignore next -- SSR document guard */
  if (typeof document === 'undefined') return false
  const win = window as unknown as {
    __agPulseRuntimeBridge?: { __prismOwned?: boolean }
    __agPulseInlineInstalled?: boolean
  }
  if (win.__agPulseRuntimeBridge !== undefined && win.__agPulseRuntimeBridge.__prismOwned !== true) {
    return true
  }
  if (win.__agPulseInlineInstalled === true) return true
  const ext = document.getElementById('ag-pulse-status-bar')
  return ext !== null && ext.getAttribute('data-ag-prism-owned') !== '1'
}

function emitExternalBridgeEvent(
  eventName: 'mount' | 'render' | 'card' | 'dispose',
  payload?: Record<string, unknown>,
): void {
  /* v8 ignore next -- SSR window guard */
  if (typeof window === 'undefined') return
  const fn = (window as unknown as { __agPulseExternalBridge?: unknown }).__agPulseExternalBridge
  if (typeof fn === 'function') {
    try {
      (fn as (arg: { event: string; data?: Record<string, unknown> }) => void)({
        event: eventName,
        /* v8 ignore next -- payload is optional */
        ...(payload === undefined ? {} : { data: payload }),
      })
    } catch {
      /* v8 ignore next -- ignore external listener throws */
    }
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
 * Render `#ag-prism-pulse-bar` and the 512K Physical Water Vial popover inside
 * `conversation.input.right`.
 * @param props - Session slot props, Prism store hooks, and shared UsageCollector.
 * @returns Telemetry bar element or `null` when disabled, blank hero, or yielded.
 */
export function PrismTelemetryBar({
  sessionId,
  session,
  useSession,
  useProjection,
  inputActions,
  useStore,
  collector,
}: PrismTelemetryBarProps) {
  const settings = useStore(s => s.settings)
  const locale = useStore(s => s.localeCode)
  const colorScheme = useStore(s => s.colorScheme)
  const osReducedMotion = useStore(s => s.osReducedMotion)

  const nodes = useSession(s => s.chat.legacy.nodes)
  const running = useSession(s => s.running)
  const composerPhase = session.composerPhase

  const readProjection = useProjection as (key: never) => unknown
  const contextPressure = readProjection('contextPressure' as never) as TelemetryContextPressure | undefined
  const contextBreakdown = readProjection('contextBreakdown' as never) as TelemetryContextBreakdown | undefined
  const tokenUsage = readProjection('tokenUsage' as never) as TelemetryTokenUsage | undefined
  const sessionStats = readProjection('sessionStats' as never) as TelemetrySessionStats | undefined

  const collectorSnap = useSyncExternalStore(
    fn => (collector !== undefined ? collector.subscribe(fn) : () => {}),
    () => (collector !== undefined ? collector.getSnapshot() : null),
  )

  const [vialMode, setVialMode] = useState<VialDisplayMode>(() => readStoredVialMode())
  const [openCard, setOpenCard] = useState<OpenCardKind>('none')
  const [hoveredSlice, setHoveredSlice] = useState<number>(-1)
  const [selectedQuotaGroupId, setSelectedQuotaGroupId] = useState<string>('')
  const [compactFeedback, setCompactFeedback] = useState<string | null>(null)
  const [tier, setTier] = useState<string>('0')
  const [draggingHeader, setDraggingHeader] = useState(false)
  const [domModelLabel, setDomModelLabel] = useState('')

  const hostRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const vialRef = useRef<PhysicalWaterVialHandle | null>(null)
  const prevWarnRef = useRef(false)
  const compactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragXRef = useRef<number | null>(null)

  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion)
  const isExternalYielded = settings.telemetryModule === 'auto' && detectExternalPulsePlugin()
  const hiddenByState =
    !settings.enabled
    || settings.telemetryModule === 'off'
    || composerPhase === 'blank'
    || isExternalYielded

  const subagentSplit = useMemo(
    () => (collector !== undefined ? collector.getSubagentSplit(sessionId) : undefined),
    [collector, collectorSnap, sessionId],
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
    if (hiddenByState) {
      setOpenCard('none')
      return
    }
    emitExternalBridgeEvent('mount', { sessionId })
    return () => {
      emitExternalBridgeEvent('dispose', { sessionId })
    }
  }, [hiddenByState, sessionId])

  useEffect(() => {
    if (hiddenByState) return
    emitExternalBridgeEvent('render', {
      usedFraction: telemetry.usedFraction,
      maxTokens: telemetry.maxTokens,
      rounds: telemetry.rounds,
    })
  }, [hiddenByState, telemetry.usedFraction, telemetry.maxTokens, telemetry.rounds])

  useEffect(() => {
    const host = hostRef.current
    if (hiddenByState || host === null || typeof ResizeObserver === 'undefined') return
    const toolbar = host.closest<HTMLElement>('[data-composer-toolbar]') ?? host.parentElement
    /* v8 ignore next -- mounted React element always has parentElement */
    if (toolbar === null) return
    const updateWidth = (): void => {
      const w = toolbar.clientWidth || toolbar.getBoundingClientRect().width
      if (w > 0) setTier(computeTelemetryTier(w))
    }
    updateWidth()
    const ro = new ResizeObserver(updateWidth)
    ro.observe(toolbar)
    return () => { ro.disconnect() }
  }, [hiddenByState])

  useEffect(() => {
    /* v8 ignore next -- SSR document guard */
    if (openCard === 'none' || typeof document === 'undefined') return
    const onPointerDown = (e: PointerEvent): void => {
      if (e.target instanceof Node && hostRef.current?.contains(e.target) === true) return
      setOpenCard('none')
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpenCard('none')
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [openCard])

  useEffect(() => {
    const canvas = canvasRef.current
    if (hiddenByState || openCard !== 'context' || vialMode !== 'vial' || canvas === null) {
      vialRef.current?.dispose()
      vialRef.current = null
      return
    }

    let rafId = 0
    let lastFrameMs = 0
    let disposed = false

    const isPaused = (): boolean =>
      disposed
      || document.hidden
      || document.documentElement.getAttribute('data-ag-cs-win-blur') === '1'

    const scheduleLoop = (): void => {
      if (rafId !== 0 || isPaused() || vialRef.current === null || vialRef.current.isSettled()) return
      rafId = requestAnimationFrame(tick)
    }

    const tick = (now: number): void => {
      rafId = 0
      const handle = vialRef.current
      /* v8 ignore next -- paused/disposed RAF race guard */
      if (handle === null || isPaused()) return
      const minGap = getTargetFrameIntervalMs(liveVialStateRef.current.targetFps)
      if (minGap > 0 && lastFrameMs > 0 && now - lastFrameMs < minGap) {
        scheduleLoop()
        return
      }
      const dt = lastFrameMs > 0 ? Math.max(0.004, Math.min(0.05, (now - lastFrameMs) / 1000)) : 0.016
      lastFrameMs = now
      handle.step(dt)
      scheduleLoop()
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

    const onVisibility = (): void => {
      if (isPaused()) {
        /* v8 ignore next -- rafId zero when already settled */
        if (rafId !== 0) {
          cancelAnimationFrame(rafId)
          rafId = 0
        }
      } else {
        vial.wake()
        scheduleLoop()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      /* v8 ignore next -- rafId cleanup guard */
      if (rafId !== 0) cancelAnimationFrame(rafId)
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
  const pct = Math.round(telemetry.usedFraction * 100)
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
    setOpenCard((prev) => {
      const next = prev === kind ? 'none' : kind
      emitExternalBridgeEvent('card', { card: next })
      return next
    })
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
  const rightReadout = `${telemetry.usedTokens !== null ? formatTelemetryTokens(telemetry.usedTokens) : `${pct}%`} / ${formatTelemetryTokens(telemetry.maxTokens)}`

  const quotaGroups = (collectorSnap?.quotaSnapshot?.groups ?? []).filter(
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
  const cachePctText = telemetry.cacheHitRate !== null ? `${Math.round(telemetry.cacheHitRate * 100)}%` : '—'

  return (
    <div
      ref={hostRef}
      id="ag-prism-pulse-bar"
      className={css.host}
      data-ag-prism-pulse-bar="true"
      data-ag-prism-fallback="1"
      data-ag-prism-owned="1"
      data-t={tier}
      data-pv-mode={vialMode}
      data-pv-warn={telemetry.warning ? '1' : undefined}
      data-pv-crit={telemetry.critical ? '1' : undefined}
    >
      <div className={css.bar}>
        <button
          type="button"
          className={clsx(css.chip, css.chipSpeed)}
          data-card="speed"
          aria-expanded={openCard === 'speed'}
          onClick={() => { toggleCard('speed') }}
        >
          <AnimatedIcon name="radar-pulse" size={12} motionLevel={effectiveMotion} />
          <span className={css.rounds}>{`${telemetry.rounds}r`}</span>
          <span className={css.tpsText}>{formatTpsRate(telemetry.tps)}</span>
        </button>

        <button
          type="button"
          className={clsx(css.chip, css.chipCache)}
          data-card="cache"
          onClick={() => { toggleCard('speed') }}
        >
          <span>{`${formatTelemetryTokens(telemetry.totalTokens)} tok`}</span>
          {telemetry.subagents > 0 && (
            <span className={css.subBadge}>{`${telemetry.subagents} ${t('vialChipSub')}`}</span>
          )}
          <span>{`${t('vialChipCache')} ${cachePctText}`}</span>
        </button>

        <button
          type="button"
          className={clsx(css.chip, css.chipContext)}
          data-card="context"
          aria-expanded={openCard === 'context'}
          onClick={() => { toggleCard('context') }}
        >
          <span
            className={css.contextRing}
            style={{ ['--used-angle' as string]: usedAngle }}
            aria-hidden="true"
          />
          <span className={css.ctxLabel}>{t('vialChipCtx')}</span>
          <span className={css.ctxPct}>{`${pct}%`}</span>
        </button>
      </div>

      {openCard === 'speed' && (
        <div id="speed-card" className={css.speedCard} role="dialog" aria-label={t('vialCardSpeedTitle')}>
          <div className={css.heading}>
            <span className={css.headingTitle}>{t('vialCardSpeedTitle')}</span>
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
        </div>
      )}

      {openCard === 'context' && (
        <div
          id="context-card"
          className={css.popoverCard}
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
                    {`${pct}%`}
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
              <span className={css.headingTitle}>{t('vialCardContextWindow')}</span>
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

            <div className={css.summaryRow}>
              <span>{`${pct}% ${t('vialCardUsed')} · ${Math.max(0, 100 - pct)}% ${t('vialCardFree')}`}</span>
              <span>{rightReadout}</span>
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

            <div className={css.metaRow}>
              <span>{t('vialCardActiveModel')}</span>
              <span className={css.metaValue}>{telemetry.model !== '' ? telemetry.model : '—'}</span>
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
        </div>
      )}
    </div>
  )
}
