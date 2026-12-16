/**
 * Quick Prism toggle and Scene Preset selector registered into `settings.general.item`.
 */

import clsx from 'clsx'
import { useRef, useState } from 'react'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { translatePrism } from '../../shared/i18n.ts'
import type { PrismScenePresetId } from '../../shared/schema.ts'
import { isScenePresetActive, type createPrismStore } from '../store.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { SettingsReadinessNotice } from './SettingsReadinessNotice.tsx'
import css from './PrismSettings.module.css'

/** Injected callbacks for the General settings Prism quick row. */
export interface PrismGeneralRowInjected {
  /** Toggle Prism master switch. */
  setEnabled: (enabled: boolean) => void | Promise<void>
  /** Apply one of the 3 Scene Presets (`ultra`, `focus`, `eco`). */
  applyPreset: (preset: PrismScenePresetId) => void | Promise<void>
  retrySettings?: () => void
}

/** Full props for {@link PrismGeneralRow}. */
export type PrismGeneralRowComponentProps =
  PropsRuntime<'settings.general.item'>
  & PropsStore<ReturnType<typeof createPrismStore>>
  & PrismGeneralRowInjected

/**
 * Render the quick Prism toggle & Scene Presets row in General settings.
 * @param props - Composed slot props.
 * @returns General settings row element.
 */
export function PrismGeneralRow({ useStore, setEnabled, applyPreset, retrySettings }: PrismGeneralRowComponentProps) {
  const [saveError, setSaveError] = useState(false)
  const latestSave = useRef(0)
  const settings = useStore(s => s.settings)
  const locale = useStore(s => s.localeCode)
  const settingsStatus = useStore(s => s.settingsStatus)
  const settingsWritable = useStore(s => s.settingsWritable)
  const settingsHasConfirmedValue = useStore(s => s.settingsHasConfirmedValue)
  const settingsRetryable = useStore(s => s.settingsRetryable)
  const osReducedMotion = useStore(s => s.osReducedMotion)
  const batterySaving = useStore(s => s.batterySaving)
  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion, batterySaving)
  const t = (key: Parameters<typeof translatePrism>[1]): string => translatePrism(locale, key)

  if (settingsStatus !== 'ready') return <div className={css.generalGroup} data-ag-prism-root="general">
    <div className={css.rowLabel}><div className={css.rowTitle}>{t('quickTitle')}</div></div>
    <SettingsReadinessNotice locale={locale} status={settingsStatus} hasConfirmedValue={settingsHasConfirmedValue}
      retryable={settingsRetryable && retrySettings !== undefined} onRetry={retrySettings} />
  </div>

  if (!settingsWritable) return <div className={css.generalGroup} data-ag-prism-root="general">
    <div className={css.rowLabel}><div className={css.rowTitle}>{t('quickTitle')}</div></div>
    <p className={css.rowHint} role="status" data-prism-settings-readonly="">{t('settingsReadOnly')}</p>
  </div>

  const save = async (operation: () => void | Promise<void>): Promise<void> => {
    const ticket = ++latestSave.current
    setSaveError(false)
    try {
      await operation()
    } catch {
      if (ticket === latestSave.current) setSaveError(true)
    }
  }

  const onOpenStudio = (): void => {
    /* v8 ignore next -- SSR guard */
    if (typeof document === 'undefined') return
    document.querySelector<HTMLElement>('[data-settings-nav-item="prism"]')?.click()
  }

  return (
    <div className={css.generalGroup} data-ag-prism-root="general">
      <div className={css.rowLabel}>
        <div className={css.rowTitle}>{t('quickTitle')}</div>
        <div className={css.rowHint}>{t('quickDesc')}</div>
      </div>
      <div className={css.actionRow}>
        <button
          type="button"
          className={clsx(css.segBtn, settings.enabled && css.segBtnActive)}
          aria-pressed={settings.enabled}
          data-prism-toggle=""
          onClick={() => { void save(() => setEnabled(!settings.enabled)) }}
        >
          {settings.enabled ? t('quickEnable') : t('quickDisable')}
        </button>
        {settings.enabled && (
          <div className={css.segmented} role="group" aria-label={t('presetGroupTitle')}>
            {(['ultra', 'focus', 'eco'] as const).map((preset) => {
              const labelKey = preset === 'ultra' ? 'presetUltra' : preset === 'focus' ? 'presetFocus' : 'presetEco'
              const active = isScenePresetActive(settings, preset)
              return (
                <button
                  key={preset}
                  type="button"
                  className={clsx(css.segBtn, active && css.segBtnActive)}
                  aria-pressed={active}
                  data-active={active ? '1' : undefined}
                  data-prism-preset={preset}
                  onClick={() => { void save(() => applyPreset(preset)) }}
                >
                  {t(labelKey)}
                </button>
              )
            })}
          </div>
        )}
        <button
          type="button"
          className={css.actionBtn}
          data-prism-open-studio=""
          onClick={onOpenStudio}
        >
          <AnimatedIcon name="settings-gear" size={13} motionLevel={effectiveMotion} />
          <span>{t('quickCustomize')}</span>
        </button>
      </div>
      {saveError && <div className={css.statusMsg} role="alert">{t('operationError')}</div>}
    </div>
  )
}
