/**
 * Pure language and structure planning for thought translation.
 *
 * The host remains authoritative for network requests and caches. This module
 * only classifies prose and describes which source ranges may be sent to a
 * translation engine, while preserving exact surrounding text.
 */

/** Canonical thought-translation target languages. */
export const THOUGHT_LANGUAGE_CODES = [
  'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr',
] as const

/** Canonical thought-translation target language. */
export type ThoughtLanguageCode = typeof THOUGHT_LANGUAGE_CODES[number]

/** Antigravity tool-step action verbs translated synchronously without an RPC. */
export const TOOL_STEP_VERB_KEYS = Object.freeze([
  'Analyzed', 'Searched', 'Ran', 'Running', 'Edited', 'Viewed', 'Explored',
  'Created', 'Updated', 'Deleted', 'Listed', 'Checked', 'Read', 'Killed',
  'Posted', 'Waiting', 'Asking', 'Spawned', 'Spawning', 'Wrote', 'Fetched',
  'Stopped', 'Cancelled', 'Canceled',
] as const)

/**
 * Static tool-step verb copy for all nine target languages, in
 * {@link TOOL_STEP_VERB_KEYS} order. English contains the identity mapping so
 * callers can audit all languages from one table.
 */
export const TOOL_STEP_VERB_LOCALES: Readonly<Record<ThoughtLanguageCode, readonly string[]>> = Object.freeze({
  'zh-CN': Object.freeze([
    '已分析', '已搜索', '已运行', '正在运行', '已编辑', '已查看', '已探索',
    '已创建', '已更新', '已删除', '已列出', '已检查', '已读取', '已终止',
    '已发布', '等待中', '正在询问', '已派生', '正在派生', '已写入', '已获取',
    '已停止', '已取消', '已取消',
  ]),
  'zh-TW': Object.freeze([
    '已分析', '已搜尋', '已執行', '執行中', '已編輯', '已檢視', '已探索',
    '已建立', '已更新', '已刪除', '已列出', '已檢查', '已讀取', '已終止',
    '已發佈', '等待中', '正在詢問', '已派生', '正在派生', '已寫入', '已取得',
    '已停止', '已取消', '已取消',
  ]),
  en: Object.freeze([
    'Analyzed', 'Searched', 'Ran', 'Running', 'Edited', 'Viewed', 'Explored',
    'Created', 'Updated', 'Deleted', 'Listed', 'Checked', 'Read', 'Killed',
    'Posted', 'Waiting', 'Asking', 'Spawned', 'Spawning', 'Wrote', 'Fetched',
    'Stopped', 'Cancelled', 'Canceled',
  ]),
  ja: Object.freeze([
    '分析済み', '検索済み', '実行済み', '実行中', '編集済み', '閲覧済み', '探索済み',
    '作成済み', '更新済み', '削除済み', '一覧取得', '確認済み', '読込済み', '終了済み',
    '投稿済み', '待機中', '質問中', '生成済み', '生成中', '書込済み', '取得済み',
    '停止済み', 'キャンセル済', 'キャンセル済',
  ]),
  ko: Object.freeze([
    '분석함', '검색함', '실행함', '실행 중', '편집함', '조회함', '탐색함',
    '생성함', '업데이트함', '삭제함', '목록 조회', '확인함', '읽음', '종료함',
    '게시함', '대기 중', '질문 중', '생성됨', '생성 중', '작성됨', '가져옴',
    '중지됨', '취소됨', '취소됨',
  ]),
  es: Object.freeze([
    'Analizado', 'Buscado', 'Ejecutado', 'Ejecutando', 'Editado', 'Visto', 'Explorado',
    'Creado', 'Actualizado', 'Eliminado', 'Listado', 'Verificado', 'Leído', 'Detenido',
    'Publicado', 'Esperando', 'Preguntando', 'Iniciado', 'Iniciando', 'Escrito', 'Obtenido',
    'Detenido', 'Cancelado', 'Cancelado',
  ]),
  fr: Object.freeze([
    'Analysé', 'Recherché', 'Exécuté', 'Exécution', 'Modifié', 'Consulté', 'Exploré',
    'Créé', 'Mis à jour', 'Supprimé', 'Listé', 'Vérifié', 'Lu', 'Arrêté',
    'Publié', 'En attente', 'Demande', 'Lancé', 'Lancement', 'Écrit', 'Récupéré',
    'Arrêté', 'Annulé', 'Annulé',
  ]),
  de: Object.freeze([
    'Analysiert', 'Gesucht', 'Ausgeführt', 'Läuft', 'Bearbeitet', 'Angesehen', 'Erkundet',
    'Erstellt', 'Aktualisiert', 'Gelöscht', 'Aufgelistet', 'Geprüft', 'Gelesen', 'Beendet',
    'Gepostet', 'Wartet', 'Fragt', 'Gestartet', 'Wird gestartet', 'Geschrieben', 'Abgerufen',
    'Gestoppt', 'Abgebrochen', 'Abgebrochen',
  ]),
  tr: Object.freeze([
    'İncelendi', 'Arandı', 'Çalıştırıldı', 'Çalışıyor', 'Düzenlendi', 'Görüntülendi', 'Keşfedildi',
    'Oluşturuldu', 'Güncellendi', 'Silindi', 'Listelendi', 'Kontrol edildi', 'Okundu', 'Sonlandırıldı',
    'Gönderildi', 'Bekleniyor', 'Soruluyor', 'Başlatıldı', 'Başlatılıyor', 'Yazıldı', 'Alındı',
    'Durduruldu', 'İptal edildi', 'İptal edildi',
  ]),
})

/** Source range that must be emitted unchanged. */
export interface ThoughtMachinePreserveSegment {
  kind: 'preserve'
  text: string
}

/** Foreign prose paragraph prepared for machine translation. */
export interface ThoughtMachineTranslateSegment {
  kind: 'translate'
  /** Exact source paragraph, used for lossless fallback. */
  text: string
  /** Leading whitespace preserved outside the provider request. */
  prefix: string
  /** Trailing whitespace preserved outside the provider request. */
  suffix: string
  /** Trimmed paragraph with inline code replaced by placeholders. */
  masked: string
  /** Private placeholder prefix chosen to avoid source collisions. */
  tokenPrefix: string
  /** Exact protected inline spans (code, structure, files, URLs) in placeholder order. */
  inlineCode: readonly string[]
}

/** Ordered, losslessly concatenated machine-translation plan segment. */
export type ThoughtMachineSegment =
  | ThoughtMachinePreserveSegment
  | ThoughtMachineTranslateSegment

/** Classified, user-facing failure categories for thought translation. */
export type ThoughtFailureReason =
  | 'proxy'
  | 'ratelimit'
  | 'mt_ratelimit'
  | 'auth'
  | 'timeout'
  | 'offline'
  | 'insecure_http'
  | 'generic'

/** Shape accepted from a host RPC error or a client-side request exception. */
export interface ThoughtFailureLike {
  error?: unknown
  message?: unknown
  detail?: unknown
  reason?: unknown
  code?: unknown
  status?: unknown
  offline?: unknown
  timeout?: unknown
}

/** Machine-mode plan covering the complete source text in order. */
export interface ThoughtMachinePlan {
  segments: ThoughtMachineSegment[]
  hasTranslatableProse: boolean
}

interface InlineCodeSpan {
  start: number
  end: number
}

interface FencedRange {
  start: number
  end: number
}

interface LanguageCues {
  strong: ReadonlySet<string>
  weak: ReadonlySet<string>
}

interface ProtectedSpan {
  start: number
  end: number
}

const HAN_RE = /[\u3400-\u4DBF\u4E00-\u9FFF]/g
const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]/g
const HANGUL_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/g
const LATIN_CHAR_RE = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/g
const LATIN_WORD_RE = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]{2,}/g

const SIMPLIFIED_TRADITIONAL_PAIRS = [
  ['这', '這'], ['们', '們'], ['说', '說'], ['时', '時'], ['来', '來'], ['对', '對'],
  ['国', '國'], ['发', '發'], ['后', '後'], ['里', '裡'], ['现', '現'], ['经', '經'],
  ['与', '與'], ['为', '為'], ['个', '個'], ['问', '問'], ['进', '進'], ['还', '還'],
  ['学', '學'], ['开', '開'], ['无', '無'], ['实', '實'], ['长', '長'], ['将', '將'],
  ['应', '應'], ['见', '見'], ['样', '樣'], ['从', '從'], ['过', '過'], ['动', '動'],
  ['两', '兩'], ['体', '體'], ['关', '關'], ['机', '機'], ['当', '當'], ['么', '麼'],
  ['没', '沒'], ['简', '簡'], ['语', '語'], ['译', '譯'], ['检', '檢'], ['书', '書'],
  ['车', '車'], ['门', '門'], ['东', '東'], ['吗', '嗎'], ['买', '買'], ['卖', '賣'],
  ['头', '頭'], ['画', '畫'], ['听', '聽'], ['写', '寫'], ['认', '認'], ['识', '識'],
  ['让', '讓'], ['给', '給'], ['带', '帶'], ['点', '點'], ['边', '邊'], ['变', '變'],
  ['处', '處'], ['条', '條'], ['务', '務'], ['业', '業'], ['种', '種'], ['标', '標'],
  ['题', '題'], ['档', '檔'], ['读', '讀'], ['输', '輸'], ['转', '轉'], ['换', '換'],
  ['误', '誤'], ['码', '碼'], ['线', '線'], ['编', '編'], ['辑', '輯'], ['试', '試'],
  ['运', '運'], ['闭', '閉'], ['华', '華'], ['历', '歷'], ['归', '歸'], ['观', '觀'],
  ['规', '規'], ['视', '視'], ['觉', '覺'], ['亲', '親'], ['爱', '愛'], ['风', '風'],
  ['飞', '飛'], ['马', '馬'], ['鱼', '魚'], ['鸟', '鳥'], ['龙', '龍'],
] as const

const SIMPLIFIED_HAN: ReadonlySet<string> = new Set(
  SIMPLIFIED_TRADITIONAL_PAIRS.map(([simplified]) => simplified),
)
const TRADITIONAL_HAN: ReadonlySet<string> = new Set(
  SIMPLIFIED_TRADITIONAL_PAIRS.map(([, traditional]) => traditional),
)

const LATIN_CUES: Readonly<Record<'es' | 'fr' | 'de' | 'tr', LanguageCues>> = {
  es: {
    strong: new Set([
      'archivo', 'archivos', 'código', 'revisar', 'editar', 'antes', 'después', 'para',
      'por', 'con', 'sin', 'hola', 'mundo', 'gracias', 'también', 'está', 'están', 'son',
      'del', 'los', 'las', 'una', 'uno', 'esto', 'esta', 'este', 'fue', 'bueno',
    ]),
    weak: new Set(['el', 'la', 'de', 'que', 'y', 'en', 'al', 'se', 'lo']),
  },
  fr: {
    strong: new Set([
      'fichier', 'fichiers', 'vérifier', 'modifier', 'avant', 'après', 'pour', 'avec',
      'sans', 'les', 'des', 'une', 'dans', 'est', 'sont', 'cette', 'bonjour', 'monde',
      'merci', 'aussi', 'être', 'fait', 'code',
    ]),
    weak: new Set(['le', 'la', 'de', 'du', 'au', 'ce', 'et', 'en', 'un', 'il', 'que']),
  },
  de: {
    strong: new Set([
      'datei', 'dateien', 'prüfen', 'bearbeiten', 'vor', 'nach', 'mit', 'ohne', 'der',
      'die', 'das', 'den', 'dem', 'ein', 'eine', 'und', 'oder', 'ist', 'sind', 'diese',
      'dieser', 'dieses', 'hallo', 'welt', 'danke', 'nicht', 'auf', 'für', 'werden',
    ]),
    weak: new Set(['zu', 'im', 'am', 'in', 'an', 'es', 'sie', 'er']),
  },
  tr: {
    strong: new Set([
      'dosya', 'dosyalar', 'kontrol', 'düzenle', 'önce', 'sonra', 'için', 'ile', 'veya',
      'bir', 'bu', 'şu', 'var', 'yok', 'değil', 'merhaba', 'dünya', 'teşekkürler',
      'olarak', 'gibi', 'kadar', 'kolayca',
    ]),
    weak: new Set(['et', 'de', 'da', 'den', 'dan', 've', 'mi', 'mı', 'ki']),
  },
}

const LABEL_TIME_RE =
  /^(?:just\s+now|now|today|yesterday|tomorrow|last\s+(?:week|month|year)|this\s+(?:week|month|year)|\d+\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mos|month|months|y|yr|yrs|year|years)(?:\s+ago)?|\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?|\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,?\s+\d{4})?)$/i
const LABEL_NUM_SYM_RE = /^[\d\s.,:%$€£¥#+\-/=()[\]{}<>_|\\~`!?'"@^&vV]+$/
const LABEL_PATH_OR_URL_RE =
  /^(?:(?:https?|file|socks5h?):\/\/\S+|[A-Za-z]:[\\/]\S+|(?:~\/|\.\.?\/|\/|\S+\/)\S+|[A-Za-z0-9_][A-Za-z0-9_.-]*\.[A-Za-z][A-Za-z0-9]{0,7}(?:#L\d+(?:-L?\d+)?|:\d+(?:-\d+)?(?::\d+)?)?)$/i
const LABEL_SLUG_RE = /^[A-Za-z0-9]+(?:[-_/][A-Za-z0-9.]+)+$/
const LABEL_IDENTIFIER_RE =
  /^(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*|[A-Za-z_][A-Za-z0-9_]*\(\)|--?[A-Za-z][A-Za-z0-9_-]*(?:=[^\s]+)?)$/
const LABEL_STATUS_RE = /^(?:HTTP\s+\d{3}|(?:status|exit\s+code|exited\s+with\s+(?:exit\s+)?code)\s+-?\d+)$/i
const LABEL_PLACEHOLDER_RE = /__\s*OPID/i

const INLINE_FILE_REF_SOURCE = [
  String.raw`file:\/\/\/[^\s<>"'\x60)\]]+`,
  String.raw`(?:https?|socks5h?):\/\/[^\s<>"'\x60)\]]+`,
  String.raw`[A-Za-z]:[\\/][^\s"'<>|]+`,
  String.raw`(?:\.{1,2}\/|[A-Za-z0-9_.@-]+\/)+[A-Za-z0-9_.@-]+\.[A-Za-z][A-Za-z0-9]{0,7}(?:#L\d+(?:-L?\d+)?|:\d+(?:-\d+)?(?::\d+)?)?`,
  String.raw`\b[A-Za-z0-9_][A-Za-z0-9_.-]*\.(?:tsx?|jsx?|mjs|cjs|json|jsonl|mdx?|txt|py|rs|go|java|kt|rb|php|cs|ya?ml|toml|xml|html?|css|scss|less|sh|ps1|bat|cmd|sql|pdf|png|jpe?g|gif|webp|svg|zip|tar|gz|env|ini|cfg|conf|lock|parquet|sqlite)(?:#L\d+(?:-L?\d+)?|:\d+(?:-\d+)?(?::\d+)?)?\b`,
].join('|')
const INLINE_FILE_REF_RE = new RegExp(INLINE_FILE_REF_SOURCE, 'gi')
const INLINE_FILE_REF_ONLY_RE = new RegExp(`^(?:${INLINE_FILE_REF_SOURCE})$`, 'i')
const MARKDOWN_LINK_RE = /!?\[([^\]\n]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g
const MARKDOWN_BOLD_MARKER_RE = /\*\*([^*\n]+?)\*\*/g
const MARKDOWN_LINE_MARKER_RE = /(^|\n)([ \t]{0,3})(#{1,6}|>|[-*+]|\d{1,3}[.)])([ \t]+)?/g

function isThoughtLanguageCode(value: string): value is ThoughtLanguageCode {
  return (THOUGHT_LANGUAGE_CODES as readonly string[]).includes(value)
}

function normalizeLanguage(targetLanguage: string): ThoughtLanguageCode {
  const raw = String(targetLanguage || '').trim().toLowerCase().replaceAll('_', '-')
  if (/^zh-(?:tw|hk|mo|hant)|^(?:tw|hant)$/.test(raw)) return 'zh-TW'
  if (/^zh(?:\b|-)|^yue(?:\b|-)|cantonese/.test(raw)) return 'zh-CN'
  if (/^en(?:\b|-)|^english$/.test(raw)) return 'en'
  if (/^(?:ja|jp)(?:\b|-)|^japanese$/.test(raw)) return 'ja'
  if (/^(?:ko|kr)(?:\b|-)|^korean$/.test(raw)) return 'ko'
  if (/^es(?:\b|-)|^spanish$/.test(raw)) return 'es'
  if (/^fr(?:\b|-)|^french$/.test(raw)) return 'fr'
  if (/^de(?:\b|-)|^german$/.test(raw)) return 'de'
  if (/^tr(?:\b|-)|^turkish$|^türkçe$|^turkce$/.test(raw)) return 'tr'
  return isThoughtLanguageCode(targetLanguage) ? targetLanguage : 'zh-CN'
}

function normalizeToolVerbLanguage(targetLanguage: string): ThoughtLanguageCode | null {
  const raw = String(targetLanguage || '').trim().toLowerCase().replaceAll('_', '-')
  if (!raw || raw === 'auto') return null
  if (raw === 'zh-tw' || raw === 'zh-hk' || raw === 'zh-mo' || raw.startsWith('zh-hant')) return 'zh-TW'
  if (raw === 'zh-cn' || raw === 'zh' || raw === 'yue' || raw === 'zh-yue' || raw.startsWith('zh-hans')) return 'zh-CN'
  if (raw === 'ja' || raw.startsWith('ja-')) return 'ja'
  if (raw === 'ko' || raw.startsWith('ko-')) return 'ko'
  if (raw === 'es' || raw.startsWith('es-')) return 'es'
  if (raw === 'fr' || raw.startsWith('fr-')) return 'fr'
  if (raw === 'de' || raw.startsWith('de-')) return 'de'
  if (raw === 'tr' || raw.startsWith('tr-') || raw === 'turkish' || raw === 'türkçe' || raw === 'turkce') return 'tr'
  if (raw === 'en' || raw.startsWith('en-')) return 'en'
  return null
}

/**
 * Resolve an exact Antigravity tool-step verb to the active target language.
 * Matching is intentionally limited to one standalone verb word so arbitrary
 * tool summaries continue through candidate filtering and the host pipeline.
 */
export function lookupStaticToolVerb(text: string, targetLanguage: string): string | null {
  const language = normalizeToolVerbLanguage(targetLanguage)
  if (!language || language === 'en') return null
  const verb = String(text || '').trim()
  if (verb.length < 3 || verb.length > 14 || /\s/.test(verb)) return null
  const lowered = verb.toLowerCase()
  const index = TOOL_STEP_VERB_KEYS.findIndex(key => key.toLowerCase() === lowered)
  if (index < 0) return null
  const translated = TOOL_STEP_VERB_LOCALES[language][index]
  return translated && translated.toLowerCase() !== lowered ? translated : null
}

function findInlineCodeSpans(text: string): InlineCodeSpan[] {
  const spans: InlineCodeSpan[] = []
  let cursor = 0
  while (cursor < text.length) {
    const opening = text.indexOf('`', cursor)
    if (opening < 0) break
    let runLength = 1
    while (text[opening + runLength] === '`') runLength += 1
    let search = opening + runLength
    let closing = -1
    while (search < text.length) {
      const candidate = text.indexOf('`', search)
      if (candidate < 0) break
      let candidateRun = 1
      while (text[candidate + candidateRun] === '`') candidateRun += 1
      if (candidateRun === runLength) {
        closing = candidate
        break
      }
      search = candidate + candidateRun
    }
    if (closing < 0) {
      cursor = opening + runLength
      continue
    }
    spans.push({ start: opening, end: closing + runLength })
    cursor = closing + runLength
  }
  return spans
}

function overlapsAnySpan(spans: readonly ProtectedSpan[], start: number, end: number): boolean {
  return spans.some(span => start < span.end && end > span.start)
}

function addProtectedSpan(spans: ProtectedSpan[], start: number, end: number): void {
  if (end <= start || overlapsAnySpan(spans, start, end)) return
  spans.push({ start, end })
}

/**
 * Find Markdown and identifier spans that must survive machine translation.
 * Inline code is opaque; link targets/brackets, bold markers, list markers,
 * file references, URLs, and paths are protected while prose stays visible.
 */
function findProtectedSpans(text: string): ProtectedSpan[] {
  const spans: ProtectedSpan[] = []
  for (const code of findInlineCodeSpans(text)) addProtectedSpan(spans, code.start, code.end)

  MARKDOWN_LINK_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = MARKDOWN_LINK_RE.exec(text)) !== null) {
    const full = match[0]
    const label = match[1] ?? ''
    const labelStart = match.index + (full.startsWith('![') ? 2 : 1)
    const labelEnd = labelStart + label.length
    if (INLINE_FILE_REF_ONLY_RE.test(label.trim())) {
      addProtectedSpan(spans, match.index, match.index + full.length)
    } else {
      addProtectedSpan(spans, match.index, labelStart)
      addProtectedSpan(spans, labelEnd, match.index + full.length)
    }
  }

  MARKDOWN_BOLD_MARKER_RE.lastIndex = 0
  while ((match = MARKDOWN_BOLD_MARKER_RE.exec(text)) !== null) {
    const full = match[0]
    const inner = match[1] ?? ''
    const openEnd = match.index + 2
    addProtectedSpan(spans, match.index, openEnd)
    addProtectedSpan(spans, openEnd + inner.length, match.index + full.length)
  }

  INLINE_FILE_REF_RE.lastIndex = 0
  while ((match = INLINE_FILE_REF_RE.exec(text)) !== null) {
    addProtectedSpan(spans, match.index, match.index + match[0].length)
  }

  MARKDOWN_LINE_MARKER_RE.lastIndex = 0
  while ((match = MARKDOWN_LINE_MARKER_RE.exec(text)) !== null) {
    const leadingLineBreak = match[1]?.length ?? 0
    addProtectedSpan(spans, match.index + leadingLineBreak, match.index + match[0].length)
  }

  return spans.sort((left, right) => left.start - right.start)
}

function stripInlineCode(text: string): string {
  const spans = findInlineCodeSpans(text)
  if (spans.length === 0) return text
  let out = ''
  let cursor = 0
  for (const span of spans) {
    out += `${text.slice(cursor, span.start)} `
    cursor = span.end
  }
  return out + text.slice(cursor)
}

function stripNonProse(text: string): string {
  return stripInlineCode(text)
    .replace(/\b(?:https?|file|socks5h?):\/\/\S+/gi, ' ')
    .replace(/\b[A-Za-z]:[\\/][^\s"'<>|]+/g, ' ')
    .replace(/(?:\/[A-Za-z0-9._-]+){2,}/g, ' ')
    .replace(/(?<![A-Za-z0-9_.-])(?:\.{1,2}\/)?(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?/g, ' ')
    .replace(/\b[A-Za-z0-9_.-]+\.[A-Za-z][A-Za-z0-9]{0,7}(?::\d+|#L\d+(?:-L?\d+)?)?\b/g, ' ')
}

function countMatches(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0
}

function countHanVariants(text: string): { simplified: number; traditional: number } {
  let simplified = 0
  let traditional = 0
  for (const char of text) {
    if (SIMPLIFIED_HAN.has(char)) simplified += 1
    if (TRADITIONAL_HAN.has(char)) traditional += 1
  }
  return { simplified, traditional }
}

function latinCueScore(text: string, cues: LanguageCues): number {
  const tokens = text.toLowerCase().match(/[a-zà-öø-ÿğış]+/g) ?? []
  let score = 0
  for (const token of tokens) {
    if (cues.strong.has(token)) score += 2
    else if (cues.weak.has(token)) score += 1
  }
  return score
}

function scriptCueScore(text: string, language: 'es' | 'fr' | 'de' | 'tr'): number {
  if (language === 'es') {
    return countMatches(text, /[ñ¿¡]/gi) * 3 + countMatches(text, /[áéíóúü]/gi)
  }
  if (language === 'fr') {
    return countMatches(text, /[œæç]/gi) * 2 + countMatches(text, /[àâéèêëîïôùûüÿ]/gi)
  }
  if (language === 'de') {
    return countMatches(text, /[ß]/g) * 3 + countMatches(text, /[äöü]/gi)
  }
  return countMatches(text, /[ğışİ]/g) * 3 + countMatches(text, /[çöü]/gi)
}

function latinLanguageScore(text: string, language: 'es' | 'fr' | 'de' | 'tr'): number {
  return latinCueScore(text, LATIN_CUES[language]) + scriptCueScore(text, language)
}

function isParagraphAlreadyTargetLanguage(text: string, targetLanguage: ThoughtLanguageCode): boolean {
  const prose = stripNonProse(text).trim()
  if (!prose) return true

  const latinWords = countMatches(prose, LATIN_WORD_RE)
  const latinChars = countMatches(prose, LATIN_CHAR_RE)
  const cjk = countMatches(prose, HAN_RE)
  const kana = countMatches(prose, KANA_RE)
  const hangul = countMatches(prose, HANGUL_RE)
  const letters = latinChars + cjk + kana + hangul
  if (letters === 0) return true

  if (targetLanguage === 'zh-CN' || targetLanguage === 'zh-TW') {
    if (cjk === 0 || kana >= 3 || hangul >= 3) return false
    if (latinWords >= 3 || (latinWords > 0 && latinChars > cjk * 1.5)) return false
    const variants = countHanVariants(prose)
    return targetLanguage === 'zh-CN' ? variants.traditional === 0 : variants.simplified === 0
  }

  if (targetLanguage === 'ja') {
    if (hangul >= 2 || latinWords >= 3 || (latinWords > 0 && kana < 2)) return false
    if (kana > 0) return true
    const variants = countHanVariants(prose)
    if (variants.simplified > 0 || cjk >= 4 || latinChars >= 4) return false
    return true
  }

  if (targetLanguage === 'ko') {
    if (kana >= 2 || latinWords >= 3 || (latinWords > 0 && hangul < 2)) return false
    if (hangul > 0) return true
    if (cjk >= 3 || latinChars >= 4) return false
    return true
  }

  if (targetLanguage === 'en') {
    if (cjk + kana + hangul >= 2 || latinWords === 0) return cjk + kana + hangul < 2
    return !(['es', 'fr', 'de', 'tr'] as const).some(language => latinLanguageScore(prose, language) >= 3)
  }

  if (cjk + kana + hangul >= 2 || latinWords === 0) return cjk + kana + hangul < 2
  return latinLanguageScore(prose, targetLanguage) >= 2
}

function findFencedRanges(text: string): FencedRange[] {
  const ranges: FencedRange[] = []
  const openingRe = /(^|\r?\n)([ \t]{0,3})(`{3,}|~{3,})[^\r\n]*(?:\r?\n|$)/g
  let searchFrom = 0
  while (searchFrom < text.length) {
    openingRe.lastIndex = searchFrom
    const opening = openingRe.exec(text)
    if (!opening) break
    const marker = opening[3] ?? ''
    const fenceChar = marker[0] === '~' ? '~' : '`'
    const start = opening.index + (opening[1]?.length ?? 0)
    const contentStart = openingRe.lastIndex
    const closingRe = new RegExp(
      `(?:^|\\r?\\n)[ \\t]{0,3}${fenceChar}{${marker.length},}[ \\t]*(?=\\r?$|\\r?\\n)`,
      'gm',
    )
    closingRe.lastIndex = contentStart
    const closing = closingRe.exec(text)
    const end = closing ? closingRe.lastIndex : text.length
    ranges.push({ start, end })
    if (end >= text.length) break
    searchFrom = end
  }
  return ranges
}

function splitOuterWhitespace(text: string): { prefix: string; core: string; suffix: string } {
  const prefix = /^\s*/.exec(text)?.[0] ?? ''
  const rest = text.slice(prefix.length)
  const suffix = /\s*$/.exec(rest)?.[0] ?? ''
  return { prefix, core: rest.slice(0, rest.length - suffix.length), suffix }
}

function maskProtectedInline(text: string, tokenPrefix: string): { masked: string; tokens: string[] } {
  const spans = findProtectedSpans(text)
  if (spans.length === 0) return { masked: text, tokens: [] }
  const tokens: string[] = []
  let out = ''
  let cursor = 0
  for (const span of spans) {
    if (span.start < cursor) continue
    out += text.slice(cursor, span.start)
    out += `${tokenPrefix}${tokens.length}__`
    tokens.push(text.slice(span.start, span.end))
    cursor = span.end
  }
  return { masked: out + text.slice(cursor), tokens }
}

function chooseInlineTokenPrefix(text: string): string {
  let prefix = '__PRISM_INLINE_CODE_'
  while (text.includes(prefix)) prefix = `_${prefix}`
  return prefix
}

/**
 * Classify whether text contains no foreign prose requiring translation.
 * Code fences, inline code, URLs, and common path/identifier forms are ignored.
 */
export function isAlreadyTargetLanguage(text: string, targetLanguage: string): boolean {
  return !planMachineTranslation(text, targetLanguage).hasTranslatableProse
}

/**
 * Decide whether a whole thought can be skipped before contacting the host.
 * Very short Latin fragments (often status tokens, labels, or identifiers) are
 * not reliable whole-thought language evidence, so English thoughts require at
 * least three prose words before client-side skip. The host still performs the
 * authoritative paragraph-level skip before any provider request.
 */
export function isVerifiedTargetThought(text: string, targetLanguage: string): boolean {
  if (!isAlreadyTargetLanguage(text, targetLanguage)) return false
  if (normalizeLanguage(targetLanguage) === 'en') {
    const prose = stripNonProse(String(text || '')).trim()
    if (countMatches(prose, LATIN_WORD_RE) < 3) return false
  }
  return true
}

/**
 * Decide whether a native tool summary or session title is prose worth sending.
 * Pure timestamps, numbers, URLs, paths, slugs, flags, status output, and
 * target-language labels are rejected before any client RPC is queued.
 */
export function isThoughtLabelCandidate(
  text: string,
  kind: 'toolSummary' | 'title',
  targetLanguage: string,
): boolean {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim()
  const maxLength = kind === 'title' ? 200 : 280
  if (normalized.length < 4 || normalized.length > maxLength) return false
  if (LABEL_PLACEHOLDER_RE.test(normalized)) return false
  if (!/[\p{L}]/u.test(normalized)) return false
  if (LABEL_TIME_RE.test(normalized) || LABEL_NUM_SYM_RE.test(normalized)
    || LABEL_PATH_OR_URL_RE.test(normalized) || LABEL_STATUS_RE.test(normalized)) return false
  if (!/\s/.test(normalized) && (LABEL_SLUG_RE.test(normalized) || LABEL_IDENTIFIER_RE.test(normalized))) {
    return false
  }
  return !isAlreadyTargetLanguage(normalized, targetLanguage)
}

function firstNonEmptyString(...values: readonly unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return ''
}

/** Pick a stable failure category from host errors or transport exceptions. */
export function classifyThoughtFailureReason(input: unknown, mode = 'machine'): ThoughtFailureReason {
  const record = input !== null && typeof input === 'object' ? input as ThoughtFailureLike : undefined
  const explicit = `${String(record?.reason ?? '')} ${String(record?.code ?? '')}`.trim().toLowerCase()
  if (record?.offline === true || /\boffline\b|disconnected/.test(explicit)) return 'offline'
  if (record?.timeout === true || /timeout|timed.?out/.test(explicit)) return 'timeout'
  if (/mt[_-]?ratelimit|mt[_-]?rate[_-]?limit/.test(explicit)) return 'mt_ratelimit'
  if (/insecure[_-]?http|plain[_-]?http/.test(explicit)) return 'insecure_http'
  if (/^auth$|unauthorized|forbidden|invalid[_-]?key/.test(explicit)) return 'auth'
  if (/^ratelimit$|rate[_-]?limit/.test(explicit)) return 'ratelimit'
  if (/proxy|network/.test(explicit)) return 'proxy'

  const status = Number(record?.status)
  if (status === 401 || status === 403) return 'auth'
  if (status === 408 || status === 504) return 'timeout'
  if (status === 429) return mode === 'machine' ? 'mt_ratelimit' : 'ratelimit'

  const message = record
    ? firstNonEmptyString(record.error, record.message, record.detail)
    : String(input ?? '')
  const isRate = /429|rate.?limit|too many requests/i.test(message)
  if (isRate && (/machine\s*translate|free\s*mt|translate\.googleapis\.com|microsofttranslator|\bmt[_-]ratelimit|\bgtx\b/i.test(message)
    || (mode === 'machine' && !/\bAI\s+HTTP\b/i.test(message)))) return 'mt_ratelimit'
  if (isRate || /quota/i.test(message)) return 'ratelimit'
  if (/allowInsecureHttp|plain(?:text)?\s*http|insecure[-_ ]?http/i.test(message)) return 'insecure_http'
  if (/401|403|api.?key|unauthorized|forbidden|invalid.?key/i.test(message)) return 'auth'
  if (/timed?\s*out|timeout|operation was aborted/i.test(message)) return 'timeout'
  if (/offline|disconnected/i.test(message)) return 'offline'
  if (/proxy|socks|connect|econnrefused|enotfound|econnreset|etimedout|tunnel|network|fetch failed|failed to fetch|load failed|socket/i.test(message)) {
    return 'proxy'
  }
  return 'generic'
}

/** Remove credentials and bound error detail before exposing it in a DOM title. */
export function sanitizeThoughtFailureDetail(input: unknown): string {
  const record = input !== null && typeof input === 'object' ? input as ThoughtFailureLike : undefined
  const raw = typeof input === 'string'
    ? input
    : firstNonEmptyString(record?.detail, record?.error, record?.message)
  return raw
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^@\s/@"'<>]+@/gi, '$1***REDACTED***@')
    .replace(/(sk-[A-Za-z0-9_-]{6,}|Bearer\s+[A-Za-z0-9._:+/=-]{6,}|(?:Proxy-)?Authorization\s*:\s*Basic\s+[A-Za-z0-9+/=]{4,})/gi, '***REDACTED***')
    .replace(/([?&](?:api[_-]?key|key|token)=)[^&\s]+/gi, '$1***REDACTED***')
    .slice(0, 180)
}

/**
 * Build a lossless paragraph/fence plan for machine translation.
 * Already-target paragraphs, fenced code, inline code, and non-prose remain exact.
 */
export function planMachineTranslation(text: string, targetLanguage: string): ThoughtMachinePlan {
  const source = String(text || '')
  const language = normalizeLanguage(targetLanguage)
  const tokenPrefix = chooseInlineTokenPrefix(source)
  const segments: ThoughtMachineSegment[] = []
  let hasTranslatableProse = false

  const appendParagraph = (paragraph: string): void => {
    if (!paragraph || !paragraph.trim()) {
      if (paragraph) segments.push({ kind: 'preserve', text: paragraph })
      return
    }
    if (isParagraphAlreadyTargetLanguage(paragraph, language)) {
      segments.push({ kind: 'preserve', text: paragraph })
      return
    }
    const { prefix, core, suffix } = splitOuterWhitespace(paragraph)
    if (!core) {
      segments.push({ kind: 'preserve', text: paragraph })
      return
    }
    const { masked, tokens } = maskProtectedInline(core, tokenPrefix)
    segments.push({
      kind: 'translate', text: paragraph, prefix, suffix, masked, tokenPrefix, inlineCode: tokens,
    })
    hasTranslatableProse = true
  }

  const appendProseRegion = (region: string): void => {
    const separatorRe = /\r?\n(?:[ \t]*\r?\n)+/g
    let cursor = 0
    let match: RegExpExecArray | null
    while ((match = separatorRe.exec(region)) !== null) {
      appendParagraph(region.slice(cursor, match.index))
      segments.push({ kind: 'preserve', text: match[0] })
      cursor = match.index + match[0].length
    }
    appendParagraph(region.slice(cursor))
  }

  let cursor = 0
  for (const fence of findFencedRanges(source)) {
    appendProseRegion(source.slice(cursor, fence.start))
    segments.push({ kind: 'preserve', text: source.slice(fence.start, fence.end) })
    cursor = fence.end
  }
  appendProseRegion(source.slice(cursor))

  return { segments, hasTranslatableProse }
}

/**
 * Restore inline-code placeholders around a provider result.
 * Any missing or duplicated placeholder falls back to the exact source paragraph.
 */
export function restoreMachineSegment(segment: ThoughtMachineTranslateSegment, translated: string): string {
  let out = String(translated || '')
  for (let index = 0; index < segment.inlineCode.length; index += 1) {
    const placeholder = `${segment.tokenPrefix}${index}__`
    const first = out.indexOf(placeholder)
    if (first < 0 || out.indexOf(placeholder, first + placeholder.length) >= 0) return segment.text
    out = `${out.slice(0, first)}${segment.inlineCode[index]}${out.slice(first + placeholder.length)}`
  }
  if (segment.inlineCode.length > 0) {
    const escaped = segment.tokenPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`${escaped}\\d+__`).test(out)) return segment.text
  }
  return `${segment.prefix}${out}${segment.suffix}`
}
