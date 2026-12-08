/** Native Harness 0.2 plugin configuration and reversible local HTTP services. */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { PrismSettingsSchema, normalizePrismSettings, type PrismSettings } from './theme/shared/schema.ts'
import { PrismHostGateway } from './theme/host/prism-gateway.ts'
import { buildPreBootInjections } from './theme/host/preboot.ts'
import { createChatInstructionSection } from './theme/host/chat-instructions.ts'

/** Configuration fields remain live while the Host keeps the plugin and its requests mounted. */
export const Config = z.object(Object.fromEntries(
  Object.entries(PrismSettingsSchema.dict ?? {}).map(([key, field]) => [key, field.volatile()]),
))

/** Extend the existing application without composing a CLI, model, workspace, or persistence replacement. */
export function apply(ctx: Context, config: { [K in keyof PrismSettings]: Volatile<PrismSettings[K]> }): void {
  let gateway: PrismHostGateway | undefined
  ctx.inject(['systemPrompt'], child => {
    child.effect(() => child.systemPrompt.section(createChatInstructionSection(() => config.organizationJson.get())), 'prism: Chat instruction snapshots')
  })
  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'prism: custom settings page')
  })
  ctx.inject(['webServer'], child => {
    const active = new PrismHostGateway()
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
          return active.handleHttpRequest(request, response)
        },
      })
      return () => { dispose(); if (gateway === active) gateway = undefined }
    }, 'prism: local services')
  })
  ctx.on('webserver/index-inject', table => {
    const values = Object.fromEntries(Object.entries(config).map(([key, field]) => [key, field.get()]))
    table.push(...buildPreBootInjections(normalizePrismSettings(values), 'system'))
    if (gateway) table.push(...gateway.buildBootMetaInjections())
  })
}
