/**
 * Host-side Ghost Prompt Suggester Service (`suggester-service.ts`).
 *
 * Ports `obsidian-prism`'s `PromptSuggesterService`:
 * - Fail-closed `DEFAULT_SUGGESTER_CONFIG` (`enabled: false`, `ttlMinutes: 15`)
 * - Shares OpenAI endpoint profiles with {@link ThoughtProxyService} while keeping `modelsByProfile` independent
 * - Filters non-chat models (`NON_CHAT_MODEL_RE`) & boosts fast chat models (`FAST_CHAT_MODEL_RE`)
 * - `sanitizeConversationTurns` (max 6 turns, 2200 chars/turn, 7200 total, secret-redacted)
 * - `detectConversationLang` (9 locales), `parseSingleSuggestion` (`2..120` chars)
 * - Per-profile TTL and LRU from beta.10's suggester-service.mjs.
 * - `0o600` atomic persistence.
 * Upstream behavior: RMvdesi / Obsidian Prism, GPL-3.0-only.
 * Modified 2026-12-12: sampling intent, response parsing and request retirement.
 */

import { prismConfigPath } from './private-config-paths.ts'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import {
  AtomicWriteConflictError,
  atomicWriteFileExclusiveSync,
  isAtomicWriteConflictError,
} from './path-guard.ts'
import { getSettingsRevision, readSettingsMutationId, rejectSettingsConflict } from './settings-revision.ts'
import {
  extractProviderAssistantText,
  isKeylessAllowedEndpoint,
  redactWithKeys,
  type ThoughtProxyService,
} from './thought-proxy.ts'
import {
  normalizeSuggesterModelId,
  normalizeSuggesterProfileId,
  normalizeSuggesterRequestId,
  normalizeSuggesterTtlMinutes,
  sanitizeSuggesterConfig,
  SUGGESTER_CONFIG_VERSION,
  SUGGESTER_TTL_LIMITS,
} from '../shared/suggester-contract.ts'

/** Default persisted configuration for Ghost Prompt Suggester (`enabled: false`, 15m TTL). */
export const DEFAULT_SUGGESTER_CONFIG = Object.freeze({
  version: SUGGESTER_CONFIG_VERSION,
  enabled: false,
  ttlMinutes: SUGGESTER_TTL_LIMITS.defaultMinutes,
  activeProfileId: '',
  modelsByProfile: {},
})

/** Persisted Ghost Prompt Suggester configuration shape. */
export interface SuggesterConfig {
  version: 1
  enabled: boolean
  ttlMinutes: number
  activeProfileId: string
  /** Losing the last service must not silently opt a user into following a new one. */
  pausedNeedsProfile?: true
  modelsByProfile: Record<string, string>
}

/** Normalized user/assistant conversation turn input passed to suggestion synthesis. */
export interface ConversationTurnInput {
  role: 'user' | 'assistant'
  text: string
}

const MAX_TURNS = 6
const MAX_TURN_CHARS = 2200
const MAX_TOTAL_CONTEXT_CHARS = 7200
const MAX_CACHE_ENTRIES = 32

const SYCOPHANTIC_PREFIX_RE = new RegExp(
  '^(?:(?:太厉害了|太棒了|太好了|太强了|非常好|非常棒|很棒|好棒|真棒|牛啊|完美|好的|明白|收到|谢谢(?:你)?|非常感谢|辛苦了'
  + '|Awesome|Great(?:\\s+job|\\s+work)?|Nice(?:\\s+work)?|Looks\\s+good|Perfect|Amazing|Got\\s+it|Okay'
  + '|Thanks(?:\\s+a\\s+lot)?|Thank\\s+you|素晴らしい|すごい|完璧です|了解です|わかりました|ありがとう(?:ございます)?)[!！,，。.\\s]+)+',
  'i',
)

const BRACKET_PLACEHOLDER_RE =
  /\[[^\]\n]{0,24}(?:数据|结果|输出|日志|内容|路径|代码|data|result|output|log|path|here)[^\]\n]*\]/i

const SELF_NARRATION_RE =
  /^(?:我(?:先|去|先去|现在去|去打开|去看看|去看下|去试下|去试试|自己去)|让我(?:先)?(?:去|自己去)|(?:let\s+me|i\s+will|i'll)\s+go\s+(?:check|look|test|try|open)\b)/i

const SIMP_ONLY_RE = /[这们个说请让给对发会时过还开关验证设档实际显处点线与为么仅没记认种现动页选闭体国语]/g
const TRAD_ONLY_RE = /[這們個說請讓給對發會時過還開關驗證設檔實際顯處點線與為麼僅沒記認種現動頁選閉體國語]/g

const DE_DIACRITIC_RE = /[äöüßÄÖÜ]/g
const DE_WORD_RE = new RegExp(
  '\\b(?:der|die|das|und|oder|nicht|bitte|für|mit|von|den|dem|ein|eine|einen|ist|sind|wir|ich|kann'
  + '|prüfe|prüfen|führe|ausführen|behebe|beheben|fehler|datei|änderungen|weiter)\\b',
  'gi',
)
const FR_DIACRITIC_RE = /[çœæàâèêëîïôùûüÇŒÆÀÂÈÊËÎÏÔÙÛÜ]/g
const FR_WORD_RE = new RegExp(
  '\\b(?:le|la|les|des|du|une|pour|avec|dans|sur|pas|est|sont|nous|vous|merci'
  + '|vérifie|vérifier|exécute|exécuter|corrige|corriger|fichier|erreur|cette|ceci|continue|continuer)\\b',
  'gi',
)
const ES_DIACRITIC_RE = /[¿¡ñÑáéíóúÁÉÍÓÚ]/g
const ES_WORD_RE = new RegExp(
  '\\b(?:el|la|los|las|del|una|para|por|con|sin|pero|que|qué|cómo|esto|esta|este|favor'
  + '|ejecuta|ejecutar|revisa|revisar|corrige|corregir|archivo|pruebas|prueba|código|errores|continúa|continuar)\\b',
  'gi',
)
const TR_CHAR_RE = /[ğĞşŞıİçÇöÖüÜ]/g

const NON_CHAT_MODEL_RE = new RegExp(
  [
    '(?:^|[-_/:.])(?:embedding|embeddings|rerank|moderation|whisper|tts|transcribe|imagen|dall-e|veo|sora|lyria|aqa)(?:$|[-_/:.\\d])',
    '(?:^|[-_/:.])(?:native-audio|computer-use|deep-research|robotics|customtools|live-translate|nano-banana)(?:$|[-_/:.\\d])',
    '-image(?:-|$)',
    '-live(?:-|$)',
    '-realtime(?:-|$)',
    '^antigravity-preview(?:-|$)',
    '^gemini-decision(?:-|$)',
    '^genie-(?:\\d|$)',
    '^(?:babbage|davinci)-002$',
  ].join('|'),
  'i',
)

const FAST_CHAT_MODEL_RE = /(?:^|[-_/:.])(?:flash|mini|nano|haiku|deepseek-chat|turbo|lite)(?:$|[-_/:.\d])/i

function normalizeSuggesterLang(raw: string, fallback = 'en'): string {
  const s = raw.trim().toLowerCase().replaceAll('_', '-')
  if (s === '' || s === 'auto') return fallback
  if (s === 'yue' || s.startsWith('yue-') || s === 'zh-yue' || s.includes('cantonese')) return 'zh-CN'
  if (/^zh-(?:tw|hk|mo|hant)/.test(s) || s === 'tw' || s === 'hant') return 'zh-TW'
  if (/^zh(?:\b|-)/.test(s)) return 'zh-CN'
  if (/^(?:ja|jp)(?:\b|-)/.test(s) || s === 'japanese') return 'ja'
  if (/^(?:ko|kr)(?:\b|-)/.test(s) || s === 'korean') return 'ko'
  if (/^es(?:\b|-)/.test(s) || s === 'spanish') return 'es'
  if (/^fr(?:\b|-)/.test(s) || s === 'french') return 'fr'
  if (/^de(?:\b|-)/.test(s) || s === 'german') return 'de'
  if (/^tr(?:\b|-)/.test(s) || s === 'turkish' || s === 'türkçe' || s === 'turkce') return 'tr'
  if (/^en(?:\b|-)/.test(s) || s === 'english') return 'en'
  return fallback
}

/**
 * Filter non-chat models (`embedding`, `tts`, `image`, `realtime`, etc.) and
 * boost fast chat models (`deepseek-chat`, `flash`, `mini`, etc.) first.
 * @param rawModels - Raw model ID list returned by an upstream `/models` endpoint.
 * @returns Curated and prioritized chat model ID list.
 */
export function curateChatModelList(rawModels: readonly string[]): string[] {
  const unique: string[] = []
  const seen = new Set<string>()
  for (const id of rawModels) {
    const trimmed = id.trim()
    if (trimmed === '' || seen.has(trimmed)) continue
    seen.add(trimmed)
    unique.push(trimmed)
  }
  const chatCapable = unique.filter(model => !NON_CHAT_MODEL_RE.test(model))
  const pool = chatCapable.length > 0 ? chatCapable : unique
  return pool.sort((a, b) => {
    const af = FAST_CHAT_MODEL_RE.test(a) ? 0 : 1
    const bf = FAST_CHAT_MODEL_RE.test(b) ? 0 : 1
    if (af !== bf) return af - bf
    return a.localeCompare(b)
  })
}

/** Options for compatibility-sensitive conversation sanitization. */
export interface SanitizeConversationTurnOptions {
  /** Merge adjacent roles in provider input while retaining the newest prose. */
  coalesceAdjacent?: boolean
}

/**
 * Sanitize and bound recent conversation turns (max 6 turns, 2200 chars/turn,
 * 7200 total chars) while redacting any API keys or credentials. The total
 * budget keeps the newest context and may retain only the tail of the oldest
 * admitted turn.
 * @param rawTurns - Raw conversation turns from client DOM/state.
 * @param secretKeys - Secret keys to redact from turn contents.
 * @param options - Provider-path compatibility options.
 * @returns Bounded and redacted turn array.
 */
export function sanitizeConversationTurns(
  rawTurns: readonly { role?: unknown; text?: unknown }[],
  secretKeys: readonly string[] = [],
  options: SanitizeConversationTurnOptions = {},
): ConversationTurnInput[] {
  const cleaned: ConversationTurnInput[] = []
  for (const item of rawTurns) {
    if (!item || (item.role !== 'user' && item.role !== 'assistant')) continue
    const role = item.role
    const rawText = typeof item.text === 'string' ? item.text
      .replace(/\r\n?/g, '\n')
      .replace(/<\/?(?:conversation_turn|conversation_context|thought_source|system_instruction)\b[^>]*>/gi, '')
      .replace(/^(?:Agent working|Running\s*[^\n]*)\s*$/gim, '').trim() : ''
    if (rawText === '') continue
    let clean = redactWithKeys(rawText, secretKeys)
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    if (clean === '') continue
    if (role === 'assistant' && /^(?:Agent working|Thinking|Running\b)/i.test(clean) && clean.length < 140) continue
    if (clean.length > MAX_TURN_CHARS) {
      clean = role === 'assistant'
        ? `${clean.slice(0, 700)}\n...\n${clean.slice(-1400)}`
        : clean.slice(-MAX_TURN_CHARS)
    }
    const previous = cleaned.at(-1)
    if (options.coalesceAdjacent && previous?.role === role) {
      previous.text = `${previous.text}\n\n${clean}`.slice(-MAX_TURN_CHARS)
    } else {
      cleaned.push({ role, text: clean })
    }
  }

  const recent = cleaned.slice(-MAX_TURNS)
  let total = 0
  const bounded: ConversationTurnInput[] = []
  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const turn = recent[index]!
    if (total + turn.text.length > MAX_TOTAL_CONTEXT_CHARS && bounded.length >= 2) {
      const remaining = MAX_TOTAL_CONTEXT_CHARS - total
      if (remaining > 200) bounded.unshift({ role: turn.role, text: turn.text.slice(-remaining) })
      break
    }
    total += turn.text.length
    bounded.unshift(turn)
  }
  return bounded
}

/**
 * Detect dominant user language (`zh-CN`, `zh-TW`, `ja`, `ko`, `de`, `fr`, `es`, `tr`, `en`)
 * from recent user turns.
 * @param turns - Sanitized conversation turns.
 * @param fallbackLocale - Fallback locale code when turns lack clear language signals.
 * @returns Detected suggester target language tag.
 */
export function detectConversationLang(
  turns: readonly ConversationTurnInput[],
  fallbackLocale = 'en',
): string {
  const fallback = normalizeSuggesterLang(fallbackLocale, 'en')
  const sample = turns.filter(t => t.role === 'user').map(t => t.text
    .replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]+`/g, ' ').replace(/https?:\/\/\S+/g, ' ').trim())
    .filter(Boolean).at(-1) ?? ''
  if (sample === '') return fallback

  if (/[\u3040-\u30ff]/.test(sample)) return 'ja'
  if (/[\uac00-\ud7af]/.test(sample)) return 'ko'
  const cjk = (sample.match(/[\u4e00-\u9fff]/g) ?? []).length
  if (cjk >= 2) {
    const trad = (sample.match(TRAD_ONLY_RE) ?? []).length
    const simp = (sample.match(SIMP_ONLY_RE) ?? []).length
    return trad > simp || (simp === 0 && fallback === 'zh-TW') ? 'zh-TW' : 'zh-CN'
  }
  if ((sample.match(TR_CHAR_RE) ?? []).length >= 2) return 'tr'
  if ((sample.match(DE_DIACRITIC_RE) ?? []).length >= 1 || (sample.match(DE_WORD_RE) ?? []).length >= 2) return 'de'
  if ((sample.match(FR_DIACRITIC_RE) ?? []).length >= 1 || (sample.match(FR_WORD_RE) ?? []).length >= 2) return 'fr'
  if ((sample.match(ES_DIACRITIC_RE) ?? []).length >= 1 || (sample.match(ES_WORD_RE) ?? []).length >= 2) return 'es'
  if (fallback === 'es' || fallback === 'fr' || fallback === 'de') return fallback
  if (/[a-zA-Z]{2,}/.test(sample)) return 'en'
  return fallback
}

/**
 * Extract a single clean prompt suggestion (`2..120` chars), stripping `<think>`,
 * markdown fences, sycophantic prefixes, bracket placeholders, and self-narration.
 * @param rawContent - Raw completion text returned by the LLM.
 * @returns Clean single-line prompt suggestion or empty string if rejected.
 */
export function parseSingleSuggestion(rawContent: string): string {
  const text = rawContent
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .replace(/^```[^\n]*\n?/g, '')
    .replace(/\n?```$/g, '')
    .trim()
  const clean = (line: string): string => {
    let s = line.trim().replace(/^(?:\d+[.)、]|[-*•])\s*/, '')
      .replace(/^["'「『“”]+|["'」』“”]+$/g, '').replace(SYCOPHANTIC_PREFIX_RE, '').trim()
    if (s.startsWith('`') && s.endsWith('`') && s.length >= 2 && !s.slice(1, -1).includes('`')) {
      s = s.slice(1, -1).trim()
    }
    if (s.length < 2 || /^(?:suggestion|output|none|null|nothing|n\/a|empty|silence|无|暂无)\s*:?\.?$/i.test(s)
      || /^[{[]/.test(s) || BRACKET_PLACEHOLDER_RE.test(s) || SELF_NARRATION_RE.test(s)) return ''
    // Retain the established native 120-character cap for plain provider text.
    s = s.slice(0, 120).trim()
    return s.length >= 2 ? s : ''
  }
  if (/^[{[]/.test(text)) {
    try {
      const value = JSON.parse(text) as { suggestion?: unknown; suggestions?: unknown[] } | unknown[] | null
      const candidate = Array.isArray(value) ? value[0] : value?.suggestion ?? value?.suggestions?.[0]
      return typeof candidate === 'string' ? clean(candidate.replace(/\s+/g, ' ')) : ''
    } catch { return '' }
  }
  for (const line of text.split(/\r?\n/)) {
    const suggestion = clean(line)
    if (suggestion) return suggestion
  }
  return ''
}

/** Keep suggestions within the user's existing goal; the native composer still owns acceptance. */
function buildSamplingInstruction(lang: string): string {
  return [
    '[SAMPLING_INSTRUCTION — DO NOT ANSWER AS ASSISTANT]',
    'Predict ONE short next user prompt along the user\'s existing direction. Never invent tasks or change their goal.',
    'Would the user think "I was just about to type that"? Use recent user messages and their original goal.',
    'Suggest a natural decision for an open confirmation or choice, or an unfinished step the user already requested.',
    'Suggest verification or a commit only when clearly expected in this workflow.',
    'Reply NOTHING when the task is complete with no open question or unfinished step, or an ambiguous error or design trade-off needs thought.',
    'Never add new features, extra audits or tangential checks. No self-action monologues, flattery, assistant voice or multiple sentences.',
    `Return one direct phrase in ${lang}, 4–22 CJK characters or 2–12 Latin words (2..120 characters), no quotes or trailing period; or NOTHING.`,
  ].join('\n')
}

function defaultSuggesterConfigPath(): string {
  return prismConfigPath('suggester')
}

/** Options accepted by {@link PromptSuggesterService}. */
export interface PromptSuggesterServiceOptions {
  configPath?: string
  thoughtProxy: ThoughtProxyService
}

/**
 * Host service for Ghost Prompt Suggester (`get-config`, `save-config`,
 * `fetch-models`, `test-connection`, `suggest`, `cancel`, `clear-cache`).
 */
export class PromptSuggesterService {
  /** Absolute filesystem path where suggester configuration is persisted (`0o600`). */
  readonly configPath: string
  private readonly thoughtProxy: ThoughtProxyService
  private config: SuggesterConfig
  private committedConfigText: string | null = null
  private lastMutationId: string | undefined
  private readonly cache = new Map<string, { suggestion: string; storedAt: number }>()
  private readonly inflight = new Map<AbortController, string | undefined>()

  constructor(options: PromptSuggesterServiceOptions) {
    this.configPath = options.configPath ?? defaultSuggesterConfigPath()
    this.thoughtProxy = options.thoughtProxy
    this.config = this.loadConfig()
  }

  private loadConfig(): SuggesterConfig {
    try {
      if (!fs.existsSync(this.configPath)) {
        this.committedConfigText = null
        return { ...DEFAULT_SUGGESTER_CONFIG, modelsByProfile: {} }
      }
      const rawText = fs.readFileSync(this.configPath, 'utf8').replace(/^\uFEFF/, '')
      this.committedConfigText = rawText
      const raw: unknown = JSON.parse(rawText)
      return sanitizeSuggesterConfig(raw)
    } catch {
      return { ...DEFAULT_SUGGESTER_CONFIG, modelsByProfile: {} }
    }
  }

  private saveConfig(next: SuggesterConfig, mutationId: string | undefined): void {
    const sanitized = sanitizeSuggesterConfig(next)
    let currentText: string | null = null
    try {
      currentText = fs.readFileSync(this.configPath, 'utf8').replace(/^\uFEFF/, '')
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') throw error
    }
    if (currentText !== this.committedConfigText) throw new AtomicWriteConflictError()
    const serialized = JSON.stringify(sanitized, null, 2)
    atomicWriteFileExclusiveSync(this.configPath, serialized, 0o600, this.committedConfigText)
    this.committedConfigText = serialized
    this.config = sanitized
    this.lastMutationId = mutationId
    this.cancelRequest()
    this.cache.clear()
  }

  /** Only an intentional follow binding may use the translation service's default. */
  private resolveBinding(override?: string) {
    const normalizedOverride = normalizeSuggesterProfileId(override)
    if (!normalizedOverride && this.config.pausedNeedsProfile) return undefined
    const id = normalizedOverride || this.config.activeProfileId
    if (id && (Object.hasOwn(Object.prototype, id) || id === 'prototype')) return undefined
    const profile = this.thoughtProxy.resolveProfile(id)
    return id && profile?.id !== id ? undefined : profile
  }

  get boundProfileId(): string { return this.resolveBinding()?.id ?? '' }

  /**
   * Return public config state without exposing raw profile API keys.
   * @returns Public suggester state and shared profile summaries.
   */
  getPublicState(): Record<string, unknown> {
    const thoughtPub = this.thoughtProxy.getPublicState()
    return {
      ok: true,
      revision: getSettingsRevision(this.config),
      lastMutationId: this.lastMutationId,
      enabled: this.config.enabled,
      ttlMinutes: this.config.ttlMinutes,
      activeProfileId: this.boundProfileId,
      bindingStatus: this.boundProfileId ? 'ready' : (this.config.enabled ? 'PAUSED_NEEDS_PROFILE' : 'off'),
      modelsByProfile: { ...this.config.modelsByProfile },
      profiles: Array.isArray(thoughtPub.profiles)
        ? (thoughtPub.profiles as Array<{ enabled?: boolean }>).filter(profile => profile.enabled !== false)
        : [],
      cacheSize: this.cache.size,
    }
  }

  /** Capture a reversible profile-binding snapshot for the gateway's short undo window. */
  captureProfileLifecycleState(): { config: SuggesterConfig; revision: string } {
    return { config: { ...this.config, modelsByProfile: { ...this.config.modelsByProfile } }, revision: getSettingsRevision(this.config) }
  }

  /** Only revert fields touched by the lifecycle action. Preserve later TTL,
   * enablement and other accounts' model choices. */
  planBindingUndo(id: string, before: SuggesterConfig, committed: SuggesterConfig, affected: boolean) {
    const current = this.captureProfileLifecycleState()
    const next = current.config
    if (affected) {
      if (next.activeProfileId !== committed.activeProfileId || next.pausedNeedsProfile !== committed.pausedNeedsProfile) return undefined
      next.activeProfileId = before.activeProfileId
      if (before.pausedNeedsProfile) next.pausedNeedsProfile = true
      else delete next.pausedNeedsProfile
    }
    if (before.modelsByProfile[id] !== committed.modelsByProfile[id]) {
      if (next.modelsByProfile[id] !== committed.modelsByProfile[id]) return undefined
      if (before.modelsByProfile[id]) next.modelsByProfile[id] = before.modelsByProfile[id]
      else delete next.modelsByProfile[id]
    }
    return current
  }

  get boundModel(): string {
    const profile = this.resolveBinding()
    return profile ? this.config.modelsByProfile[profile.id] ?? profile.model : ''
  }

  clearMirroredModel(id: string, oldModel: string): void {
    if (this.config.modelsByProfile[id] !== oldModel) return
    const next = this.captureProfileLifecycleState().config
    delete next.modelsByProfile[id]
    this.saveConfig(next, undefined)
  }

  /** Rebind a removed profile and reconcile a model override that only mirrored its old default. */
  reconcileProfileLifecycle(change: {
    profileId: string
    fallbackProfileId: string
    deleted: boolean
    disabled?: boolean
    previousModel?: string
    previousBinding?: string
  }): Record<string, unknown> {
    const next: SuggesterConfig = { ...this.config, modelsByProfile: { ...this.config.modelsByProfile } }
    const oldModel = change.previousModel ?? ''
    if (Object.hasOwn(next.modelsByProfile, change.profileId)
      && (change.deleted || (!change.disabled && oldModel !== '' && next.modelsByProfile[change.profileId] === oldModel))) {
      Reflect.deleteProperty(next.modelsByProfile, change.profileId)
    }
    const affected = next.activeProfileId === change.profileId || (!next.activeProfileId && change.previousBinding === change.profileId)
    if (affected && (change.deleted || change.disabled === true)) {
      // Preserve follow mode while another translation service is available.
      if (next.activeProfileId) next.activeProfileId = change.fallbackProfileId
      if (!change.fallbackProfileId) next.pausedNeedsProfile = true
    }
    this.saveConfig(next, undefined)
    this.cache.clear()
    return this.getPublicState()
  }

  /** Restore a prior binding only while no newer settings write has changed this service. */
  restoreProfileLifecycleState(
    snapshot: { config: SuggesterConfig; revision: string }, expectedCurrentRevision: string,
  ): boolean {
    if (getSettingsRevision(this.config) !== expectedCurrentRevision) return false
    this.saveConfig({ ...snapshot.config, modelsByProfile: { ...snapshot.config.modelsByProfile } }, undefined)
    this.cache.clear()
    return true
  }

  /**
   * Persist suggester enablement, TTL, active profile, or per-profile model selection.
   * @param payload - Partial workbench configuration patch, with optional expectedRevision.
   * Failed persistence leaves the active and durable configuration unchanged.
   * @returns Updated public state after persistence succeeds, or conflict without writing.
   */
  saveWorkbenchConfig(payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = rejectSettingsConflict(payload, this.getPublicState())
    if (conflict !== undefined) return conflict
    const next: SuggesterConfig = { ...this.config, modelsByProfile: { ...this.config.modelsByProfile } }
    if (typeof payload.enabled === 'boolean') {
      next.enabled = payload.enabled
    }
    if (payload.ttlMinutes !== undefined) {
      next.ttlMinutes = normalizeSuggesterTtlMinutes(
        payload.ttlMinutes,
        SUGGESTER_TTL_LIMITS.defaultMinutes,
      )
    }
    if (Object.hasOwn(payload, 'activeProfileId')) {
      if (typeof payload.activeProfileId !== 'string') {
        return { ok: false, reason: 'profile-unavailable' }
      }
      const activeProfileId = normalizeSuggesterProfileId(payload.activeProfileId)
      if (activeProfileId && !this.resolveBinding(activeProfileId)) {
        return { ok: false, reason: 'profile-unavailable' }
      }
      next.activeProfileId = activeProfileId
      delete next.pausedNeedsProfile
    }
    if (Object.hasOwn(payload, 'model') || Object.hasOwn(payload, 'profileId')) {
      if (typeof payload.profileId !== 'string') {
        return { ok: false, reason: 'profile-unavailable' }
      }
      const profileId = normalizeSuggesterProfileId(payload.profileId)
      if (!profileId || !this.resolveBinding(profileId)) return { ok: false, reason: 'profile-unavailable' }
      if (typeof payload.model !== 'string') return { ok: false, reason: 'invalid-model' }
      const model = normalizeSuggesterModelId(payload.model)
      if (model === '') Reflect.deleteProperty(next.modelsByProfile, profileId)
      else next.modelsByProfile[profileId] = model
    }
    try {
      this.saveConfig(next, readSettingsMutationId(payload))
    } catch (error) {
      if (!isAtomicWriteConflictError(error)) throw error
      return {
        ...this.getPublicState(),
        ok: false,
        code: 'settings-conflict',
        error: 'Settings changed in another window. Review your draft and save again.',
      }
    }
    return this.getPublicState()
  }

  /**
   * Fetch and curate chat-capable models for the requested or active profile.
   * @param payload - Optional `{ profileId }` override.
   * @param signal - Cancellation signal owned by this model-list operation.
   * @returns Curated chat model list or proxy error response.
   */
  async fetchModels(payload: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (payload.profileId !== undefined && typeof payload.profileId !== 'string') return { ok: false, reason: 'profile-unavailable' }
    const profileId = payload.profileId
    const selected = this.resolveBinding(profileId)
    if (!selected) return { ok: false, reason: 'profile-unavailable' }
    const identity = JSON.stringify(selected)
    const start = performance.now()
    // Only the shared profile editor owns endpoint and credential changes.
    const res = await this.thoughtProxy.fetchModels({ profileId: selected.id }, signal)
    if (signal?.aborted || identity !== JSON.stringify(this.resolveBinding(profileId))) {
      return { ok: false, cancelled: true, reason: 'cancelled' }
    }
    if (res.ok !== true) return res
    const rawModels = Array.isArray(res.models) ? (res.models as string[]) : []
    return { ok: true, models: curateChatModelList(rawModels), latencyMs: Math.round(performance.now() - start) }
  }

  /**
   * Verify connectivity and prompt synthesis against the configured suggester profile.
   * @param payload - Optional `{ profileId, model }` test overrides.
   * @param signal - Cancellation signal owned by this connection test.
   * @returns Test suggestion result payload.
   */
  async testConnection(payload: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const start = performance.now()
    const result = await this.suggest({
      turns: [{ role: 'user', text: 'Briefly summarize the project status.' }],
      profileId: payload.profileId,
      model: payload.model,
      requestId: payload.requestId,
      forceRefresh: true,
    }, signal)
    return result.ok === true
      ? { ...result, cacheSize: this.cache.size, latencyMs: Math.round(performance.now() - start) }
      : result
  }

  /**
   * Generate or serve a cached single-line next prompt suggestion from sanitized conversation turns.
   * @param payload - Request payload containing `turns`, optional `profileId`, `model`, `locale`, and `requestId`.
   * @param signal - Caller-owned cancellation; concurrent callers remain independent even with matching IDs.
   * @returns Suggestion response payload (`ok`, `suggestion`, `cached`) or error reason.
   */
  async suggest(payload: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const requestId = normalizeSuggesterRequestId(payload.requestId)
    const respond = (result: Record<string, unknown>): Record<string, unknown> => (
      requestId === undefined ? result : { ...result, requestId }
    )
    if (signal?.aborted) return respond({ ok: false, cancelled: true, reason: 'cancelled' })
    if (payload.automatic === true && !this.config.enabled) {
      return respond({ ok: false, reason: 'disabled', error: 'Prompt suggester is disabled' })
    }
    const secretKeys = this.thoughtProxy.getInternalProfiles().map(p => p.apiKey).filter(Boolean)
    const rawTurns = Array.isArray(payload.turns) ? (payload.turns as Array<{ role?: unknown; text?: unknown }>) : []
    const turns = sanitizeConversationTurns(rawTurns, secretKeys, { coalesceAdjacent: true })
    if (turns.length === 0) {
      return respond({ ok: false, reason: 'empty-context' })
    }

    if (payload.profileId !== undefined && typeof payload.profileId !== 'string') {
      return respond({ ok: false, reason: 'profile-unavailable' })
    }
    const profileId = normalizeSuggesterProfileId(payload.profileId) || undefined
    const profile = this.resolveBinding(profileId)
    if (!profile && (profileId || this.config.activeProfileId || this.config.pausedNeedsProfile)) {
      return respond({ ok: false, reason: 'profile-unavailable' })
    }
    if (profile === undefined || profile.baseUrl === '') {
      return respond({ ok: false, reason: 'no-profile', error: 'No AI endpoint profile configured' })
    }
    const modelOverride = normalizeSuggesterModelId(payload.model)
    const model = modelOverride !== ''
      ? modelOverride
      : (this.config.modelsByProfile[profile.id] ?? profile.model)
    if (model === '') {
      return respond({ ok: false, reason: 'no-model', error: 'No suggester model configured' })
    }
    if (profile.apiKey === '' && !isKeylessAllowedEndpoint(profile.baseUrl)) {
      return respond({ ok: false, reason: 'missing-api-key', error: 'API key required for remote endpoint' })
    }

    const lang = detectConversationLang(turns, typeof payload.locale === 'string' ? payload.locale : 'en')
    const cacheKey = createHash('sha256').update(JSON.stringify([
      profile.id, profile.baseUrl, profile.protocol, model, lang, turns,
    ])).digest('hex')
    if (payload.forceRefresh !== true) {
      const hit = this.cache.get(cacheKey)
      if (hit !== undefined) {
        this.cache.delete(cacheKey)
        if (Date.now() - hit.storedAt < this.config.ttlMinutes * 60_000) {
          this.cache.set(cacheKey, hit)
          return respond({ ok: true, suggestion: hit.suggestion, engine: 'ai', model, lang, cached: true })
        }
      }
    }

    const abortCtl = new AbortController()
    const operationSignal = signal === undefined ? abortCtl.signal : AbortSignal.any([signal, abortCtl.signal])
    this.inflight.set(abortCtl, requestId)
    const timeout = setTimeout(() => abortCtl.abort(), 15_000)
    timeout.unref?.()
    const profileIdentity = JSON.stringify(profile)

    try {
      operationSignal.throwIfAborted()
      const messages: Array<{ role: string; content: string }> = turns.map(t => ({
        role: t.role,
        content: t.text,
      }))
      if (messages[messages.length - 1]?.role === 'user') {
        messages.push({ role: 'assistant', content: '(Acknowledged.)' })
      }
      messages.push({
        role: 'user',
        content: buildSamplingInstruction(lang),
      })

      const response = await this.thoughtProxy.requestChat(profile.id, model, messages, {
        temperature: payload.forceRefresh === true ? 0.4 : 0.2,
        maxTokens: 400,
      }, operationSignal)
      if (JSON.stringify(this.resolveBinding(profileId)) !== profileIdentity) abortCtl.abort()
      operationSignal.throwIfAborted()
      if (response.ok !== true) {
        return respond({
          ok: false,
          reason: 'upstream-error',
          error: redactWithKeys(typeof response.error === 'string' ? response.error.slice(0, 180) : 'Provider request failed', secretKeys),
        })
      }
      const rawContent = extractProviderAssistantText(response.body, profile.protocol)
      if (/^\s*(?:NOTHING|NONE|NULL)\s*\.?\s*$/i.test(rawContent)) {
        return respond({ ok: false, reason: 'no-clear-step' })
      }
      const suggestion = parseSingleSuggestion(rawContent)
      if (suggestion === '') {
        return respond({ ok: false, reason: 'empty-suggestion', error: 'Model returned empty suggestion' })
      }
      this.cache.delete(cacheKey)
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = this.cache.keys().next().value
        /* v8 ignore next -- cache size >= MAX guarantees oldest key exists */
        if (oldest !== undefined) this.cache.delete(oldest)
      }
      this.cache.set(cacheKey, { suggestion, storedAt: Date.now() })
      return respond({ ok: true, suggestion, engine: 'ai', model, lang, cached: false })
    } catch (err) {
      if (operationSignal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return respond({ ok: false, cancelled: true, reason: 'cancelled' })
      }
      return respond({
        ok: false,
        reason: 'upstream-error',
        error: redactWithKeys(err instanceof Error ? err.message : String(err), secretKeys).slice(0, 180),
      })
    } finally {
      clearTimeout(timeout)
      this.inflight.delete(abortCtl)
    }
  }

  /**
   * Abort active suggestion requests matching an explicit ID, or all requests when omitted.
   * @param requestId - Optional request identifier to abort.
   * @returns Acknowledgement `{ ok: true }`.
   */
  cancelRequest(requestId?: string): { ok: true } {
    const normalizedRequestId = normalizeSuggesterRequestId(requestId)
    for (const [ctl, id] of this.inflight) {
      if (normalizedRequestId === undefined || id === normalizedRequestId) {
        ctl.abort()
        this.inflight.delete(ctl)
      }
    }
    return { ok: true }
  }

  /**
   * Clear all cached host-side prompt suggestions.
   * @returns Summary containing the count of evicted entries.
   */
  clearCache(): { ok: true; cleared: number } {
    const cleared = this.cache.size
    this.cancelRequest()
    this.cache.clear()
    return { ok: true, cleared }
  }

  /**
   * Dispatch a suggester RPC action (`get-config`, `save-config`, `fetch-models`, `suggest`, etc.).
   * @param action - Action identifier.
   * @param payload - Action arguments payload.
   * @param signal - Caller-owned cancellation for network operations; persistence actions ignore it.
   * @returns Action response payload.
   */
  async handleAction(action: string, payload: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Record<string, unknown>> {
    switch (action) {
      case 'get-config':
        return this.getPublicState()
      case 'save-config':
        return this.saveWorkbenchConfig(payload)
      case 'fetch-models':
        return await this.fetchModels(payload, signal)
      case 'test-connection':
        return await this.testConnection(payload, signal)
      case 'suggest':
        return await this.suggest(payload, signal)
      case 'cancel':
        return this.cancelRequest(typeof payload.requestId === 'string' ? payload.requestId : undefined)
      case 'clear-cache':
        return this.clearCache()
      default:
        return { ok: false, error: `Unknown suggester action: ${action}` }
    }
  }
}
