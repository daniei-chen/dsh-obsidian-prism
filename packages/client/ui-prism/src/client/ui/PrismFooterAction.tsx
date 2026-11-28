/**
 * Compact Prism palette/preset quick switcher & popover registered into `sidebar.footer.action`.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { translatePrism } from '../../shared/i18n.ts'
import type { PrismPalette, PrismScenePresetId, PrismSettings } from '../../shared/schema.ts'
import { isScenePresetActive, type createPrismStore } from '../store.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { PrismWhaleEmblem } from './PrismWhaleEmblem.tsx'
import css from './PrismSettings.module.css'

/** Injected callbacks for {@link PrismFooterAction}. */
export interface PrismFooterActionInjected {
  /** Cycle to the next palette (`obsidian` -> `warm` -> `host`). */
  cyclePalette: (next: PrismPalette) => void
  /** Persist a single Prism setting key from the quick-switcher popover. */
  setField?: (<K extends keyof PrismSettings>(key: K, value: PrismSettings[K]) => void) | undefined
  /** Apply one of the 3 Scene Presets from the quick-switcher popover. */
  applyPreset?: ((preset: PrismScenePresetId) => void) | undefined
}

/** Full props for {@link PrismFooterAction}. */
export type PrismFooterActionComponentProps =
  PropsRuntime<'sidebar.footer.action'>
  & PropsStore<ReturnType<typeof createPrismStore>>
  & PrismFooterActionInjected

const PALETTE_CYCLE: readonly PrismPalette[] = ['obsidian', 'warm', 'host']

/**
 * Render the compact sidebar footer quick palette switcher and rich quick-switcher popover.
 * @param props - Composed slot props.
 * @returns Footer action control with optional fixed quick-switcher popover.
 */
export function PrismFooterAction({
  wide,
  useStore,
  cyclePalette,
  setField,
  applyPreset,
}: PrismFooterActionComponentProps) {
  const settings = useStore(s => s.settings)
  const locale = useStore(s => s.localeCode)
  const osReducedMotion = useStore(s => s.osReducedMotion)
  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion)
  const t = (key: Parameters<typeof translatePrism>[1]): string => translatePrism(locale, key)

  const [popoverOpen, setPopoverOpen] = useState(false)
  const [popoverPos, setPopoverPos] = useState<{ left: number; bottom: number }>({ left: 12, bottom: 56 })
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (navTimerRef.current !== null) clearTimeout(navTimerRef.current)
  }, [])

  useEffect(() => {
    /* v8 ignore next -- SSR document guard */
    if (!popoverOpen || typeof document === 'undefined') return

    const onPointerDown = (ev: PointerEvent): void => {
      const target = ev.target as Node | null
      if (
        target !== null
        && (wrapRef.current?.contains(target) === true || popoverRef.current?.contains(target) === true)
      ) {
        return
      }
      setPopoverOpen(false)
    }
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        setPopoverOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [popoverOpen])

  const currentIdx = Math.max(0, PALETTE_CYCLE.indexOf(settings.palette))
  const nextPalette = PALETTE_CYCLE[(currentIdx + 1) % PALETTE_CYCLE.length] as PrismPalette
  const paletteLabel = settings.palette === 'obsidian'
    ? t('paletteObsidian')
    : settings.palette === 'warm'
      ? t('paletteWarm')
      : t('paletteHost')

  const togglePopover = (): void => {
    if (!popoverOpen && wrapRef.current !== null && typeof window !== 'undefined') {
      const rect = wrapRef.current.getBoundingClientRect()
      const vw = window.innerWidth || 1024
      const vh = window.innerHeight || 768
      const left = Math.max(8, Math.min(rect.left, vw - 288))
      const bottom = Math.max(12, vh - rect.top + 8)
      setPopoverPos({ left, bottom })
    }
    setPopoverOpen(v => !v)
  }

  const openPrismSettings = (): void => {
    setPopoverOpen(false)
    /* v8 ignore next -- SSR guard */
    if (typeof document === 'undefined') return
    const existingNav = document.querySelector<HTMLElement>('[data-settings-nav-item="prism"]')
    if (existingNav !== null) {
      existingNav.click()
      return
    }
    document.querySelector<HTMLElement>('[data-settings-trigger]')?.click()
    if (navTimerRef.current !== null) clearTimeout(navTimerRef.current)
    navTimerRef.current = setTimeout(() => {
      navTimerRef.current = null
      document.querySelector<HTMLElement>('[data-settings-nav-item="prism"]')?.click()
    }, 0)
  }

  const selectPalette = (next: PrismPalette): void => {
    if (setField !== undefined) setField('palette', next)
    else cyclePalette(next)
  }

  return (
    <div
      ref={wrapRef}
      className={clsx(css.footerWrap, !wide && css.footerWrapRail)}
      data-ag-prism-root="footer"
    >
      <button
        type="button"
        className={clsx(css.footerBtn, !wide && css.footerBtnRail)}
        data-prism-footer-switcher=""
        title={t('footerTooltip')}
        aria-label={t('footerTooltip')}
        onClick={() => { cyclePalette(nextPalette) }}
      >
        <PrismWhaleEmblem
          size={15}
          logoInk={settings.enabled ? settings.logoInk : 'foreground'}
          accentTone={settings.accentTone}
        />
        {wide && <span>{settings.enabled ? paletteLabel : t('quickDisable')}</span>}
      </button>

      <button
        type="button"
        className={clsx(css.footerPopoverTrigger, !wide && css.footerPopoverTriggerRail)}
        data-prism-footer-popover-trigger=""
        aria-expanded={popoverOpen}
        aria-label={t('footerPopoverTitle')}
        title={t('footerPopoverTitle')}
        onClick={togglePopover}
      >
        <AnimatedIcon name="sliders-tune" size={wide ? 13 : 10} motionLevel={effectiveMotion} />
      </button>

      {popoverOpen && (
        <div
          ref={popoverRef}
          className={css.footerPopover}
          style={{ left: `${popoverPos.left}px`, bottom: `${popoverPos.bottom}px` }}
          role="dialog"
          aria-label={t('footerPopoverTitle')}
          data-prism-footer-popover="1"
        >
          <div className={css.footerPopoverHead}>
            <span>{t('footerPopoverTitle')}</span>
            <button
              type="button"
              className={clsx(css.segBtn, settings.enabled && css.segBtnActive)}
              data-prism-footer-enabled=""
              aria-pressed={settings.enabled}
              onClick={() => { setField?.('enabled', !settings.enabled) }}
            >
              {settings.enabled ? t('quickEnable') : t('quickDisable')}
            </button>
          </div>

          <div className={css.footerPopoverGroup}>
            <span className={css.footerPopoverLabel}>{t('footerQuickPresets')}</span>
            <div className={css.segmented}>
              {(['ultra', 'focus', 'eco'] as const).map((preset) => {
                const labelKey = preset === 'ultra' ? 'presetUltra' : preset === 'focus' ? 'presetFocus' : 'presetEco'
                const active = isScenePresetActive(settings, preset)
                return (
                  <button
                    key={preset}
                    type="button"
                    className={clsx(css.segBtn, active && css.segBtnActive)}
                    aria-pressed={active}
                    data-prism-footer-preset={preset}
                    onClick={() => { applyPreset?.(preset) }}
                  >
                    {t(labelKey)}
                  </button>
                )
              })}
            </div>
          </div>

          <div className={css.footerPopoverGroup}>
            <span className={css.footerPopoverLabel}>{t('footerQuickPalette')}</span>
            <div className={css.segmented}>
              {([
                ['obsidian', 'paletteObsidian'],
                ['warm', 'paletteWarm'],
                ['host', 'paletteHost'],
              ] as const).map(([val, key]) => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.palette === val && css.segBtnActive)}
                  data-prism-footer-palette={val}
                  onClick={() => { selectPalette(val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
            {settings.palette === 'obsidian' && (
              <div className={css.segmented}>
                {([
                  ['crystal', 'lightPresetCrystal'],
                  ['alabaster', 'lightPresetAlabaster'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.lightPreset === val && css.segBtnActive)}
                    data-prism-footer-light-preset={val}
                    onClick={() => { setField?.('lightPreset', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className={css.footerPopoverGroup}>
            <span className={css.footerPopoverLabel}>{t('footerQuickAccent')}</span>
            <div className={css.segmented}>
              {([
                ['follow', 'accentFollow'],
                ['cobalt', 'accentCobalt'],
                ['iris', 'accentIris'],
                ['amber', 'accentAmber'],
                ['mono', 'accentMono'],
              ] as const).map(([val, key]) => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.accentTone === val && css.segBtnActive)}
                  data-prism-footer-accent={val}
                  onClick={() => { setField?.('accentTone', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={css.footerPopoverGroup}>
            <span className={css.footerPopoverLabel}>{t('mascotTitle')}</span>
            <div className={css.segmented}>
              {([
                ['whale', 'mascotWhale'],
                ['off', 'mascotOff'],
              ] as const).map(([val, key]) => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.mascot === val && css.segBtnActive)}
                  data-prism-footer-mascot={val}
                  onClick={() => { setField?.('mascot', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className={css.actionBtn}
            data-prism-footer-open-studio=""
            onClick={openPrismSettings}
          >
            <AnimatedIcon name="settings-gear" size={13} motionLevel={effectiveMotion} />
            <span>{t('footerOpenStudioBtn')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
