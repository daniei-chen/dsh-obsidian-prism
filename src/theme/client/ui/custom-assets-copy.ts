import type { PrismLocaleCode } from '../../shared/i18n.ts'

export type CustomFontSaveState = 'clean' | 'dirty' | 'saving' | 'failed' | 'invalid' | 'conflict'

export interface CustomFontSaveCopy {
  readonly dirty: string
  readonly saving: string
  readonly failed: string
  readonly invalid: string
  readonly conflict: string
  readonly retry: string
  readonly keep: string
  readonly latest: string
}

export interface CustomCssCopy {
  readonly title: string
  readonly description: string
  readonly save: string
  readonly reload: string
  readonly saved: string
  readonly loading: string
  readonly unsaved: string
  readonly active: (kilobytes: number) => string
  readonly missing: string
  readonly empty: string
  readonly disabled: string
  readonly blocked: (count: number) => string
  readonly rejectedTooLarge: string
  readonly rejectedSymlink: string
  readonly rejectedNonFile: string
  readonly error: string
  readonly conflictWhat: string
  readonly conflictWhy: string
  readonly conflictAction: string
}

/** Font editor feedback adapted from the pinned nine-locale custom-assets surface. */
export const CUSTOM_FONT_SAVE_COPY: Readonly<Record<PrismLocaleCode, CustomFontSaveCopy>> = {
  'zh-CN': {
    dirty: '未保存', saving: '正在保存…', failed: '保存失败，草稿已保留。',
    invalid: '字体名称无效，未保存。', conflict: '字体已在其他位置更改。',
    retry: '重试', keep: '保留我的字体', latest: '使用最新值',
  },
  'zh-TW': {
    dirty: '未儲存', saving: '儲存中…', failed: '儲存失敗，已保留草稿。',
    invalid: '字型名稱無效，未儲存。', conflict: '字型已在其他位置變更。',
    retry: '重試', keep: '保留我的字型', latest: '使用最新值',
  },
  en: {
    dirty: 'Unsaved', saving: 'Saving…', failed: 'Save failed. Draft retained.',
    invalid: 'Invalid font name. Not saved.', conflict: 'Font changed elsewhere.',
    retry: 'Retry', keep: 'Keep mine', latest: 'Use latest',
  },
  ja: {
    dirty: '未保存', saving: '保存中…', failed: '保存できません。下書きは保持されます。',
    invalid: 'フォント名が無効なため未保存です。', conflict: '別の場所でフォントが変更されました。',
    retry: '再試行', keep: '自分の設定を保存', latest: '最新の値を使用',
  },
  ko: {
    dirty: '저장 안 됨', saving: '저장 중…', failed: '저장하지 못했습니다. 초안은 유지됩니다.',
    invalid: '글꼴 이름이 잘못되어 저장하지 않았습니다.', conflict: '다른 곳에서 글꼴을 변경했습니다.',
    retry: '다시 시도', keep: '내 설정 유지', latest: '최신 값 사용',
  },
  es: {
    dirty: 'Sin guardar', saving: 'Guardando…', failed: 'Error al guardar. Se conserva el borrador.',
    invalid: 'Fuente no válida. No se guardó.', conflict: 'La fuente cambió en otro lugar.',
    retry: 'Reintentar', keep: 'Usar mi fuente', latest: 'Usar la más reciente',
  },
  fr: {
    dirty: 'Non enregistré', saving: 'Enregistrement…', failed: 'Échec. Brouillon conservé.',
    invalid: 'Nom de police incorrect. Non enregistré.', conflict: 'Police modifiée ailleurs.',
    retry: 'Réessayer', keep: 'Garder ma police', latest: 'Utiliser la dernière valeur',
  },
  de: {
    dirty: 'Ungespeichert', saving: 'Speichern…', failed: 'Speichern fehlgeschlagen. Entwurf beibehalten.',
    invalid: 'Ungültiger Schriftname. Nicht gespeichert.', conflict: 'Schrift wurde anderweitig geändert.',
    retry: 'Erneut versuchen', keep: 'Meine übernehmen', latest: 'Aktuelle übernehmen',
  },
  tr: {
    dirty: 'Kaydedilmedi', saving: 'Kaydediliyor…', failed: 'Kaydedilemedi. Taslak korundu.',
    invalid: 'Geçersiz yazı tipi adı. Kaydedilmedi.', conflict: 'Yazı tipi başka bir yerde değiştirildi.',
    retry: 'Yeniden dene', keep: 'Benimkini tut', latest: 'Son değeri kullan',
  },
}

/** custom.css labels and file states from the pinned nine-locale dictionary. */
export const CUSTOM_CSS_COPY: Readonly<Record<PrismLocaleCode, CustomCssCopy>> = {
  'zh-CN': {
    title: '自定义 CSS', description: '本地样式即时预览。保存时使用上游清理器移除远程导入及危险表达式；升级保留文件。',
    save: '保存样式', reload: '重新载入', saved: '本地样式已保存', loading: '正在读取 custom.css…', unsaved: '有未保存的样式。',
    active: kb => `已生效 (${kb} KB)`, missing: '未检测到 custom.css（零开销待命）',
    empty: 'custom.css 当前为空或仅含注释（保存后自动热重载）', disabled: '已关闭（本地文件保留不受影响）',
    blocked: count => `已安全拦截 ${count} 条规则`, rejectedTooLarge: '已拒绝：超过 256 KB 安全上限。请在插件目录处理。',
    rejectedSymlink: '已拒绝：不允许符号链接或非普通文件。请在插件目录检查。', rejectedNonFile: '已拒绝：custom.css 不是普通文件。',
    error: '读取 custom.css 失败，请检查文件权限。',
    conflictWhat: 'custom.css 已在其他位置更改。', conflictWhy: '草稿仍会保留；重试时使用最新修订号保存。', conflictAction: '保存我的草稿',
  },
  'zh-TW': {
    title: '自訂 CSS', description: '本機樣式即時預覽。儲存時使用上游清理器移除遠端匯入及危險運算式；升級保留檔案。',
    save: '儲存樣式', reload: '重新載入', saved: '本機樣式已儲存', loading: '正在讀取 custom.css…', unsaved: '有未儲存的樣式。',
    active: kb => `已生效 (${kb} KB)`, missing: '未偵測到 custom.css（零開銷待命）',
    empty: 'custom.css 目前為空或僅含註解（儲存後自動熱重載）', disabled: '已關閉（本機檔案保留不受影響）',
    blocked: count => `已安全攔截 ${count} 條規則`, rejectedTooLarge: '已拒絕：超過 256 KB 安全上限。請在外掛目錄處理。',
    rejectedSymlink: '已拒絕：不允許符號連結或非一般檔案。請在外掛目錄檢查。', rejectedNonFile: '已拒絕：custom.css 不是一般檔案。',
    error: '讀取 custom.css 失敗，請檢查檔案權限。',
    conflictWhat: 'custom.css 已在其他位置變更。', conflictWhy: '草稿仍會保留；重試時使用最新修訂號儲存。', conflictAction: '儲存我的草稿',
  },
  en: {
    title: 'Custom CSS', description: 'Preview local styles. The upstream sanitizer removes remote imports and unsafe expressions when saving; upgrades preserve the file.',
    save: 'Save styles', reload: 'Reload', saved: 'Local styles saved', loading: 'Reading custom.css…', unsaved: 'Styles have unsaved changes.',
    active: kb => `Active (${kb} KB)`, missing: 'No custom.css found (0 overhead)',
    empty: 'custom.css is currently empty or comment-only (saves auto hot-reload)', disabled: 'Disabled (local file preserved)',
    blocked: count => `Blocked ${count} unsafe rule(s) for safety`, rejectedTooLarge: 'Rejected: exceeds the 256 KB safety limit. Inspect it in the plugin folder.',
    rejectedSymlink: 'Rejected: symlinks and non-regular files are not allowed. Inspect the plugin folder.', rejectedNonFile: 'Rejected: custom.css is not a regular file.',
    error: 'Failed to read custom.css. Check file permissions.',
    conflictWhat: 'custom.css changed elsewhere.', conflictWhy: 'Your draft is retained. Retry saves it with the latest revision.', conflictAction: 'Save my draft',
  },
  ja: {
    title: 'カスタム CSS', description: 'ローカルスタイルを反映します。上流の検証で外部参照や危険な式を除去し、更新後も保存します。',
    save: 'スタイルを保存', reload: '再読み込み', saved: 'ローカルスタイルを保存しました', loading: 'custom.css を読み込み中…', unsaved: '未保存のスタイルがあります。',
    active: kb => `適用中 (${kb} KB)`, missing: 'custom.css 未検出（ゼロ負荷待機）',
    empty: 'custom.css は空かコメントのみです（保存時に自動反映）', disabled: '無効（ローカルファイルは保持）',
    blocked: count => `安全のため ${count} 件のルールをブロックしました`, rejectedTooLarge: '拒否：256 KB の安全上限を超過しています。プラグインフォルダーで確認してください。',
    rejectedSymlink: '拒否：シンボリックリンクや通常ファイル以外は許可されません。プラグインフォルダーを確認してください。', rejectedNonFile: '拒否：custom.css が通常ファイルではありません。',
    error: 'custom.css の読み込みに失敗しました。ファイル権限を確認してください。',
    conflictWhat: 'custom.css が別の場所で変更されました。', conflictWhy: '下書きは保持されます。再試行時に最新のリビジョンで保存します。', conflictAction: '下書きを保存',
  },
  ko: {
    title: '사용자 CSS', description: '로컬 스타일을 적용합니다. 원본 검증기로 외부 가져오기와 위험한 식을 제거하고 업데이트 후에도 파일을 보존합니다.',
    save: '스타일 저장', reload: '새로 고침', saved: '로컬 스타일을 저장했습니다', loading: 'custom.css를 읽는 중…', unsaved: '저장하지 않은 스타일이 있습니다.',
    active: kb => `적용됨 (${kb} KB)`, missing: 'custom.css 없음 (오버헤드 0)',
    empty: 'custom.css가 비어 있거나 주석만 있습니다 (저장 시 자동 반영)', disabled: '비활성화됨 (로컬 파일 보존)',
    blocked: count => `안전을 위해 규칙 ${count}개를 차단했습니다`, rejectedTooLarge: '거부됨: 256 KB 안전 제한을 초과했습니다. 플러그인 폴더에서 확인하세요.',
    rejectedSymlink: '거부됨: 심볼릭 링크 또는 일반 파일이 아닌 항목은 허용되지 않습니다. 플러그인 폴더를 확인하세요.', rejectedNonFile: '거부됨: custom.css가 일반 파일이 아닙니다.',
    error: 'custom.css를 읽지 못했습니다. 파일 권한을 확인하세요.',
    conflictWhat: 'custom.css가 다른 곳에서 변경되었습니다.', conflictWhy: '초안은 유지됩니다. 다시 시도하면 최신 리비전으로 저장합니다.', conflictAction: '내 초안 저장',
  },
  es: {
    title: 'CSS personalizado', description: 'Vista previa local. El saneador original elimina importaciones remotas y expresiones peligrosas. Las actualizaciones conservan el archivo.',
    save: 'Guardar estilos', reload: 'Recargar', saved: 'Estilos locales guardados', loading: 'Leyendo custom.css…', unsaved: 'Hay estilos sin guardar.',
    active: kb => `Activo (${kb} KB)`, missing: 'No se encontró custom.css (sin carga)',
    empty: 'custom.css está vacío o solo contiene comentarios (se recarga al guardar)', disabled: 'Desactivado (archivo local conservado)',
    blocked: count => `Se bloquearon ${count} regla(s) no seguras`, rejectedTooLarge: 'Rechazado: supera el límite de seguridad de 256 KB. Revísalo en la carpeta del complemento.',
    rejectedSymlink: 'Rechazado: no se permiten enlaces simbólicos ni archivos no regulares. Revisa la carpeta del complemento.', rejectedNonFile: 'Rechazado: custom.css no es un archivo regular.',
    error: 'No se pudo leer custom.css. Revisa los permisos del archivo.',
    conflictWhat: 'custom.css cambió en otro lugar.', conflictWhy: 'Se conserva el borrador. Reintentar lo guardará con la revisión más reciente.', conflictAction: 'Guardar mi borrador',
  },
  fr: {
    title: 'CSS personnalisé', description: 'Aperçu local. Le filtre amont retire les imports distants et expressions dangereuses. Le fichier est conservé après mise à jour.',
    save: 'Enregistrer', reload: 'Recharger', saved: 'Styles locaux enregistrés', loading: 'Lecture de custom.css…', unsaved: 'Des styles ne sont pas enregistrés.',
    active: kb => `Actif (${kb} Ko)`, missing: 'Aucun custom.css détecté (aucune surcharge)',
    empty: 'custom.css est vide ou ne contient que des commentaires (rechargement à l’enregistrement)', disabled: 'Désactivé (fichier local conservé)',
    blocked: count => `${count} règle(s) non sûre(s) bloquée(s) par sécurité`, rejectedTooLarge: 'Refusé : dépasse la limite de sécurité de 256 Ko. Vérifiez-le dans le dossier du module.',
    rejectedSymlink: 'Refusé : les liens symboliques et fichiers non réguliers sont interdits. Vérifiez le dossier du module.', rejectedNonFile: 'Refusé : custom.css n’est pas un fichier régulier.',
    error: 'Impossible de lire custom.css. Vérifiez les droits du fichier.',
    conflictWhat: 'custom.css a changé ailleurs.', conflictWhy: 'Votre brouillon est conservé. Réessayer l’enregistrera avec la dernière révision.', conflictAction: 'Enregistrer mon brouillon',
  },
  de: {
    title: 'Eigenes CSS', description: 'Lokale Vorschau. Der Originalfilter entfernt entfernte Importe und gefährliche Ausdrücke. Die Datei bleibt bei Updates erhalten.',
    save: 'Stile speichern', reload: 'Neu laden', saved: 'Lokale Stile gespeichert', loading: 'custom.css wird gelesen…', unsaved: 'Stile sind ungespeichert.',
    active: kb => `Aktiv (${kb} KB)`, missing: 'Keine custom.css gefunden (kein Aufwand)',
    empty: 'custom.css ist leer oder enthält nur Kommentare (Hot-Reload beim Speichern)', disabled: 'Deaktiviert (lokale Datei bleibt erhalten)',
    blocked: count => `${count} unsichere Regel(n) aus Sicherheitsgründen blockiert`, rejectedTooLarge: 'Abgelehnt: Überschreitet das Sicherheitslimit von 256 KB. Im Plugin-Ordner prüfen.',
    rejectedSymlink: 'Abgelehnt: Symlinks und Nicht-Standarddateien sind nicht zulässig. Plugin-Ordner prüfen.', rejectedNonFile: 'Abgelehnt: custom.css ist keine Standarddatei.',
    error: 'custom.css konnte nicht gelesen werden. Dateirechte prüfen.',
    conflictWhat: 'custom.css wurde anderweitig geändert.', conflictWhy: 'Der Entwurf bleibt erhalten. Beim Wiederholen wird er mit der neuesten Revision gespeichert.', conflictAction: 'Meinen Entwurf speichern',
  },
  tr: {
    title: 'Özel CSS', description: 'Yerel önizleme. Kaynak temizleyici uzak içe aktarmaları ve tehlikeli ifadeleri kaldırır. Güncellemeler dosyayı korur.',
    save: 'Stilleri kaydet', reload: 'Yenile', saved: 'Yerel stiller kaydedildi', loading: 'custom.css okunuyor…', unsaved: 'Kaydedilmemiş stiller var.',
    active: kb => `Etkin (${kb} KB)`, missing: 'custom.css bulunamadı (sıfır yük)',
    empty: 'custom.css boş veya yalnızca yorum içeriyor (kaydetmede otomatik yenilenir)', disabled: 'Devre dışı (yerel dosya korunur)',
    blocked: count => `Güvenlik için ${count} güvensiz kural engellendi`, rejectedTooLarge: 'Reddedildi: 256 KB güvenlik sınırını aşıyor. Eklenti klasöründe inceleyin.',
    rejectedSymlink: 'Reddedildi: sembolik bağlantılar ve normal olmayan dosyalar kullanılamaz. Eklenti klasörünü kontrol edin.', rejectedNonFile: 'Reddedildi: custom.css normal bir dosya değil.',
    error: 'custom.css okunamadı. Dosya izinlerini kontrol edin.',
    conflictWhat: 'custom.css başka bir yerde değişti.', conflictWhy: 'Taslak korunur. Yeniden denemek onu en son revizyonla kaydeder.', conflictAction: 'Taslağımı kaydet',
  },
}
