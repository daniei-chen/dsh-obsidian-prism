/**
 * Prism Studio Control Center registered into `settings.section` (`id: 'prism'`).
 * Provides 7 tabs (`appearance`, `workspace`, `thought`, `modules`, `beta`, `config`,
 * `all`) with Scene Presets + active highlighting, Live Interactive Preview Card,
 * 4 Palettes + Follow Host, 5 Accents, Corners, Ambient/Aura, Performance/Motion,
 * Fonts (+ local font picker, clear buttons & CSS sanitizer feedback), Deepy Whale
 * Casting Stage pose selector, Thought Translator Workbench, Beta Lab, Config & About
 * (autoUpdate/updateChannel/autoArchiveOnExit, sanitized JSON Export/Download &
 * File/Paste Import/Reset, DeepSeek Whale R2 notice, upstream MIT credits, and
 * GPL-3.0 Section 7 attribution to Obsidian Prism / @RMvdesi).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import {
  CHAT_FONT_PRESETS,
  CODE_FONT_PRESETS,
  resolveChatFontStack,
  resolveCodeFontStack,
  sanitizeCustomFontInput,
} from '../../shared/fonts.ts'
import { translatePrism, type PrismI18nKey } from '../../shared/i18n.ts'
import {
  PRISM_LANGUAGES,
  type ConfigImportResult,
  type ExportedThoughtConfig,
  type PrismScenePresetId,
  type PrismSettings,
} from '../../shared/schema.ts'
import { CASTING_POSES, WhaleCastingStageController } from '../runtime/whale-casting-stage.ts'
import type { DeepyPose } from '../runtime/deepy-mascot.ts'
import { isScenePresetActive, type createPrismStore } from '../store.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { PrismWhaleEmblem } from './PrismWhaleEmblem.tsx'
import { callPrismApi } from '../runtime/prism-api.ts'
import css from './PrismSettings.module.css'

/** Injected business callbacks for {@link PrismSettingsSection}. */
export interface PrismSettingsInjected {
  /** Persist a single Prism setting key. */
  setField: <K extends keyof PrismSettings>(key: K, value: PrismSettings[K]) => void
  /** Apply one of the 3 Scene Presets. */
  applyPreset: (preset: PrismScenePresetId) => void
  /** Build sanitized export JSON string (secrets redacted). */
  exportConfig: (thought?: ExportedThoughtConfig) => string
  /** Validate and import JSON config string. */
  importConfig: (jsonText: string) => Promise<ConfigImportResult>
  /** Reset all Prism settings back to defaults. */
  resetDefaults: () => Promise<void>
  /** Query local installed fonts safely. */
  loadLocalFonts: () => Promise<string[]>
}

/** Full props for {@link PrismSettingsSection}. */
export type PrismSettingsSectionComponentProps =
  PropsRuntime<'settings.section'>
  & PropsStore<ReturnType<typeof createPrismStore>>
  & PrismSettingsInjected

type TabId = 'appearance' | 'workspace' | 'thought' | 'modules' | 'beta' | 'config' | 'all'
type ThoughtStylePresetValue = 'technical' | 'concise' | 'custom'
type ThoughtProxyModeValue = 'auto' | 'custom' | 'direct'

interface ThoughtProfileSummary {
  id: string
  name: string
  baseUrl: string
  maskedApiKey: string
  hasApiKey: boolean
  model: string
}

interface ThoughtRpcState {
  ok?: boolean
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
  summary?: string
  machine?: { ok?: boolean; error?: string }
  ai?: { ok?: boolean; skipped?: boolean; error?: string }
  error?: string
}

interface SuggesterRpcState {
  ok?: boolean
  enabled?: boolean
  ttlMinutes?: number
  activeProfileId?: string
  modelsByProfile?: Record<string, string>
  profiles?: ThoughtProfileSummary[]
  models?: string[]
  suggestion?: string
  error?: string
}

interface WallpaperRpcState {
  ok?: boolean
  enabled?: boolean
  mediaPath?: string
  path?: string
  mediaType?: '' | 'image' | 'video'
  opacity?: number
  blurPx?: number
  dimOverlay?: number
  fit?: 'cover' | 'contain'
  pauseOnBlur?: boolean
  error?: string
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

const KEYLESS_LOCAL_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i
const PROXY_SYNTAX_RE = /^(?:https?|socks5h?):\/\/[^\s/$.?#].[^\s]*$/i

/**
 * Render the 7-tab Prism Studio Control Center settings section.
 * @param props - Composed slot props.
 * @returns Prism settings section tree.
 */
export function PrismSettingsSection({
  useStore,
  setField,
  applyPreset,
  exportConfig,
  importConfig,
  resetDefaults,
  loadLocalFonts,
}: PrismSettingsSectionComponentProps) {
  const settings = useStore(s => s.settings)
  const locale = useStore(s => s.localeCode)
  const colorScheme = useStore(s => s.colorScheme)
  const osReducedMotion = useStore(s => s.osReducedMotion)
  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion)
  const castingPaused = !settings.enabled || effectiveMotion === 'off'
  const [tab, setTab] = useState<TabId>('appearance')
  const [jsonBuffer, setJsonBuffer] = useState('')
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const [localFonts, setLocalFonts] = useState<string[]>([])
  const [fontWarning, setFontWarning] = useState(false)
  const [chatFontDraft, setChatFontDraft] = useState(settings.chatFontCustom)
  const [thoughtProfiles, setThoughtProfiles] = useState<ThoughtProfileSummary[]>([])
  const [thoughtActiveProfileId, setThoughtActiveProfileId] = useState('')
  const [thoughtProfileName, setThoughtProfileName] = useState('')
  const [thoughtBaseUrl, setThoughtBaseUrl] = useState('')
  const [thoughtApiKey, setThoughtApiKey] = useState('')
  const [thoughtMaskedApiKey, setThoughtMaskedApiKey] = useState('')
  const [thoughtHasApiKey, setThoughtHasApiKey] = useState(false)
  const [thoughtModel, setThoughtModel] = useState('')
  const [thoughtModels, setThoughtModels] = useState<string[]>([])
  const [thoughtStylePreset, setThoughtStylePreset] = useState<ThoughtStylePresetValue>('technical')
  const [thoughtCustomPrompt, setThoughtCustomPrompt] = useState('')
  const [thoughtProxyMode, setThoughtProxyMode] = useState<ThoughtProxyModeValue>('auto')
  const [thoughtProxyUrl, setThoughtProxyUrl] = useState('')
  const [thoughtSavedMaskedProxy, setThoughtSavedMaskedProxy] = useState('')
  const [thoughtToolSummaries, setThoughtToolSummaries] = useState(false)
  const [thoughtTitles, setThoughtTitles] = useState(false)
  const [thoughtWbStatus, setThoughtWbStatus] = useState<string | null>(null)
  const [thoughtDiag, setThoughtDiag] = useState<{ machine: string; ai: string; proxy: string } | null>(null)
  const [suggesterEnabled, setSuggesterEnabled] = useState(false)
  const [suggesterProfiles, setSuggesterProfiles] = useState<ThoughtProfileSummary[]>([])
  const [suggesterActiveProfileId, setSuggesterActiveProfileId] = useState('')
  const [suggesterModelsByProfile, setSuggesterModelsByProfile] = useState<Record<string, string>>({})
  const [suggesterModels, setSuggesterModels] = useState<string[]>([])
  const [suggesterTtlMinutes, setSuggesterTtlMinutes] = useState(15)
  const [wallpaperEnabled, setWallpaperEnabled] = useState(false)
  const [wallpaperPath, setWallpaperPath] = useState('')
  const [wallpaperOpacity, setWallpaperOpacity] = useState(0.28)
  const [wallpaperBlur, setWallpaperBlur] = useState(4)
  const [wallpaperDim, setWallpaperDim] = useState(0.45)
  const [wallpaperFit, setWallpaperFit] = useState<'cover' | 'contain'>('cover')
  const [wallpaperPauseOnBlur, setWallpaperPauseOnBlur] = useState(true)
  const [betaWbStatus, setBetaWbStatus] = useState<string | null>(null)
  const [codeFontDraft, setCodeFontDraft] = useState(settings.codeFontCustom)
  const [castingPose, setCastingPose] = useState<DeepyPose>('stand')
  const castingContainerRef = useRef<HTMLDivElement | null>(null)
  const castingStageRef = useRef<WhaleCastingStageController | null>(null)

  const show = (id: Exclude<TabId, 'all'>): boolean => tab === id || tab === 'all'

  useEffect(() => {
    setChatFontDraft(settings.chatFontCustom)
  }, [settings.chatFontCustom])

  useEffect(() => {
    setCodeFontDraft(settings.codeFontCustom)
  }, [settings.codeFontCustom])

  useEffect(() => {
    const container = castingContainerRef.current
    if ((tab !== 'workspace' && tab !== 'all') || settings.mascot !== 'whale' || container === null) {
      return
    }
    const stage = new WhaleCastingStageController(container, {
      colorScheme,
      paused: castingPaused,
      onPoseChange: (nextPose) => { setCastingPose(nextPose) },
    })
    castingStageRef.current = stage
    return () => {
      castingStageRef.current = null
      stage.destroy()
    }
  }, [tab, settings.mascot])

  useEffect(() => {
    castingStageRef.current?.setColorScheme(colorScheme)
  }, [colorScheme])

  useEffect(() => {
    castingStageRef.current?.setPaused(castingPaused)
  }, [castingPaused])

  const applyThoughtRpcState = (res: ThoughtRpcState): void => {
    if (Array.isArray(res.profiles)) {
      setThoughtProfiles(res.profiles)
      const nextActiveId = typeof res.activeProfileId === 'string' && res.activeProfileId !== ''
        ? res.activeProfileId
        : (res.profiles[0]?.id ?? '')
      setThoughtActiveProfileId(nextActiveId)
      const active = res.profiles.find(p => p.id === nextActiveId) ?? res.profiles[0]
      if (active) {
        setThoughtProfileName(active.name)
        setThoughtBaseUrl(active.baseUrl)
        setThoughtModel(active.model)
        setThoughtHasApiKey(active.hasApiKey)
        setThoughtMaskedApiKey(active.maskedApiKey)
        setThoughtApiKey('')
      } else {
        setThoughtProfileName('')
        setThoughtBaseUrl('')
        setThoughtModel('')
        setThoughtHasApiKey(false)
        setThoughtMaskedApiKey('')
        setThoughtApiKey('')
      }
    } else if (typeof res.activeProfileId === 'string') {
      setThoughtActiveProfileId(res.activeProfileId)
    }
    if (res.stylePreset === 'technical' || res.stylePreset === 'concise' || res.stylePreset === 'custom') {
      setThoughtStylePreset(res.stylePreset)
    }
    if (typeof res.customPrompt === 'string') setThoughtCustomPrompt(res.customPrompt)
    if (res.proxyMode === 'auto' || res.proxyMode === 'custom' || res.proxyMode === 'direct') {
      setThoughtProxyMode(res.proxyMode)
    }
    if (typeof res.proxyUrl === 'string') {
      setThoughtProxyUrl(res.proxyUrl)
      setThoughtSavedMaskedProxy(res.proxyUrl)
    }
    if (typeof res.translateToolSummaries === 'boolean') {
      setThoughtToolSummaries(res.translateToolSummaries)
    }
    if (typeof res.translateTitles === 'boolean') {
      setThoughtTitles(res.translateTitles)
    }
  }

  const applySuggesterRpcState = (res: SuggesterRpcState): void => {
    if (typeof res.enabled === 'boolean') setSuggesterEnabled(res.enabled)
    if (typeof res.ttlMinutes === 'number' && Number.isFinite(res.ttlMinutes)) {
      setSuggesterTtlMinutes(res.ttlMinutes)
    }
    if (typeof res.activeProfileId === 'string') setSuggesterActiveProfileId(res.activeProfileId)
    if (res.modelsByProfile && typeof res.modelsByProfile === 'object') {
      setSuggesterModelsByProfile(res.modelsByProfile)
    }
    if (Array.isArray(res.profiles)) setSuggesterProfiles(res.profiles)
  }

  const applyWallpaperRpcState = (res: WallpaperRpcState): void => {
    if (typeof res.enabled === 'boolean') setWallpaperEnabled(res.enabled)
    if (typeof res.mediaPath === 'string') setWallpaperPath(res.mediaPath)
    else if (typeof res.path === 'string') setWallpaperPath(res.path)
    if (typeof res.opacity === 'number' && Number.isFinite(res.opacity)) setWallpaperOpacity(res.opacity)
    if (typeof res.blurPx === 'number' && Number.isFinite(res.blurPx)) setWallpaperBlur(res.blurPx)
    if (typeof res.dimOverlay === 'number' && Number.isFinite(res.dimOverlay)) setWallpaperDim(res.dimOverlay)
    if (res.fit === 'cover' || res.fit === 'contain') setWallpaperFit(res.fit)
    if (typeof res.pauseOnBlur === 'boolean') setWallpaperPauseOnBlur(res.pauseOnBlur)
  }

  useEffect(() => {
    let cancelled = false
    const hydrateAll = (): void => {
      void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
      }).then((res) => {
        if (cancelled) return
        applyThoughtRpcState(res)
        if (typeof res.translateToolSummaries === 'boolean' || typeof res.translateTitles === 'boolean') {
          window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', {
            detail: {
              ...(typeof res.translateToolSummaries === 'boolean'
                ? { translateToolSummaries: res.translateToolSummaries }
                : {}),
              ...(typeof res.translateTitles === 'boolean'
                ? { translateTitles: res.translateTitles }
                : {}),
            },
          }))
        }
      }).catch(() => undefined)

      void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
      }).then((res) => {
        if (!cancelled) applySuggesterRpcState(res)
      }).catch(() => undefined)

      void callPrismApi<WallpaperRpcState>('/prism-api/wallpaper/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
      }).then((res) => {
        if (!cancelled) applyWallpaperRpcState(res)
      }).catch(() => undefined)
    }

    hydrateAll()
    return () => { cancelled = true }
  }, [tab])

  const t = (key: PrismI18nKey): string => translatePrism(locale, key)

  const commitCustomFont = (field: 'chatFontCustom' | 'codeFontCustom', raw: string): void => {
    const clean = sanitizeCustomFontInput(raw)
    setFontWarning(clean.hadRejected)
    if (field === 'chatFontCustom') {
      setChatFontDraft(clean.normalized)
    } else {
      setCodeFontDraft(clean.normalized)
    }
    setField(field, clean.normalized)
  }

  const clearCustomFont = (field: 'chatFontCustom' | 'codeFontCustom'): void => {
    setFontWarning(false)
    if (field === 'chatFontCustom') setChatFontDraft('')
    else setCodeFontDraft('')
    setField(field, '')
  }

  const onLoadLocalFonts = (): void => {
    void loadLocalFonts().then((families) => {
      setLocalFonts(families)
    })
  }

  const buildThoughtExportBlock = (): ExportedThoughtConfig | undefined => {
    if (thoughtProfiles.length === 0) return undefined
    return {
      profiles: thoughtProfiles.map(p => ({
        name: p.name,
        baseUrl: p.baseUrl,
        model: p.model,
      })),
      ...(thoughtActiveProfileId !== '' ? { activeProfile: thoughtActiveProfileId } : {}),
    }
  }

  const onExport = (): void => {
    const thoughtExport = buildThoughtExportBlock()
    const json = thoughtExport !== undefined ? exportConfig(thoughtExport) : exportConfig()
    setJsonBuffer(json)
    setStatusNote(t('exportSuccess'))
  }

  const onDownloadJson = (): void => {
    const thoughtExport = buildThoughtExportBlock()
    const json = jsonBuffer.trim() !== ''
      ? jsonBuffer
      : (thoughtExport !== undefined ? exportConfig(thoughtExport) : exportConfig())
    if (jsonBuffer.trim() === '') setJsonBuffer(json)
    try {
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'obsidian-prism-settings-v0.1.1-rc.2.json'
      anchor.click()
      URL.revokeObjectURL(url)
    /* v8 ignore next -- jsdom/SSR download fallback */
    } catch {}
    setStatusNote(t('exportSuccess'))
  }

  const applyImportedText = (rawText: string): void => {
    void importConfig(rawText).then((res) => {
      setStatusNote(res.ok ? t('importSuccess') : t('importError'))
      if (res.ok && res.thought?.profiles !== undefined) {
        for (const prof of res.thought.profiles) {
          void callPrismApi('/prism-api/thought/rpc', {
            method: 'POST',
            body: { action: 'save-config', params: { upsertProfile: prof } },
          }).catch(() => undefined)
        }
      }
    })
  }

  const onImport = (): void => {
    applyImportedText(jsonBuffer)
  }

  const onReset = (): void => {
    void resetDefaults().then(() => {
      setJsonBuffer('')
      setFontWarning(false)
      setStatusNote(t('resetSuccess'))
    })
  }

  const previewStyle = useMemo(() => {
    const isLight = colorScheme === 'light'
    const isWarm = settings.palette === 'warm' || (isLight && settings.lightPreset === 'alabaster')
    const bg = isLight
      ? (isWarm ? '#F6F4EE' : '#F4F7FB')
      : (isWarm ? '#141312' : '#0B0B0E')
    const fg = isLight ? '#0F172A' : '#F2F2F5'
    const bubbleBg = isLight ? (isWarm ? '#EFECE2' : '#EAF1FB') : 'rgba(255, 255, 255, 0.06)'
    const codeBg = isLight ? (isWarm ? '#EAE4D8' : '#E6EDF7') : '#0D0F14'
    const accent = settings.accentTone === 'cobalt'
      ? '#4D6BFE'
      : settings.accentTone === 'iris'
        ? '#8B5CF6'
        : settings.accentTone === 'amber'
          ? '#F2B84B'
          : settings.accentTone === 'mono'
            ? '#94A3B8'
            : (isWarm ? '#D97757' : '#669DF6')
    const radius = settings.cornerStyle === 'sharp' ? 4 : settings.cornerStyle === 'soft' ? 14 : 9
    const ambientMul = Number(settings.ambientIntensity) / 100
    const glowAlpha = (ambientMul * (settings.darkAuraStyle === 'neon' ? 0.34 : 0.2)).toFixed(2)
    return {
      card: {
        background: bg,
        color: fg,
        borderRadius: `${radius}px`,
        boxShadow: ambientMul > 0 ? `0 8px 22px -10px color-mix(in srgb, ${accent} ${Math.round(Number(glowAlpha) * 100)}%, transparent)` : 'none',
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
    if (PROXY_SYNTAX_RE.test(trimmed)) {
      return { key: 'thoughtProxyValidHint', warn: false }
    }
    return { key: 'thoughtProxyInvalidHint', warn: true }
  }, [thoughtProxyUrl, thoughtSavedMaskedProxy])

  const showKeylessBadge = !thoughtHasApiKey && KEYLESS_LOCAL_RE.test(thoughtBaseUrl.trim())

  return (
    <div className={css.section} data-ag-prism-root="settings" data-prism-settings-section="">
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
            onClick={() => { setField('enabled', !settings.enabled) }}
          >
            {settings.enabled ? t('quickEnable') : t('quickDisable')}
          </button>
        </div>

        <div className={css.presetRow}>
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
                onClick={() => { applyPreset(preset) }}
              >
                {t(labelKey)}
              </button>
            )
          })}
        </div>
      </div>

      <div className={css.tabs} role="tablist">
        {([
          ['appearance', 'tabAppearance', 'sun-moon'],
          ['workspace', 'tabWorkspace', 'sliders-tune'],
          ['thought', 'tabThought', 'sparkles-pen'],
          ['modules', 'tabModules', 'layers-stack'],
          ['beta', 'tabBeta', 'zap-bolt'],
          ['config', 'tabConfig', 'settings-gear'],
          ['all', 'tabAll', 'more-horizontal'],
        ] as const).map(([id, labelKey, iconName]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={clsx(css.tabBtn, tab === id && css.tabBtnActive)}
            data-prism-tab={id}
            onClick={() => { setTab(id) }}
          >
            <AnimatedIcon name={iconName} size={13} motionLevel={effectiveMotion} />
            <span>{t(labelKey)}</span>
          </button>
        ))}
      </div>

      {show('appearance') && (
        <div className={css.tabBody}>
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
            <div className={css.previewBubble} style={previewStyle.bubble}>
              {t('previewSampleUser')}
            </div>
            <div className={css.previewReply} style={previewStyle.reply}>
              {t('previewSampleReply')}
            </div>
            <pre className={css.previewCode} style={previewStyle.code} data-prism-preview-code="">
              {t('previewSampleCodeLabel')}
            </pre>
          </div>

          <div className={css.row}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('paletteTitle')}</span>
              <span className={css.rowHint}>{t('paletteDesc')}</span>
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
                  data-prism-palette-opt={val}
                  onClick={() => { setField('palette', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={clsx(css.row, lightPresetHintKey !== null && css.rowDimmed)} data-ag-cs-dimmed={lightPresetHintKey !== null ? '1' : undefined}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('lightPresetTitle')}</span>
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
                  onClick={() => { setField('lightPreset', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('accentTitle')}</span>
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
                  data-prism-accent-opt={val}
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
                  onClick={() => { setField('motionLevel', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('ignoreReducedMotionTitle')}</span>
            </div>
            <div className={css.segmented}>
              {([true, false] as const).map(val => (
                <button
                  key={String(val)}
                  type="button"
                  className={clsx(css.segBtn, settings.ignoreReducedMotion === val && css.segBtnActive)}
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
            </div>
            <div className={css.segmented}>
              {(['60', '120', '180', 'native'] as const).map(val => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.targetFps === val && css.segBtnActive)}
                  data-prism-target-fps-opt={val}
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
                  data-prism-logo-ink-opt={val}
                  onClick={() => { setField('logoInk', val) }}
                >
                  {t(key)}
                </button>
              ))}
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
                  data-prism-home-layout-opt={val}
                  onClick={() => { setField('homeLayout', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={clsx(css.row, settings.homeLayout === 'off' && css.rowDimmed)} data-ag-cs-dimmed={settings.homeLayout === 'off' ? '1' : undefined}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('homeRippleTitle')}</span>
            </div>
            <div className={css.segmented}>
              {([true, false] as const).map(val => (
                <button
                  key={String(val)}
                  type="button"
                  className={clsx(css.segBtn, settings.homeRipple === val && css.segBtnActive)}
                  data-prism-home-ripple-opt={String(val)}
                  onClick={() => { setField('homeRipple', val) }}
                >
                  {val ? t('onLabel') : t('offLabel')}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('convRippleTitle')}</span>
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
                  data-prism-conv-ripple-opt={val}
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
              value={settings.language}
              onChange={(e) => {
                setField('language', e.target.value as PrismSettings['language'])
              }}
            >
              {PRISM_LANGUAGES.map(langOpt => (
                <option key={langOpt} value={langOpt}>
                  {langOpt === 'auto' ? t('languageAuto') : langOpt}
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
        <div className={css.tabBody}>
          <div className={css.row}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('chatFontTitle')}</span>
              {fontWarning && <span className={css.warnMsg}>{t('fontInvalidHint')}</span>}
            </div>
            <div className={css.actionRow}>
              <select
                className={css.select}
                aria-label={t('chatFontTitle')}
                value={settings.chatFont}
                onChange={(e) => {
                  setField('chatFont', e.target.value as PrismSettings['chatFont'])
                }}
              >
                {CHAT_FONT_PRESETS.map(preset => (
                  <option key={preset} value={preset}>
                    {preset === 'default' ? t('chatFontDefault') : preset === 'custom' ? t('chatFontCustom') : preset}
                  </option>
                ))}
              </select>
              {settings.chatFont === 'custom' && (
                <>
                  <input
                    type="text"
                    className={css.textInput}
                    value={chatFontDraft}
                    placeholder={t('customFontPlaceholder')}
                    aria-label={`${t('chatFontTitle')} ${t('chatFontCustom')}`}
                    onChange={(e) => { setChatFontDraft(e.target.value) }}
                    onBlur={() => { commitCustomFont('chatFontCustom', chatFontDraft) }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitCustomFont('chatFontCustom', chatFontDraft)
                      }
                    }}
                  />
                  <button type="button" className={css.actionBtn} onClick={onLoadLocalFonts}>
                    {t('fontLoadLocal')}
                  </button>
                  <button
                    type="button"
                    className={css.actionBtn}
                    data-prism-clear-chat-font=""
                    onClick={() => { clearCustomFont('chatFontCustom') }}
                  >
                    {t('fontClearBtn')}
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
            </div>
            <div className={css.actionRow}>
              <select
                className={css.select}
                aria-label={t('codeFontTitle')}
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
                    value={codeFontDraft}
                    placeholder={t('customFontPlaceholder')}
                    aria-label={`${t('codeFontTitle')} ${t('codeFontCustom')}`}
                    onChange={(e) => { setCodeFontDraft(e.target.value) }}
                    onBlur={() => { commitCustomFont('codeFontCustom', codeFontDraft) }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitCustomFont('codeFontCustom', codeFontDraft)
                      }
                    }}
                  />
                  <button type="button" className={css.actionBtn} data-prism-code-load-fonts="" onClick={onLoadLocalFonts}>
                    {`${t('fontLoadLocal')} (${t('codeFontTitle')})`}
                  </button>
                  <button
                    type="button"
                    className={css.actionBtn}
                    data-prism-clear-code-font=""
                    onClick={() => { clearCustomFont('codeFontCustom') }}
                  >
                    {t('fontClearBtn')}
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
                  onClick={() => { setField('codeLigatures', val) }}
                >
                  {val ? t('onLabel') : t('offLabel')}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <span className={css.rowTitle}>{t('sidebarRestyleTitle')}</span>
            <div className={css.segmented}>
              {([true, false] as const).map(val => (
                <button
                  key={String(val)}
                  type="button"
                  className={clsx(css.segBtn, settings.sidebarRestyle === val && css.segBtnActive)}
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
                  onClick={() => { setField('sidebarNavFold', val) }}
                >
                  {val === 'on' ? t('onLabel') : t('offLabel')}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <span className={css.rowTitle}>{t('composerRestyleTitle')}</span>
            <div className={css.segmented}>
              {([true, false] as const).map(val => (
                <button
                  key={String(val)}
                  type="button"
                  className={clsx(css.segBtn, settings.composerRestyle === val && css.segBtnActive)}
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
                  onClick={() => { setField('scrollBottomMotion', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <span className={css.rowTitle}>{t('mascotTitle')}</span>
            <div className={css.segmented}>
              {([
                ['whale', 'mascotWhale'],
                ['off', 'mascotOff'],
              ] as const).map(([val, key]) => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.mascot === val && css.segBtnActive)}
                  data-prism-mascot-opt={val}
                  onClick={() => { setField('mascot', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          {settings.mascot === 'whale' && (
            <div className={css.castingBlock} data-prism-casting-block="">
              <div className={css.castingHead}>
                <div className={css.rowLabel}>
                  <span className={css.rowTitle}>
                    {t('castingStageTitle')}
                    {castingPaused && (
                      <span className={css.previewBadge} data-prism-casting-paused="" style={{ marginLeft: '6px' }}>
                        {t('castingStatusPaused')}
                      </span>
                    )}
                  </span>
                  <span className={css.rowHint}>{`${t('castingStageHint')} (${castingPose})`}</span>
                </div>
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-casting-spout=""
                  onClick={() => { castingStageRef.current?.cycleAndSpout() }}
                >
                  <AnimatedIcon name="sparkles-pen" size={13} motionLevel={effectiveMotion} />
                  <span>{t('castingSpoutAction')}</span>
                </button>
              </div>
              <div className={css.poseChips}>
                {CASTING_POSES.map(pose => (
                  <button
                    key={pose}
                    type="button"
                    className={clsx(css.segBtn, castingPose === pose && css.segBtnActive)}
                    data-prism-casting-pose={pose}
                    onClick={() => { castingStageRef.current?.setPose(pose) }}
                  >
                    {pose}
                  </button>
                ))}
              </div>
              <div className={css.castingWrap}>
                <div
                  ref={castingContainerRef}
                  className="ag-cs-whale-casting-stage"
                  data-prism-whale-casting-stage=""
                />
              </div>
            </div>
          )}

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
                  data-prism-context-menu-opt={String(val)}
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
        <div className={css.tabBody}>
          <div className={css.row}>
            <span className={css.rowTitle}>{t('telemetryModuleTitle')}</span>
            <div className={css.segmented}>
              {([
                ['auto', 'telemetryAuto'],
                ['on', 'telemetryOn'],
                ['off', 'telemetryOff'],
              ] as const).map(([val, key]) => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.telemetryModule === val && css.segBtnActive)}
                  data-prism-telemetry-opt={val}
                  onClick={() => { setField('telemetryModule', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <span className={css.rowTitle}>{t('telemetryQuotaModeTitle')}</span>
            <div className={css.segmented}>
              {([
                ['compact', 'telemetryQuotaCompact'],
                ['both', 'telemetryQuotaBoth'],
              ] as const).map(([val, key]) => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.telemetryQuotaMode === val && css.segBtnActive)}
                  data-prism-telemetry-quota-opt={val}
                  onClick={() => { setField('telemetryQuotaMode', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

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
                  data-prism-effort-slider-opt={val}
                  onClick={() => { setField('effortSliderModule', val) }}
                >
                  {t(key)}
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
                  data-prism-effort-memory-opt={val}
                  onClick={() => { setField('effortMemory', val) }}
                >
                  {val === 'on' ? t('onLabel') : t('offLabel')}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <span className={css.rowTitle}>{t('periodicModelPickerTitle')}</span>
            <div className={css.segmented}>
              {(['on', 'off'] as const).map(val => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.periodicModelPicker === val && css.segBtnActive)}
                  data-prism-periodic-picker-opt={val}
                  onClick={() => { setField('periodicModelPicker', val) }}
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
                  data-prism-omni-module-opt={val}
                  onClick={() => { setField('omniModule', val) }}
                >
                  {val === 'on' ? t('onLabel') : t('offLabel')}
                </button>
              ))}
            </div>
          </div>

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
                  data-prism-link-target-opt={val}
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
        <div className={css.tabBody} data-prism-thought-workbench="">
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
                  data-prism-thought-mode-opt={val}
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
                  data-prism-thought-trigger-opt={val}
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
                  data-prism-thought-view-opt={val}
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
                  data-prism-thought-tool-summaries-opt={String(val)}
                  onClick={() => {
                    setThoughtToolSummaries(val)
                    window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', {
                      detail: { translateToolSummaries: val },
                    }))
                    void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                      method: 'POST',
                      body: { action: 'save-config', params: { translateToolSummaries: val } },
                    }).catch(() => undefined)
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
                  data-prism-thought-titles-opt={String(val)}
                  onClick={() => {
                    setThoughtTitles(val)
                    window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', {
                      detail: { translateTitles: val },
                    }))
                    void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                      method: 'POST',
                      body: { action: 'save-config', params: { translateTitles: val } },
                    }).catch(() => undefined)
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
                value={thoughtActiveProfileId}
                onChange={(e) => {
                  const nextId = e.target.value
                  setThoughtActiveProfileId(nextId)
                  const prof = thoughtProfiles.find(p => p.id === nextId)
                  if (prof) {
                    setThoughtProfileName(prof.name)
                    setThoughtBaseUrl(prof.baseUrl)
                    setThoughtModel(prof.model)
                    setThoughtHasApiKey(prof.hasApiKey)
                    setThoughtMaskedApiKey(prof.maskedApiKey)
                    setThoughtApiKey('')
                  }
                  void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                    method: 'POST',
                    body: { action: 'save-config', params: { activeProfileId: nextId } },
                  }).catch(() => undefined)
                }}
              >
                {thoughtProfiles.length === 0 && <option value="">—</option>}
                {thoughtProfiles.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <button
                type="button"
                className={css.actionBtn}
                data-prism-thought-new-profile=""
                onClick={() => {
                  setThoughtActiveProfileId('')
                  setThoughtProfileName('')
                  setThoughtBaseUrl('')
                  setThoughtApiKey('')
                  setThoughtMaskedApiKey('')
                  setThoughtHasApiKey(false)
                  setThoughtModel('')
                  setThoughtWbStatus(null)
                }}
              >
                {t('thoughtProfileNewBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                data-prism-thought-delete-profile=""
                disabled={thoughtActiveProfileId === ''}
                onClick={() => {
                  void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                    method: 'POST',
                    body: { action: 'save-config', params: { deleteProfileId: thoughtActiveProfileId } },
                  }).then((res) => {
                    applyThoughtRpcState(res)
                    setThoughtWbStatus('Deleted')
                  }).catch((err: unknown) => {
                    setThoughtWbStatus(err instanceof Error ? err.message : 'Delete failed')
                  })
                }}
              >
                {t('thoughtProfileDeleteBtn')}
              </button>
              {thoughtHasApiKey && (
                <button
                  type="button"
                  className={css.actionBtn}
                  data-prism-thought-clear-key=""
                  onClick={() => {
                    setThoughtApiKey('')
                    setThoughtMaskedApiKey('')
                    setThoughtHasApiKey(false)
                    if (thoughtActiveProfileId !== '') {
                      void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                        method: 'POST',
                        body: {
                          action: 'save-config',
                          params: { upsertProfile: { id: thoughtActiveProfileId, baseUrl: thoughtBaseUrl, clearApiKey: true } },
                        },
                      }).then((res) => {
                        if (res.ok !== false) applyThoughtRpcState(res)
                      }).catch(() => undefined)
                    }
                  }}
                >
                  {t('thoughtClearKeyBtn')}
                </button>
              )}
            </div>
            <div className={css.wbGrid}>
              <input
                type="text"
                className={css.wbInput}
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
              <input
                type="password"
                className={css.wbInput}
                placeholder={thoughtHasApiKey && thoughtMaskedApiKey !== '' ? `${t('thoughtApiKey')} (${thoughtMaskedApiKey})` : t('thoughtApiKey')}
                value={thoughtApiKey}
                onChange={(e) => { setThoughtApiKey(e.target.value) }}
              />
              <input
                type="text"
                className={css.wbInput}
                placeholder={t('thoughtModelName')}
                value={thoughtModel}
                onChange={(e) => { setThoughtModel(e.target.value) }}
              />
            </div>

            {thoughtModels.length > 0 && (
              <select
                className={css.wbSelect}
                value={thoughtModel}
                onChange={(e) => { setThoughtModel(e.target.value) }}
              >
                {thoughtModels.map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            )}

            <div className={css.wbGrid}>
              <select
                className={css.wbSelect}
                value={thoughtStylePreset}
                onChange={(e) => { setThoughtStylePreset(e.target.value as ThoughtStylePresetValue) }}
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

            <input
              type="text"
              className={css.wbInput}
              placeholder={t('thoughtCustomPromptTitle')}
              value={thoughtCustomPrompt}
              onChange={(e) => { setThoughtCustomPrompt(e.target.value) }}
            />

            <div className={css.actionRow}>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                    method: 'POST',
                    body: {
                      action: 'fetch-models',
                      params: {
                        profileId: thoughtActiveProfileId,
                        baseUrl: thoughtBaseUrl,
                        apiKey: thoughtApiKey,
                      },
                    },
                  }).then((res) => {
                    if (res.ok === false) {
                      setThoughtWbStatus(res.error ?? 'Fetch failed')
                      return
                    }
                    const list = res.models ?? []
                    setThoughtModels(list)
                    const firstModel = list[0]
                    if (firstModel !== undefined && !thoughtModel) setThoughtModel(firstModel)
                    setThoughtWbStatus(`Loaded ${list.length} models`)
                  }).catch((err: unknown) => { setThoughtWbStatus(err instanceof Error ? err.message : 'Fetch failed') })
                }}
              >
                {t('thoughtFetchModelsBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  const params: Record<string, unknown> = {
                    stylePreset: thoughtStylePreset,
                    customPrompt: thoughtCustomPrompt,
                    proxyMode: thoughtProxyMode,
                    translateToolSummaries: thoughtToolSummaries,
                    translateTitles: thoughtTitles,
                  }
                  if (thoughtSavedMaskedProxy === '' || thoughtProxyUrl.trim() !== thoughtSavedMaskedProxy) {
                    params.proxyUrl = thoughtProxyUrl
                  }
                  if (thoughtBaseUrl.trim() !== '') {
                    const upsert: Record<string, unknown> = {
                      name: thoughtProfileName.trim() || 'Profile',
                      baseUrl: thoughtBaseUrl.trim(),
                      model: thoughtModel.trim(),
                    }
                    if (thoughtActiveProfileId !== '') upsert.id = thoughtActiveProfileId
                    if (thoughtApiKey.trim() !== '') upsert.apiKey = thoughtApiKey.trim()
                    params.upsertProfile = upsert
                  }
                  void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                    method: 'POST',
                    body: { action: 'save-config', params },
                  }).then((res) => {
                    if (res.ok === false) {
                      setThoughtWbStatus(res.error ?? 'Save failed')
                      return
                    }
                    applyThoughtRpcState(res)
                    setThoughtWbStatus('Saved')
                  }).catch((err: unknown) => { setThoughtWbStatus(err instanceof Error ? err.message : 'Save failed') })
                }}
              >
                {t('thoughtSaveBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                    method: 'POST',
                    body: {
                      action: 'test-connection',
                      params: {
                        profileId: thoughtActiveProfileId,
                        baseUrl: thoughtBaseUrl,
                        apiKey: thoughtApiKey,
                        model: thoughtModel,
                        targetLang: locale,
                      },
                    },
                  }).then((res) => {
                    if (res.ok === false) {
                      setThoughtWbStatus(res.error ?? 'Test failed')
                      return
                    }
                    setThoughtWbStatus(res.translatedText ?? 'OK')
                  }).catch((err: unknown) => { setThoughtWbStatus(err instanceof Error ? err.message : 'Test failed') })
                }}
              >
                {t('thoughtTestBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  void callPrismApi<ThoughtRpcState>('/prism-api/thought/rpc', {
                    method: 'POST',
                    body: { action: 'diagnose', params: { profileId: thoughtActiveProfileId } },
                  }).then((res) => {
                    setThoughtWbStatus(res.summary ?? (res.ok ? 'Healthy' : 'Issue detected'))
                    setThoughtDiag({
                      machine: res.machine?.ok ? 'OK' : (res.machine?.error ?? 'Unavailable'),
                      ai: res.ai?.ok ? 'OK' : (res.ai?.skipped ? 'Skipped' : (res.ai?.error ?? 'Issue')),
                      proxy: `${thoughtProxyMode}${thoughtProxyUrl ? ` (${thoughtProxyUrl})` : ''}`,
                    })
                  })
                    .catch((err: unknown) => { setThoughtWbStatus(err instanceof Error ? err.message : 'Diagnose failed') })
                }}
              >
                {t('thoughtDiagnoseBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', { detail: { clearCache: true } }))
                  void callPrismApi('/prism-api/thought/rpc', {
                    method: 'POST',
                    body: { action: 'clear-cache' },
                  }).then(() => { setThoughtWbStatus('Cache cleared') })
                    .catch(() => { setThoughtWbStatus('Cache cleared') })
                }}
              >
                {t('thoughtClearCacheBtn')}
              </button>
            </div>
            {thoughtWbStatus && <div className={css.wbStatus}>{thoughtWbStatus}</div>}
            {thoughtDiag !== null && (
              <div className={css.diagGrid} data-prism-thought-diagnose-grid="">
                <div className={css.diagItem}>
                  <span className={css.rowHint}>Machine</span>
                  <span>{thoughtDiag.machine}</span>
                </div>
                <div className={css.diagItem}>
                  <span className={css.rowHint}>AI Upstream</span>
                  <span>{thoughtDiag.ai}</span>
                </div>
                <div className={css.diagItem}>
                  <span className={css.rowHint}>Proxy</span>
                  <span>{thoughtDiag.proxy}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {show('beta') && (
        <div className={css.tabBody} data-prism-beta-workbench="">
          <div className={css.noticeBanner} data-prism-beta-notice="">{t('betaPlaceholderNotice')}</div>

          <div className={css.row}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('sidebarStudioTitle')}</span>
              <span className={css.rowHint}>{t('studioBetaNotice')}</span>
            </div>
            <div className={css.segmented}>
              {(['on', 'off'] as const).map(val => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.sidebarStudio === val && css.segBtnActive)}
                  data-prism-sidebar-studio-opt={val}
                  onClick={() => { setField('sidebarStudio', val) }}
                >
                  {val === 'on' ? t('onLabel') : t('offLabel')}
                </button>
              ))}
            </div>
          </div>

          <div className={css.wbCard}>
            <div className={css.wbTitle}>{t('suggesterSectionTitle')}</div>
            <span className={css.rowHint}>{t('suggesterAcceptHint')}</span>
            <div className={css.row}>
              <span className={css.rowTitle}>{t('suggesterEnableTitle')}</span>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, suggesterEnabled === val && css.segBtnActive)}
                    data-prism-suggester-opt={String(val)}
                    onClick={() => {
                      const effectiveProfileId = suggesterActiveProfileId || suggesterProfiles[0]?.id || ''
                      const currentModel = effectiveProfileId !== '' ? (suggesterModelsByProfile[effectiveProfileId] ?? '') : ''
                      setSuggesterEnabled(val)
                      window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', {
                        detail: { enabled: val, ttlMinutes: suggesterTtlMinutes },
                      }))
                      const params: Record<string, unknown> = {
                        enabled: val,
                        ttlMinutes: suggesterTtlMinutes,
                        activeProfileId: suggesterActiveProfileId,
                      }
                      if (effectiveProfileId !== '') {
                        params.profileId = effectiveProfileId
                        params.model = currentModel
                      }
                      void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
                        method: 'POST',
                        body: { action: 'save-config', params },
                      }).then((res) => { applySuggesterRpcState(res) }).catch(() => undefined)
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
                value={suggesterActiveProfileId}
                aria-label={t('suggesterProfileTitle')}
                onChange={(e) => {
                  const nextId = e.target.value
                  setSuggesterActiveProfileId(nextId)
                  void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
                    method: 'POST',
                    body: { action: 'save-config', params: { activeProfileId: nextId } },
                  }).then((res) => { applySuggesterRpcState(res) }).catch(() => undefined)
                }}
              >
                {suggesterProfiles.length === 0 && <option value="">—</option>}
                {suggesterProfiles.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input
                type="text"
                className={css.wbInput}
                placeholder={t('suggesterModelTitle')}
                aria-label={t('suggesterModelTitle')}
                value={suggesterModelsByProfile[suggesterActiveProfileId || suggesterProfiles[0]?.id || ''] ?? ''}
                onChange={(e) => {
                  const effectiveProfileId = suggesterActiveProfileId || suggesterProfiles[0]?.id || ''
                  const nextModel = e.target.value
                  if (effectiveProfileId !== '') {
                    setSuggesterModelsByProfile(prev => ({ ...prev, [effectiveProfileId]: nextModel }))
                    void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
                      method: 'POST',
                      body: { action: 'save-config', params: { profileId: effectiveProfileId, model: nextModel } },
                    }).catch(() => undefined)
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
                  window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', {
                    detail: { ttlMinutes: nextTtl },
                  }))
                  void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
                    method: 'POST',
                    body: { action: 'save-config', params: { ttlMinutes: nextTtl } },
                  }).catch(() => undefined)
                }}
                aria-label={t('suggesterTtlTitle')}
              />
            </div>
            {suggesterModels.length > 0 && (
              <select
                className={css.wbSelect}
                aria-label={`${t('suggesterModelTitle')} list`}
                value={suggesterModelsByProfile[suggesterActiveProfileId || suggesterProfiles[0]?.id || ''] ?? ''}
                onChange={(e) => {
                  const effectiveProfileId = suggesterActiveProfileId || suggesterProfiles[0]?.id || ''
                  const nextModel = e.target.value
                  if (effectiveProfileId !== '') {
                    setSuggesterModelsByProfile(prev => ({ ...prev, [effectiveProfileId]: nextModel }))
                    void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
                      method: 'POST',
                      body: { action: 'save-config', params: { profileId: effectiveProfileId, model: nextModel } },
                    }).catch(() => undefined)
                  }
                }}
              >
                {suggesterModels.map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            )}
            <div className={css.actionRow}>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  const effectiveProfileId = suggesterActiveProfileId || suggesterProfiles[0]?.id || ''
                  void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
                    method: 'POST',
                    body: { action: 'fetch-models', params: { profileId: effectiveProfileId } },
                  }).then((res) => {
                    if (res.ok === false) {
                      setBetaWbStatus(res.error ?? 'Fetch failed')
                      return
                    }
                    const list = res.models ?? []
                    setSuggesterModels(list)
                    setBetaWbStatus(`Loaded ${list.length} suggester models`)
                  }).catch((err: unknown) => { setBetaWbStatus(err instanceof Error ? err.message : 'Fetch failed') })
                }}
              >
                {t('suggesterFetchModelsBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  const effectiveProfileId = suggesterActiveProfileId || suggesterProfiles[0]?.id || ''
                  const model = effectiveProfileId !== '' ? (suggesterModelsByProfile[effectiveProfileId] ?? '') : ''
                  void callPrismApi<SuggesterRpcState>('/prism-api/suggester/rpc', {
                    method: 'POST',
                    body: { action: 'test-connection', params: { profileId: effectiveProfileId, model } },
                  }).then((res) => {
                    if (res.ok === false) {
                      setBetaWbStatus(res.error ?? 'Test failed')
                      return
                    }
                    setBetaWbStatus(res.suggestion ?? 'Suggester OK')
                  }).catch((err: unknown) => { setBetaWbStatus(err instanceof Error ? err.message : 'Test failed') })
                }}
              >
                {t('suggesterTestBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', {
                    detail: { clearCache: true },
                  }))
                  void callPrismApi('/prism-api/suggester/rpc', {
                    method: 'POST',
                    body: { action: 'clear-cache' },
                  }).catch(() => undefined)
                  setBetaWbStatus('Suggester cache cleared')
                }}
              >
                {t('suggesterClearCacheBtn')}
              </button>
            </div>
          </div>

          <div className={css.wbCard}>
            <div className={css.wbTitle}>{t('wallpaperSectionTitle')}</div>
            <div className={css.row}>
              <span className={css.rowTitle}>{t('wallpaperEnableTitle')}</span>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, wallpaperEnabled === val && css.segBtnActive)}
                    data-prism-wallpaper-opt={String(val)}
                    onClick={() => {
                      setWallpaperEnabled(val)
                      window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                        detail: {
                          enabled: val,
                          mediaPath: wallpaperPath,
                          opacity: wallpaperOpacity,
                          blurPx: wallpaperBlur,
                          dimOpacity: wallpaperDim,
                          fit: wallpaperFit,
                          pauseOnBlur: wallpaperPauseOnBlur,
                        },
                      }))
                      void callPrismApi<WallpaperRpcState>('/prism-api/wallpaper/rpc', {
                        method: 'POST',
                        body: {
                          action: 'set-config',
                          params: {
                            enabled: val,
                            mediaPath: wallpaperPath,
                            opacity: wallpaperOpacity,
                            blurPx: wallpaperBlur,
                            dimOverlay: wallpaperDim,
                            fit: wallpaperFit,
                            pauseOnBlur: wallpaperPauseOnBlur,
                          },
                        },
                      }).then((res) => {
                        if (res.ok === false) setBetaWbStatus(res.error ?? 'Save failed')
                        else applyWallpaperRpcState(res)
                      }).catch(() => undefined)
                    }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>
            <div className={css.wbRangeRow}>
              <input
                type="text"
                className={css.wbInput}
                placeholder={t('wallpaperPathTitle')}
                value={wallpaperPath}
                onChange={(e) => { setWallpaperPath(e.target.value) }}
              />
              <button
                type="button"
                className={css.actionBtn}
                data-prism-wallpaper-apply=""
                onClick={() => {
                  const targetEnabled = wallpaperPath.trim() !== '' ? true : false
                  void callPrismApi<WallpaperRpcState>('/prism-api/wallpaper/rpc', {
                    method: 'POST',
                    body: {
                      action: 'set-config',
                      params: {
                        enabled: targetEnabled,
                        mediaPath: wallpaperPath,
                        opacity: wallpaperOpacity,
                        blurPx: wallpaperBlur,
                        dimOverlay: wallpaperDim,
                        fit: wallpaperFit,
                        pauseOnBlur: wallpaperPauseOnBlur,
                      },
                    },
                  }).then((res) => {
                    if (res.ok === false) {
                      setBetaWbStatus(res.error ?? 'Apply failed')
                      return
                    }
                    applyWallpaperRpcState(res)
                    setBetaWbStatus('Wallpaper applied')
                    window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                      detail: {
                        enabled: res.enabled ?? targetEnabled,
                        mediaPath: res.mediaPath ?? wallpaperPath,
                        opacity: res.opacity ?? wallpaperOpacity,
                        blurPx: res.blurPx ?? wallpaperBlur,
                        dimOpacity: res.dimOverlay ?? wallpaperDim,
                        fit: res.fit ?? wallpaperFit,
                        pauseOnBlur: res.pauseOnBlur ?? wallpaperPauseOnBlur,
                      },
                    }))
                  }).catch((err: unknown) => {
                    setBetaWbStatus(err instanceof Error ? err.message : 'Apply failed')
                  })
                }}
              >
                {t('wallpaperApplyBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  void callPrismApi<WallpaperRpcState>('/prism-api/wallpaper/rpc', {
                    method: 'POST',
                    body: { action: 'pick-media' },
                  }).then((res) => {
                    const picked = res.mediaPath ?? res.path
                    if (picked) {
                      setWallpaperPath(picked)
                      setWallpaperEnabled(true)
                      window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                        detail: { enabled: true, mediaPath: picked },
                      }))
                    }
                  }).catch((err: unknown) => { setBetaWbStatus(err instanceof Error ? err.message : 'Pick cancelled') })
                }}
              >
                {t('wallpaperPickBtn')}
              </button>
              <button
                type="button"
                className={css.actionBtn}
                onClick={() => {
                  setWallpaperEnabled(false)
                  setWallpaperPath('')
                  window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                    detail: { enabled: false, mediaPath: '' },
                  }))
                  void callPrismApi('/prism-api/wallpaper/rpc', {
                    method: 'POST',
                    body: { action: 'clear-media' },
                  }).catch(() => undefined)
                }}
              >
                {t('wallpaperClearBtn')}
              </button>
            </div>
            <div className={css.row}>
              <div className={css.rowLabel}>
                <span className={css.rowTitle}>{t('wallpaperPauseOnBlurTitle')}</span>
                {wallpaperPauseOnBlur && <span className={css.rowHint}>{t('wallpaperPausedHint')}</span>}
              </div>
              <div className={css.segmented}>
                {([true, false] as const).map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    className={clsx(css.segBtn, wallpaperPauseOnBlur === val && css.segBtnActive)}
                    data-prism-wallpaper-pause-opt={String(val)}
                    onClick={() => {
                      setWallpaperPauseOnBlur(val)
                      window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                        detail: { pauseOnBlur: val },
                      }))
                      void callPrismApi('/prism-api/wallpaper/rpc', {
                        method: 'POST',
                        body: { action: 'set-config', params: { pauseOnBlur: val } },
                      }).catch(() => undefined)
                    }}
                  >
                    {val ? t('onLabel') : t('offLabel')}
                  </button>
                ))}
              </div>
            </div>
            <div className={css.wbGrid}>
              <label className={css.wbStatus}>
                {`${t('wallpaperOpacityTitle')}: ${wallpaperOpacity.toFixed(2)}`}
                <input
                  type="range"
                  min={0.05}
                  max={0.85}
                  step={0.05}
                  value={wallpaperOpacity}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    setWallpaperOpacity(next)
                    if (wallpaperEnabled) {
                      window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                        detail: { opacity: next },
                      }))
                    }
                    void callPrismApi('/prism-api/wallpaper/rpc', {
                      method: 'POST',
                      body: { action: 'set-config', params: { opacity: next } },
                    }).catch(() => undefined)
                  }}
                />
              </label>
              <label className={css.wbStatus}>
                {`${t('wallpaperBlurTitle')}: ${wallpaperBlur}px`}
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={1}
                  value={wallpaperBlur}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    setWallpaperBlur(next)
                    if (wallpaperEnabled) {
                      window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                        detail: { blurPx: next },
                      }))
                    }
                    void callPrismApi('/prism-api/wallpaper/rpc', {
                      method: 'POST',
                      body: { action: 'set-config', params: { blurPx: next } },
                    }).catch(() => undefined)
                  }}
                />
              </label>
              <label className={css.wbStatus}>
                {`${t('wallpaperDimTitle')}: ${wallpaperDim.toFixed(2)}`}
                <input
                  type="range"
                  min={0}
                  max={0.85}
                  step={0.05}
                  value={wallpaperDim}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    setWallpaperDim(next)
                    if (wallpaperEnabled) {
                      window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                        detail: { dimOpacity: next },
                      }))
                    }
                    void callPrismApi('/prism-api/wallpaper/rpc', {
                      method: 'POST',
                      body: { action: 'set-config', params: { dimOverlay: next } },
                    }).catch(() => undefined)
                  }}
                />
              </label>
              <select
                className={css.wbSelect}
                value={wallpaperFit}
                aria-label={t('wallpaperFitTitle')}
                onChange={(e) => {
                  const next = e.target.value as 'cover' | 'contain'
                  setWallpaperFit(next)
                  if (wallpaperEnabled) {
                    window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
                      detail: { fit: next },
                    }))
                  }
                  void callPrismApi('/prism-api/wallpaper/rpc', {
                    method: 'POST',
                    body: { action: 'set-config', params: { fit: next } },
                  }).catch(() => undefined)
                }}
              >
                <option value="cover">{t('wallpaperFitCover')}</option>
                <option value="contain">{t('wallpaperFitContain')}</option>
              </select>
            </div>
            {betaWbStatus && <div className={css.wbStatus}>{betaWbStatus}</div>}
          </div>
        </div>
      )}

      {show('config') && (
        <div className={css.tabBody} data-prism-config-tab="">
          <div className={css.row}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('autoUpdateTitle')}</span>
              <span className={css.rowHint}>{t('autoUpdateDesc')}</span>
            </div>
            <div className={css.segmented}>
              {(['on', 'off'] as const).map(val => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.autoUpdate === val && css.segBtnActive)}
                  data-prism-auto-update-opt={val}
                  onClick={() => { setField('autoUpdate', val) }}
                >
                  {val === 'on' ? t('onLabel') : t('offLabel')}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <span className={css.rowTitle}>{t('updateChannelTitle')}</span>
            <div className={css.segmented}>
              {([
                ['stable', 'updateChannelStable'],
                ['beta', 'updateChannelBeta'],
              ] as const).map(([val, key]) => (
                <button
                  key={val}
                  type="button"
                  className={clsx(css.segBtn, settings.updateChannel === val && css.segBtnActive)}
                  data-prism-update-channel-opt={val}
                  onClick={() => { setField('updateChannel', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={css.row}>
            <div className={css.rowLabel}>
              <span className={css.rowTitle}>{t('autoArchiveOnExitTitle')}</span>
              <span className={css.rowHint}>{t('autoArchiveOnExitDesc')}</span>
            </div>
            <div className={css.segmented}>
              {([
                [true, 'onLabel'],
                [false, 'offLabel'],
              ] as const).map(([val, key]) => (
                <button
                  key={String(val)}
                  type="button"
                  className={clsx(css.segBtn, settings.autoArchiveOnExit === val && css.segBtnActive)}
                  data-prism-auto-archive-opt={String(val)}
                  onClick={() => { setField('autoArchiveOnExit', val) }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          <div className={css.actionRow}>
            <button type="button" className={css.actionBtn} data-prism-export="" onClick={onExport}>
              <AnimatedIcon name="copy-check" size={13} motionLevel={effectiveMotion} />
              <span>{t('exportConfigBtn')}</span>
            </button>
            <button type="button" className={css.actionBtn} data-prism-download-json="" onClick={onDownloadJson}>
              <span>{t('downloadJsonBtn')}</span>
            </button>
            <label className={css.fileInputLabel}>
              <span>{t('importFileBtn')}</span>
              <input
                type="file"
                accept=".json,application/json"
                className={css.fileInputHidden}
                data-prism-import-file=""
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  /* v8 ignore next -- guard empty file selection */
                  if (file === undefined) return
                  void file.text().then((text) => {
                    setJsonBuffer(text)
                    applyImportedText(text)
                  })
                }}
              />
            </label>
            <button type="button" className={css.actionBtn} data-prism-import="" onClick={onImport}>
              <span>{t('importApplyBtn')}</span>
            </button>
            <button type="button" className={css.actionBtn} data-prism-reset="" onClick={onReset}>
              <AnimatedIcon name="trash-sweep" size={13} motionLevel={effectiveMotion} />
              <span>{t('resetConfigBtn')}</span>
            </button>
          </div>
          {statusNote !== null && <div className={css.statusMsg} data-prism-config-status="">{statusNote}</div>}
          <textarea
            className={css.jsonArea}
            value={jsonBuffer}
            placeholder={t('importPlaceholder')}
            aria-label={t('importConfigBtn')}
            onChange={(e) => { setJsonBuffer(e.target.value) }}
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
  )
}
