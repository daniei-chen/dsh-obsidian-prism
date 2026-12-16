/**
 * Portable human-error projection adapted from Prism Dock beta.10
 * (`vendor/prism-dock/dock-bridges.js` EM/ER/fmtE/mkD).
 *
 * The projection returns bounded, serializable strings only. It never exposes
 * raw Error stacks, credentials, absolute paths, or unbounded upstream text.
 */

import { translatePrism, type PrismLocaleCode } from './i18n.ts'

export const HUMAN_ERROR_CODES = [
  'auth_invalid',
  'ai_reenter_key_for_new_url',
  'rate_limited',
  'dlc_http_429',
  'network_unreachable',
  'http_error',
  'proxy_error',
  'timeout',
  'dlc_network_timeout',
  'invalid_url',
  'ssrf_blocked',
  'invalid_response',
  'dlc_download_failed',
  'dlc_integrity_failed',
  'dlc_untrusted_engine_binary',
  'dlc_unsupported_kind',
  'dlc_unsupported_file_type',
  'dlc_manifest_mismatch',
  'dlc_zip_too_large',
  'dlc_files_locked',
  'host_bridge_unavailable',
  'appearance_nav_missing',
  'profile_not_found',
  'config_write_failed',
  'open_archive_dir_failed',
  'host_busy',
  'archive_busy',
  'watcher_required_win32_sidecar',
  'archive_spawn_failed',
  'bridge_offline',
  'unknown_error',
] as const

export type HumanErrorCode = (typeof HUMAN_ERROR_CODES)[number]

type HumanErrorCopyGroup = 'auth' | 'net' | 'dlc' | 'host' | 'cfg' | 'gen'
type HumanErrorCatalogAction =
  | 'review-key'
  | 'retry'
  | 'open-proxy'
  | 'review-url'
  | 'import-zip'
  | 'retry-uninstall'
  | 'open-native-settings'
  | 'choose-profile'
  | 'copy-archive-path'

/** Upstream `errAct.*` keys that exist in the pinned 9-locale v2 packs. */
export type HumanErrorTranslatedAction = 'review-key' | 'retry' | 'review-url' | 'choose-profile'

export const HUMAN_ERROR_LIMITS = Object.freeze({
  what: 160,
  why: 240,
  action: 160,
  message: 480,
  detail: 120,
})

type GroupCopy = Readonly<{ w: string; y: string; a: string }>

/** Exact strings extracted from pinned beta.10 `dock-i18n-v2-{cjk,latin}.js`. */
export const HUMAN_ERROR_COPY: Readonly<Record<PrismLocaleCode, Readonly<Record<HumanErrorCopyGroup, GroupCopy>>>> = {
  'zh-CN': {
    auth: { w: '认证失败。', y: '密钥无效。', a: '检查密钥。' },
    net: { w: '连接失败。', y: '网络、超时或代理异常。', a: '查代理重试。' },
    dlc: { w: '扩展包失败。', y: '下载失败或文件被占。', a: '导入 ZIP。' },
    host: { w: '打不开设置。', y: '无法与软件界面通信。', a: '请直接打开软件设置。' },
    cfg: { w: '保存失败。', y: '写入失败或离线。', a: '检查权限。' },
    gen: { w: '操作失败。', y: '响应异常。', a: '请重试。' },
  },
  'zh-TW': {
    auth: { w: '驗證失敗。', y: '金鑰無效。', a: '檢查金鑰。' },
    net: { w: '連線失敗。', y: '網路、逾時或代理異常。', a: '查代理重試。' },
    dlc: { w: '擴充包失敗。', y: '下載失敗或檔案被佔。', a: '匯入 ZIP。' },
    host: { w: '打不開設定。', y: '無法與軟體介面通訊。', a: '請直接開啟軟體設定。' },
    cfg: { w: '儲存失敗。', y: '寫入失敗或離線。', a: '檢查權限。' },
    gen: { w: '操作失敗。', y: '回應異常。', a: '請重試。' },
  },
  en: {
    auth: { w: 'Auth rejected.', y: 'Invalid key.', a: 'Check key.' },
    net: { w: 'Connection failed.', y: 'Network or proxy error.', a: 'Check proxy.' },
    dlc: { w: 'Extension failed.', y: 'Download or lock error.', a: 'Import ZIP.' },
    host: { w: 'Settings failed.', y: 'Could not reach app window.', a: 'Open in app settings.' },
    cfg: { w: 'Save failed.', y: 'Write or offline error.', a: 'Check rights.' },
    gen: { w: 'Action failed.', y: 'Unexpected reply.', a: 'Try again.' },
  },
  ja: {
    auth: { w: '認証失敗。', y: 'キー無効。', a: 'キー確認。' },
    net: { w: '接続失敗。', y: '通信・代理異常。', a: '代理確認。' },
    dlc: { w: '拡張エラー。', y: '取得失敗・使用中。', a: 'ZIP 導入。' },
    host: { w: '設定不可。', y: 'アプリ画面と連携できません。', a: 'アプリ設定から開いてください。' },
    cfg: { w: '保存失敗。', y: '書込不可・切断。', a: '権限確認。' },
    gen: { w: '操作失敗。', y: '異常応答。', a: '再試行。' },
  },
  ko: {
    auth: { w: '인증 실패.', y: '키 오류.', a: '키 확인.' },
    net: { w: '연결 오류.', y: '네트워크·프록시 문제.', a: '프록시 확인.' },
    dlc: { w: '확장 오류.', y: '다운로드·잠금 오류.', a: 'ZIP 가져오기.' },
    host: { w: '설정 불가.', y: '앱 화면과 연결할 수 없습니다.', a: '앱 설정에서 직접 열어주세요.' },
    cfg: { w: '저장 실패.', y: '쓰기 오류·오프라인.', a: '권한 확인.' },
    gen: { w: '작업 실패.', y: '응답 오류.', a: '재시도.' },
  },
  es: {
    auth: { w: 'Auth rechazada.', y: 'Clave inválida.', a: 'Revisa clave.' },
    net: { w: 'Error de red.', y: 'Red o proxy.', a: 'Revisa proxy.' },
    dlc: { w: 'Error extensión.', y: 'Descarga o bloqueo.', a: 'Importa ZIP.' },
    host: { w: 'Ajustes no disponibles.', y: 'No se pudo conectar con la app.', a: 'Abre ajustes en la app.' },
    cfg: { w: 'Error al guardar.', y: 'Escritura o sin red.', a: 'Revisa permisos.' },
    gen: { w: 'Error.', y: 'Respuesta inesperada.', a: 'Reintenta.' },
  },
  fr: {
    auth: { w: 'Accès refusé.', y: 'Clé invalide.', a: 'Vérifiez clé.' },
    net: { w: 'Erreur réseau.', y: 'Réseau ou proxy.', a: 'Vérifiez proxy.' },
    dlc: { w: 'Erreur extension.', y: 'Échec ou verrou.', a: 'Importez ZIP.' },
    host: { w: 'Paramètres indisponibles.', y: 'Impossible de joindre l\'app.', a: 'Ouvrez les réglages app.' },
    cfg: { w: 'Échec sauvegarde.', y: 'Écriture ou hors ligne.', a: 'Vérifiez droits.' },
    gen: { w: 'Échec.', y: 'Réponse inattendue.', a: 'Réessayez.' },
  },
  de: {
    auth: { w: 'Zugriff abgelehnt.', y: 'Schlüssel ungültig.', a: 'Prüfen.' },
    net: { w: 'Verbindungsfehler.', y: 'Netz oder Proxy.', a: 'Proxy prüfen.' },
    dlc: { w: 'Erweiterungsfehler.', y: 'Download oder Sperre.', a: 'ZIP importieren.' },
    host: { w: 'Einstellungen fehlen.', y: 'App-Fenster nicht erreichbar.', a: 'In App-Einstellungen öffnen.' },
    cfg: { w: 'Speichern fehlgeschlagen.', y: 'Schreibfehler/offline.', a: 'Rechte prüfen.' },
    gen: { w: 'Fehlgeschlagen.', y: 'Unerwartet.', a: 'Erneut.' },
  },
  tr: {
    auth: { w: 'Kimlik reddedildi.', y: 'Anahtar geçersiz.', a: 'Anahtarı kontrol et.' },
    net: { w: 'Bağlantı hatası.', y: 'Ağ veya proxy.', a: 'Proxy kontrol et.' },
    dlc: { w: 'Uzantı hatası.', y: 'İndirme veya kilit.', a: 'ZIP içe aktar.' },
    host: { w: 'Ayarlar açılamadı.', y: 'Uygulama penceresine ulaşılamadı.', a: 'Uygulama ayarlarından açın.' },
    cfg: { w: 'Kaydedilemedi.', y: 'Yazma/çevrimdışı.', a: 'İzinleri kontrol et.' },
    gen: { w: 'Başarısız.', y: 'Beklenmeyen yanıt.', a: 'Tekrar.' },
  },
}

/** Exact `errAct.*` strings from pinned beta.10 v2 packs (all four existing keys). */
export const HUMAN_ERROR_ACTION_COPY: Readonly<
  Record<PrismLocaleCode, Readonly<Record<HumanErrorTranslatedAction, string>>>
> = {
  'zh-CN': {
    'review-key': '检查密钥',
    retry: '重试',
    'review-url': '检查地址',
    'choose-profile': '选账号',
  },
  'zh-TW': {
    'review-key': '檢查金鑰',
    retry: '重試',
    'review-url': '檢查網址',
    'choose-profile': '選帳號',
  },
  en: {
    'review-key': 'Check Key',
    retry: 'Retry',
    'review-url': 'Check URL',
    'choose-profile': 'Choose Account',
  },
  ja: {
    'review-key': 'キー確認',
    retry: '再試行',
    'review-url': 'URL 確認',
    'choose-profile': 'アカウント選択',
  },
  ko: {
    'review-key': '키 확인',
    retry: '재시도',
    'review-url': 'URL 확인',
    'choose-profile': '계정 선택',
  },
  es: {
    'review-key': 'Revisar clave',
    retry: 'Reintentar',
    'review-url': 'Revisar URL',
    'choose-profile': 'Elegir cuenta',
  },
  fr: {
    'review-key': 'Vérifier clé',
    retry: 'Réessayer',
    'review-url': 'Vérifier URL',
    'choose-profile': 'Choisir compte',
  },
  de: {
    'review-key': 'Prüfen',
    retry: 'Erneut',
    'review-url': 'URL prüfen',
    'choose-profile': 'Konto wählen',
  },
  tr: {
    'review-key': 'Anahtarı Kontrol',
    retry: 'Tekrar',
    'review-url': 'URL Kontrol',
    'choose-profile': 'Hesap Seç',
  },
}

/** Upstream base-pack `actClose` labels used by the card's dismiss button. */
export const HUMAN_ERROR_CLOSE_COPY: Readonly<Record<PrismLocaleCode, string>> = {
  'zh-CN': '关闭控制坞',
  'zh-TW': '關閉控制塢',
  en: 'Close',
  ja: '閉じる',
  ko: '닫기',
  es: 'Cerrar',
  fr: 'Fermer',
  de: 'Schließen',
  tr: 'Kapat',
}

const ERROR_CATALOG: Readonly<Record<HumanErrorCode, readonly [HumanErrorCatalogAction, HumanErrorCopyGroup]>> = {
  auth_invalid: ['review-key', 'auth'],
  ai_reenter_key_for_new_url: ['review-key', 'auth'],
  rate_limited: ['retry', 'net'],
  dlc_http_429: ['retry', 'net'],
  network_unreachable: ['open-proxy', 'net'],
  http_error: ['open-proxy', 'net'],
  proxy_error: ['open-proxy', 'net'],
  timeout: ['open-proxy', 'net'],
  dlc_network_timeout: ['open-proxy', 'net'],
  invalid_url: ['review-url', 'net'],
  ssrf_blocked: ['review-url', 'net'],
  invalid_response: ['retry', 'gen'],
  dlc_download_failed: ['import-zip', 'dlc'],
  dlc_integrity_failed: ['import-zip', 'dlc'],
  dlc_untrusted_engine_binary: ['import-zip', 'dlc'],
  dlc_unsupported_kind: ['import-zip', 'dlc'],
  dlc_unsupported_file_type: ['import-zip', 'dlc'],
  dlc_manifest_mismatch: ['import-zip', 'dlc'],
  dlc_zip_too_large: ['import-zip', 'dlc'],
  dlc_files_locked: ['retry-uninstall', 'dlc'],
  host_bridge_unavailable: ['open-native-settings', 'host'],
  appearance_nav_missing: ['open-native-settings', 'host'],
  profile_not_found: ['choose-profile', 'gen'],
  config_write_failed: ['retry', 'cfg'],
  open_archive_dir_failed: ['copy-archive-path', 'cfg'],
  host_busy: ['retry', 'gen'],
  archive_busy: ['retry', 'gen'],
  watcher_required_win32_sidecar: ['retry', 'gen'],
  archive_spawn_failed: ['retry', 'gen'],
  bridge_offline: ['retry', 'cfg'],
  unknown_error: ['retry', 'gen'],
}

const CANONICAL_CODE_SET = new Set<string>(HUMAN_ERROR_CODES)

const EXACT_CODE_ALIASES: Readonly<Record<string, HumanErrorCode>> = {
  http: 'http_error',
  dlc_untrusted_ui_addon: 'dlc_untrusted_engine_binary',
  dlc_unknown_kind: 'dlc_unsupported_kind',
  dlc_disallowed_extension: 'dlc_unsupported_file_type',
  dlc_undeclared_file: 'dlc_manifest_mismatch',
  dlc_integrity_missing: 'dlc_manifest_mismatch',
  sha256_mismatch: 'dlc_manifest_mismatch',
  invalid_manifest_json: 'dlc_manifest_mismatch',
  missing_pack_manifest: 'dlc_manifest_mismatch',
  dlc_corrupted: 'dlc_integrity_failed',
  zip_archive_too_large: 'dlc_zip_too_large',
  zip_size_limit_exceeded: 'dlc_zip_too_large',
  payload_too_large: 'dlc_zip_too_large',
  pack_http_429: 'dlc_http_429',
  manifest_http_429: 'dlc_http_429',
  manifest_fetch_failed: 'dlc_download_failed',
  pack_fetch_failed: 'dlc_download_failed',
}

const ER_PATTERNS: ReadonlyArray<readonly [RegExp, HumanErrorCode]> = [
  [/reenter_key/, 'ai_reenter_key_for_new_url'],
  [/open_archive_dir/, 'open_archive_dir_failed'],
  [/host_busy/, 'host_busy'],
  [/archive_in_progress|archive_busy|archive_scheduled/, 'archive_busy'],
  [/watcher_required/, 'watcher_required_win32_sidecar'],
  [/archive_spawn_failed|spawn_failed|watcher_handoff_failed/, 'archive_spawn_failed'],
  [/timeout|timed_out|etimedout/, 'timeout'],
  [/offline|bridge_unavailable|bridge_disposed/, 'bridge_offline'],
  [/auth|unauth|forbidden|invalid_key/, 'auth_invalid'],
  [/rate|quota|429/, 'rate_limited'],
  [/proxy/, 'proxy_error'],
  [/ssrf|blocked_url|untrusted/, 'ssrf_blocked'],
  [/invalid_url|bad_url/, 'invalid_url'],
  [/invalid_response|invalid_json|bad_json|json_parse|unexpected_token|malformed_response/, 'invalid_response'],
  [/http_error/, 'http_error'],
  [/econn|enotfound|network|fetch/, 'network_unreachable'],
  [/(?:^|_)lock(?:ed|s|ing)?(?:_|$)|ebusy|eperm_uninst/, 'dlc_files_locked'],
  [/corrupt|integrity/, 'dlc_integrity_failed'],
  [/dlc|pack|zip/, 'dlc_download_failed'],
  [/host_bridge|anchor_missing|trigger_missing|appearance_nav_missing/, 'host_bridge_unavailable'],
  [/profile_not_found|no_profile/, 'profile_not_found'],
  [/eacces|eperm|enospc|erofs|config_write/, 'config_write_failed'],
]

/** Structured, bounded, serializable error returned to UI adapters. */
export interface ProjectedHumanError {
  readonly code: HumanErrorCode
  readonly what: string
  readonly why: string
  readonly action: string
  readonly actionId: string
  readonly message: string
}

type UnknownRecord = Record<string, unknown>

interface ErrorSignals {
  humanError: UnknownRecord | null
  humanCode: string
  primaryCode: string
  searchText: string
  rawText: string
  explicitStatus: number
  parsedStatus: number
  offline: boolean
  timeout: boolean
  watcherRequired: boolean
  dlcContext: boolean
  rootRecord: UnknownRecord | null
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isErrorLike(value: unknown): boolean {
  return value instanceof Error || Object.prototype.toString.call(value) === '[object Error]'
}

function safeGet(record: UnknownRecord, key: string): unknown {
  try {
    return record[key]
  } catch {
    return undefined
  }
}

function primitiveString(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    const text = primitiveString(value).trim()
    if (text) return text
  }
  return ''
}

function truthyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || (typeof value === 'string' && value.toLowerCase() === 'true')
}

function numericStatus(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 100 && value <= 599 ? Math.trunc(value) : 0
  }
  if (typeof value === 'string' && /^[1-5]\d\d$/.test(value.trim())) {
    return Number(value.trim())
  }
  return 0
}

function normalizeRawCode(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function collectRecords(input: unknown): UnknownRecord[] {
  const records: UnknownRecord[] = []
  const seen = new Set<object>()
  const visit = (value: unknown, depth: number): void => {
    if (depth > 4 || value === null || typeof value !== 'object' || seen.has(value)) return
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 4)) visit(item, depth + 1)
      return
    }
    const record = value as UnknownRecord
    seen.add(value)
    records.push(record)
    for (const key of ['error', 'cause', 'data', 'response', 'details', 'result', 'humanError']) {
      const nested = safeGet(record, key)
      if (nested !== null && typeof nested === 'object') visit(nested, depth + 1)
    }
  }
  visit(input, 0)
  return records
}

function parseStatusFromText(text: string): number {
  const match = /\b(?:http|status(?:[_\s]?code)?)\s*[:=_-]?\s*([1-5]\d\d)\b/i.exec(text)
  return match ? numericStatus(match[1]) : 0
}

function collectSignals(input: unknown): ErrorSignals {
  const records = collectRecords(input)
  const rootRecord = isRecord(input) ? input : null
  let humanError: UnknownRecord | null = null
  let explicitStatus = 0
  let offline = false
  let timeout = false
  let watcherRequired = false
  let dlcContext = false

  for (const record of records) {
    if (humanError === null) {
      const candidate = safeGet(record, 'humanError')
      if (isRecord(candidate)) humanError = candidate
    }
    if (explicitStatus === 0) {
      explicitStatus = numericStatus(
        safeGet(record, 'status')
        ?? safeGet(record, 'httpStatus')
        ?? safeGet(record, 'statusCode'),
      )
    }
    if (explicitStatus === 0) {
      const response = safeGet(record, 'response')
      if (isRecord(response)) {
        explicitStatus = numericStatus(safeGet(response, 'status') ?? safeGet(response, 'statusCode'))
      }
    }
    offline ||= truthyFlag(safeGet(record, 'offline'))
    timeout ||= truthyFlag(safeGet(record, 'timeout'))
    watcherRequired ||= truthyFlag(safeGet(record, 'watcherRequired'))
    if (!dlcContext) {
      const contextText = [
        safeGet(record, 'context'),
        safeGet(record, 'scope'),
        safeGet(record, 'action'),
        safeGet(record, 'operation'),
        safeGet(record, 'kind'),
        safeGet(record, 'surface'),
      ].map(primitiveString).join(' ')
      dlcContext = /\b(?:dlc|pack|manifest|zip|extension|addon)\b/i.test(contextText)
    }
  }

  const primaryCode = firstString(
    rootRecord && safeGet(rootRecord, 'code'),
    rootRecord && safeGet(rootRecord, 'reason'),
    rootRecord && safeGet(rootRecord, 'error'),
    ...records.map(record => safeGet(record, 'code')),
    ...records.map(record => safeGet(record, 'reason')),
    ...records.map(record => safeGet(record, 'error')),
    typeof input === 'string' || typeof input === 'number' ? input : '',
  )

  const rawParts: string[] = []
  if (typeof input === 'string' || typeof input === 'number') rawParts.push(String(input))
  for (const record of records) {
    for (const key of [
      'code',
      'reason',
      'error',
      'message',
      'name',
      'upstreamMessage',
      'detail',
      'context',
      'scope',
      'action',
      'operation',
      'kind',
    ]) {
      const value = primitiveString(safeGet(record, key))
      if (value) rawParts.push(value.slice(0, 512))
    }
  }
  const rawText = rawParts.join(' ').slice(0, 4096)
  const searchText = rawText.toLowerCase().replace(/[-\s]+/g, '_').slice(0, 4096)
  const humanCode = humanError === null
    ? ''
    : firstString(safeGet(humanError, 'code'))
  if (!dlcContext && /^(?:dlc|pack|manifest|zip)(?:_|$)/.test(normalizeRawCode(primaryCode))) {
    dlcContext = true
  }

  return {
    humanError,
    humanCode,
    primaryCode,
    searchText,
    rawText,
    explicitStatus,
    parsedStatus: parseStatusFromText(rawText),
    offline,
    timeout,
    watcherRequired,
    dlcContext,
    rootRecord,
  }
}

function aliasCodeFromNormalized(normalized: string): HumanErrorCode | null {
  if (!normalized || CANONICAL_CODE_SET.has(normalized)) return null
  if (Object.prototype.hasOwnProperty.call(EXACT_CODE_ALIASES, normalized)) {
    return EXACT_CODE_ALIASES[normalized] ?? null
  }
  if (/^(?:manifest|pack)_http_(\d{3})$/.test(normalized)) {
    return normalized.endsWith('_429') ? 'dlc_http_429' : 'dlc_download_failed'
  }
  return null
}

function canonicalCodeFromRaw(raw: string): HumanErrorCode | null {
  const normalized = normalizeRawCode(raw)
  if (!normalized) return null
  if (CANONICAL_CODE_SET.has(normalized)) return normalized as HumanErrorCode
  return aliasCodeFromNormalized(normalized)
}

function inferCodeFromSignals(signals: ErrorSignals): HumanErrorCode {
  if (signals.humanCode) {
    const explicitHumanCode = canonicalCodeFromRaw(signals.humanCode)
    if (explicitHumanCode !== null) return explicitHumanCode
  }
  if (signals.offline) return 'bridge_offline'
  if (signals.timeout) return signals.dlcContext ? 'dlc_network_timeout' : 'timeout'
  if (signals.watcherRequired) return 'watcher_required_win32_sidecar'

  const { explicitStatus, parsedStatus } = signals
  if (explicitStatus === 401 || explicitStatus === 403) return 'auth_invalid'
  if (explicitStatus === 429) return 'rate_limited'

  const rawNormalized = normalizeRawCode(signals.primaryCode)
  if (rawNormalized && CANONICAL_CODE_SET.has(rawNormalized)
    && (explicitStatus < 400 || rawNormalized !== 'network_unreachable')) {
    return rawNormalized as HumanErrorCode
  }

  const aliasCode = aliasCodeFromNormalized(rawNormalized)
  if (aliasCode !== null) return aliasCode

  if (explicitStatus >= 400) return 'http_error'
  const status = explicitStatus || parsedStatus
  if (status === 401 || status === 403) return 'auth_invalid'
  if (status === 429) return 'rate_limited'
  if (status >= 400) return 'http_error'

  const text = signals.searchText
  if (signals.dlcContext && /timeout|timed_out|etimedout/.test(text)) return 'dlc_network_timeout'
  for (const [pattern, code] of ER_PATTERNS) {
    if (pattern.test(text)) return code
  }
  return 'unknown_error'
}

function stripStackTraces(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const kept: string[] = []
  for (const line of lines) {
    if (/^\s*at\s+(?:async\s+)?/i.test(line)) continue
    const withoutPrefix = line.replace(
      /^\s*(?:Uncaught\s+)?(?:[A-Z][A-Za-z0-9_]*Error|Error|DOMException)\s*:\s*/,
      '',
    )
    if (withoutPrefix.trim()) kept.push(withoutPrefix)
  }
  return kept.join(' ')
    .replace(/\s+at\s+(?:async\s+)?[\w$.<>]+\s+\([^()\n]*:\d+(?::\d+)?[^()\n]*\)/gi, ' ')
    .replace(/\s+at\s+(?:async\s+)?(?:file:\/\/\/|https?:\/\/|[A-Za-z]:[\\/]|\/)[^\s)]+/gi, ' ')
    .replace(/\b[A-Za-z0-9_.-]+\.(?:[cm]?[jt]sx?|mjs|cjs|py|rb|go|rs|java|cs|cpp|c|h):\d+(?::\d+)?\b/gi, ' ')
    .replace(/\([^()\s]+:\d+:\d+\)/g, ' ')
}

function maskSecrets(text: string): string {
  return text
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1***@')
    .replace(/\{\{PASSWORD_[a-z0-9_]+\}\}\s*[:=]\s*[^\s,;&]+/gi, '***')
    .replace(/\{\{PASSWORD_[a-z0-9_]+\}\}/gi, '***')
    .replace(/sk-[A-Za-z0-9_-]{6,}/gi, '***')
    .replace(/\bBearer\s+[^\s,;]+/gi, '***')
    .replace(/\bBasic\s+[A-Za-z0-9+/=._~-]{6,}/gi, '***')
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, '***')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, '***')
    .replace(
      /(?:"|')?\b(?:authorization|proxy-authorization|api[_-]?key|x-api-key|x-prism-token|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|token|client[_-]?secret|secret|password|passwd|passphrase|cookie)\b(?:"|')?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi,
      '***',
    )
    .replace(/\b[a-f0-9]{32,}\b/gi, '***')
}

function maskPaths(text: string): string {
  return text
    .replace(/\bfile:\/\/\/[^\s"'<>]+/gi, '[path]')
    .replace(/\b[A-Za-z]:[\\/][^\s"'<>|]*/g, '[path]')
    .replace(/\\\\[^\s"'<>|]+/g, '[path]')
    .replace(
      /(?<![\w:/])\/(?:Users|home|tmp|var|etc|opt|mnt|private|root|workspace|repo|srv|Volumes|Applications|Library)(?:\/[^\s"'<>),;]*)?/g,
      '[path]',
    )
    .replace(/(?<![\w:/])\/(?:[A-Za-z0-9._@~+-]+\/)+[A-Za-z0-9._@~+-]*/g, '[path]')
    .replace(/(?<![\w:/])\/[^\s"'<>),;]*\.[A-Za-z0-9_-]+/g, '[path]')
}

function truncateText(text: string, limit: number): string {
  if (text.length <= limit) return text
  if (limit <= 1) return text.slice(0, Math.max(0, limit))
  return `${text.slice(0, limit - 1).trimEnd()}…`
}

/**
 * Sanitize arbitrary text for human display: strips stack frames, masks
 * credentials/tokens and filesystem paths, collapses whitespace, and bounds
 * the result. HTML is left as text; callers must render it as a text node.
 */
export function sanitizeHumanErrorText(value: unknown, maxLength: number = HUMAN_ERROR_LIMITS.why): string {
  const primitive = typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : ''
  if (!primitive) return ''
  let text = primitive.slice(0, 4096)
  text = text.replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, ' ')
  text = stripStackTraces(text)
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
  text = maskSecrets(text)
  text = maskPaths(text)
  text = text.replace(/\s+/g, ' ').trim()
  const limit = Number.isFinite(maxLength) ? Math.max(0, Math.trunc(maxLength)) : HUMAN_ERROR_LIMITS.why
  return truncateText(text, limit)
}

function resolveLocale(locale: PrismLocaleCode | undefined): PrismLocaleCode {
  return locale !== undefined && Object.prototype.hasOwnProperty.call(HUMAN_ERROR_COPY, locale)
    ? locale
    : 'en'
}

function packFor(locale: PrismLocaleCode | undefined) {
  return HUMAN_ERROR_COPY[resolveLocale(locale)]
}

/**
 * Resolve the localized action label from pinned upstream `errAct.*` strings.
 * Missing upstream keys (e.g. `open-proxy`, `import-zip`) fall back to the
 * existing Prism same-locale `operationError` copy.
 */
export function humanErrorActionLabel(locale: PrismLocaleCode, actionId: string): string {
  const resolved = resolveLocale(locale)
  const pack = HUMAN_ERROR_ACTION_COPY[resolved]
  if (Object.prototype.hasOwnProperty.call(pack, actionId)) {
    return pack[actionId as HumanErrorTranslatedAction]
  }
  return translatePrism(resolved, 'operationError')
}

/** Localized accessible label for the card dismiss button. */
export function humanErrorCloseLabel(locale: PrismLocaleCode): string {
  return HUMAN_ERROR_CLOSE_COPY[resolveLocale(locale)]
}

function sanitizeActionId(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  return cleaned || fallback
}

function buildDetail(input: unknown, signals: ErrorSignals): string {
  if (signals.rootRecord === null || isErrorLike(input)) return ''
  const upstream = firstString(
    safeGet(signals.rootRecord, 'upstreamMessage'),
    safeGet(signals.rootRecord, 'detail'),
  )
  const status = signals.explicitStatus >= 400 ? signals.explicitStatus : 0
  const statusPrefix = status > 0 ? `HTTP ${status}` : ''
  if (!upstream) return statusPrefix
  const summary = sanitizeHumanErrorText(upstream, HUMAN_ERROR_LIMITS.detail)
  if (!summary) return statusPrefix
  return statusPrefix ? `${statusPrefix}: ${summary}` : summary
}

/** Infer the stable beta.10 EM code from an RPC payload or thrown exception. */
export function inferHumanErrorCode(input: unknown): HumanErrorCode {
  return inferCodeFromSignals(collectSignals(input))
}

/**
 * Project an arbitrary RPC response or exception into a bounded, serializable
 * human error. Explicit `humanError` fields win over inferred copy, and all
 * emitted strings are sanitized.
 */
export function projectHumanError(
  input: unknown,
  locale: PrismLocaleCode = 'en',
): ProjectedHumanError {
  const resolved = resolveLocale(locale)
  const signals = collectSignals(input)
  const human = signals.humanError
  const explicitWhatRaw = human === null ? '' : firstString(safeGet(human, 'what'))
  const explicitWhat = explicitWhatRaw ? sanitizeHumanErrorText(explicitWhatRaw, HUMAN_ERROR_LIMITS.what) : ''
  const inferredCode = inferCodeFromSignals(signals)
  const detail = buildDetail(input, signals)

  if (human !== null && explicitWhat) {
    const humanCode = signals.humanCode ? canonicalCodeFromRaw(signals.humanCode) : null
    const code = humanCode ?? inferredCode
    const [defaultActionId] = ERROR_CATALOG[code]
    const actionId = sanitizeActionId(safeGet(human, 'actionId'), defaultActionId)
    const rawWhy = sanitizeHumanErrorText(safeGet(human, 'why'), HUMAN_ERROR_LIMITS.why)
    const whyWithDetail = detail && !rawWhy.includes(detail)
      ? (rawWhy ? `${rawWhy} (${detail})` : detail)
      : rawWhy
    const why = sanitizeHumanErrorText(whyWithDetail, HUMAN_ERROR_LIMITS.why)
    const action = sanitizeHumanErrorText(safeGet(human, 'action'), HUMAN_ERROR_LIMITS.action)
    const explicitMessage = sanitizeHumanErrorText(safeGet(human, 'message'), HUMAN_ERROR_LIMITS.message)
    const baseMessage = explicitMessage || [explicitWhat, why, action].filter(Boolean).join(' ')
    const messageWithDetail = detail && !baseMessage.includes(detail)
      ? `${baseMessage} (${detail})`
      : baseMessage
    return {
      code,
      what: explicitWhat,
      why,
      action,
      actionId,
      message: sanitizeHumanErrorText(messageWithDetail, HUMAN_ERROR_LIMITS.message),
    }
  }

  const code = inferredCode
  const [actionId, group] = ERROR_CATALOG[code]
  const copy = packFor(resolved)[group]
  const whyBase = copy.y
  const why = sanitizeHumanErrorText(
    detail && !whyBase.includes(detail)
      ? (whyBase ? `${whyBase} (${detail})` : detail)
      : whyBase,
    HUMAN_ERROR_LIMITS.why,
  )
  const what = copy.w
  const action = copy.a
  return {
    code,
    what,
    why,
    action,
    actionId,
    message: sanitizeHumanErrorText([what, why, action].filter(Boolean).join(' '), HUMAN_ERROR_LIMITS.message),
  }
}
