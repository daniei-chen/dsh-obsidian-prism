/**
 * Unified `/prism-api/*` HTTP gateway (`prism-gateway.ts`) mounted on `ctx.webServer`.
 *
 * Enforces loopback `Host`, non-cross-site `sec-fetch-site`, non-`'null'` same-authority
 * `Origin`, and per-boot 64-hex `X-Prism-Token` / `?token=` authentication across
 * `inline-diff`, `omni/*`, `thought/*`, `suggester/*`, and `wallpaper/*`
 * (while delegating `/prism-api/omni/sandbox/<hmacTok>/<mountId>/...` to directory-scoped
 * HMAC-SHA256 sandbox tokens).
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { IndexInjection } from '@deepseek-ai/dsh-host-webserver'
import { readSafeInlineDiff, type ReadSafeInlineDiffOptions } from './inline-diff.ts'
import { OmniHostController, type OmniHostControllerOptions } from './omni-server.ts'
import {
  constantTimeTokenMatch,
  isTrustedLoopbackRequest,
  readJsonBody,
  sendPrismJson,
} from './path-guard.ts'
import { PromptSuggesterService } from './suggester-service.ts'
import { ThoughtProxyService, type ThoughtProxyServiceOptions } from './thought-proxy.ts'
import { WallpaperService, type WallpaperServiceOptions } from './wallpaper-service.ts'
import { CustomCssService } from './custom-css-service.ts'
import { PromptEnhancerService } from './enhancer-service.ts'
import { ConfigSnapshotService, type ConfigSnapshotServiceOptions } from './config-snapshot-service.ts'
import type { PrismChatToolCatalog } from '../shared/chat-tools.ts'
import type { NativeStorageReadOptions, NativeStorageResult } from '../shared/native-storage.ts'
import { NativeWindowVisibility } from './window-visibility.ts'

/** Configuration options accepted by {@link PrismHostGateway}. */
export interface PrismHostGatewayOptions {
  token?: string
  omni?: OmniHostControllerOptions
  thought?: ThoughtProxyServiceOptions
  wallpaper?: WallpaperServiceOptions
  suggesterConfigPath?: string
  inlineDiffOptions?: ReadSafeInlineDiffOptions
  customCssRoot?: string
  enhancerConfigPath?: string
  enhancerEnabled?: () => boolean
  snapshots?: ConfigSnapshotServiceOptions
  chatTools?: () => PrismChatToolCatalog | Promise<PrismChatToolCatalog>
  storage?: (options: NativeStorageReadOptions) => Promise<NativeStorageResult>
}

interface ProfileLifecycleUndoEntry {
  profileId: string
  timer: ReturnType<typeof setTimeout>
  suggester: ReturnType<PromptSuggesterService['captureProfileLifecycleState']>
  committed: ReturnType<PromptSuggesterService['captureProfileLifecycleState']>
  affected: boolean
  boundProfileId: string
  boundModel: string
}

function escapeMetaAttr(val: string): string {
  return val
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

/**
 * Composes all M3C host services under `/prism-api/*`.
 */
export class PrismHostGateway {
  /** Omni viewer and media streaming host controller. */
  readonly omni: OmniHostController
  /** Chain-of-thought and label translation proxy service. */
  readonly thought: ThoughtProxyService
  /** Idle composer ghost prompt suggester service. */
  readonly suggester: PromptSuggesterService
  /** Custom background wallpaper persistence and streaming service. */
  readonly wallpaper: WallpaperService
  readonly customCss: CustomCssService
  readonly enhancer: PromptEnhancerService
  readonly snapshots: ConfigSnapshotService
  readonly windowVisibility = new NativeWindowVisibility()
  private readonly inlineDiffOpts: ReadSafeInlineDiffOptions | undefined
  private readonly chatTools: () => PrismChatToolCatalog | Promise<PrismChatToolCatalog>
  private readonly storage: NonNullable<PrismHostGatewayOptions['storage']>
  private readonly profileLifecycleUndo = new Map<string, ProfileLifecycleUndoEntry>()

  constructor(options: PrismHostGatewayOptions = {}) {
    const resolvedToken = options.token ?? options.omni?.token
    const omniOpts: NonNullable<PrismHostGatewayOptions['omni']> = { ...options.omni }
    if (resolvedToken !== undefined) omniOpts.token = resolvedToken
    this.omni = new OmniHostController(omniOpts)
    this.thought = new ThoughtProxyService({ ...options.thought,
      beforeDefaultModelChange: (id, model) => this.stageModelChange(id, model),
    })
    const sugOpts: { thoughtProxy: ThoughtProxyService; configPath?: string } = {
      thoughtProxy: this.thought,
    }
    if (options.suggesterConfigPath !== undefined) sugOpts.configPath = options.suggesterConfigPath
    this.suggester = new PromptSuggesterService(sugOpts)
    this.wallpaper = new WallpaperService(options.wallpaper)
    this.customCss = new CustomCssService(options.customCssRoot)
    this.enhancer = new PromptEnhancerService(this.thought, options.enhancerConfigPath, options.enhancerEnabled)
    this.snapshots = new ConfigSnapshotService(options.snapshots)
    this.inlineDiffOpts = options.inlineDiffOptions
    this.chatTools = options.chatTools ?? (() => ({ available: false, tools: [] }))
    this.storage = options.storage ?? (async () => ({ ok: false, reason: 'unavailable' }))
  }

  /** Per-boot 64-hex API token. */
  get token(): string {
    return this.omni.token
  }

  /**
   * Build `<head>` `<meta>` tags exposing the per-boot API token and lightweight
   * opt-in boot flags (`wallpaperEnabled`, `suggesterEnabled`) to the same-origin
   * `ui-prism` client without any eager background network probes when disabled.
   * @returns HTML index injection entries for `webserver/index-inject`.
   */
  buildBootMetaInjections(): IndexInjection[] {
    const flags = JSON.stringify({
      wallpaperEnabled: this.wallpaper.getConfig().enabled,
      suggesterEnabled: Boolean(this.suggester.getPublicState().enabled),
    })
    return [
      {
        kind: 'html',
        placement: 'head',
        html: `<meta name="dsh-prism-api-token" content="${escapeMetaAttr(this.token)}"><meta name="dsh-prism-boot-flags" content="${escapeMetaAttr(flags)}">`,
      },
    ]
  }

  private authenticateMasterRequest(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
    if (!isTrustedLoopbackRequest(req)) {
      sendPrismJson(res, 403, { ok: false, error: 'Forbidden host or cross-site origin' })
      return false
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Referrer-Policy': 'no-referrer' })
      res.end()
      return false
    }
    const headerTok = typeof req.headers['x-prism-token'] === 'string' ? req.headers['x-prism-token'].trim() : ''
    const queryTok = url.searchParams.get('token') ?? ''
    const providedTok = headerTok !== '' ? headerTok : queryTok
    if (!constantTimeTokenMatch(this.token, providedTok)) {
      sendPrismJson(res, 401, { ok: false, error: 'Unauthorized' })
      return false
    }
    return true
  }

  private stageModelChange(id: string, oldModel: string): () => void {
    const suggestion = this.suggester.captureProfileLifecycleState()
    const enhancement = this.enhancer.captureProfileLifecycleState()
    const rollback = () => {
      const suggesterRevision = this.suggester.captureProfileLifecycleState().revision
      const enhancerRevision = this.enhancer.captureProfileLifecycleState().revision
      if (suggesterRevision !== suggestion.revision) this.suggester.restoreProfileLifecycleState(suggestion, suggesterRevision)
      if (enhancerRevision !== enhancement.revision) this.enhancer.restoreProfileLifecycleState(enhancement, enhancerRevision)
    }
    try {
      this.suggester.clearMirroredModel(id, oldModel)
      this.enhancer.clearMirroredModel(id, oldModel)
    } catch (error) { rollback(); throw error }
    return rollback
  }

  private rememberProfileLifecycleUndo(token: string, profileId: string,
    suggester: ReturnType<PromptSuggesterService['captureProfileLifecycleState']>,
    previousBinding: string): void {
    for (const [key, value] of this.profileLifecycleUndo) {
      if (value.profileId === profileId) this.clearProfileLifecycleUndo(key)
    }
    const timer = setTimeout(() => this.profileLifecycleUndo.delete(token), 20_000)
    timer.unref?.()
    this.profileLifecycleUndo.set(token, {
      profileId,
      timer,
      suggester,
      committed: this.suggester.captureProfileLifecycleState(),
      affected: previousBinding === profileId || suggester.config.activeProfileId === profileId,
      boundProfileId: this.suggester.boundProfileId,
      boundModel: this.suggester.boundModel,
    })
  }

  private clearProfileLifecycleUndo(token: string): void {
    const entry = this.profileLifecycleUndo.get(token)
    if (entry !== undefined) clearTimeout(entry.timer)
    this.profileLifecycleUndo.delete(token)
  }

  private prepareProfileLifecycleUndo(token: string) {
    const entry = this.profileLifecycleUndo.get(token)
    if (entry === undefined) return undefined
    if (entry.affected && (this.suggester.boundProfileId !== entry.boundProfileId || this.suggester.boundModel !== entry.boundModel)) return undefined
    return this.suggester.planBindingUndo(entry.profileId, entry.suggester.config, entry.committed.config, entry.affected)
  }

  /**
   * Handle any incoming HTTP request routed to `/prism-api/*`.
   * @param req - Incoming HTTP request.
   * @param res - Outgoing HTTP server response.
   */
  async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const pathname = url.pathname

      if (pathname === '/prism-api/omni' || pathname.startsWith('/prism-api/omni/')) {
        const subPath = pathname.slice('/prism-api/omni'.length) || '/'
        await this.omni.handleHttpRequest(req, res, subPath, url)
        return
      }

      if (!this.authenticateMasterRequest(req, res, url)) {
        return
      }

      if (pathname === '/prism-api/window-visibility') {
        sendPrismJson(res, req.method === 'GET' ? 200 : 405, req.method === 'GET'
          ? await this.windowVisibility.snapshot() : { ok: false, error: 'Method not allowed' })
        return
      }

      if (pathname === '/prism-api/storage') {
        if (req.method !== 'GET') {
          sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
          return
        }
        const operation = new AbortController()
        const onAbort = () => operation.abort()
        const onClose = () => { if (!res.writableFinished) onAbort() }
        req.once('aborted', onAbort)
        res.once('close', onClose)
        if ((req.destroyed && !req.complete) || res.destroyed) onAbort()
        try {
          const result = await this.storage({ signal: operation.signal, refresh: url.searchParams.get('refresh') === '1' })
          if (!operation.signal.aborted && !res.destroyed && !res.writableEnded) sendPrismJson(res, 200, result)
        } catch {
          if (!operation.signal.aborted && !res.destroyed && !res.writableEnded) sendPrismJson(res, 200, { ok: false, reason: 'read-failed' })
        } finally {
          req.off('aborted', onAbort)
          res.off('close', onClose)
        }
        return
      }

      if (pathname === '/prism-api/chat-tools') {
        sendPrismJson(res, req.method === 'GET' ? 200 : 405, req.method === 'GET'
          ? await this.chatTools() : { ok: false, error: 'Method not allowed' })
        return
      }

      if (pathname === '/prism-api/config-snapshots/rpc') {
        if (req.method !== 'POST') {
          sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req, 131072)
        if (!body.ok) {
          sendPrismJson(res, body.status, { ok: false, error: body.error })
          return
        }
        const action = typeof body.value.action === 'string' ? body.value.action : ''
        const params = typeof body.value.params === 'object' && body.value.params !== null
          ? body.value.params as Record<string, unknown> : body.value
        sendPrismJson(res, 200, this.snapshots.handleAction(action, params))
        return
      }

      if (pathname === '/prism-api/custom-css') {
        if (req.method === 'GET') {
          sendPrismJson(res, 200, this.customCss.read())
        } else if (req.method === 'POST') {
          const body = await readJsonBody(req, 1572864)
          if (!body.ok) { sendPrismJson(res, body.status, { ok: false, error: body.error }); return }
          const result = this.customCss.save(body.value)
          sendPrismJson(res, result.ok ? 200 : result.code === 'settings-conflict' ? 409 : 400, result)
        } else sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
        return
      }

      if (pathname === '/prism-api/inline-diff') {
        if (req.method !== 'POST') {
          sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req, 16_384)
        if (!body.ok) {
          sendPrismJson(res, body.status, { ok: false, error: body.error })
          return
        }
        const rawUri = typeof body.value.uri === 'string' ? body.value.uri : ''
        let rawHints: ReadSafeInlineDiffOptions['hints'] = null
        const candidateHints = body.value.hints
        if (typeof candidateHints === 'object' && candidateHints !== null && !Array.isArray(candidateHints)) {
          const record = candidateHints as Record<string, unknown>
          const hints: NonNullable<ReadSafeInlineDiffOptions['hints']> = {}
          if (typeof record.additions === 'number' && Number.isSafeInteger(record.additions) && record.additions >= 0) {
            hints.additions = record.additions
          }
          if (typeof record.deletions === 'number' && Number.isSafeInteger(record.deletions) && record.deletions >= 0) {
            hints.deletions = record.deletions
          }
          if (record.isCreated === true) hints.isCreated = true
          rawHints = hints
        }
        const diffRes = await readSafeInlineDiff(rawUri, {
          ...this.inlineDiffOpts,
          hints: rawHints,
        })
        if (!res.destroyed && !res.writableEnded) sendPrismJson(res, 200, diffRes)
        return
      }

      if (pathname === '/prism-api/wallpaper/media') {
        this.wallpaper.handleMediaRequest(req, res)
        return
      }

      const wallpaperCompanion = pathname.match(/^\/prism-api\/wallpaper\/media\/companion\/(recent-[a-f0-9]{24})\/(fg|depth)$/)
      if (wallpaperCompanion) {
        this.wallpaper.handleCompanionMediaRequest(req, res, wallpaperCompanion[1]!, wallpaperCompanion[2] === 'fg' ? 'fg' : 'depth')
        return
      }

      const steamPreview = pathname.match(/^\/prism-api\/wallpaper\/media\/steam\/(\d{1,10})\/(\d{1,16})$/)
      if (steamPreview) {
        this.wallpaper.handleSteamPreviewRequest(req, res, steamPreview[2]!, Number(steamPreview[1]))
        return
      }

      const recentMediaMatch = pathname.match(/^\/prism-api\/wallpaper\/media\/recent\/([^/]+)$/)
      if (recentMediaMatch !== null) {
        let id = recentMediaMatch[1] ?? ''
        try {
          id = decodeURIComponent(id)
        } catch {
          sendPrismJson(res, 400, { ok: false, error: 'Invalid recent wallpaper ID' })
          return
        }
        this.wallpaper.handleRecentMediaRequest(req, res, id)
        return
      }

      if (
        pathname === '/prism-api/thought/rpc'
        || pathname === '/prism-api/suggester/rpc'
        || pathname === '/prism-api/wallpaper/rpc'
        || pathname === '/prism-api/enhancer/rpc'
      ) {
        if (req.method !== 'POST') {
          sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
          return
        }
        const operation = new AbortController()
        const onAbort = (): void => { operation.abort() }
        const onClose = (): void => { if (!res.writableFinished) onAbort() }
        req.once('aborted', onAbort)
        res.once('close', onClose)
        if ((req.destroyed && !req.complete) || res.destroyed) onAbort()
        try {
          const activation = pathname === '/prism-api/enhancer/rpc' ? this.enhancer.syncEnablement() : undefined
          const body = await readJsonBody(req)
          if (!body.ok) {
            if (!operation.signal.aborted && !res.destroyed) sendPrismJson(res, body.status, { ok: false, error: body.error })
            return
          }
          const action = typeof body.value.action === 'string' ? body.value.action : ''
          const params = typeof body.value.params === 'object' && body.value.params !== null
            ? (body.value.params as Record<string, unknown>)
            : body.value

          let result: Record<string, unknown>
          if (pathname === '/prism-api/enhancer/rpc') {
            if (Object.hasOwn(body.value, 'params') && (body.value.params === null || typeof body.value.params !== 'object' || Array.isArray(body.value.params))) {
              result = { ok: false, reason: 'invalid-params', error: 'Expected an object for enhancer parameters.' }
            } else {
              try { result = await this.enhancer.handleAction(action.trim(), params, operation.signal, activation) }
              catch { result = { ok: false, reason: 'service-error', error: 'Prompt enhancer operation failed.' } }
            }
          } else if (pathname === '/prism-api/thought/rpc') {
            const isProfileLifecycleSave = action === 'save-config'
              && (typeof params.disableProfileId === 'string' || typeof params.deleteProfileId === 'string')
            const isProfileUndo = action === 'save-config' && typeof params.undoProfileToken === 'string'
            const undoToken = isProfileUndo ? params.undoProfileToken as string : ''
            const undoEntry = isProfileUndo ? this.prepareProfileLifecycleUndo(undoToken) : undefined
            if (isProfileUndo && this.profileLifecycleUndo.has(undoToken) && undoEntry === undefined) {
              result = { ...this.thought.getPublicState(), ok: false, code: 'undo-conflict', error: 'Profile bindings changed after this removal' }
            } else {
              const profileId = typeof params.deleteProfileId === 'string'
                ? params.deleteProfileId.trim()
                : typeof params.disableProfileId === 'string' ? params.disableProfileId.trim() : ''
              const previousProfile = isProfileLifecycleSave
                ? this.thought.getInternalProfiles().find(profile => profile.id === profileId)
                : undefined
              const suggesterSnapshot = isProfileLifecycleSave || undoEntry ? this.suggester.captureProfileLifecycleState() : undefined
              const previousBinding = isProfileLifecycleSave ? this.suggester.boundProfileId : ''
              // Keep settings and dependent bindings in one synchronous turn.
              const stageUndo = undoEntry && suggesterSnapshot ? () => {
                if (!this.suggester.restoreProfileLifecycleState(undoEntry, undoEntry.revision)) throw new Error('Suggestion binding changed')
                const applied = this.suggester.captureProfileLifecycleState().revision
                return () => { this.suggester.restoreProfileLifecycleState(suggesterSnapshot, applied) }
              } : undefined
              result = isProfileLifecycleSave || isProfileUndo ? this.thought.saveSettings(params, stageUndo)
                : await this.thought.handleAction(action, params, operation.signal)
              if (action === 'save-config' && result.ok === true) this.enhancer.cancelChangedBindings()
              if (undoEntry !== undefined && result.ok === true && result.restored === true) {
                this.clearProfileLifecycleUndo(undoToken)
              } else if (isProfileLifecycleSave && result.ok === true && typeof result.undoToken === 'string'
                && suggesterSnapshot !== undefined) {
                const fallbackProfileId = typeof result.fallbackProfileId === 'string' ? result.fallbackProfileId : ''
                const deleted = typeof params.deleteProfileId === 'string'
                try {
                  this.suggester.reconcileProfileLifecycle({
                    profileId,
                    fallbackProfileId,
                    deleted,
                    disabled: !deleted,
                    previousModel: previousProfile?.model,
                    previousBinding,
                  })
                  this.enhancer.reconcileProfileLifecycle({ profileId, fallbackProfileId, deleted })
                  this.rememberProfileLifecycleUndo(result.undoToken, profileId, suggesterSnapshot, previousBinding)
                  result = { ...result, bindingSync: 'ready' }
                } catch {
                  const currentSuggesterRevision = String(this.suggester.getPublicState().revision ?? '')
                  this.thought.saveSettings({ undoProfileToken: result.undoToken })
                  if (suggesterSnapshot.revision !== currentSuggesterRevision) this.suggester.restoreProfileLifecycleState(suggesterSnapshot, currentSuggesterRevision)
                  result = { ok: false, error: 'Profile binding synchronization failed' }
                }
              }
            }
            // Only expose confirmed service IDs. A pinned enhancer must stay pinned
            // during disable/delete even if translation and suggestions fall back.
            if (Array.isArray(result.profiles) && (action === 'get-config' || action === 'save-config')) {
              const active = typeof result.activeProfileId === 'string' ? result.activeProfileId : ''
              result.profileBindings = {
                thought: active,
                suggester: this.suggester.boundProfileId,
                promptEnhancer: this.enhancer.boundProfileId || active,
              }
            }
          } else if (pathname === '/prism-api/suggester/rpc') {
            result = await this.suggester.handleAction(action, params, operation.signal)
          } else {
            result = await this.wallpaper.handleAction(action, params, operation.signal)
          }
          if (!operation.signal.aborted && !res.destroyed && !res.writableEnded) sendPrismJson(res, 200, result)
        } finally {
          req.off('aborted', onAbort)
          res.off('close', onClose)
        }
        return
      }

      sendPrismJson(res, 404, { ok: false, error: 'Route not found' })
    } catch (err) {
      if (res.destroyed || res.writableEnded) return
      /* v8 ignore start -- unexpected internal gateway error guard */
      if (!res.headersSent) {
        sendPrismJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Internal server error' })
      } else {
        res.destroy()
      }
      /* v8 ignore stop */
    }
  }
}
