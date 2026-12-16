/**
 * Prism Studio Control Center registered into `settings.section` (`id: 'prism'`).
 * Provides 7 tabs (`appearance`, `workspace`, `thought`, `modules`, `beta`, `config`,
 * `all`) with Scene Presets + active highlighting, Live Interactive Preview Card,
 * 4 Palettes + Follow Host, 5 Accents, Corners, Ambient/Aura, Performance/Motion,
 * Fonts (+ local font picker, clear buttons & CSS sanitizer feedback), upstream pixel
 * companion roster and casting stage, Thought Translator Workbench, Beta Lab, Config & About
 * (sanitized JSON Export/Download &
 * File/Paste Import/Reset, companion attribution, upstream MIT credits, and
 * GPL-3.0 Section 7 attribution to Obsidian Prism / @RMvdesi).
 */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import {
  CHAT_FONT_PRESETS,
  CODE_FONT_PRESETS,
  resolveChatFontStack,
  resolveCodeFontStack,
} from '../../shared/fonts.ts'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import {
  hasInvalidThoughtProxyControlChars,
  isKeylessAllowedEndpoint,
  validateThoughtEndpointUrl,
  validateThoughtProxyUrl,
} from '../../shared/thought-endpoint-policy.ts'
import { useCustomFontEditor, type PreviewFont } from './useCustomFontEditor.ts'
import { FONT_SETTINGS_COPY } from '../../shared/font-settings-copy.ts'
import { appearanceKeywords, searchableInScheme } from './appearance-search.ts'
import { modifiedValues } from './modified-settings.ts'
import { FontSaveControl } from './FontSaveControl.tsx'
import { sanitizeHumanErrorText } from '../../shared/human-error.ts'
import { motionOverrideHints } from './motion-override-hints.ts'
import { APPEARANCE_WALLPAPER_COPY } from './appearance-wallpaper-copy.ts'
import { EXTENSION_COPY } from '../../shared/settings-extension-copy.ts'
import { PRISM_RELEASE } from '../../shared/prism-release.ts'
import {
  MAX_CONFIG_IMPORT_BYTES,
  DEFAULT_PRISM_SETTINGS,
  PRISM_LANGUAGES,
  PRISM_HABITAT_MODES,
  encodePrismMascotRoster,
  parsePrismMascotRoster,
  sanitizePrismKeyVal,
  type ConfigImportResult,
  type ExportedThoughtConfig,
  type PrismScenePresetId,
  type PrismMascotRoster,
  type PrismSettings,
} from '../../shared/schema.ts'
import { createMascotCastingStage, getMascotStageDependencies, type UpstreamMascotCastingStage } from '../runtime/upstream-dual-mascot-rig.js'
import { mascotCodexLabel, watchMascotProgress, type MascotCodexLoader } from '../runtime/mascot-codex.ts'
import { MascotRoster, rosterSearchItems } from './MascotRoster.tsx'
import { mascotRosterCopy } from './mascot-roster-copy.ts'
import { MascotLiteStage } from './MascotLiteStage.tsx'
import type { MascotStageModule } from '../deferred/mascot-stage.ts'
import type { MascotStagePanel } from '../runtime/upstream-mascot-stage-panel.cjs'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS, WALLPAPER_OPTICS_KEYS, type WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { computeWallpaperMediaKey, isWallpaperRecipeKey, resolveWallpaperResetField, WALLPAPER_FIELD_DEFAULTS, WALLPAPER_SMART_PRESET, type WallpaperResetField } from '../../shared/wallpaper-recipes.ts'
import type { WallpaperVisualField } from '../runtime/wallpaper-visual-preview.ts'
import { WallpaperVisualSlider } from './WallpaperOpacitySlider.tsx'
import { WALLPAPER_RESET_PRESET_LABEL } from '../../shared/wallpaper-reset-copy.ts'
import { wallpaperOpticalPresetPatch } from '../../shared/wallpaper-optical-presets.ts'
import { WallpaperOpticsControls } from './WallpaperOpticsControls.tsx'
import { WallpaperSelectionSummary, type WallpaperSelection } from './WallpaperSelectionSummary.tsx'
import { readWallpaperRuntimeStatus, parseWallpaperRuntimeStatus, WALLPAPER_RUNTIME_STATUS_EVENT, type WallpaperRuntimeStatus } from '../../shared/wallpaper-runtime-status.ts'
import { WALLPAPER_CARD_COPY, wallpaperCardError } from './wallpaper-card-copy.ts'
import { WallpaperGallery, type WallpaperGalleryBuiltinId, type WallpaperGalleryLibrary } from './WallpaperGallery.tsx'
import { readWallpaperWorkshopFilter, type WallpaperWorkshopFilter } from '../../shared/wallpaper-workshop.ts'
import { isOfficialSnowSeason } from '../runtime/antigravity-seasonal.js'
import { isScenePresetActive, type createPrismStore } from '../store.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { PrismWhaleEmblem } from './PrismWhaleEmblem.tsx'
import { SettingsReadinessNotice } from './SettingsReadinessNotice.tsx'
import { TelemetrySettings } from './TelemetrySettings.tsx'
import { EnhancerSettings } from './EnhancerSettings.tsx'
import { enhancerCopy } from './enhancer-settings-copy.ts'
import { RuntimeSettings } from './RuntimeSettings.tsx'
import { runtimeSettingsCopy } from './runtime-settings-copy.ts'
import { NativeStorageSettings } from './NativeStorageSettings.tsx'
import { CustomCssSettings } from './CustomCssSettings.tsx'
import { accentsEnabled, assetsEnabled, readAssets, type ApplyAppearanceGroup, type AppearanceGroup } from '../runtime/appearance-groups.ts'
import { computeConvAuraOptics } from '../runtime/conv-aura-controller.ts'
import { appearanceGroups } from './appearance-group-copy.ts'
import { NativeTypographySettings, type NativeTypographyActions, type NativeTypographyDrafts } from './NativeTypographySettings.tsx'
import type { NativeAppearance } from '../../shared/native-appearance.ts'
import { PrismReleaseCard, type PrismReleaseActions } from './PrismPluginTab.tsx'
import { callPrismApi } from '../runtime/prism-api.ts'
import { probeThoughtConversation, type ThoughtConversationProbeState } from '../runtime/thought-conversation-probe.ts'
import type { LocalFontQueryResult } from '../runtime/font-customizer.ts'
import type { RunPrismSettingsOperation, PrismSettingsRevisionCallbacks } from '../runtime/settings-mutation-lane.ts'
import type { PrismServiceArea } from '../runtime/settings-window-sync.ts'
import type { PrismServiceSettingsRevisions, PrismServiceRevisionBaseline } from '../runtime/service-settings-revisions.ts'
import css from './PrismSettings.module.css'

/** Injected business callbacks for {@link PrismSettingsSection}. */
export interface PrismSettingsInjected extends PrismSettingsRevisionCallbacks {
  openWallpaperHud?: (() => Promise<void>) | undefined
  wallpaperReturn?: (() => void) | undefined
  previewWallpaperVisual?: ((field: WallpaperVisualField, value: number) => (() => void) | undefined) | undefined
  /** Optional native chunk loader; receives this client's private Bond dependencies. */
  loadMascotCodex?: MascotCodexLoader
  /** Optional beta.10 casting theater; its full upstream panel is fetched on explicit use. */
  loadMascotStage?: () => Promise<MascotStageModule>
  /** The native catalog does not provide Antigravity quota data. */
  nativeHost?: boolean | undefined
  /** Live native Harness theme preference supplied by the theme service. */
  hostThemePreference?: string | undefined
  /** Change the native theme preference without writing Prism settings. */
  setHostTheme?: ((preference: 'light' | 'dark' | 'system') => void | Promise<void>) | undefined
  nativeAppearance?: NativeAppearance | undefined
  nativeTypography?: NativeTypographyActions | undefined
  applyAppearanceGroup?: ApplyAppearanceGroup
  /** Distribution version supplied by an external plugin package. */
  pluginVersion?: string | undefined
  /** Direct update operations supplied by the owning Harness package manager. */
  pluginUpdates?: PrismReleaseActions | undefined
  /** Plugin-owned mutation lane shared across settings remounts; its signal ends only on plugin disposal. */
  runSettingsOperation: RunPrismSettingsOperation
  /** Persist a single Prism setting key. */
  setField: <K extends keyof PrismSettings>(key: K, value: PrismSettings[K]) => void | Promise<void>
  /** Apply one of the 3 Scene Presets. */
  applyPreset: (preset: PrismScenePresetId) => void | Promise<void>
  /** Build sanitized export JSON string (secrets redacted). */
  exportConfig: (thought?: ExportedThoughtConfig) => string
  /** Validate and import JSON config string. */
  importConfig: (jsonText: string) => Promise<ConfigImportResult>
  /** Reset all Prism settings back to defaults. */
  resetDefaults: (signal?: AbortSignal) => Promise<void>
  /** Query local fonts with native status, or accept a prefiltered list from an injected provider. */
  previewFont?: PreviewFont
  loadLocalFonts: () => Promise<LocalFontQueryResult | string[]>
  retrySettings?: () => void
}

/** Full props for {@link PrismSettingsSection}. */
export type PrismSettingsSectionComponentProps =
  PropsRuntime<'settings.section'>
  & PropsStore<ReturnType<typeof createPrismStore>>
  & PrismSettingsInjected

type TabId = 'appearance' | 'workspace' | 'thought' | 'modules' | 'beta' | 'config' | 'all'
type FontRole = 'chat' | 'code'
type FontQueryFeedback = LocalFontQueryResult | { status: 'loading'; families: string[] }
const SETTINGS_TABS = [
  ['appearance', 'tabAppearance', 'sun-moon'],
  ['workspace', 'tabWorkspace', 'sliders-tune'],
  ['thought', 'tabThought', 'sparkles-pen'],
  ['modules', 'tabModules', 'layers-stack'],
  ['beta', 'tabBeta', 'zap-bolt'],
  ['config', 'tabConfig', 'settings-gear'],
  ['all', 'tabAll', 'more-horizontal'],
] as const
type ThoughtStylePresetValue = 'technical' | 'concise' | 'custom'
type ConfigSnapshotSummary = { id: string; createdAt: string; reason: string; bytes: number }
type ConfigSnapshotPreview = ConfigSnapshotSummary & { settings: Record<string, unknown> }
type ConfigSnapshotDiff = { changed?: Array<{ key: string }>; added?: Array<{ key: string }>; removed?: Array<{ key: string }>; hasChanges?: boolean }

const SNAPSHOT_COPY: Record<PrismLocaleCode, readonly string[]> = {
  'zh-CN': ['配置快照', '创建快照', '选择快照', '对比当前配置', '预览', '恢复快照', '暂无快照', '配置没有变化', '恢复此快照？当前配置会先自动保存为恢复前快照。'],
  'zh-TW': ['設定快照', '建立快照', '選擇快照', '比較目前設定', '預覽', '還原快照', '尚無快照', '設定沒有變更', '還原此快照？目前設定會先自動儲存為還原前快照。'],
  en: ['Settings snapshots', 'Create snapshot', 'Choose a snapshot', 'Compare with current', 'Preview', 'Restore snapshot', 'No snapshots yet', 'No setting changes', 'Restore this snapshot? The current settings will be saved as a pre-restore snapshot first.'],
  ja: ['設定スナップショット', '作成', 'スナップショットを選択', '現在の設定と比較', 'プレビュー', '復元', 'スナップショットはありません', '変更はありません', '復元しますか？現在の設定を先に保存します。'],
  ko: ['설정 스냅샷', '스냅샷 만들기', '스냅샷 선택', '현재 설정과 비교', '미리 보기', '스냅샷 복원', '스냅샷 없음', '변경 사항 없음', '복원할까요? 현재 설정을 먼저 저장합니다.'],
  es: ['Instantáneas de ajustes', 'Crear instantánea', 'Elegir instantánea', 'Comparar con los actuales', 'Vista previa', 'Restaurar', 'Aún no hay instantáneas', 'Sin cambios', '¿Restaurar? Primero se guardará una instantánea actual.'],
  fr: ['Instantanés des réglages', 'Créer un instantané', 'Choisir un instantané', 'Comparer aux réglages actuels', 'Aperçu', 'Restaurer', 'Aucun instantané', 'Aucun changement', 'Restaurer ? Les réglages actuels seront enregistrés avant.'],
  de: ['Einstellungsschnappschüsse', 'Schnappschuss erstellen', 'Schnappschuss wählen', 'Mit aktuellen vergleichen', 'Vorschau', 'Wiederherstellen', 'Noch keine Schnappschüsse', 'Keine Änderungen', 'Wiederherstellen? Die aktuellen Einstellungen werden vorher gespeichert.'],
  tr: ['Ayar anlık görüntüleri', 'Anlık görüntü oluştur', 'Anlık görüntü seç', 'Mevcut ayarlarla karşılaştır', 'Önizle', 'Geri yükle', 'Henüz anlık görüntü yok', 'Değişiklik yok', 'Geri yüklensin mi? Önce mevcut ayarlar kaydedilecek.'],
}

type SearchParent = 'sidebarRestyle' | 'composerRestyle'
interface SearchableSetting { key: keyof PrismSettings; label: string; modified: boolean; target?: string; blockedBy?: SearchParent }
// Obsidian Prism beta.10 dock-shell.js:87, dock-host-trigger.js:145–150 (GPL-3.0-only).
// Keep the child as the result and reset target, but navigate to its blocking switch.
function blockedSearchParent(key: keyof PrismSettings, settings: PrismSettings): SearchParent | undefined {
  if (!settings.sidebarRestyle && (key === 'sidebarCompact' || key === 'sidebarNavFold')) return 'sidebarRestyle'
  if (!settings.composerRestyle && key === 'placeholderStyle') return 'composerRestyle'
}
const resultKey = (field: SearchableSetting): string => field.target ? `${field.key}:${field.target}` : field.key
interface SettingsSearchTree {
  fields: Array<Omit<SearchableSetting, 'modified' | 'blockedBy'>>
  rows: Map<HTMLElement, Set<string>>
  fieldRows: Map<keyof PrismSettings, HTMLElement>
  destinations: Set<string>
}
const SETTING_SELECTOR = '[data-prism-setting]'
const SETTING_LABEL_SELECTOR = `.${css.rowTitle},.${css.rowHint},legend`
type ThoughtProxyModeValue = 'auto' | 'custom' | 'direct'

type ProfileDestination = { kind: 'select'; id: string } | { kind: 'copy' | 'new' }
  | { kind: 'manage'; action: 'deleteProfileId' | 'disableProfileId' | 'enableProfileId' | 'undoProfileToken'; value: string }

// The upstream Dock removes invisible paste artifacts at field boundaries.
const profileText = (value: string): string => value.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()

function safeStatusError(value: unknown, fallback: string): string {
  const raw = value instanceof Error ? value.message : typeof value === 'string' ? value : ''
  return sanitizeHumanErrorText(raw) || fallback
}

interface ThoughtProfileSummary {
  id: string
  name: string
  baseUrl: string
  maskedApiKey: string
  hasApiKey: boolean
  model: string
  protocol?: 'openai-compat' | 'gemini' | 'anthropic'
  enabled?: boolean
}

interface DiagnosticBranch {
  ok?: boolean
  status?: number
  reason?: string
  skipped?: boolean
  catalog?: 'listed' | 'unlisted' | 'empty' | 'unknown'
}

interface ThoughtDiagnosticView {
  mode: 'ai' | 'machine'
  status?: number
  latency?: number
  proxy?: ThoughtProxyModeValue
  result: PrismI18nKey | 'OK'
  hint?: PrismI18nKey
}

// Display only the selected branch. Never render provider response bodies,
// request URLs or model IDs from a diagnostic in the settings panel.
function diagnosticView(mode: 'ai' | 'machine', branch?: DiagnosticBranch): ThoughtDiagnosticView {
  const code = branch?.status
  const status = typeof code === 'number' && Number.isInteger(code) && code >= 100 && code <= 599 ? code : undefined
  if (!branch?.ok || branch.skipped) {
    const setup = ['no-profile', 'profile-unavailable', 'missing-model', 'invalid-protocol'].includes(branch?.reason ?? '')
    const hint = mode === 'machine' ? 'thoughtDiagRetry' : setup ? 'thoughtDiagSetup'
      : status === 401 || status === 403 ? 'thoughtDiagAuth'
      : status === 429 || (status && status >= 500) ? 'thoughtDiagRetry' : 'thoughtDiagEndpoint'
    return { mode, status, result: 'operationError', hint }
  }
  if (mode === 'machine') return { mode, status, result: 'OK' }
  const result = branch.catalog === 'listed' ? 'thoughtDiagListed' : branch.catalog === 'unlisted' ? 'thoughtDiagUnlisted'
    : branch.catalog === 'empty' ? 'thoughtDiagEmpty' : 'thoughtDiagUnknown'
  return { mode, status, result, hint: 'thoughtDiagTestHint' }
}

interface ProfileBindings {
  thought: string
  suggester: string
  promptEnhancer: string
}

interface ThoughtRpcState {
  profileBindings?: ProfileBindings
  cacheSize?: number
  translationModels?: Record<string, string>
  ok?: boolean
  revision?: string
  lastMutationId?: string
  code?: string
  importedProfilesNeedingKeys?: number
  activeProfileId?: string
  profiles?: ThoughtProfileSummary[]
  stylePreset?: ThoughtStylePresetValue
  customPrompt?: string
  proxyMode?: ThoughtProxyModeValue
  proxyUrl?: string
  translateToolSummaries?: boolean
  translateTitles?: boolean
  models?: string[]
  translatedText?: string
  latencyMs?: number
  summary?: string
  machine?: DiagnosticBranch
  ai?: DiagnosticBranch
  error?: string
  bindingStatus?: string
  undoToken?: string
  restored?: boolean
}

interface SuggesterRpcState {
  ok?: boolean
  revision?: string
  lastMutationId?: string
  code?: string
  enabled?: boolean
  ttlMinutes?: number
  activeProfileId?: string
  modelsByProfile?: Record<string, string>
  profiles?: ThoughtProfileSummary[]
  models?: string[]
  suggestion?: string
  cacheSize?: number
  latencyMs?: number
  model?: string
  reason?: string
  error?: string
  bindingStatus?: string
}

interface WallpaperRpcState extends Partial<WallpaperOptics> {
  configLoadError?: string
  ok?: boolean
  revision?: string
  lastMutationId?: string
  code?: string
  cancelled?: boolean
  enabled?: boolean
  mediaPath?: string
  path?: string
  mediaType?: '' | 'image' | 'video'
  opacity?: number
  blurPx?: number
  dimOverlay?: number
  convOverlay?: number | null
  fit?: 'cover' | 'contain'
  pauseOnBlur?: boolean
  mediaRecipes?: unknown
  liveScene?: unknown
  restoreLiveScene?: boolean
  library?: WallpaperGalleryLibrary
  steamRoot?: string
  steamFilter?: WallpaperWorkshopFilter
  steamArtworkId?: string
  steamSceneId?: string | null
  activeRecentId?: string
  undoToken?: string
  expiresAt?: number
  restored?: boolean
  error?: string
}

type SuggesterConfigPatch = Pick<SuggesterRpcState, 'enabled' | 'ttlMinutes' | 'activeProfileId'> & { profileId?: string; model?: string }
type WallpaperConfigPatch = Partial<WallpaperOptics> & Pick<WallpaperRpcState, 'enabled' | 'mediaPath' | 'opacity' | 'blurPx' | 'dimOverlay' | 'convOverlay' | 'fit' | 'pauseOnBlur'>
type WallpaperMutationAction = 'set-config' | 'pick-media' | 'clear-media' | 'select-recent' | 'toggle-favorite' | 'remove-recent' | 'restore-recent'
  | 'reset-optics-field' | 'reset-media-preset' | 'authorize-steam' | 'select-steam' | 'bake-scene' | 'switch-scene-mode' | 'apply-baked-scene'

function readWallpaperGalleryLibrary(value: unknown): WallpaperGalleryLibrary | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as { recent?: unknown; favorites?: unknown }
  const recent = Array.isArray(raw.recent) ? raw.recent.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const candidate = item as Partial<WallpaperGalleryLibrary['recent'][number]>
    if (typeof candidate.id !== 'string' || typeof candidate.path !== 'string' || typeof candidate.name !== 'string') return []
    if (candidate.kind !== 'image' && candidate.kind !== 'video') return []
    return [{
      id: candidate.id,
      path: candidate.path,
      kind: candidate.kind,
      name: candidate.name,
      addedAt: typeof candidate.addedAt === 'number' && Number.isFinite(candidate.addedAt) ? candidate.addedAt : 0,
    }]
  }) : []
  const favorites = Array.isArray(raw.favorites)
    ? raw.favorites.filter((item): item is string => typeof item === 'string')
    : []
  return { recent, favorites }
}
type SettingsArea = 'thought' | 'suggester' | 'wallpaper' | 'config' | 'beta'
type SettingsTicket = Partial<Record<SettingsArea, { version: number; operation: number }>>
type BetaArea = 'suggester' | 'wallpaper'
interface BetaFieldState {
  revision: PrismServiceRevisionBaseline | undefined
  version: number
  dirty: boolean
  pending: boolean
  uncertain: boolean
}
type BetaSnapshot = ReadonlyMap<string, number>
type BetaSubmission = Map<string, { version: number; dirtyBefore: boolean; retainDraft: boolean }>

interface SettingsOperationOwner {
  revisions: Pick<PrismServiceSettingsRevisions, 'capture' | 'beginRead' | 'acceptRead' | 'beginWrite' | 'commit' | 'conflict'>
  thoughtDraftRevision: PrismServiceRevisionBaseline | undefined
  active: boolean
  tail: Promise<void> | undefined
  versions: Record<SettingsArea, number>
  latest: Record<SettingsArea, number>
  dirty: Record<SettingsArea, boolean>
  confirmedThought: ThoughtRpcState | undefined
  confirmedSuggester: SuggesterRpcState | undefined
  confirmedWallpaper: WallpaperRpcState | undefined
  fields: Record<BetaArea, Map<string, BetaFieldState>>
  profile: { id: string }
}

const ACCENT_DOT_COLORS: Readonly<Record<PrismSettings['accentTone'], string>> = {
  follow: 'linear-gradient(135deg, #4285F4, #9B72CB, #EA4335)',
  cobalt: '#4D6BFE',
  iris: '#8B5CF6',
  amber: '#F2B84B',
  mono: '#94A3B8',
}

const UPSTREAM_MIT_CREDITS = [
  '0DNANCY — Optical UI & Motion Suite (MIT; see THIRD_PARTY_NOTICES.md)',
  'ATtacK030130/antigrative-dashboard (v0.9.1, MIT)',
  'LLYSH-HANNARI — Effort Slider Suite (MIT; see THIRD_PARTY_NOTICES.md)',
  'yiheng8023/antigravity-chinese (v3.3.63, MIT)',
  'wp3171216237/dsh-TUI (MIT)',
] as const

function validateThoughtProxyDraft(rawProxy: string, savedMaskedProxy: string): { ok: true } | { ok: false; error: string } {
  if (hasInvalidThoughtProxyControlChars(rawProxy)) return { ok: false, error: 'Invalid proxy URL' }
  const trimmed = rawProxy.trim()
  if (trimmed === '' || (savedMaskedProxy !== '' && trimmed === savedMaskedProxy)) return { ok: true }
  if (/^[a-z][a-z0-9+.-]*:\/\/\*\*\*@/i.test(trimmed)) return { ok: false, error: 'Invalid proxy credentials' }
  const checked = validateThoughtProxyUrl(rawProxy)
  return checked.ok ? { ok: true } : { ok: false, error: checked.error }
}
const THOUGHT_NO_BODY_COPY: Record<PrismLocaleCode, string> = {
  'zh-CN': '当前会话或所选模型未向界面输出可展开的思考正文（仅显示状态/耗时），因此没有可翻译的思考正文；工具步骤摘要与会话标题翻译仍正常工作。',
  'zh-TW': '目前工作階段或所選模型未向介面輸出可展開的思考正文（僅顯示狀態及耗時），因此沒有可翻譯的思考正文；工具步驟摘要與工作階段標題翻譯仍正常運作。',
  en: 'This conversation or selected model does not output expandable thought body text (only status/duration is shown), so there is no thought body to translate; tool step summary and conversation title translation still work normally.',
  ja: '現在の会話または選択中のモデルは展開可能な思考本文を画面に出力していません（状態と所要時間のみ表示）。翻訳対象の思考本文はありませんが、ツール手順の要約と会話タイトルの翻訳は引き続き動作します。',
  ko: '현재 대화 또는 선택한 모델이 화면에 펼칠 수 있는 사고 본문을 출력하지 않습니다(상태 및 소요 시간만 표시). 번역할 사고 본문은 없지만 도구 단계 요약과 대화 제목 번역은 계속 정상적으로 작동합니다.',
  es: 'Esta conversación o el modelo seleccionado no muestra texto desplegable de pensamiento en la interfaz (solo estado y duración), por lo que no hay texto de pensamiento para traducir; la traducción de resúmenes de herramientas y títulos sigue funcionando normalmente.',
  fr: 'Cette conversation ou le modèle sélectionné n’affiche pas de texte de réflexion dépliable dans l’interface (seuls l’état et la durée apparaissent) ; il n’y a donc aucun texte de réflexion à traduire. La traduction des résumés d’outils et des titres continue de fonctionner normalement.',
  de: 'Diese Unterhaltung oder das gewählte Modell gibt keinen aufklappbaren Denktext in der Oberfläche aus (nur Status/Dauer sichtbar), sodass kein Denktext zum Übersetzen vorliegt; die Übersetzung von Tool-Schritt-Zusammenfassungen und Gesprächstiteln funktioniert weiterhin normal.',
  tr: 'Bu sohbet veya seçili model arayüze genişletilebilir düşünce metni çıktısı vermediğinden (yalnızca durum/süre görünür) çevrilecek düşünce metni yoktur; araç adımı özetleri ve sohbet başlığı çevirisi normal şekilde çalışmaya devam eder.',
}

/**
 * Render the 7-tab Prism Studio Control Center settings section.
 * @param props - Composed slot props.
 * @returns Prism settings section tree.
 */
export function PrismSettingsSection({
  useStore,
  nativeHost = false,
  pluginVersion,
  pluginUpdates,
  hostThemePreference,
  setHostTheme,
  nativeAppearance,
  nativeTypography,
  applyAppearanceGroup,
  runSettingsOperation,
  captureServiceRevision,
  beginServiceRead,
  acceptServiceRead,
  beginServiceWrite,
  commitServiceWrite,
  conflictServiceWrite,
  setField: persistField,
  applyPreset: persistPreset,
  exportConfig,
  importConfig,
  resetDefaults,
  loadLocalFonts,
  previewFont,
  loadMascotCodex,
  loadMascotStage,
  openWallpaperHud,
  wallpaperReturn,
  previewWallpaperVisual,
  retrySettings,
  close,
}: PrismSettingsSectionComponentProps) {
  const settings = useStore(s => s.settings)
  const locale = useStore(s => s.localeCode)
  const hostLocale = useStore(s => s.hostLocaleCode)
  const settingsStatus = useStore(s => s.settingsStatus)
  const settingsWritable = useStore(s => s.settingsWritable)
  const settingsHasConfirmedValue = useStore(s => s.settingsHasConfirmedValue)
  const settingsRetryable = useStore(s => s.settingsRetryable)
  const settingsLocked = settingsStatus !== 'ready' || !settingsWritable
  const extension = EXTENSION_COPY[locale]
  const colorScheme = useStore(s => s.colorScheme)
  const osReducedMotion = useStore(s => s.osReducedMotion)
  const batterySaving = useStore(s => s.batterySaving)
  const serviceRevision = useStore(s => s.serviceRevision)
  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion, batterySaving)
  const nativeThemePreference = hostThemePreference === 'light' || hostThemePreference === 'dark' ? hostThemePreference : 'system'
  const castingPaused = !settings.enabled || effectiveMotion === 'off'
  const [tab, setTab] = useState<TabId>(wallpaperReturn ? 'beta' : 'appearance')
  const [settingsQuery, setSettingsQuery] = useState('')
  // Obsidian Prism beta.10 dock-shell.js:131–135,147–153 (GPL-3.0-only).
  // Do not mount All or change the search results for an intermediate IME syllable.
  const searchInput = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const [searchDraft, setSearchDraft] = useState<string>()
  const [activeResult, setActiveResult] = useState<string>()
  const commitQuery = (value: string): void => {
    setSearchDraft(undefined)
    setSettingsQuery(value)
    setActiveResult(undefined)
    if (value.trim()) setTab('all')
  }
  const [modifiedOnly, setModifiedOnly] = useState(false)
  const [groupPending, setGroupPending] = useState<AppearanceGroup>()
  const [collapsed, setCollapsed] = useState<Partial<Record<AppearanceGroup, boolean>>>({})
  const [visualTitle, visualDescription, assetsTitle, assetsDescription] = appearanceGroups[locale]
  const assets = readAssets(settings.customCss, nativeAppearance?.fontFamilies)
  const visualOn = accentsEnabled(settings)
  const assetsOn = assetsEnabled(assets)
  const [searchTree, setSearchTree] = useState<SettingsSearchTree | null>(null)
  const sectionRef = useRef<HTMLDivElement | null>(null)
  const settingsContentRef = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!wallpaperReturn) return
    if (tab !== 'beta') { setTab('beta'); return }
    const button = sectionRef.current?.querySelector<HTMLButtonElement>('[data-prism-wallpaper-hud-open]')
    if (!button) return
    const frame = requestAnimationFrame(() => {
      if (!button.isConnected) return
      button.focus({ preventScroll: true })
      button.scrollIntoView({ block: 'center', behavior: 'instant' })
      wallpaperReturn()
    })
    return () => cancelAnimationFrame(frame)
  }, [wallpaperReturn, tab, settingsStatus, settingsHasConfirmedValue])
  const searchFocusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const searchFocusRow = useRef<HTMLElement | null>(null)
  const pendingSearchFocus = useRef<{ child: keyof PrismSettings; parent: SearchParent } | null>(null)
  const tabGroupId = useId()
  const tabButtons = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({})
  const [jsonBuffer, setJsonBuffer] = useState('')
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const [configSnapshots, setConfigSnapshots] = useState<ConfigSnapshotSummary[]>([])
  const [configSnapshotId, setConfigSnapshotId] = useState('')
  const [configSnapshotPreview, setConfigSnapshotPreview] = useState<ConfigSnapshotPreview | null>(null)
  const [configSnapshotDiff, setConfigSnapshotDiff] = useState<ConfigSnapshotDiff | null>(null)
  const [configSnapshotStatus, setConfigSnapshotStatus] = useState('')
  const [configSnapshotBusy, setConfigSnapshotBusy] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const saveFeedbackVersion = useRef(0)
  const [localFonts, setLocalFonts] = useState<string[]>([])
  const [fontQueryFeedback, setFontQueryFeedback] = useState<Record<FontRole, FontQueryFeedback | null>>({ chat: null, code: null })
  const [fontQueryPending, setFontQueryPending] = useState<FontRole | null>(null)
  const nativeFontDrafts = useRef<NativeTypographyDrafts>({})
  const fontQueryRequest = useRef<symbol | null>(null)
  const fontResetPending = useRef<Record<FontRole, symbol | null>>({ chat: null, code: null })
  const fontResetPreview = useRef<Record<FontRole, (() => void) | undefined>>({ chat: undefined, code: undefined })
  const [thoughtProfiles, setThoughtProfiles] = useState<ThoughtProfileSummary[]>([])
  const [thoughtActiveProfileId, setThoughtActiveProfileId] = useState('')
  const [profileBindings, setProfileBindings] = useState<ProfileBindings>()
  const [thoughtProfileName, setThoughtProfileName] = useState('')
  const [thoughtBaseUrl, setThoughtBaseUrl] = useState('')
  const [thoughtApiKey, setThoughtApiKey] = useState('')
  const [thoughtMaskedApiKey, setThoughtMaskedApiKey] = useState('')
  const [thoughtHasApiKey, setThoughtHasApiKey] = useState(false)
  const [thoughtModel, setThoughtModel] = useState('')
  const [translationModels, setTranslationModels] = useState<Record<string, string>>({})
  const [translationDrafts, setTranslationDrafts] = useState<Record<string, string>>({})
  const translationBaselines = useRef(new Map<string, PrismServiceRevisionBaseline>())
  const translationProfile = thoughtProfiles.find(p => p.id === thoughtActiveProfileId && p.enabled !== false)
  const savedModel = Object.hasOwn(translationModels, thoughtActiveProfileId) ? translationModels[thoughtActiveProfileId] : ''
  const translationDraft = Object.hasOwn(translationDrafts, thoughtActiveProfileId) ? translationDrafts[thoughtActiveProfileId] : savedModel
  const translationLabel = {
    'zh-CN':'翻译专用模型', 'zh-TW':'翻譯專用模型', en:'Translation-only model', ja:'翻訳専用モデル', ko:'번역 전용 모델',
    es:'Modelo solo para traducción', fr:'Modèle de traduction', de:'Modell nur für Übersetzungen', tr:'Çeviriye özel model',
  }[locale]
  const copy = enhancerCopy[locale]
  const [thoughtProtocol, setThoughtProtocol] = useState<'openai-compat' | 'gemini' | 'anthropic'>('openai-compat')
  const [thoughtModels, setThoughtModels] = useState<string[]>([])
  const [modelFilter, setModelFilter] = useState('')
  const modelQuery = modelFilter.trim().toLowerCase()
  const filteredModels = modelQuery ? thoughtModels.filter(id => id.toLowerCase().includes(modelQuery)) : thoughtModels
  const [profileDestination, setProfileDestination] = useState<ProfileDestination>()
  const [leavingProfile, setLeavingProfile] = useState(false)
  const stayButton = useRef<HTMLButtonElement>(null)
  const profileSelector = useRef<HTMLSelectElement>(null)
  const profileNameInput = useRef<HTMLInputElement>(null)
  const profileKeyInput = useRef<HTMLInputElement>(null)
  const [invalidKey, setInvalidKey] = useState(false)
  const [keyVisible, setKeyVisible] = useState(false)
  const [keyFeedback, setKeyFeedback] = useState<'copied' | 'failed'>()
  const copyEpoch = useRef(0)
  const shortcutSave = useRef<Promise<void> | undefined>(undefined)
  useLayoutEffect(() => {
    setInvalidKey(false)
    setKeyFeedback(undefined)
    setKeyVisible(false)
    return () => { copyEpoch.current++ }
  }, [thoughtActiveProfileId, thoughtApiKey, thoughtBaseUrl, tab])
  useEffect(() => {
    if (keyFeedback === undefined) return
    const timer = window.setTimeout(() => setKeyFeedback(undefined), 1500)
    return () => window.clearTimeout(timer)
  }, [keyFeedback])
  const copyDraftKey = async () => {
    const key = profileText(thoughtApiKey)
    if (!key) return
    const epoch = ++copyEpoch.current
    setKeyFeedback(undefined)
    try {
      await navigator.clipboard.writeText(key)
      if (epoch === copyEpoch.current) setKeyFeedback('copied')
    } catch {
      if (epoch === copyEpoch.current) setKeyFeedback('failed')
    }
  }
  const profileLeaveTicket = useRef<ProfileDestination | undefined>(undefined)
  useLayoutEffect(() => {
    if (profileDestination) stayButton.current?.focus({ preventScroll: true })
  }, [profileDestination])
  useLayoutEffect(() => {
    setProfileDestination(undefined)
    setLeavingProfile(false)
    return () => { profileLeaveTicket.current = undefined }
  }, [tab])
  const thoughtQuery = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    setThoughtModels([])
    setModelFilter('')
    setDiagnosing(false)
    return () => { thoughtQuery.current?.abort(); thoughtQuery.current = null }
  }, [thoughtActiveProfileId, thoughtBaseUrl, thoughtApiKey, thoughtMaskedApiKey, thoughtProtocol, tab, serviceRevision])
  const [thoughtStylePreset, setThoughtStylePreset] = useState<ThoughtStylePresetValue>('technical')
  const [thoughtCustomPrompt, setThoughtCustomPrompt] = useState('')
  const promptBaseline = useRef<PrismServiceRevisionBaseline | undefined>(undefined)
  const promptEdit = useRef(0)
  const promptComposing = useRef(false)
  const promptSaving = useRef<number | undefined>(undefined)
  const [thoughtCacheSize, setThoughtCacheSize] = useState<number>()
  const cacheLabel = {
    'zh-CN': '翻译缓存', 'zh-TW': '翻譯快取', en: 'Cached translations', ja: '翻訳キャッシュ', ko: '번역 캐시',
    es: 'Traducciones en caché', fr: 'Traductions en cache', de: 'Übersetzungscache', tr: 'Çeviri önbelleği',
  }[locale]
  const [thoughtProxyMode, setThoughtProxyMode] = useState<ThoughtProxyModeValue>('auto')
  const [thoughtProxyUrl, setThoughtProxyUrl] = useState('')
  const [thoughtSavedMaskedProxy, setThoughtSavedMaskedProxy] = useState('')
  const [thoughtToolSummaries, setThoughtToolSummaries] = useState(false)
  const [thoughtTitles, setThoughtTitles] = useState(false)
  const [thoughtWbStatus, setThoughtWbStatus] = useState<string | { error: string; conflict?: boolean } | null>(null)
  const [pendingThoughtTest, setPendingThoughtTest] = useState<Record<string, unknown> | null>(null)
  const [thoughtUndoToken, setThoughtUndoToken] = useState('')
  const [thoughtDiag, setThoughtDiag] = useState<ThoughtDiagnosticView | null>(null)
  const [diagnosing, setDiagnosing] = useState(false)
  const [thoughtConversationProbe, setThoughtConversationProbe] = useState<ThoughtConversationProbeState>({
    hasActiveConversation: false, hasActivity: false, hasThoughtBody: false, noThoughtBody: false,
  })
  useEffect(() => {
    setThoughtDiag(null)
    setDiagnosing(false)
    return () => { thoughtQuery.current?.abort(); thoughtQuery.current = null }
  }, [settings.thoughtTranslate, thoughtActiveProfileId, thoughtProxyMode, thoughtProxyUrl, tab, serviceRevision])
  useEffect(() => {
    if (tab !== 'thought' && tab !== 'all') return
    const refresh = (): void => {
      if (typeof document === 'undefined') return
      const next = probeThoughtConversation(document)
      setThoughtConversationProbe(previous => (
        previous.hasActiveConversation === next.hasActiveConversation
        && previous.hasActivity === next.hasActivity
        && previous.hasThoughtBody === next.hasThoughtBody
        && previous.noThoughtBody === next.noThoughtBody
          ? previous
          : next
      ))
    }
    refresh()
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
    const root = document.documentElement
    if (root === null) return
    const observer = new MutationObserver(refresh)
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'hidden', 'inert', 'aria-hidden', 'data-content-phase', 'data-conversation-content',
        'data-assistant-markdown', 'data-chat-group-part', 'data-chat-flow-kind',
        'data-turn-process', 'data-step-process-body', 'data-variant', 'data-testid',
        'data-reasoning-content',
      ],
    })
    return () => observer.disconnect()
  }, [tab])
  const [suggesterEnabled, setSuggesterEnabled] = useState(false)
  const [suggesterProfiles, setSuggesterProfiles] = useState<ThoughtProfileSummary[]>([])
  const [suggesterActiveProfileId, setSuggesterActiveProfileId] = useState('')
  const [suggesterModelsByProfile, setSuggesterModelsByProfile] = useState<Record<string, string>>({})
  const [suggesterCatalog, setSuggesterCatalog] = useState<{ owner: string; models: string[] }>()
  const [suggesterCacheSize, setSuggesterCacheSize] = useState<number>()
  const suggesterCacheEpoch = useRef(0)
  const suggesterQuery = useRef<AbortController | null>(null)
  const suggesterFeedback = useRef<SettingsTicket | null>(null)
  const [suggesterBusy, setSuggesterBusy] = useState<'fetch-models' | 'test-connection'>()
  const suggesterProfile = suggesterProfiles.find(p => p.id === suggesterActiveProfileId)
  const suggesterProfileId = suggesterProfile?.id ?? ''
  const suggesterModel = suggesterModelsByProfile[suggesterProfileId] ?? ''
  const suggesterOwner = JSON.stringify([suggesterProfileId, suggesterProfile?.baseUrl, suggesterProfile?.protocol, suggesterProfile?.maskedApiKey])
  const suggesterModels = suggesterCatalog?.owner === suggesterOwner ? suggesterCatalog.models : []
  useLayoutEffect(() => {
    const feedback = suggesterFeedback.current?.beta
    suggesterFeedback.current = null
    if (feedback && feedback.operation === operations.current.latest.beta && feedback.version === operations.current.versions.beta) {
      setBetaWbStatus(null)
    }
    setSuggesterCatalog(undefined)
    setSuggesterBusy(undefined)
    return () => { suggesterQuery.current?.abort(); suggesterQuery.current = null }
  }, [suggesterOwner, tab, serviceRevision])
  const [suggesterTtlMinutes, setSuggesterTtlMinutes] = useState(15)
  const [wallpaperEnabled, setWallpaperEnabled] = useState(false)
  const [wallpaperRuntimeActive, setWallpaperRuntimeActive] = useState(false)
  const motionHints = motionOverrideHints(settings, locale, effectiveMotion, batterySaving, wallpaperRuntimeActive)
  const [wallpaperConfigUnreadable, setWallpaperConfigUnreadable] = useState(false)
  const [wallpaperSelection, setWallpaperSelection] = useState<WallpaperSelection>()
  const [wallpaperRuntimeStatus, setWallpaperRuntimeStatus] = useState<WallpaperRuntimeStatus>()
  const [wallpaperBusy, setWallpaperBusy] = useState(false)
  const wallpaperBusyCount = useRef(0)
  const wallpaperQuickTuneRef = useRef<HTMLDetailsElement>(null)
  const [wallpaperPath, setWallpaperPath] = useState('')
  const [wallpaperOpacity, setWallpaperOpacity] = useState(0.28)
  const [wallpaperBlur, setWallpaperBlur] = useState(4)
  const [wallpaperDim, setWallpaperDim] = useState(0.45)
  const [wallpaperConvOverlay, setWallpaperConvOverlay] = useState<number | null>(null)
  const [wallpaperFit, setWallpaperFit] = useState<'cover' | 'contain'>('cover')
  const [wallpaperGesture, setWallpaperGesture] = useState<WallpaperVisualField | null>(null)
  const [wallpaperPauseOnBlur, setWallpaperPauseOnBlur] = useState(true)
  const [wallpaperOptics, setWallpaperOptics] = useState<WallpaperOptics>({ ...WALLPAPER_OPTICS_DEFAULTS })
  const [wallpaperLibrary, setWallpaperLibrary] = useState<WallpaperGalleryLibrary>({ recent: [], favorites: [] })
  const [steamRoot, setSteamRoot] = useState('')
  const [steamFilter, setSteamFilter] = useState<WallpaperWorkshopFilter>('all')
  const [steamArtworkId, setSteamArtworkId] = useState<string>()
  const [steamSceneId, setSteamSceneId] = useState<string>()
  const [wallpaperActiveRecentId, setWallpaperActiveRecentId] = useState('')
  const [wallpaperUndo, setWallpaperUndo] = useState<{ token: string; id: string; expiresAt: number } | undefined>(undefined)
  const [betaWbStatus, setBetaWbStatus] = useState<string | { error: string } | null>(null)
  const [betaConflict, setBetaConflict] = useState<BetaArea | null>(null)
  const mascotRoster = parsePrismMascotRoster(settings.mascot) as PrismMascotRoster
  const castingContainerRef = useRef<HTMLDivElement | null>(null)
  const castingControlsRef = useRef<HTMLDivElement | null>(null)
  const castingStageRef = useRef<UpstreamMascotCastingStage | null>(null)
  const castingSaveVersion = useRef(0)
  const [mascotTheaterOpen, setMascotTheaterOpen] = useState(false)
  const [mascotProgress, setMascotProgress] = useState('')
  const [mascotTheaterLoadFailed, setMascotTheaterLoadFailed] = useState(false)
  const [mascotTheaterAttempt, setMascotTheaterAttempt] = useState(0)
  const mascotTheaterDialogRef = useRef<HTMLDialogElement | null>(null)
  const mascotTheaterHostRef = useRef<HTMLDivElement | null>(null)
  const mascotTheaterDisposeRef = useRef<(() => void) | null>(null)
  const mascotTheaterRef = useRef<MascotStagePanel | null>(null)
  const castingStateRef = useRef({ settings, mascot: settings.mascot, locale, colorScheme, castingPaused, persistField })
  castingStateRef.current = { settings, mascot: settings.mascot, locale, colorScheme, castingPaused, persistField }
  const operations = useRef<SettingsOperationOwner>({
    revisions: {
      capture: captureServiceRevision, beginRead: beginServiceRead, acceptRead: acceptServiceRead,
      beginWrite: beginServiceWrite, commit: commitServiceWrite, conflict: conflictServiceWrite,
    },
    thoughtDraftRevision: undefined,
    active: true,
    tail: undefined,
    versions: { thought: 0, suggester: 0, wallpaper: 0, config: 0, beta: 0 },
    latest: { thought: 0, suggester: 0, wallpaper: 0, config: 0, beta: 0 },
    dirty: { thought: false, suggester: false, wallpaper: false, config: false, beta: false },
    confirmedThought: undefined,
    confirmedSuggester: undefined,
    confirmedWallpaper: undefined,
    fields: { suggester: new Map(), wallpaper: new Map() },
    profile: { id: '' },
  })

  const selectedProfile = thoughtProfiles.find(p => p.id === thoughtActiveProfileId)
  const profileChanged = !!thoughtApiKey.trim() || thoughtProfileName !== (selectedProfile?.name ?? '')
    || thoughtBaseUrl !== (selectedProfile?.baseUrl ?? '') || thoughtModel !== (selectedProfile?.model ?? '')
    || thoughtProtocol !== (selectedProfile?.protocol ?? 'openai-compat')
  const profileDirty = operations.current.dirty.thought && (profileChanged
    || thoughtProxyMode !== (operations.current.confirmedThought?.proxyMode ?? 'auto')
    || thoughtProxyUrl !== (operations.current.confirmedThought?.proxyUrl ?? ''))
  const show = (id: Exclude<TabId, 'all'>): boolean => tab === id || tab === 'all'
  const t = (key: PrismI18nKey): string => translatePrism(locale, key)
  useEffect(() => {
    if (wallpaperUndo === undefined) return
    const timer = window.setTimeout(() => setWallpaperUndo(undefined), Math.max(0, wallpaperUndo.expiresAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [wallpaperUndo])
  const searchActive = tab === 'all' && (settingsQuery.trim() !== '' || modifiedOnly)
  const searchMatches = useMemo<SearchableSetting[]>(() => {
    // Turkish UI text distinguishes I from İ. Setting IDs and aliases use invariant casing.
    const terms = settingsQuery.trim().split(/\s+/u).filter(Boolean).map(term => ({
      id: term.toLowerCase(), text: term.toLocaleLowerCase(locale),
    }))
    const matchesTerms = (ids: string, label: string): boolean => {
      if (!terms.length) return true
      const keys = ids.toLowerCase()
      const text = label.toLocaleLowerCase(locale)
      return terms.every(term => keys.includes(term.id) || text.includes(term.text))
    }
    const matches: SearchableSetting[] = (searchTree?.fields ?? []).map(field => ({
      ...field, blockedBy: blockedSearchParent(field.key, settings), modified: !Object.is(settings[field.key], DEFAULT_PRISM_SETTINGS[field.key]),
    })).filter(field => {
      if (modifiedOnly && !field.modified) return false
      if (terms.length && !searchableInScheme(field.key, colorScheme === 'light')) return false
      return matchesTerms(`${field.key} ${appearanceKeywords(field.key)}`, field.label)
    })
    if (searchActive && searchTree) {
      const targets = [
        ['themeOverride', t('themeTitle'), `${t('themeDark')} ${t('themeLight')} ${t('themeSystem')}`, 'palette', nativeThemePreference !== 'system'],
        ['scenePreset', t('presetGroupTitle'), `${t('presetUltra')} ${t('presetFocus')} ${t('presetEco')}`, 'motionLevel',
          (['ultra', 'focus', 'eco'] as const).some(id => isScenePresetActive(settings, id) && !isScenePresetActive(DEFAULT_PRISM_SETTINGS, id))],
        ['visualAccents', visualTitle, visualDescription, 'userBubbleStyle', visualOn],
        ['customAssets', assetsTitle, assetsDescription, 'customCss', assetsOn],
        ['uiFont', translatePrism(locale,'uiFontTitle'), 'interface text font', 'customCss', !!assets.text],
        ['terminalFont', translatePrism(locale,'terminalFontTitle'), 'terminal font', 'customCss', !!assets.terminal],
        ['nativeContentSize', t('uiFontSizeTitle'), 'native content font size', 'uiFontSize', (nativeAppearance?.fontSizes?.text ?? 14) !== 14],
        ['uiFontCustom', `${t('uiFontTitle')} ${t('chatFontCustom')}`, '', 'customCss', !!assets.text],
        ['terminalFontCustom', `${t('terminalFontTitle')} ${t('chatFontCustom')}`, '', 'customCss', !!assets.terminal],
      ] as const
      for (const [target, label, hint, key, modified] of targets) {
        if (modifiedOnly && !modified || !searchTree.destinations.has(target)) continue
        const aliases = target === 'uiFont' || target === 'terminalFont' || target === 'nativeContentSize'
        if (matchesTerms(`${target} ${appearanceKeywords(target)} ${aliases ? hint : ''}`, aliases ? label : `${label} ${hint}`)) matches.push({key, label, target, modified})
      }
    }
    const changed = settings.mascot !== DEFAULT_PRISM_SETTINGS.mascot
    if (!terms.length || !searchTree?.fieldRows.has('mascot') || (modifiedOnly && !changed)) return matches
    const related = [
      ...rosterSearchItems(locale),
      ...(loadMascotCodex ? [{ target:'codex', label:mascotCodexLabel(locale), terms:'bond codex level xp' }] : []),
      { target:'tavern', label:translatePrism(locale, 'mascotTavernOpen'), terms:'tavern stage star pixel' },
      ...(settings.mascot === 'off' ? [] : [{ target:'disable', label:mascotRosterCopy(locale).disable, terms:'disable hide' }]),
    ]
    for (const item of related) {
      if (matchesTerms(`mascot ${item.target} ${item.terms}`, `${item.label} ${item.terms}`)) matches.push({key:'mascot', label:item.label, target:item.target, modified:changed})
    }
    return matches
  }, [searchTree, settings, settingsQuery, searchActive, modifiedOnly, locale, loadMascotCodex, nativeThemePreference, colorScheme,
    visualTitle, visualDescription, assetsTitle, assetsDescription, visualOn, assetsOn, assets.text, assets.terminal, nativeAppearance?.fontSizes?.text])
  useEffect(() => {
    // Read the renderer's live marker, never the Beta form's optimistic toggle.
    const root = document.documentElement
    const sync = (): void => setWallpaperRuntimeActive(root.getAttribute('data-ag-prism-wallpaper') === 'on')
    const syncStatus = (): void => setWallpaperRuntimeStatus(readWallpaperRuntimeStatus(document))
    const onStatus = (event: Event): void => {
      const status = parseWallpaperRuntimeStatus((event as CustomEvent<unknown>).detail)
      if (status) setWallpaperRuntimeStatus(status)
    }
    sync()
    syncStatus()
    window.addEventListener(WALLPAPER_RUNTIME_STATUS_EVENT, onStatus)
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['data-ag-prism-wallpaper'] })
    return () => { observer.disconnect(); window.removeEventListener(WALLPAPER_RUNTIME_STATUS_EVENT, onStatus) }
  }, [])
  const selectedIndex = searchActive && activeResult !== undefined ? searchMatches.findIndex(field => resultKey(field) === activeResult) : -1
  const selectedId = selectedIndex < 0 ? undefined : `${tabGroupId}-match-${selectedIndex}`
  useLayoutEffect(() => {
    if (!selectedId) { setActiveResult(undefined); return }
    const root = sectionRef.current
    const result = root?.ownerDocument.getElementById(selectedId)
    if (result && root?.contains(result)) result.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId])
  const resetSearchedField = <K extends keyof PrismSettings>(key: K): void => setField(key, DEFAULT_PRISM_SETTINGS[key])
  const settingOwner = (node: HTMLElement | null): HTMLElement | null => {
    const root = sectionRef.current
    let current = node
    while (current && current !== root) {
      if (current.classList.contains(css.row) || current.tagName === 'LABEL' || current.tagName === 'FIELDSET' || current.classList.contains(css.headerTop)) return current
      current = current.parentElement
    }
    return null
  }
  const parentHint = (parent: SearchParent) => searchActive && searchMatches.some(field => field.blockedBy === parent)
    ? t('settingsSearchNeedParent').replace('{parent}', t(`${parent}Title`)) : undefined
  const sidebarHint = parentHint('sidebarRestyle')
  const composerHint = parentHint('composerRestyle')
  const focusSearchedField = (field: SearchableSetting): void => {
    const key = field.blockedBy ?? field.key
    const target = field.target
    const root = sectionRef.current
    if (key === 'mascot' || key === 'mascotHabitat') castingStageRef.current?.close()
    const control = target ? root?.querySelector<HTMLElement>(`[data-roster-target="${target}"],[data-appearance-target="${target}"]`) : null
    const row = target ? control : searchTree?.fieldRows.get(key)
    if (!root || !row || !root.contains(row) || control?.matches(':disabled')) return
    pendingSearchFocus.current = field.blockedBy ? { child: field.key, parent: field.blockedBy } : null
    clearTimeout(searchFocusTimer.current)
    searchFocusRow.current?.removeAttribute('data-prism-search-focus')
    searchFocusRow.current = row
    row.removeAttribute('hidden')
    row.dataset.prismSearchHidden = 'false'
    row.dataset.prismSearchFocus = '1'
    row.scrollIntoView?.({ block: 'center', behavior: effectiveMotion === 'off' ? 'auto' : 'smooth' })
    const exact = row.querySelector<HTMLElement>(`[data-prism-setting="${key}"][aria-pressed="true"]:not(:disabled),input[data-prism-setting="${key}"]:not(:disabled),select[data-prism-setting="${key}"]:not(:disabled)`)
    const focusTarget = control ?? exact ?? row.querySelector<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')
    focusTarget?.focus({ preventScroll: true })
    searchFocusTimer.current = setTimeout(() => {
      row.removeAttribute('data-prism-search-focus')
      searchFocusRow.current = null
      searchFocusTimer.current = undefined
    }, 1600)
  }
  useLayoutEffect(() => {
    const root = sectionRef.current
    if (!root || tab !== 'all') { setSearchTree(null); return }
    // Index the actual mounted controls, including conditional/native rows. Value
    // edits and search keystrokes reuse this metadata instead of reading DOM text.
    let tree: SettingsSearchTree | undefined
    const scan = (): void => {
      const fields = new Map<keyof PrismSettings, string>()
      const rows: SettingsSearchTree['rows'] = new Map()
      const fieldRows: SettingsSearchTree['fieldRows'] = new Map()
      const controls = [...root.querySelectorAll<HTMLElement>(SETTING_SELECTOR)]
      for (const control of controls) {
        const row = settingOwner(control)
        if (row && row !== root) rows.set(row, new Set())
      }
      const destinations = new Set<string>()
      for (const node of root.querySelectorAll<HTMLElement>('[data-appearance-target]')) {
        const target = node.dataset.appearanceTarget!
        const owner = node.closest<HTMLElement>('.' + css.presetRow) ?? settingOwner(node)
        if (!owner) continue
        if (!rows.has(owner)) rows.set(owner, new Set())
        rows.get(owner)!.add(target)
        if (!node.matches(':disabled')) destinations.add(target)
      }
      const cssEditor = root.querySelector<HTMLElement>('[data-prism-custom-css-editor]')
      if (cssEditor) rows.set(cssEditor, new Set(['customCss']))
      for (const control of controls) {
        const rawKey = control.dataset.prismSetting
        if (!rawKey || !Object.hasOwn(DEFAULT_PRISM_SETTINGS, rawKey)) continue
        const key = rawKey as keyof PrismSettings
        const row = settingOwner(control)
        if (!row || row === root) continue
        // Ancestor fieldsets must stay visible when a nested setting matches.
        for (let owner: HTMLElement | null = row; owner && owner !== root; owner = owner.parentElement) rows.get(owner)?.add(key)
        if (fields.has(key)) continue
        const labels = [...row.querySelectorAll<HTMLElement>(SETTING_LABEL_SELECTOR)]
          .map(node => node.textContent?.trim() ?? '').filter(Boolean)
        const title = key === 'chatFontCustom' || key === 'codeFontCustom' ? control.getAttribute('aria-label') : null
        fields.set(key, title || labels.join(' ') || String(key))
        fieldRows.set(key, row)
      }
      for (const row of tree?.rows.keys() ?? []) {
        if (!rows.has(row)) row.removeAttribute('data-prism-search-hidden')
      }
      if (searchFocusRow.current && !root.contains(searchFocusRow.current)) {
        clearTimeout(searchFocusTimer.current)
        searchFocusTimer.current = undefined
        searchFocusRow.current.removeAttribute('data-prism-search-focus')
        searchFocusRow.current = null
      }
      tree = { fields: [...fields].map(([key, label]) => ({ key, label })), rows, fieldRows, destinations }
      setSearchTree(tree)
    }
    scan()
    const contains = (node: Node, selector: string): boolean => node.nodeType === 1
      && ((node as Element).matches(selector) || (node as Element).querySelector(selector) !== null)
    const observer = new MutationObserver(records => {
      const relevant = records.some(record => {
        if (record.type === 'attributes') return record.attributeName !== 'disabled'
          || (record.target as Element).hasAttribute('data-appearance-target')
        const target = record.target.nodeType === 1 ? record.target as HTMLElement : record.target.parentElement
        const owner = settingOwner(target)
        const indexedRow = owner !== null && tree?.rows.has(owner)
        if (indexedRow && target?.closest(SETTING_LABEL_SELECTOR)) return true
        return [...record.addedNodes, ...record.removedNodes].some(node => contains(node, SETTING_SELECTOR + ',[data-appearance-target]')
          || (indexedRow && contains(node, SETTING_LABEL_SELECTOR)))
      })
      if (relevant) scan()
    })
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-prism-setting','data-appearance-target','disabled'] })
    return () => {
      observer.disconnect()
      for (const row of tree?.rows.keys() ?? []) row.removeAttribute('data-prism-search-hidden')
    }
  }, [tab, locale])
  useLayoutEffect(() => () => { pendingSearchFocus.current = null }, [tab, locale, settingsQuery, modifiedOnly])
  useLayoutEffect(() => {
    if (!searchTree || tab !== 'all') return
    // Check focus before filtering hides the parent. The user may have left the row while saving.
    const pending = pendingSearchFocus.current
    if (pending) {
      const parent = searchTree.fieldRows.get(pending.parent)
      const child = searchMatches.find(field => field.key === pending.child)
      if (!child || !parent?.contains(parent.ownerDocument.activeElement)) pendingSearchFocus.current = null
      else if (!child.blockedBy) focusSearchedField(child)
    }
    const matches = new Set(searchMatches.map(field => field.key === 'mascot' ? field.key : field.target ?? field.key))
    // Keep group switches visible when a search reveals a child in a disabled group.
    for (const field of searchMatches) if (field.blockedBy) matches.add(field.blockedBy)
    if (matches.has('userBubbleStyle') || matches.has('permissionIconTone')) matches.add('visualAccents')
    if (['uiFont', 'uiFontCustom', 'terminalFont', 'terminalFontCustom', 'customCss', 'nativeContentSize'].some(key => matches.has(key))) matches.add('customAssets')
    for (const [row, keys] of searchTree.rows) {
      const hidden = searchActive && ![...keys].some(key => matches.has(key)) ? 'true' : 'false'
      if (row.dataset.prismSearchHidden !== hidden) row.dataset.prismSearchHidden = hidden
    }
  }, [tab, searchTree, searchActive, searchMatches])
  useLayoutEffect(() => () => {
    clearTimeout(searchFocusTimer.current)
    searchFocusTimer.current = undefined
    searchFocusRow.current?.removeAttribute('data-prism-search-focus')
    searchFocusRow.current = null
  }, [tab, locale])

  const revisionForWrite = async (area: PrismServiceArea, baseline: PrismServiceRevisionBaseline, signal: AbortSignal): Promise<string> => {
    const revisions = operations.current.revisions
    // The native gateway always supplies revisions; retained embedded hosts can
    // still use the older unversioned service contract.
    if (nativeHost && revisions.capture(area).revision === '') {
      const generation = revisions.beginRead(area)
      const state = await callPrismApi<{ ok?: boolean; revision?: string }>(`/prism-api/${area}/rpc`, {
        body: { action: 'get-config' }, signal,
      })
      signal.throwIfAborted()
      if (state.ok !== true || !state.revision || !revisions.acceptRead(area, generation, state.revision)) throw new Error(t('operationError'))
    }
    return revisions.beginWrite(area, baseline)
  }

  const persistSetting = (persist: () => void | Promise<void>): void => {
    if (settingsLocked) return
    const version = ++saveFeedbackVersion.current
    const report = (failed: boolean): void => {
      if (operations.current.active && version === saveFeedbackVersion.current) setSaveError(failed)
    }
    try {
      void Promise.resolve(persist()).then(() => { report(false) }, () => { report(true) })
    } catch {
      report(true)
    }
  }

  const setField = <K extends keyof PrismSettings>(key: K, value: PrismSettings[K]): void => {
    persistSetting(() => persistField(key, value))
  }
  const groupHidden = (group: AppearanceGroup) => !!collapsed[group] && !searchActive
    && !(group === 'visualAccents' ? visualOn : assetsOn)
  const groupHeader = (group: AppearanceGroup) => {
    if (!applyAppearanceGroup) return null
    const visual = group === 'visualAccents'
    const title = visual ? visualTitle : assetsTitle
    const enabled = visual ? visualOn : assetsOn
    const id = `${tabGroupId}-${group}`
    const toggle = () => {
      if (settingsLocked || groupPending) return
      setGroupPending(group)
      persistSetting(async () => {
        try {
          if (visual) await applyAppearanceGroup({ group: 'visualAccents', before: {
            userBubbleStyle: settings.userBubbleStyle, permissionIconTone: settings.permissionIconTone,
          } })
          else await applyAppearanceGroup({ group: 'customAssets', before: assets })
          setCollapsed(previous => ({ ...previous, [group]: enabled }))
        } finally { setGroupPending(undefined) }
      })
    }
    return <div className={css.row} data-prism-appearance-group={group}>
      <div className={css.rowLabel}>
        <span className={css.rowTitle}>{title}</span>
        <span className={css.rowHint}>{visual ? visualDescription : assetsDescription}</span>
      </div>
      <div className={css.actionRow}>
        {groupHidden(group) && <button type="button" className={css.actionBtn} aria-controls={id}
          data-prism-group-expand={group} onClick={() => setCollapsed(previous => ({...previous, [group]:false}))}>
          {t('expandCodeBtn')}</button>}
        <button type="button" role="switch" className={css.seasonalSwitch} data-appearance-target={group}
          aria-label={title} aria-checked={enabled} aria-controls={id} disabled={!!groupPending} onClick={toggle}>
          <span aria-hidden="true" />
        </button>
      </div>
    </div>
  }
  const applyPreset = (preset: PrismScenePresetId): void => {
    persistSetting(() => persistPreset(preset))
  }

  useEffect(() => {
    operations.current.active = true
    return () => { operations.current.active = false; fontQueryRequest.current = null }
  }, [])

  const isCurrent = (ticket: SettingsTicket, area: SettingsArea): boolean =>
    operations.current.active && ticket[area]?.operation === operations.current.latest[area]

  const canUpdateDraft = (ticket: SettingsTicket, area: SettingsArea): boolean =>
    isCurrent(ticket, area) && ticket[area]?.version === operations.current.versions[area]

  const beginOperation = (areas: readonly SettingsArea[]): SettingsTicket => {
    const ticket: SettingsTicket = {}
    for (const area of areas) {
      ticket[area] = { version: ++operations.current.versions[area], operation: ++operations.current.latest[area] }
    }
    if (areas.includes('thought')) { setThoughtWbStatus(null); setThoughtDiag(null) }
    if (areas.includes('config')) setStatusNote(null)
    if (areas.includes('beta')) { setBetaWbStatus(null); setBetaConflict(null) }
    return ticket
  }

  const markEdited = (area: SettingsArea): void => {
    if (area === 'suggester' && suggesterQuery.current) {
      suggesterQuery.current.abort()
      suggesterQuery.current = null
      setSuggesterBusy(undefined)
    }
    if (area === 'thought') {
      profileLeaveTicket.current = undefined
      setProfileDestination(undefined)
    }
    if (area === 'thought' && thoughtQuery.current) {
      thoughtQuery.current.abort()
      thoughtQuery.current = null
      setDiagnosing(false)
    }
    if (area === 'thought' && !operations.current.dirty.thought) {
      operations.current.thoughtDraftRevision = operations.current.revisions.capture('thought')
    }
    operations.current.versions[area]++
    operations.current.dirty[area] = true
    if (area === 'thought') { setThoughtWbStatus(null); setThoughtDiag(null) }
    if (area === 'config') setStatusNote(null)
    if (area === 'suggester' || area === 'wallpaper') {
      operations.current.versions.beta++
      setBetaWbStatus(null)
    }
  }

  const betaField = (area: BetaArea, key: string): BetaFieldState => {
    const fields = operations.current.fields[area]
    let field = fields.get(key)
    if (field === undefined) {
      field = { revision: undefined, version: 0, dirty: false, pending: false, uncertain: false }
      fields.set(key, field)
    }
    return field
  }

  const captureBetaSnapshot = (area: BetaArea): BetaSnapshot =>
    new Map([...operations.current.fields[area]].map(([key, field]) => [key, field.version]))

  const editBetaField = (area: BetaArea, key: string): void => {
    const field = betaField(area, key)
    if (!field.dirty) field.revision = operations.current.revisions.capture(area)
    field.version++
    field.dirty = true
    field.pending = false
    field.uncertain = false
  }

  const beginBetaSubmission = (area: BetaArea, keys: readonly string[], retainDraft = true): BetaSubmission => {
    const submission: BetaSubmission = new Map()
    for (const key of keys) {
      const field = betaField(area, key)
      if (!field.dirty) field.revision = operations.current.revisions.capture(area)
      submission.set(key, { version: ++field.version, dirtyBefore: field.dirty, retainDraft: retainDraft && key !== 'enabled' })
      field.dirty = true
      field.pending = true
      field.uncertain = false
    }
    return submission
  }

  const finishBetaSubmission = (area: BetaArea, submission: BetaSubmission, outcome: 'saved' | 'failed' | 'cancelled'): void => {
    for (const [key, submitted] of submission) {
      const field = betaField(area, key)
      if (field.version !== submitted.version) continue
      field.pending = false
      field.uncertain = outcome === 'failed'
      field.dirty = outcome === 'cancelled' ? submitted.dirtyBefore : outcome === 'failed' && submitted.retainDraft
    }
  }

  const isFreshBetaField = (area: BetaArea, key: string, snapshot?: BetaSnapshot): boolean =>
    snapshot === undefined || (snapshot.get(key) ?? 0) === betaField(area, key).version

  const canApplyBetaField = (area: BetaArea, key: string, snapshot?: BetaSnapshot): boolean => {
    const field = betaField(area, key)
    if (!isFreshBetaField(area, key, snapshot) || field.pending || field.dirty) return false
    // Confirmed snapshots also retire older reads, even when no user edit followed them.
    field.version++
    field.uncertain = false
    return true
  }

  const enqueueOperation = (
    areas: readonly SettingsArea[],
    run: (ticket: SettingsTicket, signal: AbortSignal) => Promise<void>,
    failed?: (ticket: SettingsTicket, error: unknown, signal: AbortSignal) => void | Promise<void>,
  ): Promise<void> => {
    const owner = operations.current
    const ticket = beginOperation(areas)
    // The plugin lane orders writes across remounts; this tail only tracks this panel's pending work.
    const task = runSettingsOperation(async (signal) => {
      try {
        await run(ticket, signal)
      } catch (error: unknown) {
        if (signal.aborted) return
        if (failed !== undefined) await failed(ticket, error, signal)
        else if (areas.includes('config') && isCurrent(ticket, 'config')) setStatusNote(t('operationError'))
        else if (!areas.includes('config') && isCurrent(ticket, 'thought')) setThoughtWbStatus(t('operationError'))
      }
    }, areas.filter((area): area is PrismServiceArea => area === 'thought' || area === 'suggester' || area === 'wallpaper'))
    const tail = task.finally(() => {
      if (owner.tail === tail) owner.tail = undefined
    })
    owner.tail = tail
    return tail
  }

  const publishThoughtFlags = (res: ThoughtRpcState, clearCache = false): void => {
    if (!clearCache && typeof res.translateToolSummaries !== 'boolean' && typeof res.translateTitles !== 'boolean') return
    window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', {
      detail: {
        revision: res.revision,
        ...(clearCache ? {clearCache:true} : {}),
        ...(typeof res.translateToolSummaries === 'boolean' ? { translateToolSummaries: res.translateToolSummaries } : {}),
        ...(typeof res.translateTitles === 'boolean' ? { translateTitles: res.translateTitles } : {}),
      },
    }))
  }

  useEffect(() => {
    const container = castingContainerRef.current
    if ((tab !== 'workspace' && tab !== 'all') || container === null) {
      return
    }
    const stage = createMascotCastingStage({
      doc: container.ownerDocument,
      sec: container,
      foldBody: container,
      getMainBlocks: () => castingControlsRef.current === null ? [] : [castingControlsRef.current],
      getLang: () => castingStateRef.current.locale,
      uiText: () => {
        const text = (key: PrismI18nKey): string => translatePrism(castingStateRef.current.locale, key)
        return {
          mascotSpeciesCrab: text('mascotClawd'), mascotSpeciesCat: text('mascotCat'),
          mascotSpeciesDragon: text('mascotDragon'), mascotSpeciesWhale: text('mascotWhale'),
          mascotStageMinisSlot: text('mascotRosterMinis'), mascotRosterCount: text('mascotRosterCount'),
          mascotRosterMinis: text('mascotRosterMinis'), mascotStageBackBtn: text('mascotStageBack'),
          mascotStageTitle: text('castingStageTitle'), mascotStageHint: text('castingStageHint'),
          mascotStagePresetDual: text('mascotDual'), mascotStagePresetQuad: text('mascotQuad'),
          optMascotQuadMinis: text('mascotQuadMinis'), mascotStagePresetOff: text('mascotStageOff'),
          mascotStageActiveOn: text('mascotStageOn'), mascotStageActiveOff: text('mascotStageOff'),
        }
      },
      getCurMascot: () => encodePrismMascotRoster(parsePrismMascotRoster(castingStateRef.current.mascot) as PrismMascotRoster),
      setMascotValue: (raw) => {
        const mascot = sanitizePrismKeyVal('mascot', raw)
        if (mascot === undefined) return
        const version = ++castingSaveVersion.current
        castingStateRef.current.mascot = mascot
        persistSetting(async () => {
          try {
            await castingStateRef.current.persistField('mascot', mascot)
          } catch (error) {
            if (version === castingSaveVersion.current && castingStateRef.current.mascot === mascot) {
              castingStateRef.current.mascot = castingStateRef.current.settings.mascot
              castingStageRef.current?.refresh()
            }
            throw error
          }
        })
      },
      isLightThemeNow: () => castingStateRef.current.colorScheme === 'light',
      isReducedMotion: () => castingStateRef.current.castingPaused,
      syncRoot: () => undefined,
      BTN: css.actionBtn ?? '',
      loadCodex: loadMascotCodex,
      isWinter: () => castingStateRef.current.settings.enabled && castingStateRef.current.settings.seasonalTouches && isOfficialSnowSeason(),
    })
    castingStageRef.current = stage
    const stopProgress = watchMascotProgress(container.ownerDocument.defaultView, setMascotProgress)
    return () => {
      stopProgress()
      castingStageRef.current = null
      stage.dispose()
      stage.el.remove()
    }
  }, [tab, loadMascotCodex])

  useEffect(() => {
    if (!mascotTheaterOpen) return
    const dialog = mascotTheaterDialogRef.current
    const host = mascotTheaterHostRef.current
    if (dialog === null || host === null) return
    try {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') dialog.showModal()
        else dialog.setAttribute('open', '')
      }
    } catch {
      dialog.setAttribute('open', '')
    }
    let cancelled = false
    let panel: MascotStagePanel | null = null
    void (async () => {
      try {
        if (!loadMascotStage) throw new Error('Mascot casting theater is unavailable')
        const module = await loadMascotStage()
        if (cancelled || !host.isConnected) return
        const dependencies = getMascotStageDependencies()
        const config = new Proxy<Record<string, unknown>>({}, {
          get: (_target, key) => key === 'mascot'
            ? castingStateRef.current.mascot
            : (castingStateRef.current.settings as unknown as Record<string, unknown>)[String(key)],
        })
        panel = module.openStage({
          doc: host.ownerDocument,
          win: host.ownerDocument.defaultView,
          state: {
            config,
            get theme() { return castingStateRef.current.colorScheme },
          },
          art: dependencies.art,
          engine: dependencies.engine,
        }, {
          parseRosterSpec: value => parsePrismMascotRoster(value),
          encodeRosterSpec: value => encodePrismMascotRoster(value as PrismMascotRoster),
          applyMascotConfig: (_ctx, value) => {
            const mascot = sanitizePrismKeyVal('mascot', value)
            if (mascot === undefined) return
            const version = ++castingSaveVersion.current
            castingStateRef.current.mascot = mascot
            persistSetting(async () => {
              try {
                await castingStateRef.current.persistField('mascot', mascot)
              } catch (error) {
                if (version === castingSaveVersion.current && castingStateRef.current.mascot === mascot) {
                  castingStateRef.current.mascot = castingStateRef.current.settings.mascot
                  castingStageRef.current?.refresh()
                  mascotTheaterRef.current?.refresh?.()
                }
                throw error
              }
            })
          },
          inlineFallbackHost: host,
          tr: key => {
            const keys: Record<string, PrismI18nKey> = {
              masRoleCrab: 'mascotClawd', masRoleCat: 'mascotCat', masRoleDragon: 'mascotDragon',
              masRoleWhale: 'mascotWhale', masRoleMinis: 'mascotRosterMinis',
              masTavernTitle: 'castingStageTitle', masTavernHint: 'castingStageHint',
              masTavernOn: 'mascotStageOn', masTavernOff: 'mascotStageOff',
              masTavern2dNote: 'mascotTavern2dNote', masTavernClose: 'mascotStageBack',
              masCrab: 'mascotDual', masQuad: 'mascotQuad', masQuadMinis: 'mascotQuadMinis', masOff: 'mascotOff',
            }
            return translatePrism(castingStateRef.current.locale, keys[key] ?? 'castingStageHint')
          },
        })
        if (!cancelled) mascotTheaterRef.current = panel
        if (!cancelled) mascotTheaterDisposeRef.current = () => {
          mascotTheaterRef.current = null
          panel?.dispose(false)
          panel = null
          host.replaceChildren()
        }
      } catch {
        if (!cancelled) setMascotTheaterLoadFailed(true)
      }
    })()
    return () => {
      cancelled = true
      mascotTheaterDisposeRef.current?.()
      mascotTheaterDisposeRef.current = null
      if (panel !== null) {
        panel.dispose(false)
        panel = null
      }
      host.replaceChildren()
      if (dialog.open) {
        try { dialog.close() } catch { dialog.removeAttribute('open') }
      }
    }
  }, [mascotTheaterOpen, mascotTheaterAttempt, loadMascotStage])

  useEffect(() => {
    if (!settings.enabled) castingStageRef.current?.close()
    else castingStageRef.current?.refresh()
    mascotTheaterRef.current?.refresh?.()
  }, [settings.enabled, settings.mascot, settings.seasonalTouches, locale, colorScheme, castingPaused])

  const applyThoughtRpcState = (res: ThoughtRpcState, updateDraft = true): void => {
    operations.current.confirmedThought = { ...operations.current.confirmedThought, ...res }
    if (typeof res.cacheSize === 'number' && Number.isSafeInteger(res.cacheSize) && res.cacheSize >= 0) setThoughtCacheSize(res.cacheSize)
    if (!promptBaseline.current && !promptComposing.current && typeof res.customPrompt === 'string') {
      setThoughtCustomPrompt(res.customPrompt)
    }
    if (res.translationModels) setTranslationModels(res.translationModels)
    if (Array.isArray(res.profiles)) {
      setThoughtProfiles(res.profiles)
      setProfileBindings(res.profileBindings)
      // A profile lifecycle write can move suggestions without a second save.
      // Retire outstanding reads of just these fields, keeping pending edits
      // and other preferences (TTL, enabled state, per-service models) intact.
      if (res.profileBindings) {
        const id = res.profileBindings.suggester
        if (canApplyBetaField('suggester', 'activeProfileId')) {
          operations.current.confirmedSuggester = { ...operations.current.confirmedSuggester, activeProfileId: id }
          setSuggesterActiveProfileId(id)
        }
        if (canApplyBetaField('suggester', 'profiles')) setSuggesterProfiles(res.profiles.filter(p => p.enabled !== false))
      }
    }
    if (typeof res.undoToken === 'string') setThoughtUndoToken(res.undoToken)
    else if (res.restored === true) setThoughtUndoToken('')
    if (typeof res.translateToolSummaries === 'boolean') setThoughtToolSummaries(res.translateToolSummaries)
    if (typeof res.translateTitles === 'boolean') setThoughtTitles(res.translateTitles)
    if (!updateDraft) return
    operations.current.thoughtDraftRevision = undefined
    operations.current.dirty.thought = false
    if (Array.isArray(res.profiles)) {
      const nextActiveId = typeof res.activeProfileId === 'string' && res.activeProfileId !== ''
        ? res.activeProfileId
        : (res.profiles[0]?.id ?? '')
      setThoughtActiveProfileId(nextActiveId)
      operations.current.profile.id = nextActiveId
      const active = res.profiles.find(p => p.id === nextActiveId) ?? res.profiles[0]
      if (active) {
        setThoughtProfileName(active.name)
        setThoughtBaseUrl(active.baseUrl)
        setThoughtModel(active.model)
        setThoughtProtocol(active.protocol ?? 'openai-compat')
        setThoughtHasApiKey(active.hasApiKey)
        setThoughtMaskedApiKey(active.maskedApiKey)
        setThoughtApiKey('')
      } else {
        setThoughtProfileName('')
        setThoughtBaseUrl('')
        setThoughtModel('')
        setThoughtProtocol('openai-compat')
        setThoughtHasApiKey(false)
        setThoughtMaskedApiKey('')
        setThoughtApiKey('')
      }
    } else if (typeof res.activeProfileId === 'string') {
      setThoughtActiveProfileId(res.activeProfileId)
      operations.current.profile.id = res.activeProfileId
    }
    if (res.stylePreset === 'technical' || res.stylePreset === 'concise' || res.stylePreset === 'custom') {
      setThoughtStylePreset(res.stylePreset)
    }
    if (res.proxyMode === 'auto' || res.proxyMode === 'custom' || res.proxyMode === 'direct') {
      setThoughtProxyMode(res.proxyMode)
    }
    if (typeof res.proxyUrl === 'string') {
      setThoughtProxyUrl(res.proxyUrl)
      setThoughtSavedMaskedProxy(res.proxyUrl)
    }
  }

  const mutateThought = (
    params: Record<string, unknown>,
    options: { replaceDraft?: boolean; success?: string; failure?: string; rollbackSelection?: boolean; profile?: { id: string }; saved?: (state: ThoughtRpcState) => void } = {},
  ): Promise<void> => {
    const mutationId = crypto.randomUUID()
    const revisions = operations.current.revisions
    const translationId = typeof params.translationProfileId === 'string' ? params.translationProfileId : undefined
    const promptVersion = typeof params.customPrompt === 'string' ? promptEdit.current : undefined
    const switchingStyle = params.stylePreset !== undefined && promptVersion === undefined
    const restoreStyle = (ticket: SettingsTicket) => {
      if (!switchingStyle || !isCurrent(ticket, 'thought')) return
      const confirmed = operations.current.confirmedThought?.stylePreset
      if (confirmed) setThoughtStylePreset(confirmed)
    }
    const baseline = promptVersion !== undefined ? promptBaseline.current ?? revisions.capture('thought')
      : translationId ? translationBaselines.current.get(translationId) ?? revisions.capture('thought')
      : options.replaceDraft && operations.current.dirty.thought
        ? operations.current.thoughtDraftRevision ?? revisions.capture('thought') : revisions.capture('thought')
    const confirmTranslationEdit = (res: ThoughtRpcState) => {
      if (promptVersion === promptEdit.current && res.customPrompt === params.customPrompt) {
        promptBaseline.current = undefined
      }
      if (!translationId || !res.translationModels || (res.translationModels[translationId] ?? '') !== params.translationModel) return
      translationBaselines.current.delete(translationId)
      if (operations.current.active) setTranslationDrafts(previous => {
        if (previous[translationId]?.trim() !== params.translationModel) return previous
        const next = { ...previous }; delete next[translationId]; return next
      })
    }
    if (params.upsertProfile !== undefined && options.profile !== undefined && options.profile.id === '') {
      options.profile.id = crypto.randomUUID()
    }
    const reportFailure = (ticket: SettingsTicket, error: string, rollback: boolean, conflict = false): void => {
      if (rollback) restoreStyle(ticket)
      if (rollback && options.rollbackSelection && canUpdateDraft(ticket, 'thought') && operations.current.confirmedThought !== undefined) {
        applyThoughtRpcState(operations.current.confirmedThought)
      }
      if (isCurrent(ticket, 'thought')) setThoughtWbStatus({ error: safeStatusError(error, t('operationError')), conflict })
      if (canUpdateDraft(ticket, 'thought') && options.profile && error === 'API key is required for non-local endpoints') {
        setInvalidKey(true)
        profileKeyInput.current?.focus()
        setThoughtWbStatus({ error: t('thoughtNewKeyRequired') })
      }
    }
    return enqueueOperation(['thought'], async (ticket, signal) => {
      const expectedRevision = await revisionForWrite('thought', baseline, signal)
      const upsert = params.upsertProfile as Record<string, unknown> | undefined
      const payload = upsert !== undefined && options.profile?.id
        ? { ...params, upsertProfile: { ...upsert, id: options.profile.id } }
        : params
      const res = await callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
        method: 'POST', body: { action: 'save-config', params: { ...payload, expectedRevision, mutationId } }, signal,
      })
      if (signal.aborted) return
      if (res.ok !== true) {
        if (res.code === 'settings-conflict') {
          revisions.conflict('thought', res.revision)
          if (translationId) translationBaselines.current.set(translationId, revisions.capture('thought'))
          if (promptVersion !== undefined) promptBaseline.current = revisions.capture('thought')
          operations.current.thoughtDraftRevision = revisions.capture('thought')
          if (operations.current.active) applyThoughtRpcState(res, false)
          publishThoughtFlags(res)
        }
        reportFailure(ticket, res.error ?? options.failure ?? t('operationError'), true, res.code === 'settings-conflict')
        return
      }
      revisions.commit('thought', res.revision)
      confirmTranslationEdit(res)
      if (options.profile !== undefined && typeof res.activeProfileId === 'string') options.profile.id = res.activeProfileId
      if (operations.current.active) {
        applyThoughtRpcState(res, canUpdateDraft(ticket, 'thought') && (options.replaceDraft === true || !operations.current.dirty.thought))
      }
      publishThoughtFlags(res, !!translationId || params.stylePreset !== undefined)
      if (canUpdateDraft(ticket, 'thought')) {
        if (options.success !== undefined) setThoughtWbStatus(options.success)
        options.saved?.(res)
      }
    }, async (ticket, error, signal) => {
      reportFailure(ticket, error instanceof Error ? error.message : (options.failure ?? t('operationError')), false)
      // A transport failure can follow a committed write. Reconcile before the next queued mutation.
      let confirmed: ThoughtRpcState
      const read = revisions.beginRead('thought')
      try {
        confirmed = await callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', { method: 'POST', body: { action: 'get-config' }, signal })
      } catch {
        // The original operation error remains visible; an unavailable snapshot cannot prove rollback.
        return
      }
      if (signal.aborted || confirmed.ok !== true || !revisions.acceptRead('thought', read, confirmed.revision, confirmed.lastMutationId === mutationId)) return
      operations.current.thoughtDraftRevision = revisions.capture('thought')
      const previous = operations.current.confirmedThought
      const flagsChanged = confirmed.translateTitles !== previous?.translateTitles
        || confirmed.translateToolSummaries !== previous?.translateToolSummaries
      if (confirmed.lastMutationId === mutationId) confirmTranslationEdit(confirmed)
      if (operations.current.active) {
        const replaceDraft = canUpdateDraft(ticket, 'thought') && (options.rollbackSelection === true || !operations.current.dirty.thought)
        applyThoughtRpcState(confirmed, replaceDraft)
        restoreStyle(ticket)
      }
      if (flagsChanged || translationId || params.stylePreset !== undefined) publishThoughtFlags(confirmed, !!translationId || params.stylePreset !== undefined)
    })
  }

  const saveThoughtPrompt = () => {
    const edit = promptEdit.current
    if (promptComposing.current || promptSaving.current === edit) return
    promptSaving.current = edit
    void mutateThought({ stylePreset: 'custom', customPrompt: thoughtCustomPrompt.trim() }, { success: copy.saved })
      .finally(() => { if (promptSaving.current === edit) promptSaving.current = undefined })
  }

  const startProfileDraft = (copy: boolean): void => {
    beginOperation(['thought'])
    markEdited('thought')
    operations.current.profile = { id: '' }
    setThoughtActiveProfileId('')
    setThoughtProfileName('')
    setThoughtApiKey('')
    setThoughtMaskedApiKey('')
    setThoughtHasApiKey(false)
    setThoughtModels([])
    setModelFilter('')
    if (!copy) {
      setThoughtBaseUrl('')
      setThoughtModel('')
      setThoughtProtocol('openai-compat')
    }
  }

  const saveProfile = (saved?: (state: ThoughtRpcState) => void): Promise<void> | undefined => {
    const rawBaseUrl = profileText(thoughtBaseUrl)
    if (rawBaseUrl === '' && profileChanged) {
      setThoughtWbStatus({ error: t('thoughtUrlRequired') })
      return
    }
    if (rawBaseUrl !== '') {
      const endpoint = validateThoughtEndpointUrl(rawBaseUrl)
      if (!endpoint.ok) {
        setThoughtWbStatus({ error: endpoint.error })
        return
      }
    }
    const proxy = validateThoughtProxyDraft(thoughtProxyUrl, thoughtSavedMaskedProxy)
    if (!proxy.ok) {
      setThoughtWbStatus({ error: proxy.error })
      return
    }
    const params: Record<string, unknown> = {
      proxyMode: thoughtProxyMode,
    }
    if (thoughtSavedMaskedProxy === '' || thoughtProxyUrl.trim() !== thoughtSavedMaskedProxy) {
      params.proxyUrl = thoughtProxyUrl
    }
    if (rawBaseUrl !== '') {
      const upsert: Record<string, unknown> = {
        name: profileText(thoughtProfileName) || 'Profile',
        baseUrl: rawBaseUrl,
        model: profileText(thoughtModel),
        protocol: thoughtProtocol,
      }
      if (thoughtActiveProfileId !== '') upsert.id = thoughtActiveProfileId
      if (profileText(thoughtApiKey) !== '') upsert.apiKey = profileText(thoughtApiKey)
      params.upsertProfile = upsert
    }
    return mutateThought(params, { replaceDraft: true, success: 'Saved', failure: 'Save failed', profile: operations.current.profile, saved })
  }

  const testThoughtConnection = (): void => {
    const rawBaseUrl = profileText(thoughtBaseUrl)
    if (rawBaseUrl === '') {
      setThoughtWbStatus({ error: t('thoughtUrlRequired') })
      return
    }
    const endpoint = validateThoughtEndpointUrl(rawBaseUrl)
    if (!endpoint.ok) {
      setThoughtWbStatus({ error: endpoint.error })
      return
    }
    const proxy = validateThoughtProxyDraft(thoughtProxyUrl, thoughtSavedMaskedProxy)
    if (!proxy.ok) {
      setThoughtWbStatus({ error: proxy.error })
      return
    }
    const pending = saveProfile((savedState) => {
      const profiles = Array.isArray(savedState.profiles) ? savedState.profiles : []
      const activeId = typeof savedState.activeProfileId === 'string' ? savedState.activeProfileId : ''
      const active = profiles.find(profile => profile.id === activeId) ?? profiles[0]
      const testProfileId = active?.id ?? ''
      const testBaseUrl = typeof active?.baseUrl === 'string' ? active.baseUrl : ''
      if (testProfileId === '' || testBaseUrl === '') {
        setThoughtWbStatus({ error: t('operationError') })
        return
      }
      const testProtocol = active?.protocol ?? 'openai-compat'
      const testModel = typeof active?.model === 'string' ? active.model : ''
      const savedProxyMode = savedState.proxyMode === 'auto' || savedState.proxyMode === 'custom' || savedState.proxyMode === 'direct'
        ? savedState.proxyMode
        : undefined
      const proxyParams: Record<string, unknown> = savedProxyMode !== undefined && typeof savedState.proxyUrl === 'string'
        ? {
            proxyMode: savedProxyMode,
            customProxyUrl: savedProxyMode === 'custom' ? savedState.proxyUrl : '',
          }
        : {}
      setPendingThoughtTest({
        profileId: testProfileId,
        baseUrl: testBaseUrl,
        apiKey: '',
        model: testModel,
        protocol: testProtocol,
        ...proxyParams,
        targetLang: locale,
      })
    })
    if (pending === undefined) return
  }

  const goToProfile = (destination: ProfileDestination, state = operations.current.confirmedThought) => {
    setProfileDestination(undefined)
    if (destination.kind === 'manage') {
      void mutateThought({ [destination.action]: destination.value }, { replaceDraft: true, success: copy.saved })
      return
    }
    if (destination.kind !== 'select') {
      startProfileDraft(destination.kind === 'copy')
      profileNameInput.current?.focus()
      return
    }
    const profile = state?.profiles?.find(p => p.id === destination.id && p.enabled !== false)
    if (!profile) { setThoughtWbStatus({ error: t('settingsConflict'), conflict: true }); return }
    operations.current.profile = { id: profile.id }
    setThoughtActiveProfileId(profile.id)
    setThoughtProfileName(profile.name)
    setThoughtBaseUrl(profile.baseUrl)
    setThoughtModel(profile.model)
    setThoughtProtocol(profile.protocol ?? 'openai-compat')
    setThoughtHasApiKey(profile.hasApiKey)
    setThoughtMaskedApiKey(profile.maskedApiKey)
    setThoughtApiKey('')
    void mutateThought({ activeProfileId: profile.id }, { replaceDraft: true, rollbackSelection: true })
  }

  const requestProfile = (destination: ProfileDestination) => {
    if (leavingProfile) return
    if (!profileDirty) { goToProfile(destination); return }
    setProfileDestination(destination)
  }

  const saveAndLeave = (destination: ProfileDestination) => {
    if (profileLeaveTicket.current) return
    const pending = saveProfile(state => {
      // A local edit, a newer operation or leaving the tab cancels navigation.
      if (profileLeaveTicket.current === destination) goToProfile(destination, state)
    })
    if (!pending) return
    profileLeaveTicket.current = destination
    setLeavingProfile(true)
    void pending.finally(() => {
      if (profileLeaveTicket.current === destination) profileLeaveTicket.current = undefined
      if (operations.current.active && !profileLeaveTicket.current) setLeavingProfile(false)
    })
  }

  const queryThought = (
    body: { action: string; params: Record<string, unknown> },
    report: (res: ThoughtRpcState) => void,
    fallback: string,
  ): void => {
    thoughtQuery.current?.abort()
    const request = new AbortController()
    thoughtQuery.current = request
    setDiagnosing(body.action === 'diagnose')
    const ticket = beginOperation(['thought'])
    void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', { method: 'POST', body, signal: request.signal }).then((res) => {
      if (!request.signal.aborted && canUpdateDraft(ticket, 'thought')) report(res)
    }).catch((err: unknown) => {
      if (!request.signal.aborted && canUpdateDraft(ticket, 'thought')) {
        setThoughtWbStatus(body.action !== 'diagnose' ? safeStatusError(err, fallback) : fallback)
      }
    }).finally(() => {
      if (thoughtQuery.current === request) {
        thoughtQuery.current = null
        setDiagnosing(false)
      }
    })
  }

  useEffect(() => {
    if (pendingThoughtTest === null) return
    const params = pendingThoughtTest
    setPendingThoughtTest(null)
    queryThought({
      action: 'test-connection',
      params,
    }, (res) => {
      if (res.ok === false) {
        setThoughtWbStatus(safeStatusError(res.error, 'Test failed'))
        return
      }
      setThoughtWbStatus(res.translatedText ?? 'OK')
    }, 'Test failed')
  }, [pendingThoughtTest])

  const applySuggesterRpcState = (res: SuggesterRpcState, snapshot?: BetaSnapshot): void => {
    if (typeof res.cacheSize === 'number' && Number.isSafeInteger(res.cacheSize) && res.cacheSize >= 0) {
      setSuggesterCacheSize(res.cacheSize)
      suggesterCacheEpoch.current++
    }
    const confirmed = { ...operations.current.confirmedSuggester }
    for (const key of ['enabled', 'ttlMinutes', 'activeProfileId'] as const) {
      if (res[key] !== undefined && isFreshBetaField('suggester', key, snapshot)) Object.assign(confirmed, { [key]: res[key] })
    }
    operations.current.confirmedSuggester = confirmed

    if (Array.isArray(res.profiles) && canApplyBetaField('suggester', 'profiles', snapshot)) setSuggesterProfiles(res.profiles)
    if (typeof res.enabled === 'boolean' && canApplyBetaField('suggester', 'enabled', snapshot)) setSuggesterEnabled(res.enabled)
    if (typeof res.ttlMinutes === 'number' && Number.isFinite(res.ttlMinutes) && canApplyBetaField('suggester', 'ttlMinutes', snapshot)) {
      setSuggesterTtlMinutes(res.ttlMinutes)
    }
    if (typeof res.activeProfileId === 'string' && canApplyBetaField('suggester', 'activeProfileId', snapshot)) {
      const id = res.activeProfileId
      setSuggesterActiveProfileId(id)
      setProfileBindings(previous => previous && { ...previous, suggester: id })
    }
    if (res.modelsByProfile && typeof res.modelsByProfile === 'object') {
      const models = res.modelsByProfile
      const ids = new Set([
        ...Object.keys(models),
        ...[...operations.current.fields.suggester.keys()].filter(key => key.startsWith('model:')).map(key => key.slice(6)),
      ])
      const confirmedModels = { ...confirmed.modelsByProfile }
      for (const id of ids) {
        if (!isFreshBetaField('suggester', `model:${id}`, snapshot)) continue
        if (models[id] === undefined) Reflect.deleteProperty(confirmedModels, id)
        else confirmedModels[id] = models[id]
      }
      confirmed.modelsByProfile = confirmedModels
      const accepted = [...ids].filter(id => canApplyBetaField('suggester', `model:${id}`, snapshot))
      setSuggesterModelsByProfile((previous) => {
        const next = { ...previous }
        for (const id of accepted) {
          if (models[id] === undefined) Reflect.deleteProperty(next, id)
          else next[id] = models[id]
        }
        return next
      })
    }
  }

  const applyWallpaperRpcState = (res: WallpaperRpcState, snapshot?: BetaSnapshot, selectionIsFresh = true): void => {
    if (selectionIsFresh) setWallpaperSelection(previous => ({ ...previous, ...res }))
    setWallpaperConfigUnreadable(res.configLoadError === 'config-unreadable')
    const confirmed = { ...operations.current.confirmedWallpaper }
    for (const key of [...WALLPAPER_OPTICS_KEYS, 'enabled', 'mediaPath', 'path', 'mediaType', 'opacity', 'blurPx', 'dimOverlay', 'convOverlay', 'fit', 'pauseOnBlur', 'steamFilter', 'activeRecentId'] as const) {
      const field = key === 'path' || key === 'mediaType' || key === 'activeRecentId' ? 'mediaPath' : key
      if (res[key] !== undefined && isFreshBetaField('wallpaper', field, snapshot)) Object.assign(confirmed, { [key]: res[key] })
    }
    // Artwork and scene IDs belong to the confirmed Workshop folder, even with an unsaved path draft.
    if (typeof res.steamRoot === 'string' && canApplyBetaField('wallpaper', 'steamRoot', snapshot)) {
      const rootChanged = res.steamRoot !== confirmed.steamRoot
      if (rootChanged || typeof res.steamArtworkId === 'string') {
        confirmed.steamArtworkId = res.steamArtworkId
        setSteamArtworkId(res.steamArtworkId)
      }
      if (rootChanged || res.steamSceneId !== undefined) {
        confirmed.steamSceneId = res.steamSceneId
        setSteamSceneId(res.steamSceneId ?? undefined)
      }
      confirmed.steamRoot = res.steamRoot
      setSteamRoot(res.steamRoot)
    }
    operations.current.confirmedWallpaper = confirmed
    const acceptedOptics = Object.fromEntries(WALLPAPER_OPTICS_KEYS.filter(key => res[key] !== undefined && canApplyBetaField('wallpaper', key, snapshot)).map(key => [key, res[key]]))
    setWallpaperOptics(previous => normalizeWallpaperOptics(acceptedOptics, previous))
    if (typeof res.enabled === 'boolean' && canApplyBetaField('wallpaper', 'enabled', snapshot)) setWallpaperEnabled(res.enabled)
    const path = res.mediaPath ?? res.path
    if ((typeof path === 'string' || typeof res.activeRecentId === 'string')
      && canApplyBetaField('wallpaper', 'mediaPath', snapshot)) {
      if (typeof path === 'string') setWallpaperPath(path)
      if (typeof res.activeRecentId === 'string') setWallpaperActiveRecentId(res.activeRecentId)
    }
    const workshopFilter = readWallpaperWorkshopFilter(res.steamFilter)
    if (workshopFilter && canApplyBetaField('wallpaper', 'steamFilter', snapshot)) setSteamFilter(workshopFilter)
    if (typeof res.opacity === 'number' && Number.isFinite(res.opacity) && canApplyBetaField('wallpaper', 'opacity', snapshot)) setWallpaperOpacity(res.opacity)
    if (typeof res.blurPx === 'number' && Number.isFinite(res.blurPx) && canApplyBetaField('wallpaper', 'blurPx', snapshot)) setWallpaperBlur(res.blurPx)
    if (typeof res.dimOverlay === 'number' && Number.isFinite(res.dimOverlay) && canApplyBetaField('wallpaper', 'dimOverlay', snapshot)) setWallpaperDim(res.dimOverlay)
    if ((res.convOverlay === null || typeof res.convOverlay === 'number' && Number.isFinite(res.convOverlay)) && canApplyBetaField('wallpaper', 'convOverlay', snapshot)) setWallpaperConvOverlay(res.convOverlay)
    if ((res.fit === 'cover' || res.fit === 'contain') && canApplyBetaField('wallpaper', 'fit', snapshot)) setWallpaperFit(res.fit)
    if (typeof res.pauseOnBlur === 'boolean' && canApplyBetaField('wallpaper', 'pauseOnBlur', snapshot)) setWallpaperPauseOnBlur(res.pauseOnBlur)
    const library = readWallpaperGalleryLibrary(res.library)
    if (library !== undefined && canApplyBetaField('wallpaper', 'library', snapshot)) {
      confirmed.library = library
      operations.current.confirmedWallpaper = confirmed
      setWallpaperLibrary(library)
    }
  }

  const reportBetaFailure = (ticket: SettingsTicket, error: unknown): void => {
    if (isCurrent(ticket, 'beta')) {
      setBetaWbStatus({ error: safeStatusError(error, t('operationError')) })
    }
  }

  const publishSuggesterState = (res: SuggesterRpcState): void => {
    if (res.enabled === undefined && res.ttlMinutes === undefined) return
    window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', {
      detail: {
        revision: res.revision,
        ...(res.enabled !== undefined ? { enabled: res.enabled } : {}),
        ...(res.ttlMinutes !== undefined ? { ttlMinutes: res.ttlMinutes } : {}),
      },
    }))
  }

  const publishWallpaperState = (res: WallpaperRpcState): void => {
    window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
      detail: {
        ...Object.fromEntries(WALLPAPER_OPTICS_KEYS.filter(key => res[key] !== undefined).map(key => [key, res[key]])),
        revision: res.revision,
        enabled: res.enabled,
        mediaPath: res.mediaPath ?? res.path,
        mediaKind: res.mediaType === '' ? undefined : res.mediaType,
        opacity: res.opacity,
        blurPx: res.blurPx,
        dimOpacity: res.dimOverlay,
        convOverlay: res.convOverlay,
        fit: res.fit,
        pauseOnBlur: res.pauseOnBlur,
        ...(res.mediaRecipes === undefined ? {} : { mediaRecipes: res.mediaRecipes }),
        ...(res.steamSceneId === undefined ? {} : { steamSceneId: res.steamSceneId }),
        ...(res.steamArtworkId === undefined ? {} : { steamArtworkId: res.steamArtworkId }),
        ...(res.liveScene === undefined ? {} : { liveScene: res.liveScene }),
        ...(res.restoreLiveScene === undefined ? {} : { restoreLiveScene: res.restoreLiveScene }),
      },
    }))
  }

  const reconcileBetaFailure = async (
    area: 'suggester' | 'wallpaper', ticket: SettingsTicket, error: unknown, signal: AbortSignal, mutationId: string,
  ): Promise<void> => {
    reportBetaFailure(ticket, error)
    const snapshot = captureBetaSnapshot(area)
    const revisions = operations.current.revisions
    const read = revisions.beginRead(area)
    try {
      if (area === 'suggester') {
        const confirmed = await callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
          method: 'POST', body: { action: 'get-config' }, signal,
        })
        if (signal.aborted || confirmed.ok !== true) return
        if (!revisions.acceptRead(area, read, confirmed.revision, confirmed.lastMutationId === mutationId)) return
        for (const field of operations.current.fields[area].values()) field.revision = revisions.capture(area)
        const previous = operations.current.confirmedSuggester
        const changed = confirmed.enabled !== previous?.enabled || confirmed.ttlMinutes !== previous?.ttlMinutes
        if (operations.current.active) applySuggesterRpcState(confirmed, snapshot)
        if (changed) publishSuggesterState(confirmed)
      } else {
        const confirmed = await callPrismApi<WallpaperRpcState>('/prism-api/wallpaper/rpc', {
          method: 'POST', body: { action: 'get-config' }, signal,
        })
        if (signal.aborted || confirmed.ok !== true) return
        if (!revisions.acceptRead(area, read, confirmed.revision, confirmed.lastMutationId === mutationId)) return
        for (const field of operations.current.fields[area].values()) field.revision = revisions.capture(area)
        const previous = operations.current.confirmedWallpaper
        const keys = ['enabled', 'mediaPath', 'path', 'mediaType', 'opacity', 'blurPx', 'dimOverlay', 'fit', 'pauseOnBlur', 'library'] as const
        const changed = keys.some(key => confirmed[key] !== previous?.[key])
        if (operations.current.active) applyWallpaperRpcState(confirmed, snapshot)
        if (changed) publishWallpaperState(confirmed)
      }
    } catch {
      // The original error remains visible; an unavailable read cannot establish whether the write committed.
    }
  }

  const saveSuggester = (params: SuggesterConfigPatch): void => {
    const mutationId = crypto.randomUUID()
    const revisions = operations.current.revisions
    const baseline = revisions.capture('suggester')
    const keys = Object.keys(params).filter(key => key !== 'profileId' && key !== 'model')
    if (params.profileId !== undefined && params.model !== undefined) keys.push(`model:${params.profileId}`)
    const submission = beginBetaSubmission('suggester', keys)
    enqueueOperation(['suggester', 'beta'], async (ticket, signal) => {
      const expectedRevision = await revisionForWrite('suggester', baseline, signal)
      const res = await callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
        method: 'POST', body: { action: 'save-config', params: { ...params, expectedRevision, mutationId } }, signal,
      })
      if (signal.aborted) return
      if (res.ok === false) {
        finishBetaSubmission('suggester', submission, 'failed')
        if (res.code === 'settings-conflict') {
          revisions.conflict('suggester', res.revision)
          if (operations.current.active) applySuggesterRpcState(res)
          publishSuggesterState(res)
          if (isCurrent(ticket, 'beta')) setBetaConflict('suggester')
          return
        }
        reportBetaFailure(ticket, new Error(res.error ?? t('operationError')))
        return
      }
      if (res.ok !== true) throw new Error(res.error ?? t('operationError'))
      revisions.commit('suggester', res.revision)
      finishBetaSubmission('suggester', submission, 'saved')
      if (operations.current.active) applySuggesterRpcState({
        ...params,
        ...(params.profileId !== undefined && params.model !== undefined
          ? { modelsByProfile: { ...operations.current.confirmedSuggester?.modelsByProfile, [params.profileId]: params.model } }
          : {}),
        ...res,
      })
      const enabled = res.enabled ?? params.enabled
      const ttlMinutes = res.ttlMinutes ?? params.ttlMinutes
      publishSuggesterState({
        ...(enabled !== undefined ? { enabled } : {}),
        ...(ttlMinutes !== undefined ? { ttlMinutes } : {}),
      })
    }, (ticket, error, signal) => {
      finishBetaSubmission('suggester', submission, 'failed')
      return reconcileBetaFailure('suggester', ticket, error, signal, mutationId)
    })
  }

  const querySuggester = (
    action: 'fetch-models' | 'test-connection',
    params: { profileId: string; model?: string },
    report: (res: SuggesterRpcState) => void,
  ): void => {
    if (!params.profileId || suggesterQuery.current) return
    const request = new AbortController()
    suggesterQuery.current = request
    setSuggesterBusy(action)
    if (action === 'fetch-models') setSuggesterCatalog(undefined)
    const ticket = beginOperation(['beta'])
    suggesterFeedback.current = ticket
    void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
      method: 'POST', body: { action, params }, signal: request.signal,
    }).then((res) => {
      if (request.signal.aborted || !canUpdateDraft(ticket, 'beta')) return
      if (res.ok !== true) throw new Error(res.reason === 'profile-unavailable' ? t('suggesterChooseProfile') : res.error ?? t('operationError'))
      if (res.cacheSize !== undefined) applySuggesterRpcState({ cacheSize: res.cacheSize })
      report(res)
    }).catch((error: unknown) => {
      if (!request.signal.aborted && canUpdateDraft(ticket, 'beta')) reportBetaFailure(ticket, error)
    }).finally(() => {
      if (suggesterQuery.current === request) {
        suggesterQuery.current = null
        setSuggesterBusy(undefined)
      }
    })
  }

  const clearSuggesterCache = (): void => {
    enqueueOperation(['suggester', 'beta'], async (ticket, signal) => {
      const res = await callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
        method: 'POST', body: { action: 'clear-cache' }, signal,
      })
      if (signal.aborted) return
      if (res.ok !== true) throw new Error(res.error ?? t('operationError'))
      suggesterCacheEpoch.current++
      if (operations.current.active) setSuggesterCacheSize(0)
      window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', { detail: { clearCache: true } }))
      if (canUpdateDraft(ticket, 'beta')) setBetaWbStatus(t('suggesterCacheCleared'))
    }, reportBetaFailure)
  }

  const mutateWallpaper = (
    action: WallpaperMutationAction,
    params: Record<string, unknown> = {},
    success?: string,
    onResult?: (result: WallpaperRpcState) => void,
  ): Promise<void> => {
    if (settingsLocked) return Promise.resolve()
    const mutationId = crypto.randomUUID()
    const revisions = operations.current.revisions
    const baseline = action === 'set-config'
      ? Object.keys(params).map(key => betaField('wallpaper', key)).find(field => field.dirty)?.revision ?? revisions.capture('wallpaper')
      : revisions.capture('wallpaper')
    const resetField = action === 'reset-optics-field' ? resolveWallpaperResetField(params.field) : undefined
    let submissionKeys = ['enabled', 'mediaPath']
    if (action === 'set-config') submissionKeys = Object.keys(params)
    if (action === 'toggle-favorite' || action === 'remove-recent' || action === 'restore-recent') submissionKeys = ['library']
    if (action === 'select-recent' || action === 'select-steam' || action === 'bake-scene'
      || action === 'switch-scene-mode' || action === 'apply-baked-scene') {
      submissionKeys = ['library', 'enabled', 'mediaPath']
    }
    if (action === 'authorize-steam') submissionKeys = ['steamRoot']
    if (action === 'reset-media-preset') submissionKeys = Object.keys(WALLPAPER_SMART_PRESET)
    if (resetField !== undefined) submissionKeys = [resetField]
    const submission = beginBetaSubmission('wallpaper', submissionKeys, action === 'set-config')
    wallpaperBusyCount.current++
    if (operations.current.active) setWallpaperBusy(true)
    const operation = enqueueOperation(['wallpaper', 'beta'], async (ticket, signal) => {
      const expectedRevision = await revisionForWrite('wallpaper', baseline, signal)
      const res = await callPrismApi<WallpaperRpcState>('/prism-api/wallpaper/rpc', {
        method: 'POST', body: { action, params: { ...params, expectedRevision, mutationId } }, signal,
      })
      if (signal.aborted) return
      if ((action === 'pick-media' || action === 'bake-scene' || action === 'switch-scene-mode' || action === 'select-steam' || action === 'apply-baked-scene')
        && res.ok === false && res.cancelled === true) {
        finishBetaSubmission('wallpaper', submission, 'cancelled')
        return
      }
      if (res.ok === false) {
        finishBetaSubmission('wallpaper', submission, 'failed')
        if (res.code === 'settings-conflict') {
          revisions.conflict('wallpaper', res.revision)
          for (const field of operations.current.fields.wallpaper.values()) field.revision = revisions.capture('wallpaper')
          if (operations.current.active) applyWallpaperRpcState(res)
          publishWallpaperState(res)
          if (isCurrent(ticket, 'beta')) setBetaConflict('wallpaper')
          return
        }
        reportBetaFailure(ticket, new Error(wallpaperCardError(locale, res.code) ?? res.error ?? t('operationError')))
        return
      }
      if (res.ok !== true) throw new Error(res.error ?? t('operationError'))
      revisions.commit('wallpaper', res.revision)
      const confirmed = { ...(action === 'clear-media' ? { enabled: false, mediaPath: '' }
        : action === 'authorize-steam' ? {} : params), ...res }
      if (confirmed.mediaPath === undefined && res.path !== undefined) confirmed.mediaPath = res.path
      if (action === 'pick-media' && confirmed.mediaPath) confirmed.enabled ??= true
      finishBetaSubmission('wallpaper', submission, 'saved')
      if (operations.current.active) applyWallpaperRpcState(confirmed)
      publishWallpaperState(confirmed)
      if (onResult !== undefined && operations.current.active) onResult(confirmed)
      if (success !== undefined && canUpdateDraft(ticket, 'beta')) setBetaWbStatus(success)
    }, (ticket, error, signal) => {
      finishBetaSubmission('wallpaper', submission, 'failed')
      return reconcileBetaFailure('wallpaper', ticket, error, signal, mutationId)
    })
    return operation.finally(() => {
      wallpaperBusyCount.current = Math.max(0, wallpaperBusyCount.current - 1)
      if (operations.current.active) setWallpaperBusy(wallpaperBusyCount.current > 0)
    })
  }

  const wallpaperMediaKey = computeWallpaperMediaKey({ ...wallpaperOptics, mediaPath: wallpaperPath, steamSceneId, steamArtworkId })
  const resetWallpaperField = (field: WallpaperResetField): void => {
    mutateWallpaper('reset-optics-field', { field, expectedMediaKey: wallpaperMediaKey })
  }

  const renderWallpaperReset = (field: WallpaperResetField, value: unknown, label: string) => {
    if (value === WALLPAPER_FIELD_DEFAULTS[field]) return null
    const caption = t('resetConfigBtn')
    return <button type="button" className={css.actionBtn} aria-label={`${caption} · ${label}`}
      data-prism-wallpaper-reset-field={field} onClick={() => resetWallpaperField(field)}>{caption}</button>
  }

  const wallpaperSlider = (key: WallpaperVisualField, title: string, value: number, set: (value: number) => void, automatic?: string) => (
    <WallpaperVisualSlider className={css.wbStatus} field={key} title={title} value={value} automatic={automatic} locked={settingsLocked}
      capture={() => operations.current.revisions.capture('wallpaper')} preview={next => previewWallpaperVisual?.(key, next)}
      onGestureChange={active => setWallpaperGesture(current => active ? key : current === key ? null : current)}
      commit={(next, revision) => {
        if (settingsLocked) return Promise.resolve()
        editBetaField('wallpaper', key)
        betaField('wallpaper', key).revision = revision
        set(next)
        return mutateWallpaper('set-config', { [key]: next })
      }} />
  )

  const applyWallpaperDraft = (): void => {
    const values: WallpaperConfigPatch = {
      ...wallpaperOptics,
      enabled: wallpaperEnabled, mediaPath: wallpaperPath, opacity: wallpaperOpacity,
      blurPx: wallpaperBlur, dimOverlay: wallpaperDim, convOverlay: wallpaperConvOverlay, fit: wallpaperFit, pauseOnBlur: wallpaperPauseOnBlur,
    }
    const patch: WallpaperConfigPatch = {}
    for (const key of Object.keys(values) as (keyof WallpaperConfigPatch)[]) {
      const field = betaField('wallpaper', key)
      if (field.dirty && !field.pending) Object.assign(patch, { [key]: values[key] })
    }
    if (patch.mediaPath !== undefined) patch.enabled = patch.mediaPath.trim() !== ''
    if (Object.keys(patch).length > 0) mutateWallpaper('set-config', patch, WALLPAPER_CARD_COPY[locale].applied)
  }

  useEffect(() => {
    let cancelled = false
    const owner = operations.current
    const versions = { ...owner.versions }
    const thoughtOperation = owner.latest.thought
    const idleAtStart = owner.tail === undefined
    const canHydrate = (area: SettingsArea): boolean =>
      !cancelled && owner.active && (area === 'thought'
        ? thoughtOperation === owner.latest.thought && idleAtStart && owner.tail === undefined
        : versions[area] === owner.versions[area])
    const hydrateAll = (signal: AbortSignal): void => {
      const revisions = owner.revisions
      const thoughtRead = revisions.beginRead('thought')
      const suggesterRead = revisions.beginRead('suggester')
      const cacheEpoch = suggesterCacheEpoch.current
      const wallpaperRead = revisions.beginRead('wallpaper')
      const suggesterSnapshot = captureBetaSnapshot('suggester')
      const wallpaperSnapshot = captureBetaSnapshot('wallpaper')
      void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
        signal,
      }).then((res) => {
        if (signal.aborted || !canHydrate('thought')) return
        if (res.ok === false) throw new Error('Thought settings unavailable')
        if (!revisions.acceptRead('thought', thoughtRead, res.revision)) return
        applyThoughtRpcState(res, !owner.dirty.thought)
        publishThoughtFlags(res)
      }).catch(() => { if (!signal.aborted && canHydrate('thought')) setThoughtWbStatus(t('operationError')) })

      void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
        signal,
      }).then((res) => {
        if (signal.aborted || cancelled || !owner.active) return
        if (res.ok === false) throw new Error('Suggester settings unavailable')
        revisions.acceptRead('suggester', suggesterRead, res.revision)
        applySuggesterRpcState(cacheEpoch === suggesterCacheEpoch.current ? res : { ...res, cacheSize: undefined }, suggesterSnapshot)
      }).catch(() => { if (!signal.aborted && canHydrate('suggester') && canHydrate('beta')) setBetaWbStatus(t('operationError')) })

      void callPrismApi<WallpaperRpcState>('/prism-api/wallpaper/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
        signal,
      }).then((res) => {
        if (signal.aborted || cancelled || !owner.active) return
        if (res.ok === false) throw new Error('Wallpaper settings unavailable')
        const selectionIsFresh = revisions.acceptRead('wallpaper', wallpaperRead, res.revision)
        applyWallpaperRpcState(res, wallpaperSnapshot, selectionIsFresh)
      }).catch(() => { if (!signal.aborted && canHydrate('wallpaper') && canHydrate('beta')) setBetaWbStatus(t('operationError')) })
    }

    void runSettingsOperation((signal) => {
      if (!cancelled && owner.active) hydrateAll(signal)
    })
    return () => { cancelled = true }
  }, [tab, serviceRevision])

  useEffect(() => {
    if (!nativeHost || tab !== 'config') return
    const controller = new AbortController()
    void callPrismApi<{ ok?: boolean; snapshots?: ConfigSnapshotSummary[] }>('/prism-api/config-snapshots/rpc', {
      method: 'POST', body: { action: 'list' }, signal: controller.signal,
    }).then(result => {
      if (controller.signal.aborted || result.ok !== true) return
      const snapshots = Array.isArray(result.snapshots) ? result.snapshots : []
      setConfigSnapshots(snapshots)
      if (!snapshots.some(snapshot => snapshot.id === configSnapshotId)) setConfigSnapshotId(snapshots[0]?.id ?? '')
    }).catch(() => { if (!controller.signal.aborted) setConfigSnapshotStatus(t('operationError')) })
    return () => controller.abort()
  }, [tab])

  const saveFont = async (field: 'chatFontCustom' | 'codeFontCustom', value: string) => {
    const version = ++saveFeedbackVersion.current
    try {
      await persistField(field, value)
      if (operations.current.active && version === saveFeedbackVersion.current) setSaveError(false)
    } catch (error) {
      if (operations.current.active && version === saveFeedbackVersion.current) setSaveError(true)
      throw error
    }
  }
  const chatEditor = useCustomFontEditor('chatFontCustom', settings.chatFontCustom, settings.chatFont === 'custom',
    value => saveFont('chatFontCustom', value), previewFont)
  const codeEditor = useCustomFontEditor('codeFontCustom', settings.codeFontCustom, settings.codeFont === 'custom',
    value => saveFont('codeFontCustom', value), previewFont)

  const clearCustomFont = (field: 'chatFontCustom' | 'codeFontCustom'): void => {
    const role = field === 'chatFontCustom' ? 'chat' : 'code'
    if (settingsLocked || fontResetPending.current[role] !== null) return
    const request = Symbol()
    fontResetPending.current[role] = request
    const editor = role === 'chat' ? chatEditor : codeEditor
    editor.reset()
    fontResetPreview.current[role]?.()
    let resetPreview: (() => void) | undefined
    try {
      resetPreview = previewFont?.(field, '')
    } catch {
      resetPreview = undefined
    }
    fontResetPreview.current[role] = resetPreview
    if (fontQueryPending === role) {
      fontQueryRequest.current = null
      setFontQueryPending(null)
    }
    setFontQueryFeedback(previous => ({ ...previous, [role]: null }))
    // This injected entry validates a sparse patch and calls NativePrismSettings.patch once.
    // Never spread the rendered settings snapshot: other fields may already have newer writes.
    const patch = role === 'chat' ? { chatFont: 'default', chatFontCustom: '' } : { codeFont: 'default', codeFontCustom: '' }
    persistSetting(async () => {
      try {
        const result = await importConfig(JSON.stringify({ settings: patch }))
        if (!result.ok) throw new Error(result.error)
      } catch (error) {
        if (operations.current.active && fontResetPending.current[role] === request) {
          editor.restore()
        }
        throw error
      } finally {
        if (fontResetPending.current[role] === request) {
          fontResetPending.current[role] = null
          const releasePreview = fontResetPreview.current[role]
          fontResetPreview.current[role] = undefined
          releasePreview?.()
        }
      }
    })
  }

  const onLoadLocalFonts = (role: FontRole): void => {
    if (fontQueryRequest.current !== null) return
    const request = Symbol()
    fontQueryRequest.current = request
    setFontQueryPending(role)
    setFontQueryFeedback(previous => ({ ...previous, [role]: { status: 'loading', families: [] } }))
    const complete = (result: LocalFontQueryResult): void => {
      if (!operations.current.active || fontQueryRequest.current !== request) return
      fontQueryRequest.current = null
      setFontQueryPending(null)
      setLocalFonts(result.families)
      setFontQueryFeedback(previous => ({ ...previous, [role]: result }))
    }
    try {
      void loadLocalFonts().then(result => {
        complete(Array.isArray(result) ? { status: result.length > 0 ? 'success' : 'empty', families: result } : result)
      }, () => { complete({ status: 'error', families: [] }) })
    } catch {
      complete({ status: 'error', families: [] })
    }
  }

  const renderFontQueryStatus = (role: FontRole) => {
    const result = fontQueryFeedback[role]
    if (result === null) return null
    const copy = FONT_SETTINGS_COPY[locale]
    return <span className={css.rowHint} role="status" aria-live="polite"
      data-prism-font-query-status={role} data-prism-font-query-result={result.status}>
      {result.status === 'success' ? copy.success(result.families.length) : copy[result.status]}
    </span>
  }

  const buildThoughtExportBlock = (): ExportedThoughtConfig => {
    const activeIndex = thoughtProfiles.findIndex(p => p.id === thoughtActiveProfileId)
    const active = activeIndex >= 0 ? thoughtProfiles[activeIndex] : undefined
    return {
      stylePreset: thoughtStylePreset,
      customPrompt: thoughtCustomPrompt,
      profiles: thoughtProfiles.map(p => ({
        name: p.name,
        baseUrl: p.baseUrl,
        model: p.model,
        ...(p.protocol !== undefined && p.protocol !== 'openai-compat' ? { protocol: p.protocol } : {}),
      })),
      ...(active !== undefined ? { activeProfile: active.name, activeProfileIndex: activeIndex } : {}),
    }
  }

  const onExport = (): void => {
    beginOperation(['config'])
    try {
      const thoughtExport = buildThoughtExportBlock()
      const json = exportConfig(thoughtExport)
      setJsonBuffer(json)
      setStatusNote(t('exportSuccess'))
    } catch {
      setStatusNote(t('operationError'))
    }
  }

  const onDownloadJson = (): void => {
    beginOperation(['config'])
    let url: string | undefined
    try {
      const thoughtExport = buildThoughtExportBlock()
      const json = jsonBuffer.trim() !== ''
        ? jsonBuffer
        : exportConfig(thoughtExport)
      if (jsonBuffer.trim() === '') setJsonBuffer(json)
      const blob = new Blob([json], { type: 'application/json' })
      url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `obsidian-prism-settings-v${(pluginVersion ?? PRISM_RELEASE).replace(/^v/, '')}.json`
      anchor.click()
      setStatusNote(t('exportSuccess'))
    } catch {
      setStatusNote(t('operationError'))
    } finally {
      if (url !== undefined) URL.revokeObjectURL(url)
    }
  }

  const applyImportedText = (source: string | (() => Promise<string>)): void => {
    if (settingsLocked) return
    const mutationId = crypto.randomUUID()
    const revisions = operations.current.revisions
    const baseline = revisions.capture('thought')
    enqueueOperation(['config', 'thought'], async (ticket, signal) => {
      const rawText = typeof source === 'string' ? source : await source()
      signal.throwIfAborted()
      if (typeof source !== 'string' && canUpdateDraft(ticket, 'config')) setJsonBuffer(rawText)
      const res = await importConfig(rawText)
      signal.throwIfAborted()
      if (!res.ok) {
        if (isCurrent(ticket, 'config')) setStatusNote(t('importError'))
        return
      }
      if (res.thought !== undefined) {
        try {
          const expectedRevision = await revisionForWrite('thought', baseline, signal)
          const saved = await callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
            method: 'POST',
            body: { action: 'import-config', params: { ...res.thought, expectedRevision, mutationId } },
            signal,
          })
          signal.throwIfAborted()
          if (saved.ok !== true) {
            if (saved.code === 'settings-conflict') {
              revisions.conflict('thought', saved.revision)
              operations.current.thoughtDraftRevision = revisions.capture('thought')
              if (operations.current.active) applyThoughtRpcState(saved, false)
            }
            if (isCurrent(ticket, 'config')) setStatusNote(t('importPartial'))
            return
          }
          revisions.commit('thought', saved.revision)
          if (operations.current.active) applyThoughtRpcState(saved, canUpdateDraft(ticket, 'thought'))
          publishThoughtFlags(saved)
          if ((saved.importedProfilesNeedingKeys ?? 0) > 0) {
            if (canUpdateDraft(ticket, 'config')) setStatusNote(t('importNeedsKeys'))
            return
          }
        } catch {
          if (signal.aborted) return
          // Theme settings are already persisted; report profile failures without claiming rollback.
          if (isCurrent(ticket, 'config')) setStatusNote(t('importPartial'))
          return
        }
      }
      if (canUpdateDraft(ticket, 'config')) setStatusNote(t('importSuccess'))
    })
  }

  const onImport = (): void => {
    applyImportedText(jsonBuffer)
  }

  const onReset = (): void => {
    if (settingsLocked) return
    enqueueOperation(['config'], async (ticket, signal) => {
      await resetDefaults(signal)
      if (signal.aborted) return
      if (canUpdateDraft(ticket, 'config')) {
        setJsonBuffer('')
        setFontQueryFeedback({ chat: null, code: null })
        setStatusNote(t('resetSuccess'))
      }
      if (nativeHost) await refreshConfigSnapshots(signal).catch(() => {})
    })
  }

  const refreshConfigSnapshots = async (signal?: AbortSignal): Promise<ConfigSnapshotSummary[]> => {
    const result = await callPrismApi<{ ok?: boolean; snapshots?: ConfigSnapshotSummary[] }>('/prism-api/config-snapshots/rpc', {
      method: 'POST', body: { action: 'list' }, ...(signal === undefined ? {} : { signal }),
    })
    if (result.ok !== true || !Array.isArray(result.snapshots)) throw new Error('Snapshot history unavailable')
    setConfigSnapshots(result.snapshots)
    return result.snapshots
  }

  const createConfigSnapshot = async (reason = 'manual'): Promise<ConfigSnapshotSummary> => {
    if (settingsLocked) throw new Error(t('settingsReadOnly'))
    const result = await callPrismApi<{ ok?: boolean; id?: string; createdAt?: string; reason?: string; bytes?: number; error?: string }>(
      '/prism-api/config-snapshots/rpc', { method: 'POST', body: { action: 'create', params: { settings, reason } } },
    )
    if (result.ok !== true || typeof result.id !== 'string') throw new Error(result.error ?? 'Snapshot creation failed')
    const summary = { id: result.id, createdAt: result.createdAt ?? '', reason: result.reason ?? reason, bytes: result.bytes ?? 0 }
    const snapshots = await refreshConfigSnapshots()
    setConfigSnapshotId(summary.id)
    setConfigSnapshotPreview(null)
    setConfigSnapshotDiff(null)
    return snapshots.find(snapshot => snapshot.id === summary.id) ?? summary
  }

  const previewConfigSnapshot = async (): Promise<void> => {
    if (!configSnapshotId) return
    setConfigSnapshotBusy(true)
    setConfigSnapshotStatus('')
    try {
      const result = await callPrismApi<{ ok?: boolean; id?: string; createdAt?: string; reason?: string; bytes?: number; settings?: Record<string, unknown>; error?: string }>(
        '/prism-api/config-snapshots/rpc', { method: 'POST', body: { action: 'preview', params: { id: configSnapshotId } } },
      )
      if (result.ok !== true || !result.settings) throw new Error(result.error ?? 'Snapshot preview failed')
      setConfigSnapshotPreview({ id: result.id ?? configSnapshotId, createdAt: result.createdAt ?? '', reason: result.reason ?? '', bytes: result.bytes ?? 0, settings: result.settings })
      setConfigSnapshotStatus('')
    } catch (error) {
      setConfigSnapshotStatus(safeStatusError(error, t('operationError')))
    } finally { setConfigSnapshotBusy(false) }
  }

  const compareConfigSnapshot = async (): Promise<void> => {
    if (!configSnapshotId) return
    setConfigSnapshotBusy(true)
    setConfigSnapshotStatus('')
    try {
      const result = await callPrismApi<ConfigSnapshotDiff & { ok?: boolean; error?: string }>(
        '/prism-api/config-snapshots/rpc', { method: 'POST', body: { action: 'diff', params: { id: configSnapshotId, settings } } },
      )
      if (result.ok !== true) throw new Error(result.error ?? 'Snapshot comparison failed')
      setConfigSnapshotDiff(result)
    } catch (error) {
      setConfigSnapshotStatus(safeStatusError(error, t('operationError')))
    } finally { setConfigSnapshotBusy(false) }
  }

  const restoreConfigSnapshot = (): void => {
    if (settingsLocked) return
    if (!configSnapshotPreview || !window.confirm(SNAPSHOT_COPY[locale][8])) return
    setConfigSnapshotBusy(true)
    setConfigSnapshotStatus('')
    void createConfigSnapshot('before-restore').then(() => {
      applyImportedText(JSON.stringify({ settings: configSnapshotPreview.settings }))
      setConfigSnapshotStatus(locale.startsWith('zh') ? '已提交恢复，正在应用配置。' : 'Restore submitted; applying settings.')
    }).catch(error => {
      setConfigSnapshotStatus(safeStatusError(error, t('operationError')))
    }).finally(() => setConfigSnapshotBusy(false))
  }

  const previewStyle = useMemo(() => {
    const isLight = colorScheme === 'light'
    const isHost = settings.palette === 'host'
    const isWarm = settings.palette === 'warm' || (settings.palette === 'obsidian' && isLight && settings.lightPreset === 'alabaster')
    const bg = isHost ? 'var(--dsw-alias-bg-base)' : isLight
      ? (isWarm ? '#F6F4EE' : '#F4F7FB')
      : (isWarm ? '#141312' : '#0B0B0E')
    const fg = isHost ? 'var(--dsw-alias-label-primary)' : isLight ? '#0F172A' : '#F2F2F5'
    const bubbleBg = isHost ? 'var(--dsw-alias-bg-layer-2)' : isLight ? (isWarm ? '#EFECE2' : '#EAF1FB') : 'rgba(255, 255, 255, 0.06)'
    const codeBg = isHost ? 'var(--dsw-alias-bg-layer-2)' : isLight ? (isWarm ? '#EAE4D8' : '#E6EDF7') : '#0D0F14'
    const accent = settings.accentTone === 'cobalt'
      ? '#4D6BFE'
      : settings.accentTone === 'iris'
        ? '#8B5CF6'
        : settings.accentTone === 'amber'
          ? '#F2B84B'
          : settings.accentTone === 'mono'
            ? '#94A3B8'
            : (isHost ? 'var(--dsw-alias-brand-primary)' : isWarm ? '#D97757' : '#669DF6')
    const radius = settings.cornerStyle === 'sharp' ? 4 : settings.cornerStyle === 'soft' ? 14 : 9
    const ambientMul = Number(settings.ambientIntensity) / 100
    // Reuse the idle horizon amplitude. Light previews ignore both dark-only controls.
    const idle = computeConvAuraOptics('idle', 0, !isLight, settings.darkAuraStyle, settings.darkAura, 'medium', ambientMul,
      settings.palette === 'warm' && settings.accentTone === 'follow')
    const glowAlpha = idle.strength * (!isLight && settings.darkAuraStyle === 'neon' ? 0.74 : 0.43)
    return {
      card: {
        background: bg,
        color: fg,
        borderRadius: `${radius}px`,
        boxShadow: ambientMul > 0 ? `0 8px 22px -10px color-mix(in srgb, ${accent} ${Math.round(glowAlpha * 100)}%, transparent)` : 'none',
        borderColor: accent,
      },
      bubble: {
        background: bubbleBg,
        borderRadius: `${radius}px`,
        fontFamily: resolveChatFontStack(settings.chatFont, settings.chatFontCustom) ?? 'inherit',
      },
      reply: {
        fontFamily: resolveChatFontStack(settings.chatFont, settings.chatFontCustom) ?? 'inherit',
      },
      code: {
        background: codeBg,
        borderRadius: `${Math.max(2, radius - 3)}px`,
        fontFamily: resolveCodeFontStack(settings.codeFont, settings.codeFontCustom, settings.codeLigatures),
        fontVariantLigatures: settings.codeLigatures ? 'contextual common-ligatures' : 'none',
      },
      accent,
    }
  }, [colorScheme, settings])

  const lightPresetHintKey: PrismI18nKey | null = colorScheme === 'dark'
    ? 'lightPresetDarkHint'
    : settings.palette === 'warm'
      ? 'lightPresetHintWarm'
      : settings.palette === 'host'
        ? 'lightPresetHintHost'
        : null

  const proxyHintInfo = useMemo<{ key: PrismI18nKey; warn: boolean } | null>(() => {
    const trimmed = thoughtProxyUrl.trim()
    if (trimmed === '') return null
    if (thoughtSavedMaskedProxy !== '' && trimmed === thoughtSavedMaskedProxy) {
      return { key: 'thoughtProxySavedAuthHint', warn: false }
    }
    return validateThoughtProxyDraft(thoughtProxyUrl, thoughtSavedMaskedProxy).ok
      ? { key: 'thoughtProxyValidHint', warn: false }
      : { key: 'thoughtProxyInvalidHint', warn: true }
  }, [thoughtProxyUrl, thoughtSavedMaskedProxy])

  const thoughtHasKeyDraft = profileText(thoughtApiKey) !== ''
  const keylessThoughtEndpoint = isKeylessAllowedEndpoint(thoughtBaseUrl)
  const showKeylessBadge = !thoughtHasApiKey && !thoughtHasKeyDraft && keylessThoughtEndpoint
  const showKeyRequiredHint = !thoughtHasApiKey && !thoughtHasKeyDraft
    && profileText(thoughtBaseUrl) !== '' && !keylessThoughtEndpoint

  useLayoutEffect(() => {
    const content = settingsContentRef.current
    if (!content) return
    const sync = (): void => {
      for (const node of content.querySelectorAll<HTMLElement>('[data-prism-settings-write]')) {
        if (settingsLocked) node.setAttribute('inert', '')
        else node.removeAttribute('inert')
      }
    }
    sync()
    if (!settingsLocked) return
    const observer = new MutationObserver(sync)
    observer.observe(content, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [settingsLocked, settingsHasConfirmedValue, settingsStatus])
  useEffect(() => {
    if (settingsLocked && mascotTheaterOpen) setMascotTheaterOpen(false)
  }, [settingsLocked, mascotTheaterOpen])
  useEffect(() => {
    if (tab !== 'beta' || settingsLocked) setWallpaperGesture(null)
  }, [tab, settingsLocked])

  if (settingsStatus !== 'ready' && !settingsHasConfirmedValue) {
    return <div ref={sectionRef} className={css.section} data-ag-prism-root="settings" data-prism-settings-section=""
      aria-disabled="true">
      <SettingsReadinessNotice locale={locale} status={settingsStatus} hasConfirmedValue={settingsHasConfirmedValue}
        retryable={settingsRetryable && typeof retrySettings === 'function'} onRetry={retrySettings} />
    </div>
  }

  return (
    <div ref={sectionRef} className={css.section} data-ag-prism-root="settings" data-prism-settings-section=""
      aria-busy={settingsStatus === 'loading' || undefined}
      data-prism-settings-locked={settingsLocked ? '' : undefined}
      data-prism-wallpaper-gesture={wallpaperGesture ?? undefined}
      onKeyDown={event => {
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing || event.keyCode === 229) return
        const target = event.target as HTMLElement
        if (!event.currentTarget.contains(target) || target.isContentEditable || target.closest('input,textarea,select,[contenteditable],[role="textbox"],[role="slider"],[role="menu"],[role="listbox"]')) return
        const modal = target.closest('dialog,[role="dialog"],[role="alertdialog"]')
        if (modal && event.currentTarget.contains(modal)) return
        if (event.key === '/' && searchInput.current) {
          event.preventDefault()
          searchInput.current.focus()
          searchInput.current.select()
        } else if (/^[1-6]$/.test(event.key)) {
          const next = SETTINGS_TABS[Number(event.key) - 1]?.[0]
          if (!next || !tabButtons.current[next]) return
          event.preventDefault()
          setTab(next)
          tabButtons.current[next]?.focus()
        }
      }}>
      {settingsStatus !== 'ready' ? <SettingsReadinessNotice locale={locale} status={settingsStatus} hasConfirmedValue={settingsHasConfirmedValue}
        retryable={settingsRetryable && typeof retrySettings === 'function'} onRetry={retrySettings} />
        : !settingsWritable ? <p className={css.rowHint} role="status" data-prism-settings-readonly="">{t('settingsReadOnly')}</p> : null}
      <div ref={settingsContentRef} className={css.settingsContent} data-prism-settings-controls="">
      {saveError && <div className={css.statusMsg} role="alert">{t('operationError')}</div>}
      <div className={css.headerCard}>
        <div className={css.headerTop}>
          <div className={css.brandCluster}>
            <span className={clsx(css.brandBadge, 'ag-cs-settings-brand-mark')} aria-hidden="true">
              <PrismWhaleEmblem
                size={20}
                logoInk={settings.logoInk}
                accentTone={settings.accentTone}
              />
            </span>
            <div>
              <div className={css.title}>{t('panelTitle')}</div>
              <div className={css.subtitle}>{t('panelSubtitle')}</div>
            </div>
          </div>
          <button
            type="button"
            className={clsx(css.segBtn, settings.enabled && css.segBtnActive)}
            aria-pressed={settings.enabled}
            data-prism-setting="enabled"
            data-prism-settings-write=""
            data-prism-setting-value={String(settings.enabled)}
            aria-describedby={settings.enabled ? undefined : tabGroupId + '-paused'}
            title={t(settings.enabled ? 'visualsDisableAction' : 'visualsEnableAction')}
            onClick={() => { setField('enabled', !settings.enabled) }}
          >
            {settings.enabled ? t('quickEnable') : t('quickDisable')}
          </button>
        </div>

        {!settings.enabled && <div id={tabGroupId + '-paused'} data-prism-visuals-paused="" className={css.rowHint}>{t('visualsPausedHint')}</div>}
        {settings.language !== 'auto' && hostLocale && hostLocale !== locale && !settingsLocked && (
          <div><button type="button" className={css.actionBtn} lang={hostLocale} data-prism-follow-language="" data-prism-settings-write=""
            onClick={() => { setField('language', 'auto') }}>{translatePrism(hostLocale, 'followHostLanguage')}</button></div>
        )}
        <div className={css.settingsSearch}>
          <label className={css.settingsSearchLabel} htmlFor={`${tabGroupId}-settings-search`}>{t('settingsSearchTitle')}</label>
          <div className={css.searchBox}>
            <input id={`${tabGroupId}-settings-search`} ref={searchInput} className={css.settingsSearchInput} type="search"
              placeholder={t('settingsSearchPlaceholder')} value={searchDraft ?? settingsQuery}
              aria-controls={searchActive ? `${tabGroupId}-matches` : undefined} aria-activedescendant={selectedId}
              onCompositionStart={() => { composing.current = true; setActiveResult(undefined) }}
              onCompositionEnd={event => { composing.current = false; commitQuery(event.currentTarget.value) }}
              onChange={event => {
                if (composing.current) setSearchDraft(event.target.value)
                else commitQuery(event.target.value)
              }}
              onFocus={() => { if (settingsQuery.trim() || modifiedOnly) setTab('all') }}
              onBlur={() => setActiveResult(undefined)}
              onKeyDown={event => {
                if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
                if (!searchActive || !searchMatches.length) return
                const count = searchMatches.length
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  const next = event.key === 'ArrowDown' ? (selectedIndex + 1) % count : (selectedIndex <= 0 ? count - 1 : selectedIndex - 1)
                  setActiveResult(resultKey(searchMatches[next]!))
                } else if (event.key === 'Enter') {
                  event.preventDefault()
                  focusSearchedField(searchMatches[Math.max(0, selectedIndex)]!)
                }
              }} />
            {!!settingsQuery && searchDraft === undefined && <button type="button" className={css.searchClear} data-prism-search-clear=""
              aria-label={t('settingsSearchClear')} title={t('settingsSearchClear')}
              onClick={() => { commitQuery(''); searchInput.current?.focus() }}>×</button>}
          </div>
          <button type="button" className={clsx(css.actionBtn, modifiedOnly && css.segBtnActive)} aria-pressed={modifiedOnly}
            data-prism-settings-modified-only="" onClick={() => { setActiveResult(undefined); setModifiedOnly(value => !value); setTab('all') }}>
            {t('settingsModifiedOnly')}
          </button>
        </div>
        {searchActive && <div id={`${tabGroupId}-matches`} className={css.searchResults} role="region" aria-label={t('settingsSearchTitle')}>
          {searchMatches.length === 0 ? <p className={css.rowHint} role="status">{t('settingsNoResults')}</p> : <ul>
            {searchMatches.map((field, index) => {
              const values = modifiedOnly && field.modified ? modifiedValues(t, settings, field.key, field.target, {
                theme: nativeThemePreference, contentSize: nativeAppearance?.fontSizes?.text ?? 14,
                uiFont: assets.text, terminalFont: assets.terminal,
              }) : undefined
              const resetTheme = field.target === 'themeOverride' && setHostTheme
              return <li key={resultKey(field)} className={css.searchResultRow}>
              <button type="button" className={css.searchResultSelect} data-prism-search-target={field.target}
                id={`${tabGroupId}-match-${index}`} data-prism-search-active={index === selectedIndex || undefined}
                onClick={() => { setTab('all'); focusSearchedField(field) }}>
                <span>{field.label}{values && <span className={css.searchComparison} data-prism-modified-values={field.target ?? field.key}>
                  <span>{t('settingsDefaultValue')}: <bdi>{values[0]}</bdi></span>
                  <span aria-hidden="true">→</span>
                  <span>{t('settingsCurrentValue')}: <bdi>{values[1]}</bdi></span>
                </span>}</span><code>{field.target ? (field.key === 'mascot' ? `mascot:${field.target}` : field.target) : field.key}</code>
              </button>
              {field.modified && (!field.target || resetTheme) && <button type="button" className={css.actionBtn} data-prism-field-reset={field.target ?? field.key} data-prism-settings-write=""
                title={values ? `${t('settingsResetField')}: ${values[0]}` : undefined}
                aria-label={t('settingsResetField') + ': ' + field.label} onClick={() => {
                  if (resetTheme) persistSetting(() => resetTheme('system'))
                  else if (!field.target) resetSearchedField(field.key)
                }}>
                {t('settingsResetField')}
              </button>}
            </li>})}
          </ul>}
        </div>}
        <div className={css.presetRow} role="group" aria-label={t('presetGroupTitle')} data-prism-settings-write="">
          <span className={css.presetLabel}>{t('presetGroupTitle')}</span>
          {(['ultra', 'focus', 'eco'] as const).map((preset) => {
            const labelKey = preset === 'ultra' ? 'presetUltra' : preset === 'focus' ? 'presetFocus' : 'presetEco'
            const active = isScenePresetActive(settings, preset)
            return (
              <button
                key={preset}
                type="button"
                className={clsx(css.actionBtn, active && css.segBtnActive)}
                aria-pressed={active}
                data-active={active ? '1' : undefined}
                data-prism-scene-preset={preset}
                data-appearance-target={active || (preset === 'ultra' && !isScenePresetActive(settings, 'focus') && !isScenePresetActive(settings, 'eco')) ? 'scenePreset' : undefined}
                onClick={() => { applyPreset(preset) }}
              >
                {t(labelKey)}
              </button>
            )
          })}
        </div>
      </div>

      <PrismReleaseCard locale={locale} version={pluginVersion} releaseActions={pluginUpdates} autoCheck={pluginUpdates !== undefined} />
      {pluginUpdates && <div className={css.wbCard} data-prism-update-preferences="" data-prism-settings-write="">
        <div className={css.row}>
          <span className={css.rowTitle}>{t('updateChannelTitle')}</span>
          <div className={css.segmented}>
            {(['stable', 'beta'] as const).map(value => <button key={value} type="button"
              className={clsx(css.segBtn, settings.updateChannel === value && css.segBtnActive)} aria-pressed={settings.updateChannel === value}
              data-prism-setting="updateChannel" data-prism-setting-value={value}
              onClick={() => { setField('updateChannel', value) }}>{t(value === 'stable' ? 'updateStable' : 'updateBeta')}</button>)}
          </div>
        </div>
        <div className={css.row}>
          <div className={css.rowLabel}><span className={css.rowTitle}>{t('autoUpdateTitle')}</span><span className={css.rowHint}>{t('autoUpdateDesc')}</span></div>
          <div className={css.segmented}>
            {(['off', 'on'] as const).map(value => <button key={value} type="button"
              className={clsx(css.segBtn, settings.autoUpdate === value && css.segBtnActive)} aria-pressed={settings.autoUpdate === value}
              data-prism-setting="autoUpdate" data-prism-setting-value={value}
              onClick={() => { setField('autoUpdate', value) }}>{t(value === 'on' ? 'onLabel' : 'offLabel')}</button>)}
          </div>
        </div>
      </div>}

      <div className={css.tabs} role="tablist" aria-label={t('panelTitle')}>
        {SETTINGS_TABS.map(([id, labelKey, iconName], index) => (
          <button
            key={id}
            ref={(button) => { tabButtons.current[id] = button }}
            id={`${tabGroupId}-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`${tabGroupId}-panel`}
            tabIndex={tab === id ? 0 : -1}
            className={clsx(css.tabBtn, tab === id && css.tabBtnActive)}
            data-prism-tab={id}
            onClick={() => { setTab(id) }}
            onKeyDown={(event) => {
              let nextIndex: number
              switch (event.key) {
                case 'ArrowRight': nextIndex = (index + 1) % SETTINGS_TABS.length; break
                case 'ArrowLeft': nextIndex = (index + SETTINGS_TABS.length - 1) % SETTINGS_TABS.length; break
                case 'Home': nextIndex = 0; break
                case 'End': nextIndex = SETTINGS_TABS.length - 1; break
                default: return
              }
              event.preventDefault()
              const next = SETTINGS_TABS[nextIndex]?.[0]
              if (next === undefined) return
              setTab(next)
              tabButtons.current[next]?.focus()
            }}
          >
            <AnimatedIcon name={iconName} size={13} motionLevel={effectiveMotion} />
            <span>{t(labelKey)}</span>
          </button>
        ))}
      </div>

      <div
        id={`${tabGroupId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabGroupId}-${tab}`}
        tabIndex={0}
        className={css.tabPanel}
      >
        {show('appearance') && (
          <div className={css.tabBody} data-prism-settings-write="">
            <div className={css.previewCard} style={previewStyle.card} data-prism-live-preview="">
              <div className={css.previewHead}>
                <span className={css.brandCluster}>
                  <PrismWhaleEmblem
                    size={16}
                    logoInk={settings.logoInk}
                    accentTone={settings.accentTone}
                  />
                  <span>{t('previewTitle')}</span>
                </span>
                <span className={css.previewBadge} style={{ borderColor: previewStyle.accent, color: previewStyle.accent }}>
                  {`${settings.palette} / ${settings.accentTone}`}
                </span>
              </div>
              <div className={css.previewBubble} style={previewStyle.bubble} data-prism-preview-bubble="">
                {t('previewSampleUser')}
              </div>
              <div className={css.previewReply} style={previewStyle.reply}>
                {t('previewSampleReply')}
              </div>
              <pre className={css.previewCode} style={previewStyle.code} data-prism-preview-code="">
                {t('previewSampleCodeLabel')}
              </pre>
            </div>

            {setHostTheme !== undefined && (
              <div className={css.row} data-prism-host-theme="">
                <span className={css.rowTitle}>{t('themeTitle')}</span>
                <div className={css.segmented} role="group" aria-label={t('themeTitle')}>
                  {([
                    ['light', 'themeLight'], ['dark', 'themeDark'], ['system', 'themeSystem'],
                  ] as const).map(([preference, key]) => (
                    <button
                      key={preference}
                      type="button"
                      className={clsx(css.segBtn, nativeThemePreference === preference && css.segBtnActive)}
                      aria-pressed={nativeThemePreference === preference}
                      data-prism-host-theme-opt={preference}
                      data-appearance-target={nativeThemePreference === preference ? 'themeOverride' : undefined}
                      onClick={() => { persistSetting(() => setHostTheme(preference)) }}
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('paletteTitle')} · 3</span>
                <span className={css.rowHint}>{t('paletteDesc')}</span>
                {wallpaperRuntimeActive && <span className={css.rowHint} data-prism-wallpaper-override="surfaces">{APPEARANCE_WALLPAPER_COPY[locale].surfaces}</span>}
              </div>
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
                    aria-pressed={settings.palette === val}
                    data-prism-palette-opt={val}
                    data-prism-setting="palette" data-prism-setting-value={String(val)}

                    onClick={() => { setField('palette', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={clsx(css.row, lightPresetHintKey !== null && css.rowDimmed)} data-ag-cs-dimmed={lightPresetHintKey !== null ? '1' : undefined}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('lightPresetTitle')} · 2</span>
                {lightPresetHintKey !== null && (
                  <span className={css.rowHint}>{t(lightPresetHintKey)}</span>
                )}
              </div>
              <div className={css.segmented}>
                {([
                  ['crystal', 'lightPresetCrystal'],
                  ['alabaster', 'lightPresetAlabaster'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.lightPreset === val && css.segBtnActive)}
                    aria-pressed={settings.lightPreset === val}
                    data-prism-light-preset-opt={val}
                    data-prism-setting="lightPreset" data-prism-setting-value={String(val)}

                    onClick={() => { setField('lightPreset', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('accentTitle')} · 5</span>
                <span className={css.rowHint}>{t('accentDesc')}</span>
              </div>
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
                    aria-pressed={settings.accentTone === val}
                    data-prism-accent-opt={val}
                    data-prism-setting="accentTone" data-prism-setting-value={String(val)}

                    onClick={() => { setField('accentTone', val) }}
                  >
                    <span className={css.accentDot} style={{ background: ACCENT_DOT_COLORS[val] }} />
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('cornersTitle')}</span>
                <span className={css.rowHint}>{t('cornersDesc')}</span>
              </div>
              <div className={css.segmented}>
                {([
                  ['sharp', 'cornersSharp'],
                  ['balanced', 'cornersBalanced'],
                  ['soft', 'cornersSoft'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.cornerStyle === val && css.segBtnActive)}
                    aria-pressed={settings.cornerStyle === val}
                    data-prism-setting="cornerStyle" data-prism-setting-value={String(val)}

                    onClick={() => { setField('cornerStyle', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('ambientTitle')}</span>
                <span className={css.rowHint}>{t('ambientDesc')}</span>
              </div>
              <div className={css.segmented}>
                {(['0', '35', '70', '100'] as const).map(val => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.ambientIntensity === val && css.segBtnActive)}
                    aria-pressed={settings.ambientIntensity === val}
                    data-prism-setting="ambientIntensity" data-prism-setting-value={String(val)}

                    onClick={() => { setField('ambientIntensity', val) }}
                  >
                    {`${val}%`}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('auraStyleTitle')}</span>
                {wallpaperRuntimeActive && <span className={css.rowHint} data-prism-wallpaper-override="aura-style">{APPEARANCE_WALLPAPER_COPY[locale].auraStyle}</span>}
              </div>
              <div className={css.segmented}>
                {([
                  ['prism', 'auraPrism'],
                  ['neon', 'auraNeon'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.darkAuraStyle === val && css.segBtnActive)}
                    aria-pressed={settings.darkAuraStyle === val}
                    data-prism-setting="darkAuraStyle" data-prism-setting-value={String(val)}

                    onClick={() => { setField('darkAuraStyle', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('auraStrengthTitle')}</span>
                {wallpaperRuntimeActive && <span className={css.rowHint} data-prism-wallpaper-override="aura-strength">{APPEARANCE_WALLPAPER_COPY[locale].auraStrength}</span>}
              </div>
              <div className={css.segmented}>
                {([
                  ['subtle', 'auraSubtle'],
                  ['balanced', 'auraBalanced'],
                  ['vivid', 'auraVivid'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.darkAura === val && css.segBtnActive)}
                    aria-pressed={settings.darkAura === val}
                    data-prism-setting="darkAura" data-prism-setting-value={String(val)}

                    onClick={() => { setField('darkAura', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('perfModeTitle')}</span>
                <span className={css.rowHint}>{extension.performance}</span>
              </div>
              <div className={css.segmented}>
                {([
                  ['performance', 'perfPerformance'],
                  ['balanced', 'perfBalanced'],
                  ['quality', 'perfQuality'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.performanceMode === val && css.segBtnActive)}
                    aria-pressed={settings.performanceMode === val}
                    data-prism-setting="performanceMode" data-prism-setting-value={String(val)}

                    onClick={() => { setField('performanceMode', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('motionTitle')}</span>
                <span className={css.rowHint}>{t('motionDesc')}</span>
              </div>
              <div className={css.segmented}>
                {([
                  ['off', 'motionOff'],
                  ['subtle', 'motionSubtle'],
                  ['standard', 'motionStandard'],
                  ['ultra', 'motionUltra'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.motionLevel === val && css.segBtnActive)}
                    aria-pressed={settings.motionLevel === val}
                    data-prism-setting="motionLevel" data-prism-setting-value={String(val)}

                    onClick={() => { setField('motionLevel', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={clsx(css.row, settings.motionLevel === 'off' && css.rowDimmed)} data-ag-cs-dimmed={settings.motionLevel === 'off' ? '1' : undefined}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('ignoreReducedMotionTitle')}</span>
                <span className={css.rowHint} data-prism-motion-override={motionHints.ignoreReducedMotion ? 'ignoreReducedMotion' : undefined}>
                  {motionHints.ignoreReducedMotion ?? extension.override}
                </span>
              </div>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.ignoreReducedMotion === val && css.segBtnActive)}
                    aria-pressed={settings.ignoreReducedMotion === val}
                    data-prism-setting="ignoreReducedMotion" data-prism-setting-value={String(val)}

                    onClick={() => { setField('ignoreReducedMotion', val) }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('targetFpsTitle')}</span>
                {motionHints.fps && <span className={css.rowHint} data-prism-motion-override="targetFps">{motionHints.fps}</span>}
              </div>
              <div className={css.segmented}>
                {(['60', '120', '180', 'native'] as const).map(val => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.targetFps === val && css.segBtnActive)}
                    aria-pressed={settings.targetFps === val}
                    data-prism-target-fps-opt={val}
                    data-prism-setting="targetFps" data-prism-setting-value={String(val)}

                    onClick={() => { setField('targetFps', val) }}
                  >
                    {val === 'native' ? t('targetFpsNative') : `${val} FPS`}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('logoInkTitle')}</span>
              </div>
              <div className={css.segmented}>
                {([
                  ['accent', 'logoInkAccent'],
                  ['foreground', 'logoInkForeground'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.logoInk === val && css.segBtnActive)}
                    aria-pressed={settings.logoInk === val}
                    data-prism-logo-ink-opt={val}
                    data-prism-setting="logoInk" data-prism-setting-value={String(val)}

                    onClick={() => { setField('logoInk', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            {groupHeader('visualAccents')}
            <div id={`${tabGroupId}-visualAccents`} className={css.appearanceGroup} hidden={groupHidden('visualAccents')}>
            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('userBubbleStyleTitle')}</span>
              </div>
              <div className={css.segmented}>
                {([
                  ['classic', 'userBubbleClassic'],
                  ['prism', 'userBubblePrism'],
                  ['aura', 'userBubbleAura'],
                ] as const).map(([value, key]) => (
                  <button
                    key={value}
                    type="button"
                    className={clsx(css.segBtn, settings.userBubbleStyle === value && css.segBtnActive)}
                    aria-pressed={settings.userBubbleStyle === value}
                    data-prism-setting="userBubbleStyle" data-prism-setting-value={value}
                    onClick={() => { setField('userBubbleStyle', value) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('permissionIconToneTitle')}</span>
              <div className={css.segmented}>
                {(['off', 'duotone'] as const).map(value => (
                  <button
                    key={value}
                    type="button"
                    className={clsx(css.segBtn, settings.permissionIconTone === value && css.segBtnActive)}
                    aria-pressed={settings.permissionIconTone === value}
                    data-prism-setting="permissionIconTone" data-prism-setting-value={value}
                    onClick={() => { setField('permissionIconTone', value) }}
                  >
                    {t(value === 'duotone' ? 'permissionIconDuotone' : 'permissionIconNative')}
                  </button>
                ))}
              </div>
            </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('homeLayoutTitle')}</span>
              </div>
              <div className={css.segmented}>
                {([
                  ['studio', 'homeLayoutStudio'],
                  ['classic', 'homeLayoutClassic'],
                  ['off', 'homeLayoutOff'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.homeLayout === val && css.segBtnActive)}
                    aria-pressed={settings.homeLayout === val}
                    data-prism-home-layout-opt={val}
                    data-prism-setting="homeLayout" data-prism-setting-value={String(val)}

                    onClick={() => { setField('homeLayout', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('homeRippleTitle')}</span>
                {motionHints.home && <span className={css.rowHint} data-prism-motion-override="homeRipple">{motionHints.home}</span>}
              </div>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.homeRipple === val && css.segBtnActive)}
                    aria-pressed={settings.homeRipple === val}
                    data-prism-home-ripple-opt={String(val)}
                    data-prism-setting="homeRipple" data-prism-setting-value={String(val)}

                    onClick={() => { setField('homeRipple', val) }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('homeGlowTitle')}</span>
                {motionHints.home ? <span className={css.rowHint} data-prism-motion-override="homeGlow">{motionHints.home}</span> : <span className={css.rowHint}>{extension.glow}</span>}
              </div>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.homeGlow === val && css.segBtnActive)}
                    aria-pressed={settings.homeGlow === val}
                    data-prism-home-glow-opt={String(val)}
                    data-prism-setting="homeGlow" data-prism-setting-value={String(val)}

                    onClick={() => { setField('homeGlow', val) }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('seasonalTouchesTitle')}</span>
                <span className={css.rowHint}>{t('seasonalTouchesDesc')}</span>
              </div>
              <button type="button" role="switch" aria-label={t('seasonalTouchesTitle')} aria-checked={settings.seasonalTouches}
                className={css.seasonalSwitch} data-prism-seasonal-toggle=""
                data-prism-setting="seasonalTouches" data-prism-setting-value={String(settings.seasonalTouches)}
                onClick={() => { setField('seasonalTouches', !settings.seasonalTouches) }}>
                <span aria-hidden="true" />
              </button>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('convRippleTitle')}</span>
                {motionHints.conversation && <span className={css.rowHint} data-prism-motion-override="convRipple">{motionHints.conversation}</span>}
              </div>
              <div className={css.segmented}>
                {([
                  ['off', 'rippleOff'],
                  ['subtle', 'rippleSubtle'],
                  ['medium', 'rippleMedium'],
                  ['full', 'rippleFull'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.convRipple === val && css.segBtnActive)}
                    aria-pressed={settings.convRipple === val}
                    data-prism-conv-ripple-opt={val}
                    data-prism-setting="convRipple" data-prism-setting-value={String(val)}

                    onClick={() => { setField('convRipple', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('languageTitle')}</span>
              </div>
              <select
                className={css.select}
                aria-label={t('languageTitle')}
                data-prism-setting="language" data-prism-setting-value={settings.language}
                value={settings.language}
                onChange={(e) => {
                  setField('language', e.target.value as PrismSettings['language'])
                }}
              >
                {PRISM_LANGUAGES.map(langOpt => (
                  <option key={langOpt} value={langOpt}>
                    {langOpt === 'auto' ? t('followHostLanguage') : langOpt}
                  </option>
                ))}
              </select>
            </div>

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('hostI18nTitle')}</span>
              </div>
              <div className={css.segmented}>
                {([
                  ['auto', 'hostI18nAuto'],
                  ['on', 'hostI18nOn'],
                  ['off', 'hostI18nOff'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.hostLocalization === val && css.segBtnActive)}
                    aria-pressed={settings.hostLocalization === val}
                    data-prism-setting="hostLocalization" data-prism-setting-value={String(val)}

                    onClick={() => { setField('hostLocalization', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {show('workspace') && (
          <div className={css.tabBody} data-prism-settings-write="">
            <RuntimeSettings settings={settings} locale={locale} setField={setField} nativeHost={nativeHost} />
            {nativeHost && <NativeStorageSettings storageGuard={settings.enabled ? settings.storageGuard : 'off'} visible={show('workspace')} locale={locale} />}
            {nativeHost && settings.promptEnhancer === 'on' && <EnhancerSettings locale={locale}
              onBindingSaved={id => setProfileBindings(previous => previous && { ...previous, promptEnhancer: id || previous.thought })}
              onSetup={() => {
              setSettingsQuery(''); setModifiedOnly(false); setTab('thought'); tabButtons.current.thought?.focus()
            }} />}
            {nativeHost && groupHeader('customAssets')}
            <div id={`${tabGroupId}-customAssets`} className={css.appearanceGroup} hidden={groupHidden('customAssets')}>
              {nativeHost && <CustomCssSettings settings={settings} locale={locale} setField={setField} />}
              {nativeAppearance && nativeTypography && <NativeTypographySettings appearance={nativeAppearance} drafts={nativeFontDrafts.current} actions={{
                setFamily: (role, family) => nativeTypography.setFamily(role, family),
                setSize: (role, size) => persistSetting(() => nativeTypography.setSize(role, size)),
              }} locale={locale} />}
            </div>
            {nativeHost && (['projectPartitions', 'sidebarStudio'] as const).map(field => <div className={css.row} key={field}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t(field === 'projectPartitions' ? 'partitionsSettingTitle' : 'studioSettingTitle')}</span>
                {field === 'projectPartitions' && <span className={css.rowHint}>{extension.partition}</span>}
              </div>
              <div className={css.segmented}>
                {(['off', 'on'] as const).map(value => <button key={value} type="button"
                  className={clsx(css.segBtn, settings[field] === value && css.segBtnActive)} aria-pressed={settings[field] === value}
                  data-prism-setting={field} data-prism-setting-value={value}
                  onClick={() => { setField(field, value) }}>{t(value === 'on' ? 'onLabel' : 'offLabel')}</button>)}
              </div>
            </div>)}
            <label className={css.row}>
              <span className={css.rowTitle}>{t('prismPanelSizeTitle')}</span>
              <select className={css.select} data-prism-panel-font-size="" data-prism-setting="uiFontSize" data-prism-setting-value={settings.uiFontSize} value={settings.uiFontSize} onChange={event => setField('uiFontSize', event.target.value as PrismSettings['uiFontSize'])}>
                {(['default', '12px', '14px', '16px'] as const).map(size => <option key={size} value={size}>{size === 'default' ? t('chatFontDefault') : size}</option>)}
              </select>
            </label>
            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('chatFontTitle')}</span>
                <span className={css.rowHint}>{extension.chat}</span>
                {chatEditor.warning && <span className={css.warnMsg}>{t('fontInvalidHint')}</span>}
                {renderFontQueryStatus('chat')}
              </div>
              <div className={css.actionRow}>
                <select
                  className={css.select}
                  aria-label={t('chatFontTitle')}
                  data-prism-setting="chatFont" data-prism-setting-value={settings.chatFont}
                  value={settings.chatFont}
                  onChange={(e) => {
                    setField('chatFont', e.target.value as PrismSettings['chatFont'])
                  }}
                >
                  {CHAT_FONT_PRESETS.map(preset => (
                    <option key={preset} value={preset}>
                      {preset === 'default' ? t('chatFontDefault') : preset === 'custom' ? t('chatFontCustom') : extension[preset]}
                    </option>
                  ))}
                </select>
                {settings.chatFont === 'custom' && (
                  <>
                    <input
                      type="text"
                      className={css.textInput}
                      data-prism-setting="chatFontCustom" data-prism-setting-value={chatEditor.draft}
                      {...chatEditor.input}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={extension.chatExample}
                      aria-label={`${t('chatFontTitle')} ${t('chatFontCustom')}`}
                    />
                    <FontSaveControl locale={locale} status={chatEditor.status} commit={chatEditor.commit} />
                    <button type="button" className={css.actionBtn} data-prism-chat-load-fonts=""
                      disabled={fontQueryPending !== null} onClick={() => { onLoadLocalFonts('chat') }}>
                      {t('fontLoadLocal')}
                    </button>
                    <button
                      type="button"
                      className={css.actionBtn}
                      data-prism-clear-chat-font=""
                      onClick={() => { clearCustomFont('chatFontCustom') }}
                    >
                      {FONT_SETTINGS_COPY[locale].resetDefault}
                    </button>
                  </>
                )}
              </div>
            </div>

            {localFonts.length > 0 && settings.chatFont === 'custom' && (
              <div className={css.row}>
                <select
                  className={css.select}
                  aria-label={t('fontLoadLocal')}
                  data-prism-setting="chatFontCustom" data-prism-setting-value=""
                  value=""
                  onChange={(e) => {
                    if (e.target.value !== '') {
                      setField('chatFontCustom', e.target.value)
                    }
                  }}
                >
                  <option value="">{t('fontLoadLocal')}</option>
                  {localFonts.map(f => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
            )}

            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('codeFontTitle')}</span>
                {codeEditor.warning && <span className={css.warnMsg}>{t('fontInvalidHint')}</span>}
                {renderFontQueryStatus('code')}
              </div>
              <div className={css.actionRow}>
                <select
                  className={css.select}
                  aria-label={t('codeFontTitle')}
                  data-prism-setting="codeFont" data-prism-setting-value={settings.codeFont}
                  value={settings.codeFont}
                  onChange={(e) => {
                    setField('codeFont', e.target.value as PrismSettings['codeFont'])
                  }}
                >
                  {CODE_FONT_PRESETS.map(preset => (
                    <option key={preset} value={preset}>
                      {preset === 'default' ? t('codeFontDefault') : preset === 'custom' ? t('codeFontCustom') : preset}
                    </option>
                  ))}
                </select>
                {settings.codeFont === 'custom' && (
                  <>
                    <input
                      type="text"
                      className={css.textInput}
                      data-prism-setting="codeFontCustom" data-prism-setting-value={codeEditor.draft}
                      {...codeEditor.input}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={extension.codeExample}
                      aria-label={`${t('codeFontTitle')} ${t('codeFontCustom')}`}
                    />
                    <FontSaveControl locale={locale} status={codeEditor.status} commit={codeEditor.commit} />
                    <button type="button" className={css.actionBtn} data-prism-code-load-fonts=""
                      disabled={fontQueryPending !== null} onClick={() => { onLoadLocalFonts('code') }}>
                      {`${t('fontLoadLocal')} (${t('codeFontTitle')})`}
                    </button>
                    <button
                      type="button"
                      className={css.actionBtn}
                      data-prism-clear-code-font=""
                      onClick={() => { clearCustomFont('codeFontCustom') }}
                    >
                      {FONT_SETTINGS_COPY[locale].resetDefault}
                    </button>
                  </>
                )}
              </div>
            </div>

            {localFonts.length > 0 && settings.codeFont === 'custom' && (
              <div className={css.row}>
                <select
                  className={css.select}
                  aria-label={`${t('codeFontTitle')} ${t('fontLoadLocal')}`}
                  data-prism-setting="codeFontCustom" data-prism-setting-value=""
                  value=""
                  onChange={(e) => {
                    if (e.target.value !== '') {
                      setField('codeFontCustom', e.target.value)
                    }
                  }}
                >
                  <option value="">{t('fontLoadLocal')}</option>
                  {localFonts.map(f => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
            )}

            <div className={css.row}>
              <span className={css.rowTitle}>{t('codeLigaturesTitle')}</span>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.codeLigatures === val && css.segBtnActive)}
                    aria-pressed={settings.codeLigatures === val}
                    data-prism-setting="codeLigatures" data-prism-setting-value={String(val)}

                    onClick={() => { setField('codeLigatures', val) }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('sidebarRestyleTitle')}</span>
              {sidebarHint && <small id={`${tabGroupId}-sidebar-hint`} role="status">{sidebarHint}</small>}
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.sidebarRestyle === val && css.segBtnActive)}
                    aria-pressed={settings.sidebarRestyle === val}
                    aria-describedby={sidebarHint ? `${tabGroupId}-sidebar-hint` : undefined}
                    data-prism-setting="sidebarRestyle" data-prism-setting-value={String(val)}

                    onClick={() => { setField('sidebarRestyle', val) }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={clsx(css.row, !settings.sidebarRestyle && css.rowDimmed)} data-ag-cs-dimmed={!settings.sidebarRestyle ? '1' : undefined}>
              <span className={css.rowTitle}>{t('sidebarCompactTitle')}</span>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.sidebarCompact === val && css.segBtnActive)}
                    aria-pressed={settings.sidebarCompact === val}
                    data-prism-setting="sidebarCompact" data-prism-setting-value={String(val)}
                    disabled={!settings.sidebarRestyle}

                    onClick={() => { setField('sidebarCompact', val) }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={clsx(css.row, !settings.sidebarRestyle && css.rowDimmed)} data-ag-cs-dimmed={!settings.sidebarRestyle ? '1' : undefined}>
              <span className={css.rowTitle}>{t('sidebarNavFoldTitle')}</span>
              <div className={css.segmented}>
                {(['on', 'off'] as const).map(val => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.sidebarNavFold === val && css.segBtnActive)}
                    aria-pressed={settings.sidebarNavFold === val}
                    data-prism-setting="sidebarNavFold" data-prism-setting-value={String(val)}
                    disabled={!settings.sidebarRestyle}

                    onClick={() => { setField('sidebarNavFold', val) }}
                  >
                    {val === 'on' ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('composerRestyleTitle')}</span>
              {composerHint && <small id={`${tabGroupId}-composer-hint`} role="status">{composerHint}</small>}
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.composerRestyle === val && css.segBtnActive)}
                    aria-pressed={settings.composerRestyle === val}
                    aria-describedby={composerHint ? `${tabGroupId}-composer-hint` : undefined}
                    data-prism-setting="composerRestyle" data-prism-setting-value={String(val)}

                    onClick={() => { setField('composerRestyle', val) }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={clsx(css.row, !settings.composerRestyle && css.rowDimmed)} data-ag-cs-dimmed={!settings.composerRestyle ? '1' : undefined}>
              <span className={css.rowTitle}>{t('placeholderStyleTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['studio', 'placeholderStudio'],
                  ['host', 'placeholderHost'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.placeholderStyle === val && css.segBtnActive)}
                    aria-pressed={settings.placeholderStyle === val}
                    data-prism-setting="placeholderStyle" data-prism-setting-value={String(val)}
                    disabled={!settings.composerRestyle}

                    onClick={() => { setField('placeholderStyle', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('smoothCaretTitle')}</span>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.smoothCaret === val && css.segBtnActive)}
                    aria-pressed={settings.smoothCaret === val}
                    data-prism-setting="smoothCaret" data-prism-setting-value={String(val)}

                    onClick={() => { setField('smoothCaret', val) }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('scrollMotionTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['smooth', 'scrollSmooth'],
                  ['instant', 'scrollInstant'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.scrollBottomMotion === val && css.segBtnActive)}
                    aria-pressed={settings.scrollBottomMotion === val}
                    data-prism-setting="scrollBottomMotion" data-prism-setting-value={String(val)}

                    onClick={() => { setField('scrollBottomMotion', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.mascotSettings} data-prism-mascot-block=""
              data-prism-search-hidden={tab === 'all' && searchActive && !searchMatches.some(field => field.key === 'mascot' || field.key === 'mascotHabitat') ? 'true' : undefined}>
              <div ref={castingControlsRef} className={css.mascotControls}>
                <div className={css.row}>
                  <span className={css.rowTitle}>{t('mascotTitle')}</span>
                  <select
                    className={css.select}
                    aria-label={t('mascotTitle')}
                    data-prism-mascot-select=""
                    data-prism-setting="mascot" data-prism-setting-value={settings.mascot}
                    value={settings.mascot === 'dual' ? 'crab' : settings.mascot}
                    onChange={(event) => { setField('mascot', event.target.value as PrismSettings['mascot']) }}
                  >
                    {([
                      ['whale', 'mascotWhale'],
                      ['clawd', 'mascotClawd'],
                      ['cat', 'mascotCat'],
                      ['dragon', 'mascotDragon'],
                      ['crew', 'mascotCrew'],
                      ['crab', 'mascotDual'],
                      ['minis', 'mascotDualMinis'],
                      ['quad', 'mascotQuad'],
                      ['quad-minis', 'mascotQuadMinis'],
                      ['off', 'mascotOff'],
                    ] as const).map(([value, key]) => (
                      <option key={value} value={value}>{t(key)}</option>
                    ))}
                    {settings.mascot.startsWith('r:') && (
                      <option value={settings.mascot}>{t('mascotCustom')}</option>
                    )}
                  </select>
                </div>
                <MascotRoster value={settings.mascot} locale={locale} onChange={next => {
                  const write = Promise.resolve().then(() => persistField('mascot', next))
                  persistSetting(() => write)
                  return write
                }} />
                <div className={css.row}>
                  <span className={css.rowTitle}>{t('habitatTitle')}</span>
                  <select
                    className={css.select}
                    aria-label={t('habitatTitle')}
                    data-prism-habitat-select=""
                    data-prism-setting="mascotHabitat" data-prism-setting-value={settings.mascotHabitat}
                    value={settings.mascotHabitat}
                    disabled={settings.mascot === 'off'}
                    onChange={(event) => { setField('mascotHabitat', event.target.value as PrismSettings['mascotHabitat']) }}
                  >
                    {PRISM_HABITAT_MODES.map(mode => (
                      <option key={mode} value={mode}>{t(`habitat_${mode}`)}</option>
                    ))}
                  </select>
                </div>
                <div className={css.castingHead}>
                  <div className={css.rowLabel}>
                    <span className={css.rowTitle} data-prism-mascot-count="">
                      {t('mascotRosterCount').replace('{n}', String(mascotRoster.c + mascotRoster.k + mascotRoster.d + mascotRoster.w))}
                    </span>
                    <span className={css.rowHint}>
                      {t('mascotRosterMinis')} · {t(mascotRoster.minis ? 'mascotStageOn' : 'mascotStageOff')}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={css.actionBtn}
                    data-prism-mascot-stage-open=""
                    onClick={() => { castingStageRef.current?.open() }}
                  >
                    {t('mascotStageOpen')}
                  </button>
                  <button
                    type="button"
                    className={css.actionBtn}
                    data-prism-mascot-theater-open=""
                    data-roster-target="tavern"
                    onClick={() => { setMascotTheaterLoadFailed(false); setMascotTheaterOpen(true) }}
                  >
                    {t('mascotTavernOpen')}
                  </button>
                </div>
                {loadMascotCodex && <div className={css.castingHead}>
                  <span className={css.rowHint} data-prism-mascot-progress="">{mascotProgress}</span>
                  <button type="button" className={css.actionBtn} data-prism-mascot-codex-open="" data-roster-target="codex"
                    onClick={() => { castingStageRef.current?.openCodex() }}>
                    {mascotCodexLabel(locale)}
                  </button>
                </div>}
              </div>
              <div
                ref={castingContainerRef}
                className={css.mascotCastingHost}
                data-prism-mascot-casting-stage=""
                data-prism-casting-paused={castingPaused ? '' : undefined}
              />
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('contextMenuTitle')}</span>
              <div className={css.segmented}>
                {([
                  [true, 'onLabel'],
                  [false, 'offLabel'],
                ] as const).map(([val, key]) => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, settings.contextMenu === val && css.segBtnActive)}
                    aria-pressed={settings.contextMenu === val}
                    data-prism-context-menu-opt={String(val)}
                    data-prism-setting="contextMenu" data-prism-setting-value={String(val)}

                    onClick={() => { setField('contextMenu', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {show('modules') && (
          <div className={css.tabBody} data-prism-settings-write="">
            <div className={css.row}>
              <span className={css.rowTitle}>{t('telemetryModuleTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['on', 'onLabel'],
                  ['off', 'offLabel'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, (val === 'on' ? settings.telemetryModule !== 'off' : settings.telemetryModule === 'off') && css.segBtnActive)}
                    aria-pressed={val === 'on' ? settings.telemetryModule !== 'off' : settings.telemetryModule === 'off'}
                    data-prism-telemetry-opt={val}
                    data-prism-setting="telemetryModule" data-prism-setting-value={String(val)}

                    onClick={() => { setField('telemetryModule', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <TelemetrySettings settings={settings} locale={locale} nativeHost={nativeHost} setField={setField} />

            {!nativeHost && <div className={css.row}>
              <div className={css.rowLabel}><span className={css.rowTitle}>{t('telemetryQuotaModeTitle')}</span><span className={css.rowHint}>{extension.quota}</span></div>
              <div className={css.segmented}>
                {([
                  ['compact', 'telemetryQuotaCompact'],
                  ['both', 'telemetryQuotaBoth'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.telemetryQuotaMode === val && css.segBtnActive)}
                    aria-pressed={settings.telemetryQuotaMode === val}
                    data-prism-telemetry-quota-opt={val}
                    data-prism-setting="telemetryQuotaMode" data-prism-setting-value={String(val)}

                    onClick={() => { setField('telemetryQuotaMode', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>}

            <div className={css.row}>
              <span className={css.rowTitle}>{t('effortSliderModuleTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['auto', 'telemetryAuto'],
                  ['on', 'telemetryOn'],
                  ['off', 'telemetryOff'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.effortSliderModule === val && css.segBtnActive)}
                    aria-pressed={settings.effortSliderModule === val}
                    data-prism-effort-slider-opt={val}
                    data-prism-setting="effortSliderModule" data-prism-setting-value={String(val)}

                    onClick={() => { setField('effortSliderModule', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('effortSliderMaterialTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['crystal', 'effortSliderCrystal'],
                  ['starfield', 'effortSliderStarfield'],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={clsx(css.segBtn, settings.effortSliderMaterial === value && css.segBtnActive)}
                    aria-pressed={settings.effortSliderMaterial === value}
                    data-prism-effort-material-opt={value}
                    data-prism-setting="effortSliderMaterial" data-prism-setting-value={String(value)}

                    onClick={() => { setField('effortSliderMaterial', value) }}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('effortMemoryTitle')}</span>
              <div className={css.segmented}>
                {(['on', 'off'] as const).map(val => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.effortMemory === val && css.segBtnActive)}
                    aria-pressed={settings.effortMemory === val}
                    data-prism-effort-memory-opt={val}
                    data-prism-setting="effortMemory" data-prism-setting-value={String(val)}

                    onClick={() => { setField('effortMemory', val) }}
                  >
                    {val === 'on' ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('omniModuleTitle')}</span>
              <div className={css.segmented}>
                {(['on', 'off'] as const).map(val => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.omniModule === val && css.segBtnActive)}
                    aria-pressed={settings.omniModule === val}
                    data-prism-omni-module-opt={val}
                    data-prism-setting="omniModule" data-prism-setting-value={String(val)}

                    onClick={() => { setField('omniModule', val) }}
                  >
                    {val === 'on' ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>

            {nativeHost && <div className={css.row}>
              <div className={css.rowLabel}><span className={css.rowTitle}>{t('periodicPickerTitle')}</span><span className={css.rowHint}>{t('periodicPickerDesc')} · {extension.highLoad}</span></div>
              <div className={css.segmented}>
                {(['off', 'standard', 'keyboard3d'] as const).map(value => <button key={value} type="button"
                  className={clsx(css.segBtn, settings.periodicModelPicker === value && css.segBtnActive)} aria-pressed={settings.periodicModelPicker === value}
                  data-prism-setting="periodicModelPicker" data-prism-setting-value={value}
                  onClick={() => { setField('periodicModelPicker', value) }}>{value === 'off' ? t('offLabel') : value === 'standard' ? '2D' : '3D'}</button>)}
              </div>
            </div>}

            <div className={clsx(css.row, settings.omniModule === 'off' && css.rowDimmed)} data-ag-cs-dimmed={settings.omniModule === 'off' ? '1' : undefined}>
              <span className={css.rowTitle}>{t('linkTargetTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['builtin', 'linkTargetBuiltin'],
                  ['external', 'linkTargetExternal'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.linkTarget === val && css.segBtnActive)}
                    aria-pressed={settings.linkTarget === val}
                    data-prism-link-target-opt={val}
                    data-prism-setting="linkTarget" data-prism-setting-value={String(val)}

                    onClick={() => { setField('linkTarget', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {show('thought') && (
          <div className={css.tabBody} data-prism-thought-workbench="" data-prism-settings-write="" onChangeCapture={event => {
            if (!(event.target as HTMLElement).closest('[data-prism-thought-binding], [data-prism-thought-prompt], [data-prism-thought-style], [data-prism-thought-filter], [data-prism-thought-profile-select]')) markEdited('thought')
          }}>
            <div className={css.noticeBanner}>{t('thoughtPrivacyHint')}</div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('thoughtModeTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['off', 'thoughtModeOff'],
                  ['machine', 'thoughtModeMachine'],
                  ['ai', 'thoughtModeAi'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.thoughtTranslate === val && css.segBtnActive)}
                    aria-pressed={settings.thoughtTranslate === val}
                    data-prism-thought-mode-opt={val}
                    data-prism-setting="thoughtTranslate" data-prism-setting-value={String(val)}

                    onClick={() => { setField('thoughtTranslate', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={clsx(css.row, settings.thoughtTranslate === 'off' && css.rowDimmed)} data-ag-cs-dimmed={settings.thoughtTranslate === 'off' ? '1' : undefined}>
              <span className={css.rowTitle}>{t('thoughtTriggerTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['preload', 'thoughtTriggerPreload'],
                  ['expand', 'thoughtTriggerExpand'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.thoughtTrigger === val && css.segBtnActive)}
                    aria-pressed={settings.thoughtTrigger === val}
                    data-prism-thought-trigger-opt={val}
                    data-prism-setting="thoughtTrigger" data-prism-setting-value={String(val)}

                    onClick={() => { setField('thoughtTrigger', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={clsx(css.row, settings.thoughtTranslate === 'off' && css.rowDimmed)} data-ag-cs-dimmed={settings.thoughtTranslate === 'off' ? '1' : undefined}>
              <span className={css.rowTitle}>{t('thoughtViewTitle')}</span>
              <div className={css.segmented}>
                {([
                  ['immersive', 'thoughtViewImmersive'],
                  ['bilingual', 'thoughtViewBilingual'],
                ] as const).map(([val, key]) => (
                  <button
                    key={val}
                    type="button"
                    className={clsx(css.segBtn, settings.thoughtView === val && css.segBtnActive)}
                    aria-pressed={settings.thoughtView === val}
                    data-prism-thought-view-opt={val}
                    data-prism-setting="thoughtView" data-prism-setting-value={String(val)}

                    onClick={() => { setField('thoughtView', val) }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('thoughtToolSummariesTitle')}</span>
              <div className={css.segmented}>
                {([
                  [true, 'onLabel'],
                  [false, 'offLabel'],
                ] as const).map(([val, key]) => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, thoughtToolSummaries === val && css.segBtnActive)}
                    aria-pressed={thoughtToolSummaries === val}
                    data-prism-thought-tool-summaries-opt={String(val)}
                    onClick={() => {
                      mutateThought({ translateToolSummaries: val })
                    }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.row}>
              <span className={css.rowTitle}>{t('thoughtTitlesTitle')}</span>
              <div className={css.segmented}>
                {([
                  [true, 'onLabel'],
                  [false, 'offLabel'],
                ] as const).map(([val, key]) => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, thoughtTitles === val && css.segBtnActive)}
                    aria-pressed={thoughtTitles === val}
                    data-prism-thought-titles-opt={String(val)}
                    onClick={() => {
                      mutateThought({ translateTitles: val })
                    }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>

            <div className={css.wbCard}>
              <div className={css.castingHead}>
                <div className={css.wbTitle}>{t('thoughtProfileTitle')}</div>
                {profileDirty && <span className={css.previewBadge} data-prism-thought-unsaved="">{t('thoughtUnsaved')}</span>}
                {showKeylessBadge && (
                  <span className={css.previewBadge} data-prism-thought-keyless="">
                    {t('thoughtKeylessBadge')}
                  </span>
                )}
              </div>
              <div className={css.actionRow}>
                <select
                  className={css.wbSelect}
                  aria-label={t('thoughtProfileSelectLabel')}
                  ref={profileSelector}
                  data-prism-thought-profile-select=""
                  value={thoughtActiveProfileId}
                  disabled={leavingProfile}
                  onChange={event => requestProfile({ kind: 'select', id: event.target.value })}
                >
                  {!thoughtActiveProfileId && <option value="" disabled>—</option>}
                  {thoughtProfiles.map((p, index) => (
                    <option key={p.id} value={p.id} disabled={p.enabled === false}>{p.name}{thoughtProfiles.some(other => other.id !== p.id && other.name === p.name) ? ' · #' + (index + 1) : ''}{p.enabled === false ? ' · ' + copy.unavailable : ''}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-thought-new-profile=""
                  disabled={leavingProfile} onClick={() => requestProfile({ kind: 'new' })}
                >
                  {t('thoughtProfileNewBtn')}
                </button>
                <button type="button" className={css.actionBtn} data-prism-thought-copy-profile=""
                  disabled={!thoughtActiveProfileId || leavingProfile} onClick={() => requestProfile({ kind: 'copy' })}>
                  {t('thoughtProfileCopyBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-thought-delete-profile=""
                  disabled={leavingProfile || !thoughtActiveProfileId}
                  onClick={() => requestProfile({ kind: 'manage', action: 'deleteProfileId', value: thoughtActiveProfileId })}
                >
                  {t('thoughtProfileDeleteBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-thought-disable-profile=""
                  disabled={leavingProfile || !thoughtActiveProfileId || selectedProfile?.enabled === false}
                  onClick={() => requestProfile({ kind: 'manage', action: 'disableProfileId', value: thoughtActiveProfileId })}
                >
                  {runtimeSettingsCopy[locale].disableProfile}
                </button>
                {thoughtHasApiKey && (
                  <button
                    type="button"
                    className={css.actionBtn}
                    data-prism-thought-clear-key="" disabled={leavingProfile || !selectedProfile}
                    onClick={() => {
                      setProfileDestination(undefined)
                      void mutateThought({ upsertProfile: { id: thoughtActiveProfileId, clearApiKey: true } }, {
                        saved: () => { setThoughtHasApiKey(false); setThoughtMaskedApiKey('') },
                      })
                    }}
                  >
                    {t('thoughtClearKeyBtn')}
                  </button>
                )}
              </div>
              {profileBindings && thoughtProfiles.length > 0 && <dl className={css.serviceBindings} data-prism-profile-bindings="">
                {(['thought', 'suggester', 'promptEnhancer'] as const).map(feature => {
                  const id = profileBindings[feature]
                  const profile = thoughtProfiles.find(p => p.id === id)
                  const label = feature === 'thought' ? t('tabThought') : feature === 'suggester' ? t('suggesterSectionTitle') : copy.title
                  const mode = feature === 'thought' ? settings.thoughtTranslate : feature === 'suggester' ? (suggesterEnabled ? 'on' : 'off') : settings.promptEnhancer
                  const unavailable = !profile || profile.enabled === false
                  const state = unavailable ? copy.unavailable : mode === 'off' ? t('offLabel') : mode === 'machine' ? t('thoughtModeMachine') : t('onLabel')
                  const duplicate = profile && thoughtProfiles.some(p => p.id !== id && p.name === profile.name)
                  return <div key={feature} data-prism-service-binding={feature} data-unavailable={unavailable || undefined}>
                    <dt>{label}</dt>
                    <dd><bdi>{profile?.name || '—'}{duplicate ? ' · #' + (thoughtProfiles.indexOf(profile) + 1) : ''}</bdi><span>{state}</span></dd>
                  </div>
                })}
              </dl>}
              {profileDestination && <div className={css.profileGuard} data-prism-profile-guard=""
                role="group" aria-labelledby={tabGroupId + '-dirty-question'}
                onKeyDown={event => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing || leavingProfile) return
                  event.preventDefault(); event.stopPropagation()
                  setProfileDestination(undefined); profileSelector.current?.focus()
                }}>
                <strong id={tabGroupId + '-dirty-question'} role="alert">{t('thoughtLeave')}</strong>
                <div className={css.actionRow}>
                  <button type="button" ref={stayButton} className={css.actionBtn} disabled={leavingProfile}
                    data-prism-profile-stay="" onClick={() => { setProfileDestination(undefined); profileSelector.current?.focus() }}>
                    {t('thoughtStay')}
                  </button>
                  <button type="button" className={css.actionBtn} disabled={leavingProfile}
                    data-prism-profile-discard="" onClick={() => goToProfile(profileDestination)}>
                    {t('thoughtDiscard')}
                  </button>
                  {profileDestination.kind !== 'manage' && (
                    <button type="button" className={css.actionBtn} disabled={leavingProfile} aria-busy={leavingProfile}
                      data-prism-profile-save-leave="" onClick={() => saveAndLeave(profileDestination)}>
                      {t('thoughtSaveLeave')}
                    </button>
                  )}
                </div>
              </div>}
              {(thoughtProfiles.some(profile => profile.enabled === false) || thoughtUndoToken !== '') && (
                <div className={css.actionRow}>
                  {thoughtProfiles.filter(profile => profile.enabled === false).map(profile => (
                    <button key={profile.id} type="button" className={css.actionBtn} data-prism-thought-enable-profile={profile.id}
                      disabled={leavingProfile} onClick={() => requestProfile({ kind: 'manage', action: 'enableProfileId', value: profile.id })}>
                      {runtimeSettingsCopy[locale].enableProfile(profile.name)}
                    </button>
                  ))}
                  {thoughtUndoToken !== '' && (
                    <button type="button" className={css.actionBtn} data-prism-thought-undo-profile=""
                      disabled={leavingProfile} onClick={() => requestProfile({ kind: 'manage', action: 'undoProfileToken', value: thoughtUndoToken })}>
                      {runtimeSettingsCopy[locale].undoProfile}
                    </button>
                  )}
                </div>
              )}
              <div className={css.wbGrid} data-prism-profile-fields="" onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                if (event.key === 'Escape' && keyVisible) {
                  event.stopPropagation(); event.preventDefault(); setKeyVisible(false)
                  return
                }
                if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
                event.stopPropagation(); event.preventDefault()
                if (event.repeat || leavingProfile || shortcutSave.current) return
                setProfileDestination(undefined)
                const pending = saveProfile()
                shortcutSave.current = pending
                void pending?.finally(() => { if (shortcutSave.current === pending) shortcutSave.current = undefined })
              }}>
                <input
                  type="text"
                  className={css.wbInput}
                  ref={profileNameInput}
                  placeholder={t('thoughtProfileNamePlaceholder')}
                  value={thoughtProfileName}
                  onChange={(e) => { setThoughtProfileName(e.target.value) }}
                />
                <input
                  type="text"
                  className={css.wbInput}
                  placeholder={t('thoughtApiBaseUrl')}
                  value={thoughtBaseUrl}
                  onChange={(e) => { setThoughtBaseUrl(e.target.value) }}
                />
                <select className={css.wbSelect} value={thoughtProtocol}
                  aria-label={locale.startsWith('zh') ? '辅助端点协议' : 'Auxiliary provider protocol'}
                  onChange={event => setThoughtProtocol(event.target.value as typeof thoughtProtocol)}>
                  <option value="openai-compat">OpenAI compatible</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic</option>
                </select>
                <div className={css.profileKey} onBlur={event => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setKeyVisible(false)
                }}>
                  <input ref={profileKeyInput} type={keyVisible ? 'text' : 'password'} className={css.wbInput}
                    autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={invalidKey || undefined}
                    aria-label={t('thoughtApiKey')}
                    placeholder={thoughtHasApiKey && thoughtMaskedApiKey !== '' ? t('thoughtApiKey') + ' (' + thoughtMaskedApiKey + ')' : t('thoughtApiKey')}
                    value={thoughtApiKey} onChange={event => setThoughtApiKey(event.target.value)} />
                  {!!profileText(thoughtApiKey) && <div className={css.actionRow}>
                    <button type="button" className={css.actionBtn} aria-pressed={keyVisible} data-prism-profile-reveal=""
                      onClick={() => setKeyVisible(visible => !visible)}>{t(keyVisible ? 'thoughtHideKey' : 'thoughtShowKey')}</button>
                    <button type="button" className={css.actionBtn} data-prism-profile-copy-key="" onClick={() => { void copyDraftKey() }}>
                      {t(keyFeedback === 'copied' ? 'thoughtCopiedKey' : 'thoughtCopyKey')}
                    </button>
                    {keyFeedback === 'failed' && <span role="alert">{t('thoughtCopyFailed')}</span>}
                  </div>}
                </div>
                <input
                  type="text"
                  className={css.wbInput}
                  placeholder={t('thoughtModelName')}
                  value={thoughtModel}
                  onChange={(e) => { setThoughtModel(e.target.value) }}
                />
              </div>
              {showKeyRequiredHint && (
                <span className={css.rowHint} data-prism-thought-key-required="">
                  {t('thoughtNewKeyRequired')}
                </span>
              )}

              {thoughtModels.length > 0 && <div className={css.modelPicker}>
                <input type="search" className={css.wbInput} data-prism-thought-filter=""
                  value={modelFilter} placeholder={t('thoughtModelFilter')} aria-label={t('thoughtModelFilter')}
                  onChange={event => setModelFilter(event.target.value)} />
                <span className={css.rowHint} role="status">{filteredModels.length === 0 ? t('thoughtModelNone') : filteredModels.length + ' / ' + thoughtModels.length}</span>
                <select
                  className={css.wbSelect}
                  data-prism-thought-catalog=""
                  aria-label={t('thoughtModelName')}
                  disabled={filteredModels.length === 0}
                  value={filteredModels.includes(thoughtModel) ? thoughtModel : ''}
                  onChange={(e) => { setThoughtModel(e.target.value) }}
                >
                  <option value="" disabled>{t('thoughtModelName')}</option>
                  {filteredModels.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>}

              {translationProfile && <div data-prism-thought-binding="">
                <label htmlFor={`${tabGroupId}-translation-model`} className={css.rowTitle}>{translationLabel}</label>
                <div className={css.wbRangeRow}>
                  <input id={`${tabGroupId}-translation-model`} className={css.wbInput} data-prism-thought-translation-model=""
                    value={translationDraft} placeholder={copy.defaultModel} maxLength={140}
                    list={thoughtModels.length ? `${tabGroupId}-translation-options` : undefined}
                    onChange={event => {
                      const next = event.target.value
                      if (!translationBaselines.current.has(thoughtActiveProfileId)) {
                        translationBaselines.current.set(thoughtActiveProfileId, operations.current.revisions.capture('thought'))
                      }
                      setTranslationDrafts(drafts => ({ ...drafts, [thoughtActiveProfileId]: next }))
                      beginOperation(['thought'])
                    }} />
                  {thoughtModels.length > 0 && <datalist id={`${tabGroupId}-translation-options`}>
                    {thoughtModels.map(name => <option key={name} value={name} />)}
                  </datalist>}
                  <button type="button" className={css.actionBtn} data-prism-thought-translation-save=""
                    disabled={translationDraft.trim() === savedModel}
                    onClick={() => mutateThought({ translationProfileId: thoughtActiveProfileId, translationModel: translationDraft.trim() }, { success: copy.saved })}>
                    {copy.save}
                  </button>
                </div>
                <span className={css.rowHint} data-prism-thought-translation-effective="" style={{ overflowWrap: 'anywhere' }}>
                  {copy.effective} · {savedModel || translationProfile.model || copy.missingModel} ({savedModel ? copy.override : copy.defaultModel})
                </span>
              </div>}

              <div className={css.wbGrid}>
                <select
                  className={css.wbSelect}
                  data-prism-thought-style=""
                  value={thoughtStylePreset}
                  onChange={(e) => {
                    const stylePreset = e.target.value as ThoughtStylePresetValue
                    if (stylePreset === thoughtStylePreset) return
                    promptComposing.current = false
                    setThoughtStylePreset(stylePreset)
                    void mutateThought({ stylePreset }, { success: copy.saved })
                  }}
                  aria-label={t('thoughtStylePresetTitle')}
                >
                  <option value="technical">{t('thoughtStyleTechnical')}</option>
                  <option value="concise">{t('thoughtStyleConcise')}</option>
                  <option value="custom">{t('thoughtStyleCustom')}</option>
                </select>
                <select
                  className={css.wbSelect}
                  value={thoughtProxyMode}
                  onChange={(e) => { setThoughtProxyMode(e.target.value as ThoughtProxyModeValue) }}
                  aria-label={t('thoughtProxyModeTitle')}
                >
                  <option value="auto">{t('thoughtProxyAuto')}</option>
                  <option value="custom">{t('thoughtProxyCustom')}</option>
                  <option value="direct">{t('thoughtProxyDirect')}</option>
                </select>
              </div>

              {thoughtProxyMode === 'custom' && (
                <>
                  <div className={css.wbRangeRow}>
                    <input
                      type="text"
                      className={css.wbInput}
                      placeholder={t('thoughtProxyUrlTitle')}
                      value={thoughtProxyUrl}
                      onChange={(e) => { setThoughtProxyUrl(e.target.value) }}
                    />
                    {thoughtProxyUrl !== '' && (
                      <button
                        type="button"
                        className={css.actionBtn}
                        data-prism-thought-clear-proxy=""
                        onClick={() => {
                          markEdited('thought')
                          setThoughtProxyUrl('')
                          setThoughtSavedMaskedProxy('')
                        }}
                      >
                        {t('thoughtClearProxyBtn')}
                      </button>
                    )}
                  </div>
                  {proxyHintInfo !== null && (
                    <span className={proxyHintInfo.warn ? css.warnMsg : css.rowHint} data-prism-proxy-hint="">
                      {t(proxyHintInfo.key)}
                    </span>
                  )}
                </>
              )}

              {thoughtStylePreset === 'custom' && <div className={css.thoughtPrompt}>
                <label className={css.rowTitle} htmlFor={`${tabGroupId}-thought-prompt`}>{t('thoughtCustomPromptTitle')}</label>
                <textarea data-prism-thought-prompt="" rows={3} id={`${tabGroupId}-thought-prompt`}
                  className={css.wbInput} maxLength={4000} value={thoughtCustomPrompt}
                  placeholder={t('thoughtCustomPromptTitle')}
                  onCompositionStart={() => { promptComposing.current = true }}
                  onCompositionEnd={() => { promptComposing.current = false }}
                  onBlur={() => { promptComposing.current = false }}
                  onChange={event => {
                    promptBaseline.current ??= operations.current.revisions.capture('thought')
                    promptEdit.current++
                    operations.current.versions.thought++
                    setThoughtWbStatus(null)
                    setThoughtCustomPrompt(event.target.value)
                  }}
                  onKeyDown={event => {
                    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || promptComposing.current) return
                    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
                    event.preventDefault()
                    event.stopPropagation()
                    if (!event.repeat) saveThoughtPrompt()
                  }} />
                <div className={css.actionRow}>
                  <span className={css.rowHint}>{thoughtCustomPrompt.length} / 4000</span>
                  <button className={css.actionBtn} data-prism-thought-prompt-save="" type="button"
                    aria-keyshortcuts="Control+s Meta+s" onClick={saveThoughtPrompt}>{copy.save} · Ctrl/⌘ S</button>
                </div>
              </div>}

              <div className={css.actionRow}>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-thought-fetch=""
                  onClick={() => {
                    setThoughtModels([])
                    setModelFilter('')
                    queryThought({
                      action: 'fetch-models',
                      params: {
                        profileId: thoughtActiveProfileId,
                        baseUrl: profileText(thoughtBaseUrl),
                        apiKey: profileText(thoughtApiKey),
                        protocol: thoughtProtocol,
                      },
                    }, (res) => {
                      if (res.ok === false) {
                        setThoughtWbStatus(safeStatusError(res.error, 'Fetch failed'))
                        return
                      }
                      const list = [...new Set((res.models ?? []).filter(model => typeof model === 'string' && model.trim()))]
                      setThoughtModels(list)
                      const firstModel = list[0]
                      if (firstModel !== undefined && !thoughtModel) {
                        markEdited('thought')
                        setThoughtModel(firstModel)
                      }
                      setThoughtWbStatus(`Loaded ${list.length} models`)
                    }, 'Fetch failed')
                  }}
                >
                  {t('thoughtFetchModelsBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  aria-keyshortcuts="Control+s Meta+s" disabled={leavingProfile} onClick={() => { setProfileDestination(undefined); void saveProfile() }}
                >
                  {t('thoughtSaveBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-thought-test=""
                  onClick={testThoughtConnection}
                >
                  {t('thoughtTestBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-thought-diagnose=""
                  disabled={diagnosing}
                  aria-busy={diagnosing}
                  onClick={() => {
                    setThoughtConversationProbe(probeThoughtConversation(typeof document === 'undefined' ? undefined : document))
                    const mode = settings.thoughtTranslate
                    if (mode === 'off') { setThoughtWbStatus(`${t('thoughtModeTitle')} · ${t('thoughtModeOff')}`); return }
                    queryThought({ action: 'diagnose', params: { mode, ...(mode === 'ai' && { profileId: thoughtActiveProfileId }) } }, (res) => {
                      // Only the selected branch can confirm health, including against an older Host.
                      const branch = mode === 'ai' ? res.ai : res.machine
                      setThoughtDiag({ ...diagnosticView(mode, branch),
                        latency: res.latencyMs, proxy: res.proxyMode ?? operations.current.confirmedThought?.proxyMode })
                    }, t('operationError'))
                  }}
                >
                  {t(diagnosing ? 'thoughtDiagBusy' : 'thoughtDiagnoseBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-thought-clear-cache=""
                  onClick={() => {
                    enqueueOperation(['thought'], async (ticket, signal) => {
                      const res = await callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                        method: 'POST', body: { action: 'clear-cache' }, signal,
                      })
                      if (signal.aborted) return
                      if (res.ok !== true) throw new Error('Cache was not cleared')
                      if (operations.current.active) setThoughtCacheSize(0)
                      window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', { detail: { clearCache: true } }))
                      if (canUpdateDraft(ticket, 'thought')) setThoughtWbStatus(`${cacheLabel} · 0`)
                    })
                  }}
                >
                  {t('thoughtClearCacheBtn')}
                </button>
                {thoughtCacheSize !== undefined && <span className={css.rowHint} data-prism-thought-cache="" data-count={thoughtCacheSize}>
                  {cacheLabel} · {thoughtCacheSize}
                </span>}
              </div>
              {thoughtWbStatus && (
                <div className={css.wbStatus} role={typeof thoughtWbStatus === 'string' ? 'status' : 'alert'}>
                  {typeof thoughtWbStatus === 'string' ? thoughtWbStatus : thoughtWbStatus.conflict ? t('settingsConflict') : (
                    <>
                      <span>{t('operationError')}</span>
                      {thoughtWbStatus.error !== t('operationError') && <>{' · '}<span>{thoughtWbStatus.error}</span></>}
                    </>
                  )}
                </div>
              )}
              {thoughtConversationProbe.noThoughtBody && thoughtDiag === null && (
                <div className={css.rowHint} role="note" data-prism-thought-no-body-hint="">
                  {THOUGHT_NO_BODY_COPY[locale]}
                </div>
              )}
              {thoughtDiag !== null && (
                <div className={css.diagGrid} role="status" data-prism-thought-diagnose-grid="" data-mode={thoughtDiag.mode}>
                  <div className={css.diagItem}>
                    <span className={css.rowHint}>{t(thoughtDiag.mode === 'ai' ? 'thoughtModeAi' : 'thoughtModeMachine')}</span>
                    <span>{thoughtDiag.result === 'OK' ? 'OK' : t(thoughtDiag.result)}</span>
                  </div>
                  {thoughtDiag.status && <span className={css.diagItem}>HTTP {thoughtDiag.status}</span>}
                  {typeof thoughtDiag.latency === 'number' && <span className={css.diagItem}>{thoughtDiag.latency} ms</span>}
                  {thoughtDiag.proxy && <div className={css.diagItem}>
                    <span className={css.rowHint}>{t('thoughtProxyModeTitle')}</span>
                    <span>{t(thoughtDiag.proxy === 'custom' ? 'thoughtProxyCustom' : thoughtDiag.proxy === 'direct' ? 'thoughtProxyDirect' : 'thoughtProxyAuto')}</span>
                  </div>}
                  {thoughtDiag.hint && <div className={css.diagHint}>{t(thoughtDiag.hint)}</div>}
                  {thoughtConversationProbe.noThoughtBody && (
                    <div className={css.diagHint} data-prism-thought-diagnose-no-body="">
                      {THOUGHT_NO_BODY_COPY[locale]}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {show('beta') && (
          <div className={css.tabBody} data-prism-beta-workbench="" data-prism-settings-write="">
            <div className={css.noticeBanner} data-prism-beta-notice="">{t('betaPlaceholderNotice')}</div>

            <div className={css.wbCard} onChangeCapture={() => { markEdited('suggester') }}
              onClickCapture={(event) => {
                const button = (event.target as HTMLElement).closest('button:enabled')
                if (button?.matches('[data-prism-suggester-opt], [data-prism-suggester-ttl]:not([aria-pressed="true"]), [data-prism-suggester-clear]')) markEdited('suggester')
              }}>
              <div className={css.wbTitle}>{t('suggesterSectionTitle')}
                {suggesterCacheSize !== undefined && <span className={css.rowHint} data-prism-suggester-cache="" data-count={suggesterCacheSize}>
                  {' · '}{t('suggesterCacheCount').replace('{count}', String(suggesterCacheSize))}
                </span>}
              </div>
              {betaConflict === 'suggester' && <div className={css.wbStatus} role="alert">{t('settingsConflict')}</div>}
              <span className={css.rowHint}>{t('suggesterAcceptHint')}</span>
              <div className={css.rowHint}>{t('suggesterSharedHint')}</div>
              {!suggesterProfileId && <div className={css.actionRow}>
                <span className={css.rowHint}>{t('suggesterChooseProfile')}</span>
                <button type="button" className={css.actionBtn} data-prism-suggester-setup="" onClick={() => {
                  setSettingsQuery(''); setModifiedOnly(false); setTab('thought'); tabButtons.current.thought?.focus()
                }}>{t('tabThought')}</button>
              </div>}
              <div className={css.row}>
                <span className={css.rowTitle}>{t('suggesterEnableTitle')}</span>
                <div className={css.segmented}>
                  {([true, false] as const).map(val => (
                    <button
                      key={String(val)}
                      type="button"
                      className={clsx(css.segBtn, suggesterEnabled === val && css.segBtnActive)}
                      aria-pressed={suggesterEnabled === val}
                      data-prism-suggester-opt={String(val)}
                      onClick={() => {
                        setSuggesterEnabled(val)
                        saveSuggester({ enabled: val })
                      }}
                    >
                      {val ? t('onLabel') : t('offLabel')}
                    </button>
                  ))}
                </div>
              </div>
              <div className={css.wbGrid}>
                <select
                  className={css.wbSelect}
                  data-prism-suggester-profile=""
                  value={suggesterProfileId}
                  aria-label={t('suggesterProfileTitle')}
                  onChange={(e) => {
                    const nextId = e.target.value
                    setSuggesterActiveProfileId(nextId)
                    saveSuggester({ activeProfileId: nextId })
                  }}
                >
                  {!suggesterProfileId && <option value="" disabled>—</option>}
                  {suggesterProfiles.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  className={css.wbInput}
                  data-prism-suggester-model=""
                  disabled={!suggesterProfileId}
                  placeholder={suggesterProfile?.model || t('suggesterModelTitle')}
                  aria-label={t('suggesterModelTitle')}
                  value={suggesterModel}
                  onChange={(e) => {
                    const effectiveProfileId = suggesterProfileId
                    const nextModel = e.target.value
                    if (effectiveProfileId !== '') {
                      setSuggesterModelsByProfile(prev => ({ ...prev, [effectiveProfileId]: nextModel }))
                      saveSuggester({ profileId: effectiveProfileId, model: nextModel })
                    }
                  }}
                />
                <input
                  type="number"
                  min={1}
                  max={120}
                  className={css.wbInput}
                  value={suggesterTtlMinutes}
                  onChange={(e) => {
                    const rawVal = Number(e.target.value)
                    const nextTtl = Number.isFinite(rawVal) && rawVal > 0 ? Math.max(1, Math.min(120, Math.round(rawVal))) : 15
                    setSuggesterTtlMinutes(nextTtl)
                    saveSuggester({ ttlMinutes: nextTtl })
                  }}
                  aria-label={t('suggesterTtlTitle')}
                />
              </div>
              <div className={css.row}>
                <span className={css.rowTitle}>{t('suggesterTtlTitle')}</span>
                <div className={css.segmented} role="group" aria-label={t('suggesterTtlPresets')}>
                  {([5, 15, 30, 60] as const).map(minutes => <button type="button" key={minutes}
                    className={clsx(css.segBtn, suggesterTtlMinutes === minutes && css.segBtnActive)}
                    data-prism-suggester-ttl={minutes} aria-pressed={suggesterTtlMinutes === minutes}
                    onClick={() => {
                      if (suggesterTtlMinutes === minutes) return
                      setSuggesterTtlMinutes(minutes)
                      saveSuggester({ ttlMinutes: minutes })
                    }}>{minutes}</button>)}
                </div>
              </div>
              {suggesterModels.length > 0 && (
                <select
                  className={css.wbSelect}
                  data-prism-suggester-catalog=""
                  aria-label={t('suggesterCatalogTitle')}
                  value={suggesterModels.includes(suggesterModel) ? suggesterModel : ''}
                  onChange={(e) => {
                    const effectiveProfileId = suggesterProfileId
                    const nextModel = e.target.value
                    if (effectiveProfileId && suggesterModels.includes(nextModel)) {
                      setSuggesterModelsByProfile(prev => ({ ...prev, [effectiveProfileId]: nextModel }))
                      saveSuggester({ profileId: effectiveProfileId, model: nextModel })
                    }
                  }}
                >
                  <option value="" disabled>{t('suggesterCatalogTitle')}</option>
                  {suggesterModels.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              )}
              <div className={css.actionRow}>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-suggester-fetch=""
                  disabled={!suggesterProfileId || !!suggesterBusy}
                  aria-busy={suggesterBusy === 'fetch-models'}
                  onClick={() => {
                    querySuggester('fetch-models', { profileId: suggesterProfileId }, (res) => {
                      const list = [...new Set((res.models ?? []).filter(model => typeof model === 'string' && model.trim()))]
                      setSuggesterCatalog({ owner: suggesterOwner, models: list })
                      const count = t('suggesterModelsLoaded').replace('{count}', String(list.length))
                      setBetaWbStatus(res.latencyMs === undefined ? count : `${count} · ${res.latencyMs} ms`)
                    })
                  }}
                >
                  {t('suggesterFetchModelsBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  disabled={!suggesterProfileId || !!suggesterBusy}
                  aria-busy={suggesterBusy === 'test-connection'}
                  onClick={() => {
                    querySuggester('test-connection', { profileId: suggesterProfileId, model: suggesterModel }, (res) => {
                      setBetaWbStatus([res.model, res.latencyMs === undefined ? undefined : `${res.latencyMs} ms`,
                        res.suggestion || t('suggesterTestOk')].filter(Boolean).join(' · '))
                    })
                  }}
                >
                  {t('suggesterTestBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-suggester-clear=""
                  onClick={clearSuggesterCache}
                >
                  {t('suggesterClearCacheBtn')}
                </button>
              </div>
            </div>

            <div className={css.wbCard} data-prism-wallpaper-card="" onChangeCapture={(event) => {
              if ((event.target as HTMLElement).closest('[data-prism-wallpaper-gallery]') === null) markEdited('wallpaper')
            }}
              onClickCapture={(event) => {
                if ((event.target as HTMLElement).closest('[data-prism-wallpaper-gallery]') === null
                  && (event.target as HTMLElement).closest('button')) markEdited('wallpaper')
              }}>
              <div className={css.wbTitle}>{t('wallpaperSectionTitle')}</div>
              {wallpaperConfigUnreadable && <p role="alert" data-prism-wallpaper-config-unreadable="">{t('wallpaperConfigUnreadable')}</p>}
              {openWallpaperHud && <button type="button" className={css.actionBtn} data-prism-wallpaper-hud-open="" onClick={() => {
                void openWallpaperHud().then(() => close?.()).catch(() => setBetaWbStatus({ error: t('operationError') }))
              }}>{t('wallpaperHudOpen')}</button>}
              <WallpaperSelectionSummary locale={locale} selection={wallpaperSelection} busy={wallpaperBusy} runtime={wallpaperRuntimeStatus}
                actions={<>
                <button
                  type="button"
                  className={css.actionBtn}
                  disabled={settingsLocked || wallpaperBusy}
                  aria-busy={wallpaperBusy}
                  onClick={() => { mutateWallpaper('pick-media') }}
                >
                  {t('wallpaperPickBtn')}
                </button>
                <button
                  type="button"
                  className={css.actionBtn}
                  disabled={settingsLocked || wallpaperBusy}
                  onClick={() => {
                    mutateWallpaper('clear-media')
                  }}
                >
                  {t('wallpaperClearBtn')}
                </button>
                </>} />
              <WallpaperGallery
                locale={locale as PrismLocaleCode}
                library={wallpaperLibrary}
                source={wallpaperOptics.source}
                builtinId={wallpaperOptics.builtinId}
                mediaPath={wallpaperPath}
                activeRecentId={wallpaperActiveRecentId}
                steamRoot={steamRoot}
                steamFilter={steamFilter}
                steamSceneId={steamSceneId}
                steamArtworkId={steamArtworkId}
                onScenePropertiesSaved={revision => operations.current.revisions.commit('wallpaper', revision)}
                onBakeScene={id => mutateWallpaper('bake-scene', { id })}
                onResumeScene={id => mutateWallpaper('switch-scene-mode', { id, mode: 'live-wgc' })}
                onApplySceneRecording={id => mutateWallpaper('apply-baked-scene', { id })}
                undo={wallpaperUndo}
                onSelectBuiltin={(id: WallpaperGalleryBuiltinId) => {
                  setWallpaperOptics(previous => normalizeWallpaperOptics({ source: 'builtin', builtinId: id }, previous))
                  mutateWallpaper('set-config', { source: 'builtin', builtinId: id, enabled: true, mediaPath: '' })
                }}
                onSelectRecent={(id) => { mutateWallpaper('select-recent', { id, autoEnable: true }) }}
                onAuthorizeSteam={path => { mutateWallpaper('authorize-steam', { path }) }}
                onSteamFilterChange={value => { mutateWallpaper('set-config', { steamFilter: value }) }}
                onSelectSteam={selection => { mutateWallpaper('select-steam', { ...selection, autoEnable: true }) }}
                onToggleFavorite={(key) => { mutateWallpaper('toggle-favorite', { key }) }}
                onRemoveRecent={(id) => {
                  mutateWallpaper('remove-recent', { id }, undefined, result => {
                    if (typeof result.undoToken === 'string') setWallpaperUndo({ token: result.undoToken, id, expiresAt: result.expiresAt ?? Date.now() + 19_000 })
                  })
                }}
                onRestoreRecent={(token) => {
                  mutateWallpaper('restore-recent', { undoToken: token }, undefined, result => {
                    if (result.restored === true) setWallpaperUndo(undefined)
                  })
                }}
              />
              <WallpaperOpticsControls value={wallpaperOptics} locale={locale} renderReset={renderWallpaperReset}
                visual={{ opacity: wallpaperOpacity, blurPx: wallpaperBlur, dimOverlay: wallpaperDim }} onApplyPreset={preset => {
                const patch = wallpaperOpticalPresetPatch(preset)
                if (!patch) return
                setWallpaperOptics(previous => normalizeWallpaperOptics(patch, previous))
                setWallpaperOpacity(patch.opacity); setWallpaperBlur(patch.blurPx); setWallpaperDim(patch.dimOverlay)
                mutateWallpaper('set-config', patch)
              }} onChange={patch => {
                setWallpaperOptics(previous => normalizeWallpaperOptics(patch, previous))
                mutateWallpaper('set-config', patch)
              }} />
              {betaConflict === 'wallpaper' && <div className={css.wbStatus} role="alert">{t('settingsConflict')}</div>}
              <div className={css.row}>
                <span className={css.rowTitle}>{t('wallpaperEnableTitle')}</span>
                <div className={css.segmented}>
                  {([true, false] as const).map(val => (
                    <button
                      key={String(val)}
                      type="button"
                      className={clsx(css.segBtn, wallpaperEnabled === val && css.segBtnActive)}
                      aria-pressed={wallpaperEnabled === val}
                      data-prism-wallpaper-opt={String(val)}
                      onClick={() => {
                        setWallpaperEnabled(val)
                        mutateWallpaper('set-config', { enabled: val })
                      }}
                    >
                      {val ? t('onLabel') : t('offLabel')}
                    </button>
                  ))}
                </div>
              </div>
              <details ref={wallpaperQuickTuneRef} className={css.wallpaperQuickTune} data-prism-wallpaper-quick-tune="">
                <summary>{WALLPAPER_CARD_COPY[locale].moreFold}</summary>
              <div className={css.wbRangeRow}>
                <input
                  type="text"
                  className={css.wbInput}
                  placeholder={t('wallpaperPathTitle')}
                  value={wallpaperPath}
                  onKeyDown={event => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                    event.preventDefault()
                    if (!event.repeat) applyWallpaperDraft()
                  }}
                  onChange={(e) => {
                    editBetaField('wallpaper', 'mediaPath'); setWallpaperPath(e.target.value)
                    if (e.target.value.trim() && wallpaperOptics.source !== 'local') {
                      editBetaField('wallpaper', 'source')
                      setWallpaperOptics(previous => normalizeWallpaperOptics({ source: 'local' }, previous))
                    }
                  }}
                />
                <button
                  type="button"
                  className={css.actionBtn}
                  disabled={settingsLocked || wallpaperBusy}
                  data-prism-wallpaper-apply=""
                  onClick={applyWallpaperDraft}
                >
                  {t('wallpaperApplyBtn')}
                </button>
              </div>
              <div className={css.row} data-prism-motion-policy="coverage-80">
                <div className={css.rowLabel}>
                  <span className={css.rowTitle}>{t('wallpaperPauseOnBlurTitle')}</span>
                  <span className={css.rowHint}>{t('wallpaperPausedHint')}</span>
                </div>
              </div>
              <div className={css.wbGrid}>
                <div className={css.wallpaperResettableField} data-prism-ghost-anchor={wallpaperGesture === 'opacity' ? '' : undefined}>
                  {wallpaperSlider('opacity', t('wallpaperOpacityTitle'), wallpaperOpacity, setWallpaperOpacity)}
                  {renderWallpaperReset('opacity', wallpaperOpacity, t('wallpaperOpacityTitle'))}
                </div>
                <div className={css.wallpaperResettableField} data-prism-ghost-anchor={wallpaperGesture === 'blurPx' ? '' : undefined}>
                  {wallpaperSlider('blurPx', t('wallpaperBlurTitle'), wallpaperBlur, setWallpaperBlur)}
                  {renderWallpaperReset('blurPx', wallpaperBlur, t('wallpaperBlurTitle'))}
                </div>
                <div className={css.wallpaperResettableField} data-prism-ghost-anchor={wallpaperGesture === 'dimOverlay' ? '' : undefined}>
                  {wallpaperSlider('dimOverlay', t('wallpaperDimTitle'), wallpaperDim, setWallpaperDim)}
                  {renderWallpaperReset('dimOverlay', wallpaperDim, t('wallpaperDimTitle'))}
                </div>
                <div className={css.wallpaperResettableField} data-prism-ghost-anchor={wallpaperGesture === 'convOverlay' ? '' : undefined}>
                  {wallpaperSlider('convOverlay', t('wallpaperConversationOverlay'), wallpaperConvOverlay ?? 0.52,
                    setWallpaperConvOverlay, wallpaperConvOverlay === null ? t('wallpaperOverlayAuto') : undefined)}
                  <button type="button" className={css.actionBtn} disabled={wallpaperConvOverlay === null}
                    onClick={() => resetWallpaperField('convOverlay')}>{t('wallpaperOverlayAuto')}</button>
                </div>
                <div className={css.wallpaperResettableField}>
                  <select
                    className={css.wbSelect}
                    value={wallpaperFit}
                    aria-label={t('wallpaperFitTitle')}
                    onChange={(e) => {
                      const next = e.target.value as 'cover' | 'contain'
                      setWallpaperFit(next)
                      mutateWallpaper('set-config', { fit: next })
                    }}
                  >
                    <option value="cover">{t('wallpaperFitCover')}</option>
                    <option value="contain">{t('wallpaperFitContain')}</option>
                  </select>
                  {renderWallpaperReset('fit', wallpaperFit, t('wallpaperFitTitle'))}
                </div>
              </div>
              <button type="button" className={css.actionBtn} disabled={!isWallpaperRecipeKey(wallpaperMediaKey)}
                data-prism-wallpaper-reset-preset="" onClick={() => mutateWallpaper('reset-media-preset', { expectedMediaKey: wallpaperMediaKey })}>
                {WALLPAPER_RESET_PRESET_LABEL[locale]}
              </button>
              </details>
              {betaWbStatus && (
                <div className={css.wbStatus} role="status" data-prism-beta-status="">
                  {typeof betaWbStatus === 'string' ? betaWbStatus : (
                    <>
                      <span>{t('operationError')}</span>
                      {betaWbStatus.error !== t('operationError') && <>{' · '}<span>{betaWbStatus.error}</span></>}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {show('config') && (
          <div className={css.tabBody} data-prism-config-tab="">
            <p className={css.rowHint} data-prism-config-lifecycle="">{t('configLifecycleHint')}</p>

            {nativeHost && <div className={css.wbCard} data-prism-config-snapshots="">
              <div className={css.wbTitle}>{SNAPSHOT_COPY[locale][0]}</div>
              <div className={css.rowHint}>{locale.startsWith('zh') ? '仅保存脱敏后的 Prism 设置，最多保留 5 份；不会读取端点密钥或 Harness 会话。' : 'Only redacted Prism settings are stored, with a five snapshot limit. Endpoint keys and Harness sessions are excluded.'}</div>
              <div className={css.actionRow}>
                <button type="button" className={css.actionBtn} data-prism-snapshot-create="" data-prism-settings-write=""
                  disabled={configSnapshotBusy} onClick={() => {
                    setConfigSnapshotBusy(true); setConfigSnapshotStatus('')
                    void createConfigSnapshot('manual').then(() => setConfigSnapshotStatus(locale.startsWith('zh') ? '快照已创建。' : 'Snapshot created.'))
                      .catch(error => setConfigSnapshotStatus(safeStatusError(error, t('operationError'))))
                      .finally(() => setConfigSnapshotBusy(false))
                  }}>{SNAPSHOT_COPY[locale][1]}</button>
                <select className={css.wbSelect} data-prism-snapshot-select="" value={configSnapshotId}
                  disabled={configSnapshotBusy || configSnapshots.length === 0}
                  aria-label={SNAPSHOT_COPY[locale][2]} onChange={event => {
                    setConfigSnapshotId(event.target.value); setConfigSnapshotPreview(null); setConfigSnapshotDiff(null); setConfigSnapshotStatus('')
                  }}>
                  {configSnapshots.length === 0 && <option value="">{SNAPSHOT_COPY[locale][6]}</option>}
                  {configSnapshots.map(snapshot => <option key={snapshot.id} value={snapshot.id}>{new Date(snapshot.createdAt).toLocaleString(locale)} · {snapshot.reason}</option>)}
                </select>
                <button type="button" className={css.actionBtn} data-prism-snapshot-preview="" disabled={configSnapshotBusy || !configSnapshotId}
                  onClick={() => { void previewConfigSnapshot() }}>{SNAPSHOT_COPY[locale][4]}</button>
                <button type="button" className={css.actionBtn} data-prism-snapshot-diff="" disabled={configSnapshotBusy || !configSnapshotId}
                  onClick={() => { void compareConfigSnapshot() }}>{SNAPSHOT_COPY[locale][3]}</button>
                <button type="button" className={css.actionBtn} data-prism-snapshot-restore="" data-prism-settings-write="" disabled={configSnapshotBusy || configSnapshotPreview === null}
                  onClick={restoreConfigSnapshot}>{SNAPSHOT_COPY[locale][5]}</button>
              </div>
              {configSnapshotPreview && <pre className={css.jsonArea} data-prism-snapshot-preview-body="">{JSON.stringify(configSnapshotPreview.settings, null, 2)}</pre>}
              {configSnapshotDiff && <div className={css.statusMsg} data-prism-snapshot-diff-body="">
                {configSnapshotDiff.hasChanges ? `${configSnapshotDiff.changed?.length ?? 0} changed · ${configSnapshotDiff.added?.length ?? 0} added · ${configSnapshotDiff.removed?.length ?? 0} removed` : SNAPSHOT_COPY[locale][7]}
              </div>}
              {configSnapshotStatus && <div className={css.statusMsg} data-prism-snapshot-status="">{configSnapshotStatus}</div>}
            </div>}

            <div className={css.actionRow}>
              <button type="button" className={css.actionBtn} data-prism-export="" onClick={onExport}>
                <AnimatedIcon name="copy-check" size={13} motionLevel={effectiveMotion} />
                <span>{t('exportConfigBtn')}</span>
              </button>
              <button type="button" className={css.actionBtn} data-prism-download-json="" onClick={onDownloadJson}>
                <span>{t('downloadJsonBtn')}</span>
              </button>
              <label className={css.fileInputLabel} data-prism-settings-write="">
                <span>{t('importFileBtn')}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className={css.fileInputHidden}
                  data-prism-import-file=""
                  onChange={(e) => {
                    const input = e.currentTarget
                    const file = input.files?.[0]
                    input.value = ''
                    /* v8 ignore next -- guard empty file selection */
                    if (file === undefined) return
                    if (file.size > MAX_CONFIG_IMPORT_BYTES) {
                      beginOperation(['config'])
                      setStatusNote(t('importError'))
                      return
                    }
                    applyImportedText(() => file.text())
                  }}
                />
              </label>
              <button type="button" className={css.actionBtn} data-prism-import="" data-prism-settings-write="" onClick={onImport}>
                <span>{t('importApplyBtn')}</span>
              </button>
              <button type="button" className={css.actionBtn} data-prism-reset="" data-prism-settings-write="" onClick={onReset}>
                <AnimatedIcon name="trash-sweep" size={13} motionLevel={effectiveMotion} />
                <span>{t('resetConfigBtn')}</span>
              </button>
            </div>
            {statusNote !== null && <div className={css.statusMsg} role="status" data-prism-config-status="">{statusNote}</div>}
            <textarea
              className={css.jsonArea}
              value={jsonBuffer}
              placeholder={t('importPlaceholder')}
              aria-label={t('importConfigBtn')}
              onChange={(e) => { markEdited('config'); setJsonBuffer(e.target.value) }}
            />
            <div className={css.aboutCard} data-prism-about="">
              <strong>{t('aboutTitle')}</strong>
              <span>{t('aboutAttribution')}</span>
              <span>{t('aboutLicense')}</span>
              <span data-prism-about-whale-notice="">{t('aboutWhaleNotice')}</span>
              <div>
                <strong>{t('aboutCreditsTitle')}</strong>
                <ul className={css.creditsList}>
                  {UPSTREAM_MIT_CREDITS.map(credit => (
                    <li key={credit}>{credit}</li>
                  ))}
                </ul>
              </div>
              <details className={css.licenseDetails} data-prism-license-details="">
                <summary className={css.licenseSummary}>{t('aboutLicenseSummaryToggle')}</summary>
                <p>{t('aboutLicenseSummaryBody')}</p>
              </details>
            </div>
          </div>
        )}
      </div>
      <dialog
        ref={mascotTheaterDialogRef}
        className={css.mascotTheaterDialog}
        aria-labelledby="prism-mascot-theater-title"
        onCancel={event => { event.preventDefault(); setMascotTheaterOpen(false) }}
        onClose={event => { if (!event.currentTarget.open) setMascotTheaterOpen(false) }}
        onClick={event => { if (event.target === event.currentTarget) setMascotTheaterOpen(false) }}
      >
        <div className={css.mascotTheaterHeader}>
          <h2 id="prism-mascot-theater-title" className={css.title}>{t('castingStageTitle')}</h2>
          <button type="button" className={css.actionBtn} data-prism-mascot-theater-close="" onClick={() => { setMascotTheaterOpen(false) }}>
            {t('mascotStageBack')}
          </button>
        </div>
        {mascotTheaterLoadFailed && (
          <div className={css.mascotTheaterError} role="alert">
            <span>{t('operationError')}</span>
            <button type="button" className={css.actionBtn} data-prism-mascot-theater-retry="" onClick={() => {
              setMascotTheaterLoadFailed(false)
              setMascotTheaterAttempt(value => value + 1)
            }}>{t('mascotTavernOpen')}</button>
          </div>
        )}
        {mascotTheaterLoadFailed && <MascotLiteStage value={settings.mascot} onChange={next => setField('mascot', next)} locale={locale} />}
        <div ref={mascotTheaterHostRef} className={css.mascotTheaterHost} data-prism-mascot-theater-host="" />
      </dialog>
      </div>
    </div>
  )
}
