// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Upstream behavior: Copyright (C) 2026 RMvdesi / Obsidian Prism.
// https://github.com/RMvdesi/obsidian-prism, pinned beta.10 i18n-core.js.
// Modified 2026-12-12: verify native theme alias normalization and owner boundaries.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import review from '../docs/upstream-evidence/i18n-core-review.json'
import { PRISM_LOCALE_CODES, PRISM_LOCALES, resolvePrismLocale, translatePrism } from '../src/theme/shared/i18n.ts'
import { HostI18nRuntime } from '../src/theme/client/runtime/host-i18n.ts'

type Locale = typeof PRISM_LOCALE_CODES[number]
interface UpstreamCore {
  SUPPORTED_LANG_IDS: readonly Locale[]
  LANG_OPTIONS: readonly { id: Locale; label: string; htmlLang: string; intl: string }[]
  normalizeLanguage: (language: unknown, fallback?: string) => string
  intlLocale: (language: unknown) => string
  htmlLangAttr: (language: unknown) => string
  isCjkLanguage: (language: unknown) => boolean
  formatDuration: (text: unknown, units?: Record<string, unknown> | null) => string | null
  createDomTranslator: (...args: unknown[]) => null
}

const root = process.cwd()
const fixture = resolve(root, process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit', 'i18n-core.js')
const fixturePresent = existsSync(fixture)
const requireFixture = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const PINNED_SHA256 = '5a29b88b47f8599a32360b7efe7bde1588802ea5472d6e7daaf76f7d794fa68b'
const EXPORTS = ['SUPPORTED_LANG_IDS', 'LANG_OPTIONS', 'normalizeLanguage', 'intlLocale',
  'htmlLangAttr', 'isCjkLanguage', 'formatDuration', 'createDomTranslator']
const sha256 = (source: string) => createHash('sha256').update(source).digest('hex')
const THEME_ALIASES: [Locale, string[]][] = [
  ['en', ['english', 'EN_us.UTF-8@legacy']],
  ['ja', ['jp', 'japanese', 'JA_jp.UTF-8']],
  ['ko', ['kr', 'korean', 'KO_kr@legacy']],
  ['es', ['spanish', 'español', 'espanol', 'ES_ar.UTF-8']],
  ['fr', ['french', 'français', 'francais', 'FR_ca@legacy']],
  ['de', ['german', 'deutsch', 'DE_at.UTF-8']],
  ['tr', ['turkish', 'türkçe', 'turkce', 'TR_tr@legacy']],
  ['zh-CN', ['yue', 'yue-HK', 'yue_Hant_HK', 'zh-yue', 'Cantonese', 'traditional-cantonese',
    'zh-Hans-CN', 'zh-SG', 'zh-Hantish', ' ZH_cn.UTF-8@legacy ']],
  ['zh-TW', ['zh_HK', 'zh-HK-x-private', 'zh-MO', 'zh_MO.UTF-8', 'zh-MO-x-private', 'zh_TW',
    'zh-TW-x-private', 'zh-Hant', 'zh-Hant-HK', 'tw', 'hant']],
]

describe('i18n core review evidence and native theme normalization', () => {
  it('assigns every pinned line to one segment and records the native normalization fix', () => {
    expect(review.completeParity).toBe(false)
    expect(review.upstream).toMatchObject({
      commit: '6a8919dd41ee5db907692d79cbf7094f18787456', file: 'i18n-core.js',
      lines: 122, sha256: PINNED_SHA256,
    })
    let nextLine = 1
    for (const segment of review.segments) {
      expect(segment.startLine).toBe(nextLine)
      expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
      expect(segment.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(segment.mapping.length).toBeGreaterThan(50)
      for (const file of segment.nativeFiles) expect(existsSync(resolve(root, file)), file).toBe(true)
      nextLine = segment.endLine + 1
    }
    expect(nextLine).toBe(123)
    expect(review.segments.find(segment => segment.id === 'normalization-and-aliases')?.status).toBe('adapted-with-differences')
    expect(review.segments.find(segment => segment.id === 'disabled-dom-translator')?.status).toBe('native-owned')
    expect(review.remainingReview).toEqual([])
    expect(review.attribution.notices).toEqual(['NOTICE.upstream', 'THIRD_PARTY_NOTICES.md'])
  })

  it('retains the nine native dictionaries, canonical IDs and automatic host fallback', () => {
    expect(PRISM_LOCALE_CODES).toEqual(['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr'])
    expect(Object.keys(PRISM_LOCALES)).toEqual([...PRISM_LOCALE_CODES])
    for (const locale of PRISM_LOCALE_CODES) {
      expect(resolvePrismLocale(locale)).toBe(locale)
      expect(resolvePrismLocale('auto', locale)).toBe(locale)
    }
    expect(resolvePrismLocale('auto')).toBe('en')
    expect(resolvePrismLocale('auto', 'unsupported')).toBe('en')
    expect(resolvePrismLocale('fr', 'zh-CN')).toBe('fr')
  })

  it.each(THEME_ALIASES)('resolves native %s theme aliases for explicit and automatic language selection', (expected, inputs) => {
    for (const input of inputs) {
      const actual = resolvePrismLocale(input, 'de-DE')
      expect(actual, input).toBe(expected)
      expect(resolvePrismLocale('auto', input), `auto: ${input}`).toBe(expected)
      expect(translatePrism(actual, 'presetUltra'), input).toBe(PRISM_LOCALES[expected].presetUltra)
    }
  })

  it('uses English for unknown/empty aliases instead of matching unrelated word prefixes', () => {
    for (const input of ['', '  ', '_', '.UTF-8', '@legacy', 'pt-BR', 'unsupported',
      'jargon', 'japaneseish', 'kotlin', 'esperanto', 'friend', 'deeper', 'trouble', 'enough']) {
      expect(resolvePrismLocale(input, 'zh_TW'), input).toBe('en')
      expect(resolvePrismLocale('auto', input), `auto: ${input}`).toBe('en')
    }
    expect(resolvePrismLocale('auto')).toBe('en')
    expect(resolvePrismLocale('jp', 'kr')).toBe('ja')
    expect(resolvePrismLocale('auto', 'kr')).toBe('ko')
  })

  it('resolves theme aliases without changing native chrome, document language or observation ownership', () => {
    const previousBody = [...document.body.childNodes]
    const htmlAttributes = [...document.documentElement.attributes].map(attr => [attr.name, attr.value])
    const button = document.createElement('button')
    button.textContent = 'Settings'
    button.title = 'Open Settings'
    document.body.replaceChildren(button)
    const text = button.firstChild
    const native = new HostI18nRuntime(document)
    const observer = vi.spyOn(window.MutationObserver.prototype, 'observe')
    try {
      for (const [expected, inputs] of THEME_ALIASES) {
        for (const input of inputs) expect(resolvePrismLocale('auto', input)).toBe(expected)
      }
      expect(native.isActive()).toBe(false)
      expect(observer).not.toHaveBeenCalled()
      expect(button.firstChild).toBe(text)
      expect(button.textContent).toBe('Settings')
      expect(button.title).toBe('Open Settings')
      expect([...document.documentElement.attributes].map(attr => [attr.name, attr.value])).toEqual(htmlAttributes)
    } finally {
      native.destroy()
      observer.mockRestore()
      document.body.replaceChildren(...previousBody)
    }
  })
})

// A missing ignored fixture is an explicit skip, never a silently passing oracle test.
describe.skipIf(!fixturePresent && !requireFixture)('pinned beta.10 i18n oracle (bounded parity)', () => {
  let source: string
  let core: UpstreamCore

  beforeAll(() => {
    if (!fixturePresent) throw new Error(`Pinned i18n source required: ${fixture}`)
    source = readFileSync(fixture, 'utf8')
    expect(sha256(source), 'Verify pinned bytes before executing the fixture').toBe(PINNED_SHA256)
    const module = { exports: {} as UpstreamCore }
    runInNewContext(source, { module }, { timeout: 1000, filename: 'pinned-i18n-core.js' })
    core = module.exports
  })

  it('checks exact source segments and the CommonJS/browser export boundary', () => {
    const lines = source.trimEnd().split('\n')
    expect(lines).toHaveLength(review.upstream.lines)
    for (const segment of review.segments) {
      expect(sha256(lines.slice(segment.startLine - 1, segment.endLine).join('\n')), segment.id).toBe(segment.sha256)
    }
    expect(Object.keys(core)).toEqual(EXPORTS)
    const sandbox: { __agCsI18nCore?: UpstreamCore } = {}
    runInNewContext(source, sandbox, { timeout: 1000 })
    expect(Object.keys(sandbox)).toEqual(['__agCsI18nCore'])
    expect(Object.keys(sandbox.__agCsI18nCore!)).toEqual(EXPORTS)
    expect(sandbox.__agCsI18nCore!.SUPPORTED_LANG_IDS).toEqual(core.SUPPORTED_LANG_IDS)
  })

  it('matches native canonical IDs and pins language labels, HTML/Intl tags and CJK membership', () => {
    expect(core.SUPPORTED_LANG_IDS).toEqual([...PRISM_LOCALE_CODES])
    expect(Object.isFrozen(core.SUPPORTED_LANG_IDS)).toBe(true)
    expect(Object.isFrozen(core.LANG_OPTIONS)).toBe(true)
    const metadata = [
      ['zh-CN', '简体中文', 'zh-CN', true], ['zh-TW', '繁體中文', 'zh-TW', true],
      ['en', 'English', 'en-US', false], ['ja', '日本語', 'ja-JP', true],
      ['ko', '한국어', 'ko-KR', true], ['es', 'Español', 'es-ES', false],
      ['fr', 'Français', 'fr-FR', false], ['de', 'Deutsch', 'de-DE', false],
      ['tr', 'Türkçe', 'tr-TR', false],
    ] as const
    expect(core.LANG_OPTIONS).toEqual(metadata.map(([id, label, intl]) => ({ id, label, htmlLang: id, intl })))
    for (const [id, , intl, cjk] of metadata) {
      expect(core.normalizeLanguage(id)).toBe(resolvePrismLocale(id))
      expect(core.htmlLangAttr(id)).toBe(id)
      expect(core.intlLocale(id)).toBe(intl)
      expect(core.isCjkLanguage(id)).toBe(cjk)
    }
  })

  it.each([
    ['zh', 'zh-CN'], ['zh-CN', 'zh-CN'], ['zh-Hans', 'zh-CN'], ['yue', 'zh-CN'], ['zh-yue', 'zh-CN'],
    ['zh-TW', 'zh-TW'], ['zh-HK', 'zh-TW'], ['zh-Hant', 'zh-TW'],
    ['en-US', 'en'], ['ja-JP', 'ja'], ['ko-KR', 'ko'], ['es-MX', 'es'],
    ['fr-CA', 'fr'], ['de-AT', 'de'], ['tr-TR', 'tr'], ['  FR-ca  ', 'fr'],
  ])('matches the existing native supported tag %s -> %s', (input, expected) => {
    expect(core.normalizeLanguage(input, 'en')).toBe(expected)
    expect(resolvePrismLocale(input)).toBe(expected)
    expect(resolvePrismLocale('auto', input)).toBe(expected)
  })

  it('aligns actual native theme aliases with the pinned upstream normalizer and English fallback', () => {
    for (const [expected, inputs] of THEME_ALIASES) {
      for (const input of inputs) {
        expect(core.normalizeLanguage(input, 'en'), input).toBe(expected)
        expect(resolvePrismLocale(input), input).toBe(core.normalizeLanguage(input, 'en'))
        expect(resolvePrismLocale('auto', input), `auto: ${input}`).toBe(expected)
        expect(core.htmlLangAttr(input), input).toBe(expected)
        expect(core.intlLocale(input), input).toBe(core.intlLocale(expected))
        expect(core.isCjkLanguage(input), input).toBe(['zh-CN', 'zh-TW', 'ja', 'ko'].includes(expected))
      }
    }
    for (const observation of review.nativeResolverSnapshot.observations) {
      expect(core.normalizeLanguage(observation.input, 'en'), observation.input).toBe(observation.upstream)
      expect(resolvePrismLocale(observation.input), observation.input).toBe(observation.upstream)
    }
  })

  it('preserves boolean migration, unvalidated caller fallback and the native auto distinction', () => {
    expect(core.normalizeLanguage(true, 'fr')).toBe('zh-CN')
    expect(core.normalizeLanguage(false, 'fr')).toBe('en')
    for (const input of [undefined, null, 0, 42, {}, [], '', '  ', '.UTF-8', '@legacy', 'pt-BR',
      'auto', 'jargon', 'kotlin', 'esperanto', 'trouble', 'enough']) {
      expect(core.normalizeLanguage(input)).toBe('zh-CN')
      expect(core.normalizeLanguage(input, 'en')).toBe('en')
      expect(core.normalizeLanguage(input, 'caller-fallback')).toBe('caller-fallback')
      expect(core.normalizeLanguage(input, '')).toBe('')
    }
    expect(core.intlLocale('unsupported')).toBe('zh-CN')
    expect(core.htmlLangAttr('unsupported')).toBe('zh-CN')
    expect(core.isCjkLanguage('unsupported')).toBe(true)
    expect(core.normalizeLanguage('auto', 'en')).toBe('en')
    expect(resolvePrismLocale('auto', 'ja-JP')).toBe('ja')
  })

  it('preserves every duration token spelling and singular dictionary fallback', () => {
    const spellings = [
      ['month', 'months', 'mo'], ['week', 'weeks', 'w'], ['day', 'days', 'd'],
      ['hour', 'hours', 'h'], ['minute', 'minutes', 'min', 'mins', 'm'],
      ['second', 'seconds', 'sec', 'secs', 's'], ['year', 'years', 'y'],
    ]
    for (const tokens of spellings) {
      for (const token of tokens) {
        const singular = token.replace(/s$/, '')
        expect(core.formatDuration(`007 ${token}`, { [singular]: `[${singular}]` }), token).toBe(`007[${singular}]`)
      }
    }
    expect(core.formatDuration('2 hours', { hours: 'plural', hour: 'singular' })).toBe('2plural')
    expect(core.formatDuration('2 hours', { hours: '', hour: 'singular' })).toBe('2singular')
    expect(core.formatDuration('2 hours', { hours: '', hour: '' })).toBe('2hours')
    expect(core.formatDuration('2 hours', {})).toBe('2hours')
  })

  it('retains whole-input duration validation, separators, digit strings and singleMin scope', () => {
    const units = { h: 'H', m: 'M', s: 'S', minute: 'MIN', singleMin: 'single', joiner: ' / ' }
    expect(core.formatDuration('1h, 02m AND 003s', units)).toBe('1H / 02M / 003S')
    expect(core.formatDuration('1h\n2m', units)).toBe('1H / 2M')
    expect(core.formatDuration('and, 04m, and', units)).toBe('04single')
    expect(core.formatDuration('04 minutes', units)).toBe('04MIN')
    expect(core.formatDuration('04 mins', { ...units, min: 'short' })).toBe('04short')
    expect(core.formatDuration('04m', { m: 'M', singleMin: '' })).toBe('04M')
    expect(core.formatDuration('1h 2m', { h: 'H', m: 'M', joiner: 7 })).toBe('1H2M')
    expect(core.formatDuration('0s', units)).toBe('0S')
    expect(core.formatDuration({ toString: () => '3s' }, units)).toBe('3S')
    for (const input of [undefined, null, false, 0, '', ' ', 'now', 'and', '1H', '1 Hour', '1h2m',
      '-1h', '+1h', '1.5h', '１h', '1h remaining', 'Worked for 4m 12s', '1h & 2m', '1ms', '1h / 2m']) {
      expect(core.formatDuration(input, units), String(input)).toBeNull()
    }
    expect(core.formatDuration('1h')).toBeNull()
    expect(core.formatDuration('1h', null)).toBeNull()
    for (let pass = 0; pass < 3; pass++) {
      expect(core.formatDuration('1h 2m', units)).toBe('1H / 2M')
      expect(core.formatDuration('invalid 1h', units)).toBeNull()
      expect(core.formatDuration('3m', units)).toBe('3single')
    }
  })

  it('keeps the upstream DOM factory inert while the native runtime retains its independent lifecycle', () => {
    const blocked = new Proxy({}, { get() { throw new Error('The no-op must not inspect its arguments') } })
    const sandbox: { __agCsI18nCore?: UpstreamCore } = {}
    for (const name of ['document', 'MutationObserver', 'setTimeout', 'setInterval', 'requestAnimationFrame']) {
      Object.defineProperty(sandbox, name, { get() { throw new Error(`Unexpected upstream DOM ownership: ${name}`) } })
    }
    runInNewContext(source, sandbox, { timeout: 1000 })
    expect(sandbox.__agCsI18nCore!.createDomTranslator(blocked)).toBeNull()

    const previousBody = [...document.body.childNodes]
    const htmlAttributes = [...document.documentElement.attributes].map(attr => [attr.name, attr.value])
    const button = document.createElement('button')
    button.textContent = 'Settings'
    button.title = 'Open Settings'
    const prose = document.createElement('article')
    prose.setAttribute('data-assistant-markdown', '')
    prose.textContent = 'Settings'
    document.body.replaceChildren(button, prose)
    const native = new HostI18nRuntime(document)
    const resolveBundle = vi.fn(() => { throw new Error('No locale bundle should be requested') })
    const observer = vi.spyOn(window.MutationObserver.prototype, 'observe')
    try {
      expect(core.createDomTranslator(resolveBundle, document)).toBeNull()
      expect(resolveBundle).not.toHaveBeenCalled()
      expect(observer).not.toHaveBeenCalled()
      expect(button.textContent).toBe('Settings')
      expect(button.title).toBe('Open Settings')
      expect(native.isActive()).toBe(false)
      native.configure('off', 'zh-CN')
      expect(button.textContent).toBe('Settings')
      native.configure('on', 'en')
      expect(native.isActive()).toBe(true)
      expect(button.textContent).toBe('设置')
      expect(button.title).toBe('打开设置')
      expect(prose.textContent).toBe('Settings')
      expect([...document.documentElement.attributes].map(attr => [attr.name, attr.value])).toEqual(htmlAttributes)
      native.destroy()
      expect(button.textContent).toBe('Settings')
      expect(button.title).toBe('Open Settings')
    } finally {
      native.destroy()
      observer.mockRestore()
      document.body.replaceChildren(...previousBody)
    }
  })
})
