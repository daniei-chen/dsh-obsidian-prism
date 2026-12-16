// @vitest-environment jsdom
import type { ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { callPrismApi } from '../src/theme/client/runtime/prism-api.ts'
import { HumanErrorCard } from '../src/theme/client/ui/HumanErrorCard.tsx'
import { WallpaperGallery } from '../src/theme/client/ui/WallpaperGallery.tsx'
import {
  HUMAN_ERROR_ACTION_COPY,
  HUMAN_ERROR_CLOSE_COPY,
  HUMAN_ERROR_COPY,
  HUMAN_ERROR_CODES,
  HUMAN_ERROR_LIMITS,
  humanErrorActionLabel,
  humanErrorCloseLabel,
  inferHumanErrorCode,
  projectHumanError,
  sanitizeHumanErrorText,
  type HumanErrorCode,
} from '../src/theme/shared/human-error.ts'
import {
  PRISM_LOCALE_CODES,
  translatePrism,
  type PrismLocaleCode,
} from '../src/theme/shared/i18n.ts'

vi.mock('../src/theme/client/runtime/prism-api.ts', () => ({
  callPrismApi: vi.fn(),
  buildPrismApiUrl: (path: string) => path,
}))

const rpc = vi.mocked(callPrismApi)
const NON_CJK_LOCALES: readonly PrismLocaleCode[] = ['en', 'es', 'fr', 'de', 'tr']
const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/
const TRANSLATED_ACTIONS = ['review-key', 'retry', 'review-url', 'choose-profile'] as const
const MISSING_ACTION_KEYS = [
  'open-proxy',
  'import-zip',
  'retry-uninstall',
  'open-native-settings',
  'copy-archive-path',
] as const

const galleryProps: ComponentProps<typeof WallpaperGallery> = {
  locale: 'en',
  library: { recent: [], favorites: [] },
  source: 'builtin',
  builtinId: 'liquid-mica',
  mediaPath: '',
  activeRecentId: '',
  steamRoot: '',
  steamFilter: 'all',
  onSelectBuiltin: vi.fn(),
  onSelectRecent: vi.fn(),
  onToggleFavorite: vi.fn(),
  onRemoveRecent: vi.fn(),
  onRestoreRecent: vi.fn(),
  onAuthorizeSteam: vi.fn(),
  onSteamFilterChange: vi.fn(),
  onSelectSteam: vi.fn(),
}

function mountGallery(overrides: Partial<ComponentProps<typeof WallpaperGallery>> = {}) {
  return render(<WallpaperGallery {...galleryProps} {...overrides} />)
}

afterEach(() => {
  cleanup()
  rpc.mockReset()
})

describe('human error projection copy', () => {
  it.each(PRISM_LOCALE_CODES)('provides pinned beta.10 copy in %s', (locale) => {
    expect(Object.keys(HUMAN_ERROR_COPY[locale])).toEqual(['auth', 'net', 'dlc', 'host', 'cfg', 'gen'])
    for (const group of Object.values(HUMAN_ERROR_COPY[locale])) {
      expect(group.w.length).toBeGreaterThan(0)
      expect(group.y.length).toBeGreaterThan(0)
      expect(group.a.length).toBeGreaterThan(0)
    }
    for (const action of TRANSLATED_ACTIONS) {
      expect(HUMAN_ERROR_ACTION_COPY[locale][action].length).toBeGreaterThan(0)
      expect(humanErrorActionLabel(locale, action)).toBe(HUMAN_ERROR_ACTION_COPY[locale][action])
    }
    expect(humanErrorCloseLabel(locale)).toBe(HUMAN_ERROR_CLOSE_COPY[locale])
    expect(projectHumanError({ code: 'auth_invalid' }, locale)).toMatchObject({
      code: 'auth_invalid',
      what: HUMAN_ERROR_COPY[locale].auth.w,
      why: HUMAN_ERROR_COPY[locale].auth.y,
      action: HUMAN_ERROR_COPY[locale].auth.a,
      actionId: 'review-key',
    })
    expect(projectHumanError({ code: 'timeout' }, locale)).toMatchObject({
      code: 'timeout',
      what: HUMAN_ERROR_COPY[locale].net.w,
      why: HUMAN_ERROR_COPY[locale].net.y,
      action: HUMAN_ERROR_COPY[locale].net.a,
      actionId: 'open-proxy',
    })
    expect(projectHumanError({ code: 'dlc_zip_too_large' }, locale)).toMatchObject({
      code: 'dlc_zip_too_large',
      what: HUMAN_ERROR_COPY[locale].dlc.w,
      why: HUMAN_ERROR_COPY[locale].dlc.y,
      action: HUMAN_ERROR_COPY[locale].dlc.a,
    })
    expect(projectHumanError({ code: 'host_bridge_unavailable' }, locale)).toMatchObject({
      code: 'host_bridge_unavailable',
      what: HUMAN_ERROR_COPY[locale].host.w,
      why: HUMAN_ERROR_COPY[locale].host.y,
      action: HUMAN_ERROR_COPY[locale].host.a,
    })
    expect(projectHumanError({ code: 'config_write_failed' }, locale)).toMatchObject({
      code: 'config_write_failed',
      what: HUMAN_ERROR_COPY[locale].cfg.w,
      why: HUMAN_ERROR_COPY[locale].cfg.y,
      action: HUMAN_ERROR_COPY[locale].cfg.a,
    })
    expect(projectHumanError({ code: 'unknown_error' }, locale)).toMatchObject({
      code: 'unknown_error',
      what: HUMAN_ERROR_COPY[locale].gen.w,
      why: HUMAN_ERROR_COPY[locale].gen.y,
      action: HUMAN_ERROR_COPY[locale].gen.a,
    })

    if (NON_CJK_LOCALES.includes(locale)) {
      for (const code of HUMAN_ERROR_CODES) {
        const projected = projectHumanError({ code }, locale)
        expect(`${projected.what} ${projected.why} ${projected.action} ${projected.message}`).not.toMatch(CJK_RE)
      }
      for (const action of TRANSLATED_ACTIONS) {
        expect(humanErrorActionLabel(locale, action)).not.toMatch(CJK_RE)
      }
      expect(humanErrorCloseLabel(locale)).not.toMatch(CJK_RE)
    }
  })

  it.each(PRISM_LOCALE_CODES)('uses Prism operationError for missing upstream errAct keys in %s', (locale) => {
    const fallback = translatePrism(locale, 'operationError')
    for (const actionId of MISSING_ACTION_KEYS) {
      expect(humanErrorActionLabel(locale, actionId)).toBe(fallback)
    }
  })

  it('maps every EM code to an action and localized copy', () => {
    for (const code of HUMAN_ERROR_CODES) {
      const projected = projectHumanError({ code }, 'en')
      expect(projected.code).toBe(code)
      expect(projected.what.length).toBeGreaterThan(0)
      expect(projected.why.length).toBeGreaterThan(0)
      expect(projected.action.length).toBeGreaterThan(0)
      expect(projected.actionId.length).toBeGreaterThan(0)
      expect(projected.message.length).toBeGreaterThan(0)
    }
  })
})

describe('human error code inference', () => {
  const cases: ReadonlyArray<readonly [string, unknown, HumanErrorCode]> = [
    ['auth code', { code: 'auth_invalid' }, 'auth_invalid'],
    ['auth status', { status: 401 }, 'auth_invalid'],
    ['auth forbidden status', { httpStatus: 403 }, 'auth_invalid'],
    ['auth message', new Error('Unauthorized: invalid key'), 'auth_invalid'],
    ['rate code', { code: 'rate_limited' }, 'rate_limited'],
    ['rate status', { status: 429 }, 'rate_limited'],
    ['timeout flag', { timeout: true }, 'timeout'],
    ['timeout message', new Error('Request timed out'), 'timeout'],
    ['offline flag', { offline: true }, 'bridge_offline'],
    ['offline code', { code: 'bridge_disposed' }, 'bridge_offline'],
    ['proxy code', { code: 'proxy_error' }, 'proxy_error'],
    ['proxy message', { message: 'Proxy tunnel failed' }, 'proxy_error'],
    ['ssrf code', { code: 'ssrf_blocked' }, 'ssrf_blocked'],
    ['ssrf url', { code: 'blocked_url' }, 'ssrf_blocked'],
    ['ssrf message', { message: 'Untrusted URL blocked' }, 'ssrf_blocked'],
    ['invalid url code', { code: 'invalid-url' }, 'invalid_url'],
    ['invalid url message', { error: 'bad_url supplied' }, 'invalid_url'],
    ['invalid response code', { code: 'invalid-response' }, 'invalid_response'],
    ['invalid response json', { error: 'Invalid JSON response' }, 'invalid_response'],
    ['http code', { code: 'http_error' }, 'http_error'],
    ['http status', { status: 502 }, 'http_error'],
    ['http message', new Error('HTTP 503'), 'http_error'],
    ['host busy code', { code: 'HOST_BUSY' }, 'host_busy'],
    ['host busy message', { message: 'Host busy, retry later' }, 'host_busy'],
    ['archive busy', { code: 'ARCHIVE_IN_PROGRESS' }, 'archive_busy'],
    ['archive scheduled', { code: 'ARCHIVE_SCHEDULED' }, 'archive_busy'],
    ['archive spawn', { code: 'SPAWN_FAILED' }, 'archive_spawn_failed'],
    ['watcher code', { code: 'WATCHER_REQUIRED_WIN32_SIDECAR' }, 'watcher_required_win32_sidecar'],
    ['watcher flag', { watcherRequired: true }, 'watcher_required_win32_sidecar'],
    ['config write hyphen', { code: 'config-write' }, 'config_write_failed'],
    ['config write errno', { code: 'EACCES' }, 'config_write_failed'],
    ['network errno', { code: 'ECONNREFUSED' }, 'network_unreachable'],
    ['dlc alias untrusted', { code: 'dlc_untrusted_ui_addon' }, 'dlc_untrusted_engine_binary'],
    ['dlc alias kind', { code: 'dlc_unknown_kind' }, 'dlc_unsupported_kind'],
    ['dlc alias extension', { code: 'dlc_disallowed_extension' }, 'dlc_unsupported_file_type'],
    ['dlc alias manifest', { code: 'sha256_mismatch' }, 'dlc_manifest_mismatch'],
    ['dlc alias zip', { code: 'zip_archive_too_large' }, 'dlc_zip_too_large'],
    ['dlc alias 429', { code: 'pack_http_429' }, 'dlc_http_429'],
    ['dlc alias download', { code: 'manifest_http_500' }, 'dlc_download_failed'],
    ['dlc file lock', { code: 'EBUSY' }, 'dlc_files_locked'],
    ['dlc corrupt', { code: 'DLC_CORRUPTED' }, 'dlc_integrity_failed'],
    ['dlc timeout context', { code: 'TimeoutError', context: 'dlc' }, 'dlc_network_timeout'],
    ['network with http status stays http', { code: 'network_unreachable', status: 500 }, 'http_error'],
    ['unknown', { code: 'UNMAPPED_CODE', message: 'generic failure' }, 'unknown_error'],
  ]

  it.each(cases)('infers %s', (_label, input, expected) => {
    expect(inferHumanErrorCode(input)).toBe(expected)
    expect(projectHumanError(input, 'en').code).toBe(expected)
  })

  it('honors explicit humanError code, what, why, action and actionId', () => {
    const projected = projectHumanError({
      status: 429,
      code: 'rate_limited',
      upstreamMessage: 'upstream limited',
      humanError: {
        code: 'auth_invalid',
        what: 'Custom sign-in issue',
        why: 'Custom reason',
        action: 'Custom action',
        actionId: 'review-key',
      },
    }, 'de')
    expect(projected).toMatchObject({
      code: 'auth_invalid',
      what: 'Custom sign-in issue',
      action: 'Custom action',
      actionId: 'review-key',
    })
    expect(projected.why).toContain('Custom reason')
    expect(projected.why).toContain('HTTP 429: upstream limited')
    expect(projected.why).toBe(sanitizeHumanErrorText(projected.why, HUMAN_ERROR_LIMITS.why))
  })

  it('falls back to inferred code and actionId when explicit humanError values are incomplete', () => {
    const projected = projectHumanError({
      status: 429,
      humanError: { code: 'not_in_catalog', what: 'Custom failure' },
    }, 'en')
    expect(projected.code).toBe('rate_limited')
    expect(projected.what).toBe('Custom failure')
    expect(projected.actionId).toBe('retry')
    expect(projected.why).toBe('HTTP 429')
  })
})

describe('human error sanitization and bounds', () => {
  it('masks credentials, tokens, stacks and absolute paths while preserving safe detail', () => {
    const projected = projectHumanError({
      ok: false,
      status: 502,
      code: 'http_error',
      upstreamMessage: [
        'Bad Gateway Bearer eyJabc.def.ghi',
        'sk-secret123456 token=topsecret',
        'C:\\Users\\a\\secret.txt',
        'at handler (C:\\app\\server.mjs:10:2)',
        'x'.repeat(2_000),
      ].join(' '),
    }, 'en')
    expect(projected.code).toBe('http_error')
    expect(projected.why).toContain('HTTP 502')
    expect(projected.why).toContain('Bad Gateway')
    expect(projected.why).not.toContain('sk-secret123456')
    expect(projected.why).not.toContain('Bearer')
    expect(projected.why).not.toContain('topsecret')
    expect(projected.why).not.toContain('C:\\Users')
    expect(projected.why).not.toContain('server.mjs:10:2')
    expect(projected.why.length).toBeLessThanOrEqual(HUMAN_ERROR_LIMITS.why)
    expect(projected.message.length).toBeLessThanOrEqual(HUMAN_ERROR_LIMITS.message)
    expect(Object.values(projected).every(value => typeof value === 'string')).toBe(true)
    expect(() => JSON.stringify(projected)).not.toThrow()
  })

  it('sanitizes explicit humanError fields and bounds each field', () => {
    const projected = projectHumanError({
      humanError: {
        code: 'auth_invalid',
        what: `Denied Bearer abc.def token=xyz ${'w'.repeat(600)}`,
        why: `sk-abc123 /home/alice/secret.txt at run (C:\\work\\main.ts:1:2) ${'y'.repeat(1_000)}`,
        action: `Retry C:\\Users\\a\\secret.txt ${'a'.repeat(500)}`,
        actionId: 'review-key',
      },
    }, 'en')
    expect(projected.what).not.toContain('Bearer')
    expect(projected.what).not.toContain('token=')
    expect(projected.what).not.toContain('xyz')
    expect(projected.what.length).toBeLessThanOrEqual(HUMAN_ERROR_LIMITS.what)
    expect(projected.why).not.toContain('sk-abc123')
    expect(projected.why).not.toContain('/home/alice')
    expect(projected.why).not.toContain('C:\\work')
    expect(projected.why).not.toContain('main.ts:1:2')
    expect(projected.why.length).toBeLessThanOrEqual(HUMAN_ERROR_LIMITS.why)
    expect(projected.action).not.toContain('C:\\Users')
    expect(projected.action.length).toBeLessThanOrEqual(HUMAN_ERROR_LIMITS.action)
    expect(projected.message.length).toBeLessThanOrEqual(HUMAN_ERROR_LIMITS.message)
  })

  it('never exposes raw Error messages or stack traces and handles circular input', () => {
    const rawError = projectHumanError(new Error('Internal secret boom at foo (bar.mjs:1:2)'), 'en')
    expect(rawError.code).toBe('unknown_error')
    expect(rawError.message).not.toContain('Internal secret boom')
    expect(rawError.message).not.toContain('at foo')

    const circular: Record<string, unknown> = { code: 'http_error', status: 502 }
    circular.self = circular
    const projected = projectHumanError(circular, 'en')
    expect(projected.code).toBe('http_error')
    expect(() => JSON.stringify(projected)).not.toThrow()
  })

  it('sanitizes standalone text including HTML-like strings as bounded plain text', () => {
    expect(sanitizeHumanErrorText('token=abc123 /home/alice/secret.txt')).not.toContain('abc123')
    expect(sanitizeHumanErrorText('token=abc123 /home/alice/secret.txt')).not.toContain('/home/alice')
    const url = sanitizeHumanErrorText('See https://api.example.com/v1/users?token=abc123', 200)
    expect(url).toContain('https://api.example.com/v1/users')
    expect(url).not.toContain('abc123')
    expect(sanitizeHumanErrorText('<script>alert(1)</script>')).toBe('<script>alert(1)</script>')
    expect(sanitizeHumanErrorText('x'.repeat(500), 50).length).toBeLessThanOrEqual(50)
  })
})

describe('HumanErrorCard', () => {
  it('renders accessible alert, dismiss and local retry controls', () => {
    const onRetry = vi.fn()
    const onDismiss = vi.fn()
    render(
      <HumanErrorCard
        locale="en"
        error={{
          humanError: {
            code: 'auth_invalid',
            what: 'Sign in again',
            why: 'The saved key was rejected.',
            action: 'Open your profile settings.',
            actionId: 'review-key',
          },
        }}
        onRetry={onRetry}
        onDismiss={onDismiss}
      />,
    )
    const alert = screen.getByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('auth_invalid')
    expect(alert.hasAttribute('data-prism-human-error')).toBe(true)
    expect(alert.textContent).toContain('Sign in again')
    expect(alert.textContent).toContain('The saved key was rejected.')
    expect(alert.textContent).toContain('Open your profile settings.')

    const close = within(alert).getByRole('button', { name: 'Close' })
    expect(close.getAttribute('type')).toBe('button')
    expect(close.getAttribute('title')).toBe('Close')
    close.focus()
    expect(document.activeElement).toBe(close)
    fireEvent.click(close)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onDismiss.mock.calls[0]?.[0]).toMatchObject({ code: 'auth_invalid', what: 'Sign in again' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('invokes the local retry callback without replacing the alert', () => {
    const onRetry = vi.fn()
    render(<HumanErrorCard locale="zh-CN" error={{ code: 'host_busy' }} onRetry={onRetry} />)
    const alert = screen.getByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('host_busy')
    expect(alert.textContent).toContain('操作失败。')
    const retry = within(alert).getByRole('button', { name: '重试' })
    expect(retry.getAttribute('type')).toBe('button')
    expect(retry.getAttribute('data-error-action')).toBe('retry')
    fireEvent.click(retry)
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry.mock.calls[0]?.[0]).toMatchObject({ code: 'host_busy', actionId: 'retry' })
    expect(screen.getByRole('alert')).toBe(alert)
  })

  it('dismisses itself even without an onDismiss callback', () => {
    const view = render(<HumanErrorCard locale="en" error={{ code: 'timeout' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alert')).toBeNull()
    view.rerender(<HumanErrorCard locale="en" error={{ code: 'timeout' }} />)
    expect(screen.queryByRole('alert')).toBeNull()
    view.rerender(<HumanErrorCard locale="en" error={{ code: 'http_error', status: 502 }} />)
    expect(screen.getByRole('alert').getAttribute('data-error-code')).toBe('http_error')
  })

  it('renders untrusted HTML as text nodes only', () => {
    const { container } = render(
      <HumanErrorCard
        locale="en"
        error={{
          humanError: {
            code: 'http_error',
            what: '<img src=x onerror="globalThis.__prismPwned=1">',
            why: '<script>alert(1)</script>',
            action: '<b>bold</b>',
          },
        }}
      />,
    )
    expect(container.querySelector('img, script, b')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('<img')
    expect((globalThis as { __prismPwned?: number }).__prismPwned).toBeUndefined()
  })

  it('preserves sanitized unknown structured text while hiding secrets, paths and stacks', () => {
    render(
      <HumanErrorCard
        locale="en"
        error={{
          ok: false,
          code: 'UNMAPPED',
          error: 'Configure the key Bearer abc.def sk-secret123456 token=topsecret /home/alice/secret.txt at handler (C:\\app\\server.mjs:1:2)',
        }}
      />,
    )
    const alert = screen.getByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('unknown_error')
    expect(alert.textContent).toContain('Configure the key')
    expect(alert.textContent).not.toMatch(/Bearer|abc\.def|sk-secret123456|topsecret|server\.mjs/)
    expect(alert.textContent).not.toContain('/home/')
  })

  it('applies caller data-* markers without allowing reserved overrides', () => {
    render(
      <HumanErrorCard
        locale="en"
        error={{ code: 'timeout' }}
        dataAttributes={{
          'data-prism-test-status': '',
          'data-error-code': 'spoofed',
          'data-prism-human-error': 'spoofed',
        }}
      />,
    )
    const alert = screen.getByRole('alert')
    expect(alert.hasAttribute('data-prism-test-status')).toBe(true)
    expect(alert.getAttribute('data-error-code')).toBe('timeout')
    expect(alert.hasAttribute('data-prism-human-error')).toBe(true)
    expect(alert.getAttribute('data-prism-human-error')).toBe('')
  })
})

describe('WallpaperGallery human error integration', () => {
  it('projects a real Workshop failure into a localized card and retries the same request', async () => {
    rpc.mockResolvedValueOnce({
      ok: false,
      code: 'HOST_BUSY',
      upstreamMessage: 'busy sk-secret123456 Bearer abc.def',
    } as never)
    mountGallery({ locale: 'zh-CN', steamRoot: 'D:/Workshop' })
    fireEvent.click(document.querySelector('[data-prism-wallpaper-gallery-filter="steam"]')!)

    const alert = await screen.findByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('host_busy')
    expect(alert.textContent).toContain('操作失败。')
    expect(alert.textContent).not.toContain('sk-secret123456')
    expect(alert.textContent).not.toContain('Bearer')
    expect(document.querySelector('[data-prism-workshop-error]')).toBeTruthy()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0]?.[1]?.body).toEqual({ action: 'get-steam', params: { root: 'D:/Workshop' } })

    rpc.mockResolvedValueOnce({ ok: true, root: 'D:/Workshop', version: 1, items: [] } as never)
    fireEvent.click(within(alert).getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(rpc.mock.calls[1]?.[1]?.body).toEqual({ action: 'get-steam', params: { root: 'D:/Workshop' } })
  })

  it('maps rejected transport errors to stable codes without exposing secrets', async () => {
    rpc.mockRejectedValueOnce(new Error('HTTP 429 token=secret Bearer abc.def'))
    mountGallery({ locale: 'en', steamRoot: 'D:/Workshop' })
    fireEvent.click(document.querySelector('[data-prism-wallpaper-gallery-filter="steam"]')!)

    const alert = await screen.findByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('rate_limited')
    expect(alert.textContent).toContain('Connection failed.')
    expect(alert.textContent).not.toContain('secret')
    expect(alert.textContent).not.toContain('Bearer')
  })

  it('dismisses the card and preserves the Workshop controls state', async () => {
    rpc.mockResolvedValueOnce({ ok: false, code: 'invalid_response' } as never)
    mountGallery({ locale: 'en', steamRoot: 'D:/Workshop', steamFilter: 'scene' })
    fireEvent.click(document.querySelector('[data-prism-wallpaper-gallery-filter="scene"]')!)

    const alert = await screen.findByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('invalid_response')
    expect(document.querySelector('[data-prism-workshop-controls]')).toBeTruthy()
    fireEvent.click(within(alert).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.querySelector('[data-prism-workshop-error]')).toBeNull()
    expect(document.querySelector('[data-prism-workshop-controls]')).toBeTruthy()
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
