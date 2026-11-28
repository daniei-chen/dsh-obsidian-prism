/**
 * Unified `/prism-api/*` HTTP gateway (`prism-gateway.ts`) mounted on `ctx.webServer`.
 *
 * Enforces loopback `Host`, non-cross-site `sec-fetch-site`, non-`'null'` same-authority
 * `Origin`, and per-boot 64-hex `X-Prism-Token` / `?token=` authentication across
 * `inline-diff`, `omni/*`, `thought/*`, `suggester/*`, `wallpaper/*`, and `studio/*`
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
import { SidebarStudioService } from './sidebar-studio-service.ts'
import { PromptSuggesterService } from './suggester-service.ts'
import { ThoughtProxyService, type ThoughtProxyServiceOptions } from './thought-proxy.ts'
import { WallpaperService, type WallpaperServiceOptions } from './wallpaper-service.ts'

/** Configuration options accepted by {@link PrismHostGateway}. */
export interface PrismHostGatewayOptions {
  token?: string
  omni?: OmniHostControllerOptions
  thought?: ThoughtProxyServiceOptions
  wallpaper?: WallpaperServiceOptions
  studioConfigPath?: string
  suggesterConfigPath?: string
  inlineDiffOptions?: ReadSafeInlineDiffOptions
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
  /** Sidebar Chat Studio folder, mode, and policy persistence service. */
  readonly studio: SidebarStudioService
  private readonly inlineDiffOpts: ReadSafeInlineDiffOptions | undefined

  constructor(options: PrismHostGatewayOptions = {}) {
    const resolvedToken = options.token ?? options.omni?.token
    const omniOpts: NonNullable<PrismHostGatewayOptions['omni']> = { ...options.omni }
    if (resolvedToken !== undefined) omniOpts.token = resolvedToken
    this.omni = new OmniHostController(omniOpts)
    this.thought = new ThoughtProxyService(options.thought)
    const sugOpts: { thoughtProxy: ThoughtProxyService; configPath?: string } = {
      thoughtProxy: this.thought,
    }
    if (options.suggesterConfigPath !== undefined) sugOpts.configPath = options.suggesterConfigPath
    this.suggester = new PromptSuggesterService(sugOpts)
    this.wallpaper = new WallpaperService(options.wallpaper)
    const studioOpts: { configPath?: string } = {}
    if (options.studioConfigPath !== undefined) studioOpts.configPath = options.studioConfigPath
    this.studio = new SidebarStudioService(studioOpts)
    this.inlineDiffOpts = options.inlineDiffOptions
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
        const rawHints = typeof body.value.hints === 'object' && body.value.hints !== null
          ? (body.value.hints as { additions?: number; deletions?: number })
          : null
        const diffRes = await readSafeInlineDiff(rawUri, {
          ...this.inlineDiffOpts,
          hints: rawHints,
        })
        sendPrismJson(res, 200, diffRes)
        return
      }

      if (pathname === '/prism-api/wallpaper/media') {
        this.wallpaper.handleMediaRequest(req, res)
        return
      }

      if (
        pathname === '/prism-api/thought/rpc'
        || pathname === '/prism-api/suggester/rpc'
        || pathname === '/prism-api/wallpaper/rpc'
        || pathname === '/prism-api/studio/rpc'
      ) {
        if (req.method !== 'POST') {
          sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        if (!body.ok) {
          sendPrismJson(res, body.status, { ok: false, error: body.error })
          return
        }
        const action = typeof body.value.action === 'string' ? body.value.action : ''
        const params = typeof body.value.params === 'object' && body.value.params !== null
          ? (body.value.params as Record<string, unknown>)
          : body.value

        let result: Record<string, unknown>
        if (pathname === '/prism-api/thought/rpc') {
          result = await this.thought.handleAction(action, params)
        } else if (pathname === '/prism-api/suggester/rpc') {
          result = await this.suggester.handleAction(action, params)
        } else if (pathname === '/prism-api/wallpaper/rpc') {
          result = await this.wallpaper.handleAction(action, params)
        } else {
          result = this.studio.handleAction(action, params)
        }
        sendPrismJson(res, 200, result)
        return
      }

      sendPrismJson(res, 404, { ok: false, error: 'Route not found' })
    } catch (err) {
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
