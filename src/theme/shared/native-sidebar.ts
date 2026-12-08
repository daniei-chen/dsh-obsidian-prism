/** Native metadata and preferences only. Tab bodies and resource lifetimes stay with Harness. */
export interface NativeSidebarPreferences {
  sidePanelVerticalTabs: 'on' | 'off'
  hiddenDockTabs: string
  /** The configuration form may be readable without accepting edits. */
  writable?: boolean
}

export const DEFAULT_NATIVE_SIDEBAR_PREFERENCES: Readonly<NativeSidebarPreferences> = {
  sidePanelVerticalTabs: 'off', hiddenDockTabs: '',
}

export function normalizeNativeSidebarPreferences(value: {
  sidePanelVerticalTabs?: unknown; hiddenDockTabs?: unknown; writable?: boolean
} = {}): NativeSidebarPreferences {
  return {
    sidePanelVerticalTabs: value.sidePanelVerticalTabs === 'on' ? 'on' : 'off',
    // Retain unsupported strings so the guide can explain them and offer an explicit reset.
    hiddenDockTabs: typeof value.hiddenDockTabs === 'string' ? value.hiddenDockTabs.trim() : '',
    writable: value.writable,
  }
}

export interface NativeGuideIdentity {
  readonly id: string
  readonly kind: string
  readonly providerId: string
}

export interface HiddenDockTabs {
  readonly format: 'empty' | 'native' | 'legacy' | 'invalid'
  readonly identities: readonly string[]
}

/** A whole identity, never a title, substring, bare kind, or upstream comma ID. */
function isNativeIdentity(value: unknown): value is string {
  return typeof value === 'string' && /^[^\s:,\[\]"\u0000-\u001f]+:[^\s:,\[\]"\u0000-\u001f]+$/u.test(value)
}

/** JSON arrays accept both the native guide's kind:entry-id and provider-id:entry-id. */
export function parseHiddenDockTabs(value: unknown): HiddenDockTabs {
  if (value === undefined || value === '') return { format: 'empty', identities: [] }
  if (typeof value !== 'string') return { format: 'invalid', identities: [] }
  const text = value.trim()
  if (!text) return { format: 'empty', identities: [] }
  if (!/^[\[\{"\d-]|^(?:null|true|false)$/u.test(text)) return { format: 'legacy', identities: [] }
  try {
    const parsed: unknown = JSON.parse(text)
    if (!Array.isArray(parsed) || !parsed.every(isNativeIdentity)) return { format: 'invalid', identities: [] }
    return { format: 'native', identities: [...new Set(parsed)] }
  } catch { return { format: 'invalid', identities: [] } }
}

/** Prefer the provider identity when writing, so another implementation of a kind stays independent. */
export function nativeGuideEntryIdentity(entry: NativeGuideIdentity): string {
  return `${entry.providerId}:${entry.id}`
}

export function nativeGuideEntryAliases(entry: NativeGuideIdentity): readonly string[] {
  return [...new Set([nativeGuideEntryIdentity(entry), `${entry.kind}:${entry.id}`])]
}

export function isNativeGuideEntryHidden(entry: NativeGuideIdentity, hidden: HiddenDockTabs): boolean {
  return nativeGuideEntryAliases(entry).some(identity => hidden.identities.includes(identity))
}

export function encodeHiddenDockTabs(identities: readonly string[]): string {
  const unique = [...new Set(identities)]
  return unique.length ? JSON.stringify(unique) : ''
}

/** Unsupported imports require an explicit reset; editing a checkbox never silently discards them. */
export function setNativeGuideEntryHidden(value: string, entry: NativeGuideIdentity, hide: boolean): string | undefined {
  const parsed = parseHiddenDockTabs(value)
  if (parsed.format === 'legacy' || parsed.format === 'invalid') return undefined
  const aliases = nativeGuideEntryAliases(entry)
  const next = parsed.identities.filter(identity => !aliases.includes(identity))
  if (hide) next.push(nativeGuideEntryIdentity(entry))
  return encodeHiddenDockTabs(next)
}

export interface NativeSidebarOpenTab<SessionId extends string = string, TabId extends string = string> {
  readonly sessionId: SessionId
  readonly tabId: TabId
  readonly kind: string
  readonly contentId: string
}

export interface NativeSidebarTabRecord<TabId extends string = string> {
  readonly id: TabId
  readonly kind: string
  readonly contentId: string
  readonly title: string
}

/** Intersect inventory with adopted records; neither saved foreign sessions nor guessed tabs can navigate. */
export function mapNativeSidebarTabs<TabId extends string>(
  inventory: readonly NativeSidebarOpenTab[], sessionId: string | undefined, records: readonly NativeSidebarTabRecord<TabId>[],
): readonly NativeSidebarTabRecord<TabId>[] {
  if (sessionId === undefined) return []
  const current = new Map(records.map(record => [record.id as string, record]))
  const seen = new Set<string>()
  return inventory.flatMap(item => {
    if (item.sessionId !== sessionId || seen.has(item.tabId)) return []
    const record = current.get(item.tabId)
    if (!record || record.kind !== item.kind || record.contentId !== item.contentId) return []
    seen.add(item.tabId)
    return [record]
  })
}

export interface NativeSidebarCopy {
  navigation: string; currentSession: string; noTabs: string; close: string; expand: string; collapse: string
  newTab: string; search: string; open: string; more: string; noMatch: string
  builtin: string; external: string; directUrl: string
  manage: string; managementHint: string; hidden: string; show: string; recover: string; reset: string
  legacy: string; invalid: string; saveError: string; saving: string; unavailable: string
}

const COPY: Record<string, NativeSidebarCopy> = {
  en: {
    navigation: 'Open sidebar tabs', currentSession: 'Current session', noTabs: 'No open tabs in this session.', close: 'Close tab navigation', expand: 'Expand native sidebar', collapse: 'Collapse native sidebar',
    newTab: 'New tab', search: 'Search tools or enter a URL', open: 'Open', more: 'More tools', noMatch: 'No matching tools. Enter a full URL to open a website.',
    builtin: 'Open in the built-in browser', external: 'Open in the default browser', directUrl: 'A URL opens directly even when the browser tool entry is hidden.',
    manage: 'Manage tools', managementHint: 'Choose which tools appear here. Open tabs stay open.', hidden: 'Hidden entries', show: 'Show', recover: 'Restore', reset: 'Show all tools / clear hidden entries',
    legacy: 'Upstream comma IDs are incompatible. Use a JSON array of exact native kind:entry-id or provider-id:entry-id identities. No entries were hidden.',
    invalid: 'Hidden tools must be a JSON array of exact native kind:entry-id or provider-id:entry-id identities. No entries were hidden.', saveError: 'Could not save the tool preference. Try again.', saving: 'Saving…', unavailable: 'Provider unavailable',
  },
  'zh-CN': {
    navigation: '已打开的侧栏标签', currentSession: '当前会话', noTabs: '当前会话没有已打开的标签。', close: '关闭标签导航', expand: '展开原生侧栏', collapse: '收起原生侧栏',
    newTab: '新标签页', search: '搜索工具或输入 URL', open: '打开', more: '更多工具', noMatch: '没有匹配的工具。输入完整网址以打开网页。',
    builtin: '在内置浏览器打开', external: '在默认浏览器打开', directUrl: '网址是直接访问路径，即使隐藏浏览器工具入口也可打开。',
    manage: '管理工具入口', managementHint: '选择在此显示的工具，已打开的标签会继续保留。', hidden: '已隐藏入口', show: '显示', recover: '恢复', reset: '显示全部工具／清空隐藏入口',
    legacy: '上游逗号 ID 不兼容。请使用包含精确原生 kind:entry-id 或 provider-id:entry-id 身份的 JSON 数组，当前未隐藏任何入口。',
    invalid: '隐藏入口必须是包含精确原生 kind:entry-id 或 provider-id:entry-id 身份的 JSON 数组，当前未隐藏任何入口。', saveError: '工具偏好保存失败，请重试。', saving: '正在保存…', unavailable: '提供方未启用',
  },
  'zh-TW': {
    navigation: '已開啟的側欄分頁', currentSession: '目前對話', noTabs: '目前對話沒有已開啟的分頁。', close: '關閉分頁導覽', expand: '展開原生側欄', collapse: '收合原生側欄',
    newTab: '新分頁', search: '搜尋工具或輸入 URL', open: '開啟', more: '更多工具', noMatch: '沒有符合的工具。輸入完整網址以開啟網頁。',
    builtin: '在內建瀏覽器開啟', external: '在預設瀏覽器開啟', directUrl: '網址是直接存取路徑，即使隱藏瀏覽器工具入口也可開啟。',
    manage: '管理工具入口', managementHint: '選擇在此顯示的工具，已開啟的分頁會繼續保留。', hidden: '已隱藏入口', show: '顯示', recover: '還原', reset: '顯示全部工具／清空隱藏入口',
    legacy: '不相容上游逗號 ID。請使用包含精確原生 kind:entry-id 或 provider-id:entry-id 身分的 JSON 陣列，目前未隱藏任何入口。',
    invalid: '隱藏入口必須是包含精確原生 kind:entry-id 或 provider-id:entry-id 身分的 JSON 陣列，目前未隱藏任何入口。', saveError: '工具偏好儲存失敗，請重試。', saving: '正在儲存…', unavailable: '提供者未啟用',
  },
  ja: {
    navigation: '開いているサイドバータブ', currentSession: '現在のセッション', noTabs: 'このセッションに開いているタブはありません。', close: 'タブナビゲーションを閉じる', expand: 'サイドバーを展開', collapse: 'サイドバーを折りたたむ',
    newTab: '新しいタブ', search: 'ツールを検索、または URL を入力', open: '開く', more: 'その他のツール', noMatch: '該当するツールはありません。完全な URL を入力してください。',
    builtin: '内蔵ブラウザーで開く', external: '既定のブラウザーで開く', directUrl: 'ブラウザーのツール入口が非表示でも、URL は直接開けます。',
    manage: 'ツールを管理', managementHint: '表示するツールを選びます。開いているタブは維持されます。', hidden: '非表示の入口', show: '表示', recover: '復元', reset: 'すべて表示／非表示設定を消去',
    legacy: '上流のカンマ区切り ID は非対応です。正確な kind:entry-id または provider-id:entry-id の JSON 配列を使用してください。非表示は適用されていません。',
    invalid: '非表示設定には正確な kind:entry-id または provider-id:entry-id の JSON 配列が必要です。非表示は適用されていません。', saveError: '設定を保存できませんでした。再試行してください。', saving: '保存中…', unavailable: 'プロバイダーは利用できません',
  },
  ko: {
    navigation: '열린 사이드바 탭', currentSession: '현재 세션', noTabs: '현재 세션에 열린 탭이 없습니다.', close: '탭 탐색 닫기', expand: '사이드바 펼치기', collapse: '사이드바 접기',
    newTab: '새 탭', search: '도구 검색 또는 URL 입력', open: '열기', more: '더 많은 도구', noMatch: '일치하는 도구가 없습니다. 전체 URL을 입력하세요.',
    builtin: '내장 브라우저에서 열기', external: '기본 브라우저에서 열기', directUrl: '브라우저 도구 항목을 숨겨도 URL은 직접 열 수 있습니다.',
    manage: '도구 관리', managementHint: '표시할 도구를 선택하세요. 열린 탭은 유지됩니다.', hidden: '숨긴 항목', show: '표시', recover: '복원', reset: '모두 표시 / 숨김 설정 지우기',
    legacy: '상위 버전의 쉼표 ID는 호환되지 않습니다. 정확한 kind:entry-id 또는 provider-id:entry-id의 JSON 배열을 사용하세요. 숨김은 적용되지 않았습니다.',
    invalid: '숨김 설정에는 정확한 kind:entry-id 또는 provider-id:entry-id의 JSON 배열이 필요합니다. 숨김은 적용되지 않았습니다.', saveError: '설정을 저장하지 못했습니다. 다시 시도하세요.', saving: '저장 중…', unavailable: '공급자 사용 불가',
  },
  es: {
    navigation: 'Pestañas abiertas de la barra lateral', currentSession: 'Sesión actual', noTabs: 'No hay pestañas abiertas en esta sesión.', close: 'Cerrar navegación de pestañas', expand: 'Expandir barra lateral', collapse: 'Contraer barra lateral',
    newTab: 'Nueva pestaña', search: 'Buscar herramientas o introducir URL', open: 'Abrir', more: 'Más herramientas', noMatch: 'No hay herramientas coincidentes. Introduce una URL completa.',
    builtin: 'Abrir en el navegador integrado', external: 'Abrir en el navegador predeterminado', directUrl: 'Las URL se abren directamente aunque la entrada del navegador esté oculta.',
    manage: 'Gestionar herramientas', managementHint: 'Elige las herramientas visibles. Las pestañas abiertas se conservan.', hidden: 'Entradas ocultas', show: 'Mostrar', recover: 'Restaurar', reset: 'Mostrar todo / borrar entradas ocultas',
    legacy: 'Los ID originales separados por comas no son compatibles. Usa un array JSON de identidades exactas kind:entry-id o provider-id:entry-id. No se ha ocultado ninguna entrada.',
    invalid: 'Se necesita un array JSON de identidades exactas kind:entry-id o provider-id:entry-id. No se ha ocultado ninguna entrada.', saveError: 'No se pudo guardar. Inténtalo de nuevo.', saving: 'Guardando…', unavailable: 'Proveedor no disponible',
  },
  fr: {
    navigation: 'Onglets latéraux ouverts', currentSession: 'Session actuelle', noTabs: 'Aucun onglet ouvert dans cette session.', close: 'Fermer la navigation des onglets', expand: 'Développer la barre latérale', collapse: 'Réduire la barre latérale',
    newTab: 'Nouvel onglet', search: 'Rechercher un outil ou saisir une URL', open: 'Ouvrir', more: 'Plus d’outils', noMatch: 'Aucun outil correspondant. Saisissez une URL complète.',
    builtin: 'Ouvrir dans le navigateur intégré', external: 'Ouvrir dans le navigateur par défaut', directUrl: 'Les URL s’ouvrent directement même si l’entrée du navigateur est masquée.',
    manage: 'Gérer les outils', managementHint: 'Choisissez les outils visibles. Les onglets ouverts sont conservés.', hidden: 'Entrées masquées', show: 'Afficher', recover: 'Restaurer', reset: 'Tout afficher / effacer les entrées masquées',
    legacy: 'Les ID d’origine séparés par des virgules sont incompatibles. Utilisez un tableau JSON d’identités exactes kind:entry-id ou provider-id:entry-id. Aucune entrée n’a été masquée.',
    invalid: 'Un tableau JSON d’identités exactes kind:entry-id ou provider-id:entry-id est requis. Aucune entrée n’a été masquée.', saveError: 'Échec de l’enregistrement. Réessayez.', saving: 'Enregistrement…', unavailable: 'Fournisseur indisponible',
  },
  de: {
    navigation: 'Geöffnete Seitenleisten-Tabs', currentSession: 'Aktuelle Sitzung', noTabs: 'Keine offenen Tabs in dieser Sitzung.', close: 'Tab-Navigation schließen', expand: 'Seitenleiste ausklappen', collapse: 'Seitenleiste einklappen',
    newTab: 'Neuer Tab', search: 'Werkzeuge suchen oder URL eingeben', open: 'Öffnen', more: 'Weitere Werkzeuge', noMatch: 'Keine passenden Werkzeuge. Gib eine vollständige URL ein.',
    builtin: 'Im integrierten Browser öffnen', external: 'Im Standardbrowser öffnen', directUrl: 'URLs werden auch bei ausgeblendetem Browser-Eintrag direkt geöffnet.',
    manage: 'Werkzeuge verwalten', managementHint: 'Wähle die sichtbaren Werkzeuge. Offene Tabs bleiben erhalten.', hidden: 'Ausgeblendete Einträge', show: 'Anzeigen', recover: 'Wiederherstellen', reset: 'Alle anzeigen / ausgeblendete Einträge löschen',
    legacy: 'Ursprüngliche kommagetrennte IDs sind inkompatibel. Verwende ein JSON-Array exakter kind:entry-id- oder provider-id:entry-id-Identitäten. Es wurde nichts ausgeblendet.',
    invalid: 'Ein JSON-Array exakter kind:entry-id- oder provider-id:entry-id-Identitäten ist erforderlich. Es wurde nichts ausgeblendet.', saveError: 'Speichern fehlgeschlagen. Bitte erneut versuchen.', saving: 'Speichern…', unavailable: 'Anbieter nicht verfügbar',
  },
  tr: {
    navigation: 'Açık kenar çubuğu sekmeleri', currentSession: 'Geçerli oturum', noTabs: 'Bu oturumda açık sekme yok.', close: 'Sekme gezinmesini kapat', expand: 'Kenar çubuğunu genişlet', collapse: 'Kenar çubuğunu daralt',
    newTab: 'Yeni sekme', search: 'Araç ara veya URL gir', open: 'Aç', more: 'Diğer araçlar', noMatch: 'Eşleşen araç yok. Tam bir URL girin.',
    builtin: 'Yerleşik tarayıcıda aç', external: 'Varsayılan tarayıcıda aç', directUrl: 'Tarayıcı araç girişi gizli olsa da URL doğrudan açılır.',
    manage: 'Araçları yönet', managementHint: 'Görünecek araçları seçin. Açık sekmeler korunur.', hidden: 'Gizli girişler', show: 'Göster', recover: 'Geri yükle', reset: 'Tümünü göster / gizli girişleri temizle',
    legacy: 'Üst sürümün virgüllü kimlikleri uyumsuzdur. Tam kind:entry-id veya provider-id:entry-id kimliklerinden oluşan JSON dizisi kullanın. Hiçbir giriş gizlenmedi.',
    invalid: 'Tam kind:entry-id veya provider-id:entry-id kimliklerinden oluşan JSON dizisi gerekir. Hiçbir giriş gizlenmedi.', saveError: 'Tercih kaydedilemedi. Yeniden deneyin.', saving: 'Kaydediliyor…', unavailable: 'Sağlayıcı kullanılamıyor',
  },
}

/** Local copy keeps this feature independent of the shared settings dictionary's integration. */
export function nativeSidebarCopy(language: string): NativeSidebarCopy {
  const locale = language.trim().toLowerCase().replaceAll('_', '-')
  const key = /^(?:zh-(?:tw|hk|mo|hant)(?:-|$))/.test(locale) ? 'zh-TW'
    : locale.startsWith('zh') || locale === 'yue' ? 'zh-CN' : locale.split('-')[0]!
  return COPY[key] ?? COPY.en!
}
