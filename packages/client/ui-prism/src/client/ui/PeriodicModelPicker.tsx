/**
 * Lazy-mounted 3D Periodic Table Model Picker (Feature #18, R2 zero-crab).
 * Opens on `420ms` long-press (`<=12px` pointer drift) of `ModelSelect`'s
 * trigger while short-click preserves the native dropdown untouched. Renders
 * WebGL2 3D mechanical keyboard + sibling-2D fallback, dynamic Bento model
 * element cards, OLED preview, optional Web Audio mechanical click, and strict
 * GPU reclamation (`20s` standby / `2s` hidden or blurred + `dispose()` on close).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismAccentTone, PrismOnOff } from '../../shared/schema.ts'
import { formatTelemetryTokens } from '../runtime/telemetry-core.ts'
import { parseModelBrandAndTier, BRAND_SVG_PATHS } from '../runtime/model-glyphs.ts'
import {
  rememberModelEffort,
  type ModelBridgeGroup,
  type ModelBridgeSnapshot,
} from '../runtime/effort-slider.ts'
import {
  mountPeriodicKeyboard3D,
  type PeriodicKeyboardHandle,
  type PeriodicKeycapSpec,
} from '../runtime/periodic-picker-gl.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import css from './PeriodicModelPicker.module.css'

/** Long-press hold threshold in ms before opening the 3D Periodic Picker. */
export const PERIODIC_LONG_PRESS_MS = 420
/** Maximum pointer drift in CSS pixels allowed during long-press hold. */
export const PERIODIC_DRIFT_MAX_PX = 12
/** Standby inactivity delay in ms before reclaiming GPU resources while open. */
export const PERIODIC_STANDBY_RECLAIM_MS = 20_000
/** Hidden/blur delay in ms before reclaiming GPU resources while open. */
export const PERIODIC_HIDDEN_RECLAIM_MS = 2_000
/** Touch release synthetic-click suppression window in ms on backdrop after long-press. */
export const PERIODIC_BACKDROP_IGNORE_MS = 250

/** Props for {@link PeriodicModelPickerHost}. */
export interface PeriodicModelPickerHostProps {
  /** Whether Prism plugin & `periodicModelPicker` (`'on'`) are both active. */
  readonly enabled: boolean
  /** Resolved 9-language Prism locale code. */
  readonly localeCode: PrismLocaleCode
  /** Effective color scheme (`'dark' | 'light'`). */
  readonly colorScheme: 'light' | 'dark'
  /** Active Prism accent tone. */
  readonly accentTone: PrismAccentTone
  /** Whether reduced motion is active (`motionLevel === 'off'` or OS reduce). */
  readonly reduceMotion: boolean
  /** Whether per-model effort memory is enabled (`'on' | 'off'`). */
  readonly effortMemory: PrismOnOff
}

interface CatalogEntry {
  readonly atomicNum: string
  readonly symbol: string
  readonly providerId: string
  readonly providerName: string
  readonly modelId: string
  readonly modelName: string
  readonly description: string | undefined
  readonly contextWindow: number | undefined
  readonly modalities: readonly string[]
  readonly efforts: readonly { id: string; name: string }[]
  readonly defaultEffort: string | undefined
}

function derivePeriodicSymbol(modelId: string, modelName: string): string {
  const id = modelId.toLowerCase()
  if (id === 'deepseek-v4-flash') return 'Df'
  if (id === 'deepseek-v4-pro') return 'Dp'
  if (id === 'deepseek-v4-flash-vision-exp') return 'Dv'
  const words = modelName.replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/)
  const first = words[0]?.[0]?.toUpperCase() ?? 'M'
  const second = (words[words.length - 1]?.[0] ?? words[0]?.[1] ?? 'x').toLowerCase()
  return `${first}${second}`
}

function playMechanicalClick(audioEnabled: boolean): void {
  /* v8 ignore next -- audio disabled or SSR guard */
  if (!audioEnabled || typeof window === 'undefined') return
  try {
    const AudioCtx = (window as unknown as { AudioContext?: typeof globalThis.AudioContext }).AudioContext
    /* v8 ignore next -- Web Audio absent in headless runtime */
    if (typeof AudioCtx !== 'function') return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(1180, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.025)
    gain.gain.setValueAtTime(0.05, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.032)
    /* v8 ignore next -- optional AudioContext.close */
    if (typeof ctx.close === 'function') void ctx.close()
  } catch {
    // Web Audio may be blocked or absent in headless browsers.
  }
}

function flattenCatalog(groups: readonly ModelBridgeGroup[]): CatalogEntry[] {
  const out: CatalogEntry[] = []
  let num = 1
  for (const g of groups) {
    for (const m of g.models) {
      out.push({
        atomicNum: String(num).padStart(2, '0'),
        symbol: derivePeriodicSymbol(m.id, m.name),
        providerId: g.id,
        providerName: g.name,
        modelId: m.id,
        modelName: m.name,
        description: m.description,
        contextWindow: m.contextWindow,
        modalities: m.inputModalities ?? ['text'],
        efforts: m.reasoning?.efforts ?? [],
        defaultEffort: m.reasoning?.defaultEffort,
      })
      num += 1
    }
  }
  return out
}

/**
 * Lazy host managing `420ms` / `<=12px` long-press arbitration on `ModelSelect`
 * and mounting the 3D Periodic Table Model Picker only when active & open.
 * Renders zero DOM/WebGL when `enabled === false` or closed.
 * @param props - Theme, locale, and module settings props.
 * @returns Periodic picker modal portal content or `null`.
 */
export function PeriodicModelPickerHost({
  enabled,
  localeCode,
  colorScheme,
  accentTone,
  reduceMotion,
  effortMemory,
}: PeriodicModelPickerHostProps) {
  const [open, setOpen] = useState(false)
  const [modelState, setModelState] = useState<ModelBridgeSnapshot | null>(null)
  const [hoveredIdx, setHoveredIdx] = useState<number>(-1)
  const [tilt, setTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [gpuDormant, setGpuDormant] = useState(false)
  const [audioEnabled, setAudioEnabled] = useState(false)

  const kbCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const kbHandleRef = useRef<PeriodicKeyboardHandle | null>(null)
  const standbyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hiddenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const suppressNextClickRef = useRef(false)
  const ignoreBackdropUntilRef = useRef(0)

  const closePicker = (): void => {
    suppressNextClickRef.current = false
    ignoreBackdropUntilRef.current = 0
    setOpen(false)
  }

  // Listen to ModelSelect state bridge & long-press trigger arbitration.
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') {
      closePicker()
      return
    }

    let pressTimer: ReturnType<typeof setTimeout> | null = null
    let releaseResetTimer: ReturnType<typeof setTimeout> | null = null
    let startX = 0
    let startY = 0
    let activeTrigger: HTMLElement | null = null

    const clearReleaseReset = (): void => {
      if (releaseResetTimer !== null) {
        clearTimeout(releaseResetTimer)
        releaseResetTimer = null
      }
    }

    const clearPress = (): void => {
      if (pressTimer !== null) {
        clearTimeout(pressTimer)
        pressTimer = null
      }
      activeTrigger = null
    }

    const openPicker = (): void => {
      document.querySelector('[data-model-selector-root]')?.dispatchEvent(
        new CustomEvent('dsh:prism:query-model-state'),
      )
      setGpuDormant(false)
      setOpen(true)
    }

    const onModelState = (ev: Event): void => {
      const detail = (ev as CustomEvent<ModelBridgeSnapshot | undefined>).detail
      /* v8 ignore next -- ignore detail-less events */
      if (detail !== undefined) setModelState(detail)
    }

    const onExplicitOpen = (): void => {
      openPicker()
    }

    const onPointerDown = (ev: PointerEvent): void => {
      if (ev.button !== 0) return
      const targetEl = ev.target as Element | null
      /* v8 ignore next -- null Event.target guard */
      const target = targetEl !== null
        ? targetEl.closest<HTMLElement>('[data-model-selector-root] [data-testid="model-selector-trigger"]')
        : null
      if (target === null) return
      if (target.getAttribute('data-locked') === '1') return

      clearPress()
      clearReleaseReset()
      suppressNextClickRef.current = false
      ignoreBackdropUntilRef.current = 0
      startX = ev.clientX
      startY = ev.clientY
      activeTrigger = target
      pressTimer = setTimeout(() => {
        pressTimer = null
        suppressNextClickRef.current = true
        ignoreBackdropUntilRef.current = Number.POSITIVE_INFINITY
        activeTrigger = null
        openPicker()
      }, PERIODIC_LONG_PRESS_MS)
    }

    const onPointerMove = (ev: PointerEvent): void => {
      /* v8 ignore next -- pressTimer active check */
      if (pressTimer === null || activeTrigger === null) return
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > PERIODIC_DRIFT_MAX_PX) {
        clearPress()
      }
    }

    const onPointerEnd = (): void => {
      clearPress()
      if (suppressNextClickRef.current || ignoreBackdropUntilRef.current > 0) {
        clearReleaseReset()
        /* v8 ignore next -- guard if backdrop already consumed before pointerup */
        if (ignoreBackdropUntilRef.current > 0) {
          ignoreBackdropUntilRef.current = Date.now() + PERIODIC_BACKDROP_IGNORE_MS
        }
        releaseResetTimer = setTimeout(() => {
          releaseResetTimer = null
          suppressNextClickRef.current = false
          /* v8 ignore next -- clear expired backdrop ignore deadline */
          if (Date.now() > ignoreBackdropUntilRef.current) ignoreBackdropUntilRef.current = 0
        }, PERIODIC_BACKDROP_IGNORE_MS)
      }
    }

    const onClickCapture = (ev: MouseEvent): void => {
      if (!suppressNextClickRef.current) return
      suppressNextClickRef.current = false
      const targetEl = ev.target as Element | null
      /* v8 ignore next -- null Event.target guard */
      const target = targetEl !== null
        ? targetEl.closest('[data-model-selector-root] [data-testid="model-selector-trigger"]')
        : null
      if (target !== null) {
        ignoreBackdropUntilRef.current = 0
        ev.preventDefault()
        ev.stopPropagation()
      }
    }

    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.altKey && ev.key.toLowerCase() === 'm') {
        const trigger = document.querySelector('[data-model-selector-root] [data-testid="model-selector-trigger"]')
        if (trigger !== null && trigger.getAttribute('data-locked') !== '1') {
          ev.preventDefault()
          openPicker()
        }
      }
    }

    document.addEventListener('dsh:prism:model-state', onModelState)
    document.addEventListener('dsh:prism:open-periodic-picker', onExplicitOpen)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('pointermove', onPointerMove, true)
    document.addEventListener('pointerup', onPointerEnd, true)
    document.addEventListener('pointercancel', onPointerEnd, true)
    document.addEventListener('click', onClickCapture, true)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      clearPress()
      clearReleaseReset()
      suppressNextClickRef.current = false
      ignoreBackdropUntilRef.current = 0
      document.removeEventListener('dsh:prism:model-state', onModelState)
      document.removeEventListener('dsh:prism:open-periodic-picker', onExplicitOpen)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('pointermove', onPointerMove, true)
      document.removeEventListener('pointerup', onPointerEnd, true)
      document.removeEventListener('pointercancel', onPointerEnd, true)
      document.removeEventListener('click', onClickCapture, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [enabled])

  const catalog = useMemo(() => flattenCatalog(modelState?.groups ?? []), [modelState?.groups])

  const keycaps: PeriodicKeycapSpec[] = useMemo(() => {
    const activeProvider = modelState?.current?.provider
    const activeModel = modelState?.current?.model
    return catalog.slice(0, 6).map((item, idx) => ({
      id: `${item.providerId}/${item.modelId}`,
      symbol: item.symbol,
      label: item.modelName,
      active: item.providerId === activeProvider && item.modelId === activeModel,
      depressed: idx === hoveredIdx,
    }))
  }, [catalog, hoveredIdx, modelState?.current])

  const kbStateRef = useRef({
    isDark: colorScheme === 'dark',
    accentTone,
    tiltX: tilt.x,
    tiltY: tilt.y,
    keycaps,
  })
  kbStateRef.current = {
    isDark: colorScheme === 'dark',
    accentTone,
    tiltX: tilt.x,
    tiltY: tilt.y,
    keycaps,
  }

  // Mount WebGL2 3D mechanical keyboard only while open, with 20s standby & 2s hidden reclaim.
  useEffect(() => {
    if (!open || !enabled) return
    const canvas = kbCanvasRef.current
    /* v8 ignore next -- ref attached while mounted */
    if (canvas === null) return

    const handle = mountPeriodicKeyboard3D(canvas, {
      reduceMotion,
      getState: () => kbStateRef.current,
    })
    kbHandleRef.current = handle
    handle.render(0.016)

    const clearTimers = (): void => {
      if (standbyTimerRef.current !== null) {
        clearTimeout(standbyTimerRef.current)
        standbyTimerRef.current = null
      }
      if (hiddenTimerRef.current !== null) {
        clearTimeout(hiddenTimerRef.current)
        hiddenTimerRef.current = null
      }
    }

    const armStandby = (): void => {
      if (standbyTimerRef.current !== null) clearTimeout(standbyTimerRef.current)
      standbyTimerRef.current = setTimeout(() => {
        standbyTimerRef.current = null
        handle.reclaim()
        setGpuDormant(true)
      }, PERIODIC_STANDBY_RECLAIM_MS)
    }

    const wakeAndArm = (): void => {
      if (handle.getDebugState().reclaimed) {
        handle.wake()
        setGpuDormant(false)
      }
      armStandby()
    }

    armStandby()

    const checkHiddenOrBlur = (): void => {
      const hidden = document.hidden || document.documentElement.getAttribute('data-ag-cs-win-blur') === '1'
      if (hidden) {
        if (hiddenTimerRef.current === null) {
          hiddenTimerRef.current = setTimeout(() => {
            hiddenTimerRef.current = null
            handle.reclaim()
            setGpuDormant(true)
          }, PERIODIC_HIDDEN_RECLAIM_MS)
        }
      } else {
        if (hiddenTimerRef.current !== null) {
          clearTimeout(hiddenTimerRef.current)
          hiddenTimerRef.current = null
        }
        wakeAndArm()
      }
    }

    const onEscape = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        closePicker()
        return
      }
      wakeAndArm()
    }

    const onActivity = (): void => {
      wakeAndArm()
    }

    const onBlur = (): void => {
      if (hiddenTimerRef.current === null) {
        hiddenTimerRef.current = setTimeout(() => {
          hiddenTimerRef.current = null
          handle.reclaim()
          setGpuDormant(true)
        }, PERIODIC_HIDDEN_RECLAIM_MS)
      }
    }

    const onFocus = (): void => {
      checkHiddenOrBlur()
    }

    document.addEventListener('visibilitychange', checkHiddenOrBlur)
    document.addEventListener('keydown', onEscape)
    document.addEventListener('pointermove', onActivity)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)

    return () => {
      clearTimers()
      document.removeEventListener('visibilitychange', checkHiddenOrBlur)
      document.removeEventListener('keydown', onEscape)
      document.removeEventListener('pointermove', onActivity)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      handle.dispose()
      kbHandleRef.current = null
    }
  }, [open, enabled, reduceMotion])

  useEffect(() => {
    if (open && !gpuDormant) {
      kbHandleRef.current?.render(0.016)
    }
  }, [open, gpuDormant, tilt, hoveredIdx, colorScheme, accentTone, keycaps])

  if (!enabled || !open) return null

  const t = (key: PrismI18nKey): string => translatePrism(localeCode, key)
  const currentSelection = modelState !== null ? modelState.current : null
  const activeEntry =
    catalog[hoveredIdx]
    ?? (currentSelection !== null
      ? catalog.find(c => c.providerId === currentSelection.provider && c.modelId === currentSelection.model)
      : undefined)
    ?? catalog[0]
  const currentEffort = modelState?.effectiveEffort ?? activeEntry?.defaultEffort ?? '—'

  const selectModelOrEffort = (
    provider: string,
    model: string,
    effort?: string,
    explicitEffort = false,
  ): void => {
    playMechanicalClick(audioEnabled)
    if (explicitEffort && effort !== undefined && effortMemory === 'on') {
      rememberModelEffort(provider, model, effort)
    }
    const root = document.querySelector('[data-model-selector-root]')
    root?.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      bubbles: true,
      detail: {
        provider,
        model,
        /* v8 ignore next -- effort optional guard */
        ...(effort === undefined ? {} : { reasoningEffort: effort }),
      },
    }))
    if (!explicitEffort) {
      closePicker()
    }
  }

  return (
    <div
      id="ag-prism-periodic-picker-root"
      className={css.backdrop}
      data-ag-prism-periodic-picker="1"
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        if (Date.now() <= ignoreBackdropUntilRef.current) {
          ignoreBackdropUntilRef.current = 0
          return
        }
        closePicker()
      }}
    >
      <div
        className={css.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t('periodicPickerTitle')}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          /* v8 ignore next -- zero-rect layout guard */
          if (rect.width > 0 && rect.height > 0) {
            setTilt({
              x: ((e.clientX - rect.left) / rect.width - 0.5) * 2,
              y: ((e.clientY - rect.top) / rect.height - 0.5) * 2,
            })
          }
        }}
      >
        <div className={css.header}>
          <div className={css.titleBlock}>
            <span className={css.title}>{t('periodicPickerTitle')}</span>
            <span className={css.subtitle}>{t('periodicPickerSubtitle')}</span>
          </div>
          <div className={css.headerActions}>
            <button
              type="button"
              className={css.toolBtn}
              aria-pressed={audioEnabled}
              onClick={() => { setAudioEnabled(v => !v) }}
            >
              <AnimatedIcon name="radar-pulse" size={13} motionLevel={reduceMotion ? 'off' : 'ultra'} />
              <span>{t('periodicPickerAudio')}</span>
            </button>
            <button
              type="button"
              className={css.toolBtn}
              data-periodic-close=""
              onClick={() => { closePicker() }}
            >
              <AnimatedIcon name="x-close" size={13} motionLevel={reduceMotion ? 'off' : 'ultra'} />
              <span>{t('periodicPickerClose')}</span>
            </button>
          </div>
        </div>

        <div className={css.stageGrid}>
          <div className={css.keyboardWrap}>
            <canvas
              ref={kbCanvasRef}
              className={css.keyboardCanvas}
              data-periodic-gl-canvas="1"
              width={560}
              height={108}
            />
            {gpuDormant && (
              <div className={css.dormantBadge} data-periodic-gpu-dormant="1">
                {t('periodicPickerGpuDormant')}
              </div>
            )}
          </div>

          <div className={css.oled} data-periodic-oled="">
            <span className={css.oledTitle}>OLED TELEMETRY</span>
            <span className={css.oledModel}>{activeEntry?.modelName ?? '—'}</span>
            <span className={css.oledMeta}>
              {`${activeEntry?.symbol ?? '--'} · ${currentEffort} · ${activeEntry?.contextWindow ? formatTelemetryTokens(activeEntry.contextWindow) : '1M'}`}
            </span>
          </div>
        </div>

        <div className={css.bentoGrid}>
          {catalog.map((item, idx) => {
            const isSelected =
              modelState?.current?.provider === item.providerId
              && modelState.current.model === item.modelId
            const parsed = parseModelBrandAndTier(`${item.modelId} ${item.modelName}`)
            const brandPath = BRAND_SVG_PATHS[parsed.brand]

            return (
              <div
                key={`${item.providerId}:${item.modelId}`}
                className={clsx(css.card, isSelected && css.cardSelected)}
                data-periodic-card={item.modelId}
                data-selected={isSelected ? 'true' : 'false'}
                onPointerEnter={() => { setHoveredIdx(idx) }}
                /* v8 ignore next -- leave index fallback */
                onPointerLeave={() => { setHoveredIdx(prev => (prev === idx ? -1 : prev)) }}
              >
                <button
                  type="button"
                  className={css.cardBtn}
                  onClick={() => {
                    selectModelOrEffort(item.providerId, item.modelId, item.defaultEffort)
                  }}
                >
                  <div className={css.cardTop}>
                    <span className={css.symbolBox}>
                      <span className={css.atomicNum}>{item.atomicNum}</span>
                      <span className={css.atomicSym}>{item.symbol}</span>
                    </span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d={brandPath} fillRule="evenodd" />
                    </svg>
                  </div>
                  <span className={css.cardName}>{item.modelName}</span>
                  <span className={css.cardGroup}>{item.providerName}</span>
                  <div className={css.badges}>
                    {item.contextWindow !== undefined && (
                      <span className={css.badge}>{formatTelemetryTokens(item.contextWindow)}</span>
                    )}
                    {item.modalities.map(mod => (
                      <span key={mod} className={css.badge}>{mod}</span>
                    ))}
                  </div>
                </button>

                {item.efforts.length > 0 && (
                  <div className={css.effortRow}>
                    {item.efforts.map((eff) => {
                      const effSelected = isSelected && modelState.effectiveEffort === eff.id
                      return (
                        <button
                          key={eff.id}
                          type="button"
                          className={clsx(css.effortPill, effSelected && css.effortPillActive)}
                          data-periodic-effort={eff.id}
                          aria-pressed={effSelected}
                          onClick={() => {
                            selectModelOrEffort(item.providerId, item.modelId, eff.id, true)
                          }}
                        >
                          {eff.name}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className={css.hint}>{t('periodicPickerHint')}</div>
      </div>
    </div>
  )
}
