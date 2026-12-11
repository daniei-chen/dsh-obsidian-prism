import type { PrismLocaleCode } from '../../shared/i18n.ts'

export type EffortSettingsPack = Readonly<Record<
  'motionLbl' | 'fastLbl' | 'fastHint' | 'quickLbl' | 'quickHint' | 'fullLbl' | 'fullHint'
  | 'ticksLbl' | 'hiLbl' | 'hiHint' | 'dimLbl' | 'dimHint' | 'hidLbl' | 'hidHint'
  | 'copyBtn' | 'copiedBtn' | 'resetBtn' | 'closeBtn', string>>

export const EFFORT_SETTINGS_I18N: Readonly<Record<PrismLocaleCode, EffortSettingsPack>>
export function getPack(language: string): EffortSettingsPack
