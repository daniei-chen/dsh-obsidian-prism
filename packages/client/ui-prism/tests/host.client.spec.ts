import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import type { IndexInjection } from '@deepseek-ai/dsh-host-webserver'
import { SettingsProvider, settingsNamespace, type SettingsNamespace } from '@deepseek-ai/dsh-settings'
import {
  apply,
  DEFAULT_PRISM_SETTINGS,
  PRISM_SETTINGS_NAMESPACE,
  readPrismSettings,
} from '../src/index.ts'
import {
  buildPreBootCss,
  buildPreBootInjections,
  buildPreBootScript,
  resolveBootThemeMode,
} from '../src/host/preboot.ts'

class MemorySettings extends SettingsProvider {
  readonly writable = true
  protected load(): Promise<Record<string, unknown>> { return Promise.resolve({}) }
  protected persist(_ns: SettingsNamespace, _section: Record<string, unknown>): Promise<void> {
    return Promise.resolve()
  }
}

function collectInjections(ctx: Context): IndexInjection[] {
  const table: IndexInjection[] = []
  ctx.emit('webserver/index-inject', table)
  return table
}

describe('ui-prism host registration and pre-boot anti-flash injection', () => {
  it('resolves boot theme modes and produces safe pre-boot style + head script', () => {
    expect(resolveBootThemeMode(DEFAULT_PRISM_SETTINGS, 'dark', false)).toBe('dark')
    expect(resolveBootThemeMode(DEFAULT_PRISM_SETTINGS, 'light', true)).toBe('light')
    expect(resolveBootThemeMode(DEFAULT_PRISM_SETTINGS, 'system', true)).toBe('dark')
    expect(resolveBootThemeMode(DEFAULT_PRISM_SETTINGS, 'system', false)).toBe('light')
    expect(resolveBootThemeMode({ ...DEFAULT_PRISM_SETTINGS, palette: 'host' }, 'dark', false)).toBe('dark')
    expect(resolveBootThemeMode({ ...DEFAULT_PRISM_SETTINGS, palette: 'host' }, 'light', true)).toBe('light')
    expect(resolveBootThemeMode({ ...DEFAULT_PRISM_SETTINGS, palette: 'host' }, 'system', true)).toBe('dark')
    expect(resolveBootThemeMode({ ...DEFAULT_PRISM_SETTINGS, palette: 'host' }, 'system', false)).toBe('light')
    expect(buildPreBootInjections(undefined, 'dark')).toHaveLength(2)

    const css = buildPreBootCss(DEFAULT_PRISM_SETTINGS)
    expect(css).not.toContain('</style')
    expect(css).toContain('data-ag-cs-palette="obsidian"')
    expect(css).toContain('[data-ag-cs-palette="obsidian"][data-ag-cs-theme="dark"] body{')
    expect(css).toContain('[data-ag-cs-palette="warm"][data-ag-cs-theme="dark"] body{')
    expect(css).toContain('[data-ag-cs-theme="light"] body{')
    expect(buildPreBootCss({ ...DEFAULT_PRISM_SETTINGS, enabled: false })).toBe('')

    const script = buildPreBootScript(DEFAULT_PRISM_SETTINGS, 'system')
    expect(script).not.toContain('</script')
    expect(script).toContain("root.setAttribute('data-ag-cs-style', '1')")

    const hostileScript = buildPreBootScript(
      { ...DEFAULT_PRISM_SETTINGS, palette: '</script><script>alert(1)</script>' as never },
      '</script><script>alert(2)</script>' as never,
    )
    expect(hostileScript).not.toContain('</script')
    expect(hostileScript).not.toContain('<script')
    expect(hostileScript).toContain('"hostPref":"system"')
    expect(hostileScript).toContain('\\u003c/script\\u003e')

    expect(buildPreBootInjections({ enabled: false }, 'dark')).toEqual([])
    const rows = buildPreBootInjections({ palette: 'warm' }, 'dark')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.kind).toBe('style')
    expect(rows[1]).toMatchObject({ kind: 'script', placement: 'head' })
  })

  it('registers durable ui-prism schema, reflects updates, and cleans up on disposal', async () => {
    const ctx = new Context()
    await ctx.plugin(MemorySettings).await()
    const fiber = ctx.plugin({ apply })
    await fiber.await()

    const ns = settingsNamespace(PRISM_SETTINGS_NAMESPACE)
    expect(readPrismSettings(ctx).palette).toBe('obsidian')

    const rows1 = collectInjections(ctx)
    expect(rows1).toHaveLength(2)
    expect((rows1[1] as { text: string }).text).toContain('"palette":"obsidian"')

    await ctx.settings.update(ns, { palette: 'warm', accentTone: 'cobalt' })
    expect(readPrismSettings(ctx).palette).toBe('warm')
    expect(readPrismSettings(ctx).accentTone).toBe('cobalt')

    const rows2 = collectInjections(ctx)
    expect((rows2[1] as { text: string }).text).toContain('"palette":"warm"')

    await fiber.dispose()
    expect(ctx.settings.describe().map(d => d.ns)).not.toContain(ns)
    expect(collectInjections(ctx)).toEqual([])
  })

  it('falls back to defaults when settings service or ui-prism section is absent', async () => {
    const bareCtx = new Context()
    await bareCtx.plugin({ apply }).await()
    expect(readPrismSettings(bareCtx)).toEqual(DEFAULT_PRISM_SETTINGS)
    expect(collectInjections(bareCtx)).toHaveLength(2)

    const partialCtx = new Context()
    partialCtx.provide('settings', { register: () => () => {}, get: () => undefined } as never)
    expect(readPrismSettings(partialCtx)).toEqual(DEFAULT_PRISM_SETTINGS)
  })

  it('mounts PrismHostGateway on ctx.webServer and injects boot meta tags when webServer is composed', async () => {
    const ctx = new Context()
    const registered: Array<{ kind: string; path: string; handler: (req: unknown, res: unknown) => Promise<void> }> = []
    const unregistered: string[] = []
    ctx.provide('webServer', {
      register: (def: { kind: string; path: string; handler: (req: unknown, res: unknown) => Promise<void> }) => {
        registered.push(def)
        return () => {
          unregistered.push(def.path)
        }
      },
    } as never)

    const fiber = ctx.plugin({ apply })
    await fiber.await()

    const reg = registered.find(r => r.path === '/prism-api' && r.kind === 'prefix')
    expect(reg).toBeDefined()

    // Invoke registered gateway handler directly (rejected 403 without token -> exercises index.ts wrapper)
    let statusCode = 0
    const mockRes = {
      headersSent: false,
      writeHead: (c: number) => { statusCode = c; mockRes.headersSent = true },
      end: () => {},
    }
    await reg?.handler({ url: '/prism-api/thought/rpc', method: 'POST', headers: { host: '127.0.0.1:3000' }, socket: { remoteAddress: '127.0.0.1' } }, mockRes)
    expect(statusCode).toBe(401)

    const rows = collectInjections(ctx)
    expect(rows).toHaveLength(3)
    const metaRow = rows[2] as { kind: string; html: string }
    expect(metaRow.kind).toBe('html')
    expect(metaRow.html).toContain('dsh-prism-api-token')

    await fiber.dispose()
    expect(unregistered).toContain('/prism-api')
  })
})
