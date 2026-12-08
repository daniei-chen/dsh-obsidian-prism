/** Original Prism prompt builders/output guards over the existing native endpoint profiles. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assertNoSymlink, atomicWriteFileExclusiveSync } from './path-guard.ts'
import { getSettingsRevision, readSettingsMutationId, rejectSettingsConflict } from './settings-revision.ts'
import { isKeylessAllowedEndpoint, redactWithKeys, type ThoughtProxyService } from './thought-proxy.ts'
import { buildEnhancementSystemPrompt, classifyEnhancementTask, cleanEnhancedOutput, detectOutputIssue,
  extractAssistantResult, preservesProtectedTokens, restoreMissingUrls, sanitizeEnhancerTurns,
  sanitizePromptEnhancerConfig, DEFAULT_PROMPT_ENHANCER_CONFIG, MAX_PROMPT_CHARS } from './upstream-enhancer-helpers.js'

export class PromptEnhancerService {
  private config = { ...DEFAULT_PROMPT_ENHANCER_CONFIG }
  private lastMutationId: string | undefined
  private readonly inflight = new Map<AbortController, string>()
  constructor(private readonly thought: ThoughtProxyService,
    private readonly file = path.join(process.env.DSH_HOME?.trim() || path.join(os.homedir(), '.dsh'), 'ui-prism', 'prompt-enhancer.json')) {
    try {
      const safe = assertNoSymlink(file)
      if (fs.statSync(safe).size <= 32768) this.config = sanitizePromptEnhancerConfig(JSON.parse(fs.readFileSync(safe, 'utf8')))
    } catch { /* first run or unsafe config: retain bounded defaults */ }
  }
  getPublicState(): Record<string, unknown> {
    const profile = this.thought.resolveProfile(this.config.profileId)
    return { ok: true, config: { ...this.config, profileId: profile?.id ?? '' },
      bindingStatus: profile ? 'ready' : 'PAUSED_NEEDS_PROFILE', revision: getSettingsRevision(this.config), lastMutationId: this.lastMutationId,
      profiles: this.thought.getPublicState().profiles }
  }

  captureProfileLifecycleState(): { config: typeof this.config; revision: string } {
    return { config: { ...this.config }, revision: getSettingsRevision(this.config) }
  }

  reconcileProfileLifecycle(change: { profileId: string; fallbackProfileId: string; deleted: boolean }): Record<string, unknown> {
    const next = { ...this.config }
    if (next.profileId === change.profileId) next.profileId = change.fallbackProfileId
    atomicWriteFileExclusiveSync(this.file, JSON.stringify(next, null, 2), 0o600)
    this.config = next
    this.lastMutationId = undefined
    return this.getPublicState()
  }

  restoreProfileLifecycleState(snapshot: { config: typeof this.config; revision: string }, expectedCurrentRevision: string): boolean {
    if (getSettingsRevision(this.config) !== expectedCurrentRevision) return false
    atomicWriteFileExclusiveSync(this.file, JSON.stringify(snapshot.config, null, 2), 0o600)
    this.config = { ...snapshot.config }
    this.lastMutationId = undefined
    return true
  }
  async handleAction(action: string, payload: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (action === 'get-config') return this.getPublicState()
    if (action === 'save-config') {
      const conflict = rejectSettingsConflict(payload, this.getPublicState()); if (conflict) return conflict
      const next = sanitizePromptEnhancerConfig({ ...this.config, ...payload })
      atomicWriteFileExclusiveSync(this.file, JSON.stringify(next, null, 2), 0o600)
      this.config = next; this.lastMutationId = readSettingsMutationId(payload)
      return this.getPublicState()
    }
    if (action === 'fetch-models') return this.thought.fetchModels(payload, signal)
    if (action === 'cancel') {
      const id = typeof payload.requestId === 'string' ? payload.requestId : ''
      for (const [controller, requestId] of this.inflight) if (id && id === requestId) controller.abort()
      return { ok: true }
    }
    if (action !== 'enhance') return { ok: false, error: 'Unknown prompt-enhancer action' }
    const prompt = typeof payload.prompt === 'string' ? payload.prompt : ''
    if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS) return { ok: false, reason: 'invalid-length', error: 'Prompt must contain 1–10,000 characters.' }
    if (this.inflight.size >= 4) return { ok: false, reason: 'busy', error: 'An enhancement is already running. Try again after it finishes.' }
    const profileId = typeof payload.profileId === 'string' && payload.profileId ? payload.profileId : this.config.profileId
    const profile = this.thought.resolveProfile(profileId)
    const model = typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : this.config.model || profile?.model
    if (!profile || !model) return { ok: false, reason: 'no-profile', error: 'Choose an endpoint profile and model in Prompt enhancer settings.' }
    if (!profile.apiKey && !isKeylessAllowedEndpoint(profile.baseUrl)) return { ok: false, reason: 'missing-key', error: 'Configure the endpoint key in the shared profile settings.' }
    const secrets = this.thought.getInternalProfiles().map(item => item.apiKey).filter(Boolean)
    const controller = new AbortController()
    const operation = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000), ...(signal ? [signal] : [])])
    this.inflight.set(controller, typeof payload.requestId === 'string' ? payload.requestId : '')
    try {
      const include = typeof payload.includeRecentContext === 'boolean' ? payload.includeRecentContext : this.config.includeRecentContext
      const turns = include ? sanitizeEnhancerTurns(payload.recentContext, { secretKeys: secrets, maxTurns: this.config.recentContextCount * 2 }) : []
      const context = turns.map((turn: { role: string; text: string }) => `${turn.role}: ${turn.text}`).join('\n\n')
      const messages = [
        { role: 'system', content: buildEnhancementSystemPrompt(classifyEnhancementTask(prompt), { includeRecentContext: include }) },
        { role: 'user', content: `${context ? `<recent_context>\n${context}\n</recent_context>\n` : ''}<raw_prompt>\n${redactWithKeys(prompt, secrets)}\n</raw_prompt>` },
      ] as const
      const response = await this.thought.requestChat(profile.id, model, messages, { maxTokens: 6000 }, operation)
      operation.throwIfAborted()
      if (response.ok !== true) return { ok: false, reason: 'upstream-error', error: typeof response.error === 'string' ? response.error : 'Provider request failed.' }
      const meta = extractAssistantResult(response.body, profile.protocol)
      operation.throwIfAborted()
      const enhanced = restoreMissingUrls(prompt, cleanEnhancedOutput(meta.text))
      const issue = detectOutputIssue(prompt, enhanced, meta)
      if (issue && !['language-mismatch', 'missing-tokens'].includes(issue)) return { ok: false, reason: issue, error: `Enhancement rejected: ${issue}. Original draft preserved.` }
      const tokensPreserved = preservesProtectedTokens(prompt, enhanced)
      return { ok: true, enhanced, tokensPreserved, ...(issue || !tokensPreserved ? { warning: issue || 'missing-tokens' } : {}) }
    } catch (error) {
      return { ok: false, reason: operation.aborted ? 'cancelled' : 'upstream-error',
        error: operation.aborted ? 'Enhancement cancelled or timed out.' : redactWithKeys(error instanceof Error ? error.message : String(error), secrets).slice(0, 200) }
    } finally { this.inflight.delete(controller) }
  }
}
