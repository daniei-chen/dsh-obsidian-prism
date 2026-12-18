import { prismPrivateDirectory } from './private-config-paths.ts'
/** Prompt enhancement service adapted from RMvdesi/Obsidian Prism beta.10
 * vendor/prompt-enhancer/enhancer-service.mjs, GPL-3.0-only.
 * Harness owns the profile store, credential lookup and guarded transport. */
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import {
  AtomicWriteConflictError,
  assertNoSymlink,
  atomicWriteFileExclusiveSync,
  isAtomicWriteConflictError,
} from './path-guard.ts'
import { getSettingsRevision, readSettingsMutationId } from './settings-revision.ts'
import { isKeylessAllowedEndpoint, redactWithKeys, type ThoughtProxyService } from './thought-proxy.ts'
import { buildEnhancementSystemPrompt, classifyEnhancementTask, cleanEnhancedOutput, detectOutputIssue,
  extractAssistantResult, preservesProtectedTokens, restoreMissingUrls, sanitizeEnhancerTurns,
  sanitizePromptEnhancerConfig, DEFAULT_PROMPT_ENHANCER_CONFIG, MAX_PROMPT_CHARS, MAX_ENHANCED_CHARS,
  OAI_R_RE, EXT_R_RE, CTRL_RE } from './upstream-enhancer-helpers.js'

export class PromptEnhancerService {
  private config = { ...DEFAULT_PROMPT_ENHANCER_CONFIG }
  private lastMutationId: string | undefined
  private readonly inflight = new Map<string | symbol, { controller: AbortController; current: () => boolean }>()
  private committedConfigText: string | null = null
  private disposed = false
  private activation = randomUUID()
  private enabled: boolean
  constructor(private readonly thought: ThoughtProxyService,
    private readonly file = prismPrivateDirectory('prompt-enhancer.json'),
    private readonly isEnabled: () => boolean = () => true) {
    this.enabled = this.isEnabled()
    try {
      const safe = assertNoSymlink(file)
      if (fs.statSync(safe).size <= 32768) {
        const text = fs.readFileSync(safe, 'utf8').replace(/^\ufeff/, '')
        this.committedConfigText = text
        this.config = sanitizePromptEnhancerConfig(JSON.parse(text))
      }
    } catch { /* first run or unsafe config: retain bounded defaults */ }
  }
  private saveConfig(next: typeof this.config): void {
    let currentText: string | null = null
    try {
      currentText = fs.readFileSync(this.file, 'utf8').replace(/^\ufeff/, '')
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') throw error
    }
    if (currentText !== this.committedConfigText) {
      throw new AtomicWriteConflictError()
    }
    const serialized = JSON.stringify(next, null, 2)
    atomicWriteFileExclusiveSync(this.file, serialized, 0o600, this.committedConfigText)
    this.committedConfigText = serialized
  }
  private resolveProfile(id: unknown) {
    if (id === '') return this.thought.resolveProfile()
    if (typeof id !== 'string' || !id.trim() || id.length > 80 || CTRL_RE.test(id)) return undefined
    return this.thought.getInternalProfiles().find(profile => profile.enabled && profile.id === id)
  }

  /** Closing and reopening the feature must not revive pending requests or old previews. */
  syncEnablement(): string {
    const enabled = !this.disposed && this.isEnabled()
    if (this.enabled !== enabled) {
      this.enabled = enabled
      this.activation = randomUUID()
      if (!enabled) this.cancel()
    }
    return this.activation
  }

  private profilesRevision(): string {
    return getSettingsRevision({ active: this.thought.resolveProfile()?.id, profiles: this.thought.getInternalProfiles(), activation: this.activation })
  }

  private bindingRevision(profile: unknown): string {
    return getSettingsRevision({ profile, activation: this.activation })
  }

  /** Empty follows the shared selection. Keep an unavailable pin distinct from a fallback. */
  get boundProfileId(): string { return this.config.profileId }

  clearMirroredModel(id: string, oldModel: string): void {
    if (this.config.model !== oldModel || this.resolveProfile(this.config.profileId)?.id !== id) return
    const next = { ...this.config, model: '' }
    this.saveConfig(next)
    this.config = next
    this.lastMutationId = undefined
    this.cancelChangedBindings()
  }

  getPublicState(): Record<string, unknown> {
    this.syncEnablement()
    const profile = this.resolveProfile(this.config.profileId)
    return { ok: true, enabled: this.enabled, config: { ...this.config }, resolvedProfileId: profile?.id ?? '', activeProfileId: this.thought.resolveProfile()?.id ?? '',
      bindingRevision: this.bindingRevision(profile), profilesRevision: this.profilesRevision(),
      bindingStatus: !profile ? 'PAUSED_NEEDS_PROFILE' : this.config.model || profile.model ? 'ready' : 'PAUSED_NEEDS_MODEL',
      revision: getSettingsRevision(this.config), lastMutationId: this.lastMutationId,
      profiles: this.thought.getPublicState().profiles }
  }

  captureProfileLifecycleState(): { config: typeof this.config; revision: string } {
    return { config: { ...this.config }, revision: getSettingsRevision(this.config) }
  }

  reconcileProfileLifecycle(_change: { profileId: string; fallbackProfileId: string; deleted: boolean }): Record<string, unknown> {
    // Preserve an explicit binding across disable/delete/undo. Never redirect a
    // private composer draft to a different account as a lifecycle side effect.
    this.cancelChangedBindings()
    return this.getPublicState()
  }

  restoreProfileLifecycleState(snapshot: { config: typeof this.config; revision: string }, expectedCurrentRevision: string): boolean {
    if (getSettingsRevision(this.config) !== expectedCurrentRevision) return false
    try {
      this.saveConfig(snapshot.config)
    } catch (error) {
      if (isAtomicWriteConflictError(error)) return false
      throw error
    }
    this.config = { ...snapshot.config }
    this.cancelChangedBindings()
    this.lastMutationId = undefined
    return true
  }
  // A profile may have been edited in place or the active profile may have
  // changed in another window. Leave other profiles' requests running.
  cancelChangedBindings(): void {
    for (const [key, request] of this.inflight) {
      if (request.current()) continue
      this.inflight.delete(key)
      request.controller.abort()
    }
  }

  private cancel(id?: string) {
    let count = 0
    for (const [key, request] of this.inflight) {
      if (id && id !== key) continue
      this.inflight.delete(key)
      request.controller.abort()
      count++
    }
    return { ok: true, cancelled: count > 0, count }
  }

  dispose(): void {
    this.disposed = true
    this.cancel()
  }

  async handleAction(action: string, payload: Record<string, unknown> = {}, signal?: AbortSignal, activation?: string): Promise<Record<string, unknown>> {
    if (this.disposed || signal?.aborted) return { ok: false, cancelled: true, reason: 'cancelled' }
    if (action === 'get-config') return this.getPublicState()
    const currentActivation = this.syncEnablement()
    if (action === 'cancel') {
      const id = typeof payload.requestId === 'string' ? payload.requestId.trim() : ''
      // A renderer cannot issue a global cancellation. Only the Host's own
      // shutdown and enablement transitions may retire other windows' work.
      return id ? this.cancel(id) : { ok: false, reason: 'invalid-request-id' }
    }
    if ((action === 'save-config' || action === 'enhance') && (
      Object.hasOwn(payload, 'includeRecentContext') && typeof payload.includeRecentContext !== 'boolean'
      || Object.hasOwn(payload, 'recentContextCount') && !Number.isFinite(payload.recentContextCount)
      || Object.hasOwn(payload, 'model') && typeof payload.model !== 'string'
    )) return { ok: false, reason: 'invalid-params', error: 'Invalid prompt enhancer settings.' }
    if (['enhance','fetch-models','test-connection'].includes(action)) {
      if (!this.enabled) return { ok:false, reason:'disabled', error:'Prompt enhancement is disabled.' }
      if (activation !== undefined && activation !== currentActivation) return { ok:false, cancelled:true, reason:'cancelled' }
    }
    if (['save-config', 'fetch-models', 'test-connection'].includes(action)
      && (Object.hasOwn(payload, 'expectedProfilesRevision') && payload.expectedProfilesRevision !== this.profilesRevision()
        || Object.hasOwn(payload, 'expectedRevision') && payload.expectedRevision !== getSettingsRevision(this.config))) {
      return { ...this.getPublicState(), ok: false, code: 'settings-conflict', error: 'Review the selected service and try again.' }
    }
    if (action === 'save-config') {
      const switched = Object.hasOwn(payload, 'profileId') && this.config.profileId !== payload.profileId
      const next = sanitizePromptEnhancerConfig({ ...this.config, ...(switched ? { model: '' } : {}), ...payload })
      if (Object.hasOwn(payload, 'profileId') && (payload.profileId !== next.profileId
        || (next.profileId && !this.resolveProfile(next.profileId)))) {
        return { ok: false, reason: 'profile-unavailable', error: 'Choose an available endpoint profile.' }
      }
      try {
        this.saveConfig(next)
      } catch (error) {
        if (!isAtomicWriteConflictError(error)) throw error
        return {
          ...this.getPublicState(),
          ok: false,
          code: 'settings-conflict',
          error: 'Settings changed in another window. Review your draft and save again.',
        }
      }
      this.config = next; this.lastMutationId = readSettingsMutationId(payload)
      this.cancelChangedBindings()
      return this.getPublicState()
    }
    const requestId = typeof payload.requestId === 'string' ? payload.requestId.trim() : ''
    if (!['enhance', 'fetch-models', 'test-connection'].includes(action)) return { ok: false, error: 'Unknown prompt-enhancer action' }
    const raw = payload.prompt ?? payload.text ?? payload.input
    const prompt = typeof raw === 'string' ? raw : ''
    if (action === 'enhance' && (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS)) {
      return { ok: false, reason: 'invalid-length', error: 'Prompt must contain 1–10,000 characters.', maxChars: MAX_PROMPT_CHARS, actualChars: prompt.length }
    }
    const settingsRevision = getSettingsRevision(this.config)
    const conflict = { ok: false, reason: 'settings-conflict', error: 'Enhancer settings changed. Review the selected service and try again.' }
    if (Object.hasOwn(payload, 'expectedRevision') && payload.expectedRevision !== settingsRevision) return conflict
    const profileId = Object.hasOwn(payload, 'profileId') ? payload.profileId : this.config.profileId
    const profile = this.resolveProfile(profileId)
    if (!profile) return { ok: false, reason: profileId === '' ? 'no-profile' : 'profile-unavailable', error: 'Choose an available endpoint profile.' }
    const bindingRevision = this.bindingRevision(profile)
    if (Object.hasOwn(payload, 'expectedBindingRevision') && (payload.expectedBindingRevision !== bindingRevision || profileId !== this.config.profileId)) return conflict
    const override = Object.hasOwn(payload, 'model') ? payload.model : profileId === this.config.profileId ? this.config.model : ''
    if (typeof override !== 'string' || CTRL_RE.test(override) || /[\t\u200b-\u200d\ufeff]/.test(override) || override.length > 140) return { ok: false, reason: 'invalid-model', error: 'Invalid model.' }
    const model = override.trim() || profile.model
    const listOnly = action === 'fetch-models' || (action === 'test-connection' && !model)
    if (!model && !listOnly) return { ok: false, reason: 'no-profile', error: 'Choose an endpoint profile and model in Prompt enhancer settings.' }
    if (!profile.apiKey && !isKeylessAllowedEndpoint(profile.baseUrl)) return { ok: false, reason: 'missing-key', error: 'Configure the endpoint key in the shared profile settings.' }
    const secrets = this.thought.getInternalProfiles().map(item => item.apiKey).filter(Boolean)
    const key = requestId || Symbol(action)
    if (requestId) this.cancel(requestId)
    if (this.inflight.size >= 4) return { ok: false, reason: 'busy', error: 'An enhancement is already running. Try again after it finishes.' }
    const controller = new AbortController()
    const deadline = AbortSignal.timeout(60_000)
    const operation = AbortSignal.any([controller.signal, deadline, ...(signal ? [signal] : [])])
    const current = () => this.isEnabled() && this.bindingRevision(this.resolveProfile(profileId)) === bindingRevision
      && (action !== 'enhance' || getSettingsRevision(this.config) === settingsRevision)
    this.inflight.set(key, { controller, current })
    const checkCurrent = () => {
      if (!current()) controller.abort()
      operation.throwIfAborted()
    }
    const start = Date.now()
    const elapsed = () => Math.max(0, Date.now() - start)
    const failure = (error: unknown) => ({ ok: false, reason: 'upstream-error', latencyMs: elapsed(),
      error: redactWithKeys(typeof error === 'string' ? error : 'Provider request failed.', secrets).slice(0, 200) })
    try {
      if (listOnly) {
        const response = await this.thought.fetchModels({ profileId: profile.id }, operation)
        checkCurrent()
        if (response.ok !== true || !Array.isArray(response.models)) return failure(response.error)
        const models = response.models.filter(id => typeof id === 'string' && id.length <= 140 && !CTRL_RE.test(id)
          && !secrets.some(secret => id.includes(secret)) && redactWithKeys(id, secrets) === id)
        return { ok: true, models, count: models.length, model: '', protocol: profile.protocol, profileId: profile.id, latencyMs: elapsed() }
      }
      const reasoning = OAI_R_RE.test(model) || EXT_R_RE.test(model)
      const test = action === 'test-connection'
      const include = !test && (typeof payload.includeRecentContext === 'boolean' ? payload.includeRecentContext : this.config.includeRecentContext)
      const count = typeof payload.recentContextCount === 'number' && Number.isFinite(payload.recentContextCount)
        ? Math.max(1, Math.min(10, Math.round(payload.recentContextCount))) : this.config.recentContextCount
      const turns = include ? sanitizeEnhancerTurns(payload.turns ?? payload.recentContext ?? payload.contextTurns, { secretKeys: secrets, maxTurns: count * 2 }) : []
      const context = turns.map((turn: { role: string; text: string }) => `[${turn.role}]\n${turn.text}`).join('\n\n')
      const taskType = test ? 'general' : classifyEnhancementTask(prompt)
      const messages = test ? [{ role: 'user', content: 'Reply with OK.' }] as const : [
        { role: 'system', content: buildEnhancementSystemPrompt(taskType, { includeRecentContext: turns.length > 0 }) },
        { role: 'user', content: (context ? '<recent_context>\n' + context + '\n</recent_context>\n\n' : '')
          + '<raw_prompt>\n' + redactWithKeys(prompt, secrets) + '\n</raw_prompt>' },
      ] as const
      if (messages.some(message => message.content.length > 16000)) return { ok: false, reason: 'invalid-length', error: 'The request exceeds the provider input limit.' }
      const maxTokens = test ? (reasoning ? 512 : 64) : reasoning
        ? Math.min(8192, Math.max(2048, prompt.length * 2)) : Math.min(4096, Math.max(1024, Math.ceil(prompt.length * 1.5)))
      const response = await this.thought.requestChat(profile.id, model, messages, { maxTokens, temperature: test ? 0.2 : 0.3, enhancer: true }, operation)
      checkCurrent()
      if (response.ok !== true) return failure(response.error)
      const meta = extractAssistantResult(response.body, profile.protocol)
      const details = { model: redactWithKeys(model, secrets), profileId: profile.id, protocol: profile.protocol, latencyMs: elapsed() }
      const reject = (reason: string) => ({ ok: false, reason, ...details, error: 'Enhancement rejected: ' + reason + '. Original draft preserved.' })
      if (meta.truncated) return reject('truncated')
      if (meta.blocked) return reject('safety-blocked')
      const text = cleanEnhancedOutput(meta.text)
      if (test) {
        const reply = redactWithKeys(text, secrets).slice(0, 80)
        return reply ? { ok: true, ...details, reply } : reject('empty-reply')
      }
      if (text.length > MAX_ENHANCED_CHARS) return reject('truncated')
      const restored = restoreMissingUrls(prompt, text)
      if (restored.length > MAX_ENHANCED_CHARS) return reject('truncated')
      const enhanced = redactWithKeys(restored, secrets)
      const issue = detectOutputIssue(prompt, enhanced, meta)
      if (issue && !['language-mismatch', 'missing-tokens'].includes(issue)) return reject(issue)
      const tokensPreserved = preservesProtectedTokens(prompt, enhanced)
      return { ok: true, ...details, enhanced, taskType, tokensPreserved, ...(issue || !tokensPreserved ? { warning: issue || 'missing-tokens' } : {}) }
    } catch (error) {
      if (!operation.aborted) return failure(error instanceof Error ? error.message : String(error))
      return deadline.aborted && !signal?.aborted && !controller.signal.aborted
        ? { ok: false, reason: 'timeout', error: 'Enhancement timed out.' }
        : { ok: false, cancelled: true, reason: 'cancelled', error: 'Enhancement cancelled.' }
    } finally {
      if (this.inflight.get(key)?.controller === controller) this.inflight.delete(key)
    }
  }
}
