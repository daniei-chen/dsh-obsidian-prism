/** Native Harness 0.2 plugin configuration and reversible local HTTP services. */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { PrismSettingsSchema, normalizePrismSettings, type PrismSettings } from './theme/shared/schema.ts'
import { PrismHostGateway } from './theme/host/prism-gateway.ts'
import { buildPreBootInjections } from './theme/host/preboot.ts'
import { createChatInstructionSection } from './theme/host/chat-instructions.ts'
import { installChatTools } from './theme/host/chat-tools.ts'
import { NativeStorageService } from './theme/host/native-storage.ts'
import { sessionRecordWriter } from './theme/host/session-records.ts'
import { CHAT_PERMISSION_RECORD, handleChatPermissionsRequest, installChatPermissions, type ChatPermissionReceipt } from './theme/host/chat-permissions.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:dsh-obsidian-prism/chat-permissions': ChatPermissionReceipt
  }
}

/** Configuration fields remain live while the Host keeps the plugin and its requests mounted. */
export const Config = z.object(Object.fromEntries(
  Object.entries(PrismSettingsSchema.dict ?? {}).map(([key, field]) => [key, field.volatile()]),
))

/** Extend the existing application without composing a CLI, model, workspace, or persistence replacement. */
export function apply(ctx: Context, config: { [K in keyof PrismSettings]: Volatile<PrismSettings[K]> }): void {
  let gateway: PrismHostGateway | undefined
  let chatTools: ReturnType<typeof installChatTools> | undefined
  let chatPermissions: ReturnType<typeof installChatPermissions> | undefined
  let storage: Pick<NativeStorageService, 'snapshot' | 'dispose'> | undefined
  ctx.inject(['sessionPersistence'], child => {
    child.effect(() => {
      const active = new NativeStorageService(child.sessionPersistence)
      storage = active
      return () => { active.dispose(); if (storage === active) storage = undefined }
    }, 'prism: read-only session log sizes')
  })
  ctx.inject(['agents', 'sessions', 'sessionQuery', 'sandboxPolicy', 'commands'], async child => {
    const { setSandboxMode } = await import('@deepseek-ai/dsh-sandbox-policy')
    const appendPluginRecord = await sessionRecordWriter(await import('@deepseek-ai/dsh-session'))
    child.effect(() => {
      const active = installChatPermissions(child, () => config.organizationJson.get(), {
        setSandboxMode,
        appendInitialization: (session, receipt) => { appendPluginRecord(session, CHAT_PERMISSION_RECORD, receipt) },
      })
      chatPermissions = active
      return () => { active.dispose(); if (chatPermissions === active) chatPermissions = undefined }
    }, 'prism: native Chat sandbox initialization')
  })
  ctx.inject(['agents', 'tools'], async child => {
    const { scopeParentOf } = await import('@deepseek-ai/dsh-scope')
    child.effect(() => {
      const active = installChatTools(child, () => config.organizationJson.get(), scopeParentOf)
      chatTools = active
      return () => { active.dispose(); if (chatTools === active) chatTools = undefined }
    }, 'prism: session Chat tool policies')
  })
  ctx.inject(['systemPrompt'], child => {
    child.effect(() => child.systemPrompt.section(createChatInstructionSection(() => config.organizationJson.get())), 'prism: Chat instruction snapshots')
  })
  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'prism: custom settings page')
  })
  // The loader delivers this event to the plugin's own fiber after all live
  // values are committed, not to the webServer injection's child fiber.
  ctx.on('loader/volatile-update', (paths: readonly (readonly string[])[]) => {
    if (paths.some(([field]) => field === 'enabled' || field === 'promptEnhancer')) gateway?.enhancer.syncEnablement()
  })
  ctx.inject(['webServer'], child => {
    const active = new PrismHostGateway({
      enhancerEnabled: () => config.enabled.get() === true && config.promptEnhancer.get() === 'on',
      chatTools: () => chatTools?.catalog() ?? { available: false, tools: [] },
      storage: options => !config.enabled.get() || config.storageGuard.get() !== 'on'
        ? Promise.resolve({ ok: false, reason: 'disabled' })
        : storage?.snapshot(options) ?? Promise.resolve({ ok: false, reason: 'unavailable' }),
    })
    gateway = active
    child.effect(() => {
      const dispose = child.webServer.register({
        kind: 'prefix', path: '/prism-api',
        handler: (request, response) => {
          // An external plugin delegates package changes to the owning Harness manager.
          // The preview application's whole-runtime installer is never exposed here.
          if (request.url?.split('?')[0]?.startsWith('/prism-api/update/')) {
            response.writeHead(404)
            response.end()
            return
          }
          if (request.url?.split('?')[0] === '/prism-api/chat-permissions') {
            return handleChatPermissionsRequest(request, response, active.token, sessionId => chatPermissions?.status(sessionId)
              ?? { available: false, sessionId, initialized: false, error: 'Prism Chat permission initializer is unavailable.' })
          }
          return active.handleHttpRequest(request, response)
        },
      })
      return () => {
        dispose()
        active.omni.dispose()
        active.enhancer.dispose()
        active.wallpaper.dispose()
        active.windowVisibility.dispose()
        if (gateway === active) gateway = undefined
      }
    }, 'prism: local services')
  })
  ctx.on('webserver/index-inject', table => {
    const values = Object.fromEntries(Object.entries(config).map(([key, field]) => [key, field.get()]))
    table.push(...buildPreBootInjections(normalizePrismSettings(values), 'system'))
    if (gateway) table.push(...gateway.buildBootMetaInjections())
  })
}
