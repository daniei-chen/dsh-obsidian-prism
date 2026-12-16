import { describe, expect, it } from 'vitest'
import {
  THOUGHT_LANGUAGE_CODES,
  TOOL_STEP_VERB_KEYS,
  TOOL_STEP_VERB_LOCALES,
  classifyThoughtFailureReason,
  isAlreadyTargetLanguage,
  isThoughtLabelCandidate,
  lookupStaticToolVerb,
  planMachineTranslation,
  restoreMachineSegment,
  sanitizeThoughtFailureDetail,
} from '../src/theme/shared/thought-language.ts'

describe('thought language planning', () => {
  it('separates Simplified and Traditional Chinese targets', () => {
    const simplified = '这是已经翻译好的中文段落。'
    const traditional = '這是已經翻譯好的繁體中文段落。'

    expect(isAlreadyTargetLanguage(simplified, 'zh-CN')).toBe(true)
    expect(isAlreadyTargetLanguage(simplified, 'zh-TW')).toBe(false)
    expect(isAlreadyTargetLanguage(traditional, 'zh-TW')).toBe(true)
    expect(isAlreadyTargetLanguage(traditional, 'zh-CN')).toBe(false)
  })

  it('ignores inline code, fences, URLs, and paths when classifying prose', () => {
    const source = [
      '这是目标语言的说明，参考 `const message = "Inspect before editing"`。',
      '',
      '```ts',
      'const value = "Translate this code?"',
      '```',
      '',
      'https://example.test/docs/start',
      '',
      'src/app.ts:42',
    ].join('\n')

    expect(isAlreadyTargetLanguage(source, 'zh-CN')).toBe(true)
    const plan = planMachineTranslation(source, 'zh-CN')
    expect(plan.hasTranslatableProse).toBe(false)
    expect(plan.segments.every(segment => segment.kind === 'preserve')).toBe(true)
    expect(plan.segments.map(segment => segment.text).join('')).toBe(source)
  })

  it('preserves target paragraphs, fences, and inline code in mixed machine text', () => {
    const source = [
      '这是目标段落。',
      '',
      'Inspect `src/app.ts` before editing.',
      '',
      '~~~ts',
      'const value = "Inspect before editing"',
      '~~~',
      '',
      '这是最后的目标段落。',
    ].join('\n')
    const plan = planMachineTranslation(source, 'zh-CN')

    expect(plan.hasTranslatableProse).toBe(true)
    expect(plan.segments.map(segment => segment.text).join('')).toBe(source)
    const translatable = plan.segments.filter(segment => segment.kind === 'translate')
    expect(translatable).toHaveLength(1)
    const paragraph = translatable[0]!
    expect(paragraph.masked).not.toContain('src/app.ts')
    expect(paragraph.masked).not.toContain('`')
    expect(paragraph.inlineCode).toEqual(['`src/app.ts`'])

    const translated = paragraph.masked
      .replace('Inspect', '检查')
      .replace('before editing', '编辑前')
    expect(restoreMachineSegment(paragraph, translated)).toBe('检查 `src/app.ts` 编辑前.')
  })

  it('falls back to the exact source paragraph if a provider drops an inline-code token', () => {
    const source = 'Inspect `src/app.ts` before editing.'
    const plan = planMachineTranslation(source, 'zh-CN')
    const paragraph = plan.segments.find(segment => segment.kind === 'translate')
    expect(paragraph?.kind).toBe('translate')
    if (paragraph?.kind !== 'translate') return

    expect(restoreMachineSegment(paragraph, '检查 src/app.ts 编辑前。')).toBe(source)
  })

  it('maps all 24 standalone tool-step verbs across nine languages without collapsing zh-CN and zh-TW', () => {
    expect(TOOL_STEP_VERB_KEYS).toHaveLength(24)
    expect(THOUGHT_LANGUAGE_CODES).toHaveLength(9)
    for (const locale of THOUGHT_LANGUAGE_CODES) {
      const values = TOOL_STEP_VERB_LOCALES[locale]
      expect(values).toHaveLength(TOOL_STEP_VERB_KEYS.length)
      expect(values.every(value => value.trim() !== '')).toBe(true)
    }

    expect(lookupStaticToolVerb('Searched', 'zh-CN')).toBe('已搜索')
    expect(lookupStaticToolVerb('Searched', 'zh-TW')).toBe('已搜尋')
    expect(lookupStaticToolVerb('Running', 'ja')).toBe('実行中')
    expect(lookupStaticToolVerb('Running', 'ko')).toBe('실행 중')
    expect(lookupStaticToolVerb('Ran', 'es')).toBe('Ejecutado')
    expect(lookupStaticToolVerb('Edited', 'fr')).toBe('Modifié')
    expect(lookupStaticToolVerb('Deleted', 'de')).toBe('Gelöscht')
    expect(lookupStaticToolVerb('Waiting', 'tr')).toBe('Bekleniyor')
    expect(lookupStaticToolVerb('  sEaRcHeD  ', 'zh-tw')).toBe('已搜尋')
    expect(lookupStaticToolVerb('Canceled', 'turkce')).toBe('İptal edildi')

    expect(lookupStaticToolVerb('Searched', 'en')).toBeNull()
    expect(lookupStaticToolVerb('Searched', 'auto')).toBeNull()
    expect(lookupStaticToolVerb('Searched', 'xx-YY')).toBeNull()
    expect(lookupStaticToolVerb('Read src/app.ts', 'zh-CN')).toBeNull()
    expect(lookupStaticToolVerb('UnknownVerb', 'zh-CN')).toBeNull()
    expect(lookupStaticToolVerb('Ra', 'zh-CN')).toBeNull()
    expect(lookupStaticToolVerb('RunningToolLonger', 'zh-CN')).toBeNull()
    expect(lookupStaticToolVerb('已搜索', 'zh-CN')).toBeNull()
  })

  it('filters non-prose labels and keeps Simplified and Traditional Chinese targets separate', () => {
    expect(isThoughtLabelCandidate('Just now', 'title', 'zh-CN')).toBe(false)
    expect(isThoughtLabelCandidate('src/app.ts', 'toolSummary', 'zh-CN')).toBe(false)
    expect(isThoughtLabelCandidate('https://example.test/docs', 'title', 'zh-CN')).toBe(false)
    expect(isThoughtLabelCandidate('HTTP 500', 'toolSummary', 'zh-CN')).toBe(false)
    expect(isThoughtLabelCandidate('fix-windows-ads', 'toolSummary', 'zh-CN')).toBe(false)
    expect(isThoughtLabelCandidate('__OPID_0__', 'toolSummary', 'zh-CN')).toBe(false)
    expect(isThoughtLabelCandidate('这是已翻译的摘要', 'toolSummary', 'zh-CN')).toBe(false)
    expect(isThoughtLabelCandidate('這是已翻譯的摘要', 'toolSummary', 'zh-TW')).toBe(false)
    expect(isThoughtLabelCandidate('这是已翻译的摘要', 'toolSummary', 'zh-TW')).toBe(true)
    expect(isThoughtLabelCandidate('這是已翻譯的摘要', 'toolSummary', 'zh-CN')).toBe(true)
    expect(isThoughtLabelCandidate('Inspect workspace files', 'toolSummary', 'zh-CN')).toBe(true)
    expect(isThoughtLabelCandidate('Fix Windows ADS', 'title', 'zh-CN')).toBe(true)
    expect(isThoughtLabelCandidate('Title', 'toolSummary', 'zh-CN')).toBe(true)
    expect(isThoughtLabelCandidate('Title', 'toolSummary', 'en')).toBe(false)
    expect(isThoughtLabelCandidate('x'.repeat(281), 'toolSummary', 'zh-CN')).toBe(false)
  })

  it('classifies failures and redacts details using the first non-empty error field', () => {
    expect(classifyThoughtFailureReason({ detail: 'ignored', error: '', message: 'request timed out' }, 'machine'))
      .toBe('timeout')
    expect(classifyThoughtFailureReason({ detail: '', error: 'Machine translate rate-limited (HTTP 429)' }, 'machine'))
      .toBe('mt_ratelimit')
    expect(classifyThoughtFailureReason({ code: 'MT_RATE_LIMITED' }, 'machine')).toBe('mt_ratelimit')
    expect(classifyThoughtFailureReason({ code: 'INSECURE_HTTP' }, 'ai')).toBe('insecure_http')
    expect(sanitizeThoughtFailureDetail({
      detail: '',
      error: 'SOCKS5 CONNECT failed via https://user:pass123@proxy.example',
      message: 'ignored fallback',
    })).toBe('SOCKS5 CONNECT failed via https://***REDACTED***@proxy.example')
  })
})
