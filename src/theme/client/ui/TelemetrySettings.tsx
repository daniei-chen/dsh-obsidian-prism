import { useEffect, useState } from 'react'
import type { PrismSettings } from '../../shared/schema.ts'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import { resolveTelemetryBlockOrder, resolveTelemetryMetrics } from '../../shared/telemetry-presentation.ts'
import { minimumMetricHint } from './telemetry-settings-copy.ts'
import css from './PrismSettings.module.css'

export type TelemetryField = 'telemetryCardOrder' | 'telemetryMetrics' | 'telemetrySpeedCard'
export type SaveTelemetryField = <K extends TelemetryField>(key: K, value: PrismSettings[K], previous: PrismSettings[K]) => Promise<void>

export function TelemetrySettings({ settings, locale, nativeHost, setField, saving }: {
  settings: PrismSettings
  locale: PrismLocaleCode
  nativeHost?: boolean
  saving?: boolean
  setField: <Key extends TelemetryField>(key: Key, value: PrismSettings[Key]) => void
}) {
  const t = (key: PrismI18nKey) => translatePrism(locale, key)
  const [showMinimum, setShowMinimum] = useState(false)
  useEffect(() => { setShowMinimum(false) }, [settings.telemetryMetrics, settings.telemetryQuotaMode, settings.telemetryModule, nativeHost])
  const metrics = resolveTelemetryMetrics(settings.telemetryMetrics, settings.telemetryQuotaMode)
  const choices = [
    ...(!nativeHost ? [['auto', 'telemetryQuotaCompact'], ['five', 'homeQuota5h'], ['week', 'homeQuotaWeekly']] as const : []),
    ['speed', 'vialCardSpeedTitle'], ['ttft', 'vialCardTtft'], ['cache', 'vialChipCache'], ['tokens', 'homeKpiTokens'], ['context', 'vialCardContextWindow'],
  ] as const
  const order = resolveTelemetryBlockOrder(settings.telemetryCardOrder).join(',')
  const blockLabels = { ctx: t('vialCardContextWindow'), perf: t('vialCardSpeedTitle'), quota: t('vialModelQuotaTitle') }
  return <fieldset className={css.telemetrySettings} disabled={saving || settings.telemetryModule === 'off'}>
    <legend className={css.rowTitle}>{t('telemetryMetricsTitle')}</legend>
    <div className={css.metricChoices}>
      {choices.map(([key, label]) => <label key={key}>
        <input type="checkbox" data-prism-metric-choice={key} data-prism-setting="telemetryMetrics" data-prism-setting-value={metrics.has(key) ? key : ''} checked={metrics.has(key)} onChange={event => {
          const next = new Set(metrics)
          if (event.target.checked) next.add(key)
          else next.delete(key)
          // Preserve hidden quota preferences without counting them as visible choices.
          if (!choices.some(([choice]) => next.has(choice))) {
            setShowMinimum(true)
            return
          }
          setShowMinimum(false)
          setField('telemetryMetrics', [...next].join(','))
        }} />{t(label)}
      </label>)}
      <button type="button" className={css.actionBtn} data-prism-metrics-reset="" onClick={() => {
        setShowMinimum(false)
        setField('telemetryMetrics', '')
      }}>{t('telemetryAuto')}</button>
    </div>
    {showMinimum && <div role="alert" data-prism-metric-warning="" className={css.rowHint}>{minimumMetricHint[locale]}</div>}
    <label className={css.row}>
      <span className={css.rowTitle}>{t('telemetrySpeedCardTitle')}</span>
      <input type="checkbox" data-prism-speed-card="" data-prism-setting="telemetrySpeedCard" data-prism-setting-value={String(settings.telemetrySpeedCard)} checked={settings.telemetrySpeedCard} onChange={event => setField('telemetrySpeedCard', event.target.checked)} />
    </label>
    <label className={css.row}>
      <span className={css.rowTitle}>{t('telemetryCardOrderTitle')}</span>
      <select className={css.select} data-prism-card-order="" data-prism-setting="telemetryCardOrder" data-prism-setting-value={order} value={order} onChange={event => setField('telemetryCardOrder', event.target.value)}>
        {['ctx,perf,quota', 'ctx,quota,perf', 'perf,ctx,quota', 'perf,quota,ctx', 'quota,ctx,perf', 'quota,perf,ctx'].map(value =>
          <option key={value} value={value}>{value.split(',').map(key => blockLabels[key as keyof typeof blockLabels]).join(' · ')}</option>)}
      </select>
    </label>
  </fieldset>
}
