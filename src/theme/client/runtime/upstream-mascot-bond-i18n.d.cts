/** The upstream locale pack remains separate from native global settings locales. */
export type BondLocale = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'es' | 'fr' | 'de' | 'tr'
export const LOCALES: readonly BondLocale[]
export const TABLE: Readonly<Record<string, readonly string[]>>
export function normalizeLocale(locale: unknown): BondLocale
export function getStrings(locale: unknown): Record<string, string>
export function t(locale: unknown, key: string): string
