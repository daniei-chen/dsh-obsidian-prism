/**
 * Host half of `@deepseek-ai/dsh-client-ui-prism`: registers the durable
 * `ui-prism` settings schema on `@deepseek-ai/dsh-settings` and answers
 * `webserver/index-inject` with pre-boot anti-flash theme styles and attributes.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { readThemePreference } from '@deepseek-ai/dsh-client-ui-theme'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { buildPreBootInjections } from './host/preboot.ts'
import { PrismHostGateway } from './host/prism-gateway.ts'
import {
  DEFAULT_PRISM_SETTINGS, normalizePrismSettings,
  PRISM_SETTINGS_NAMESPACE, PrismSettingsSchema, type PrismSettings,
} from './shared/schema.ts'

export {
  buildSanitizedConfigExport, DEFAULT_PRISM_SETTINGS, expandAliasPatch,
  MAX_CONFIG_IMPORT_BYTES, normalizePrismSettings, PRISM_CORE_SCHEMA_KEYS,
  PRISM_SETTINGS_NAMESPACE, PrismSettingsSchema, redactSecrets,
  sanitizePrismKeyVal, SCENE_PRESETS, validateImportedConfigJson,
  type ConfigImportErrorCode, type ConfigImportResult,
  type ExportedThoughtConfig, type ExportedThoughtProfile,
  type PrismConfigExport, type PrismScenePresetId, type PrismSettings,
} from './shared/schema.ts'

const PRISM_NAMESPACE = settingsNamespace(PRISM_SETTINGS_NAMESPACE)

/**
 * Read the persisted `ui-prism` settings section or fall back to normalized defaults.
 * @param ctx - Host Cordis context that may provide the settings service.
 * @returns Normalized Prism settings.
 */
export function readPrismSettings(ctx: Context): PrismSettings {
  const settings = ctx.get('settings')
  if (settings === undefined) return { ...DEFAULT_PRISM_SETTINGS }
  const section = settings.get(PRISM_NAMESPACE) as Partial<PrismSettings> | undefined
  if (section === undefined) return { ...DEFAULT_PRISM_SETTINGS }
  return normalizePrismSettings(section)
}

/**
 * Register the `ui-prism` durable settings namespace when `settings` is
 * composed, and push pre-boot anti-flash injections on `webserver/index-inject`.
 * @param ctx - Host Cordis context.
 */
export function apply(ctx: Context): void {
  let gateway: PrismHostGateway | undefined
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.settings.register(PRISM_NAMESPACE, PrismSettingsSchema)
  })
  ctx.inject(['webServer'], (webCtx) => {
    const activeGateway = new PrismHostGateway()
    gateway = activeGateway
    webCtx.effect(() => {
      const offRoute = webCtx.webServer.register({
        kind: 'prefix',
        path: '/prism-api',
        handler: (req, res) => activeGateway.handleHttpRequest(req, res),
      })
      return () => {
        offRoute()
        /* v8 ignore next -- concurrent mount guard */
        if (gateway === activeGateway) gateway = undefined
      }
    }, 'ui-prism: /prism-api gateway routes')
  })
  ctx.on('webserver/index-inject', (table) => {
    const settings = readPrismSettings(ctx)
    const hostPref = readThemePreference(ctx)
    table.push(...buildPreBootInjections(settings, hostPref))
    if (gateway !== undefined) {
      table.push(...gateway.buildBootMetaInjections())
    }
  })
}
