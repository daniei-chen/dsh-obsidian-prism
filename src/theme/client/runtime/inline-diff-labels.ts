import type { PrismLocaleCode } from '../../shared/i18n.ts'

/** Short labels for the bounded preview. Shared actions use translatePrism. */
export const diffLabels = {
  'zh-CN': {
    worktree: '工作区累计改动', staged: '已暂存的改动', 'last-commit': '此文件上次提交的改动', snapshot: '当前文件快照',
    clipped: '长行已截断', limited: '仅展示部分差异', binary: '无法预览二进制文件', protected: '隐私保护已阻止预览',
    timeout: '预览超时，请重试', busy: '预览繁忙，请重试', open: '展开行内对比', close: '收起行内对比',
    moreLines: '展开其余 {n} 行',
  },
  'zh-TW': {
    worktree: '工作區累計變更', staged: '已暫存的變更', 'last-commit': '此檔案上次提交的變更', snapshot: '目前檔案快照',
    clipped: '長行已截斷', limited: '僅顯示部分差異', binary: '無法預覽二進位檔案', protected: '隱私保護已阻止預覽',
    timeout: '預覽逾時，請重試', busy: '預覽忙碌中，請重試', open: '展開行內對比', close: '收合行內對比',
    moreLines: '展開其餘 {n} 行',
  },
  en: {
    worktree: 'Working tree vs HEAD', staged: 'Staged changes', 'last-commit': 'Last commit for this file', snapshot: 'Current file snapshot',
    clipped: 'Long line clipped', limited: 'Diff exceeds inline threshold', binary: 'Binary file cannot be previewed inline', protected: 'Privacy rules prevent this preview',
    timeout: 'Preview timed out. Try again.', busy: 'Preview is busy. Try again.', open: 'Expand inline diff', close: 'Collapse inline diff',
    moreLines: 'Show {n} more lines',
  },
  ja: {
    worktree: '作業ツリーと HEAD の差分', staged: 'ステージ済みの変更', 'last-commit': 'このファイルの直近のコミット', snapshot: '現在のファイルのスナップショット',
    clipped: '長い行を省略', limited: '差分の一部のみ表示', binary: 'バイナリはプレビューできません', protected: 'プライバシー保護のためプレビューできません',
    timeout: 'プレビューがタイムアウトしました。再試行してください。', busy: '処理中です。再試行してください。', open: 'インライン差分を展開', close: 'インライン差分を閉じる',
    moreLines: '残り {n} 行を表示',
  },
  ko: {
    worktree: 'HEAD 대비 작업 트리 변경', staged: '스테이징된 변경', 'last-commit': '이 파일의 마지막 커밋', snapshot: '현재 파일 스냅샷',
    clipped: '긴 줄 생략', limited: '차이 일부만 표시', binary: '바이너리 파일은 미리 볼 수 없습니다', protected: '개인정보 보호로 미리보기가 차단되었습니다',
    timeout: '미리보기 시간이 초과되었습니다. 다시 시도하세요.', busy: '처리 중입니다. 다시 시도하세요.', open: '인라인 차이 펼치기', close: '인라인 차이 접기',
    moreLines: '나머지 {n}줄 표시',
  },
  es: {
    worktree: 'Cambios respecto a HEAD', staged: 'Cambios preparados', 'last-commit': 'Último commit del archivo', snapshot: 'Instantánea actual del archivo',
    clipped: 'Línea larga recortada', limited: 'Solo se muestra parte del diff', binary: 'No hay vista previa para archivos binarios', protected: 'Vista previa bloqueada por privacidad',
    timeout: 'Tiempo agotado. Inténtalo de nuevo.', busy: 'Vista previa ocupada. Inténtalo de nuevo.', open: 'Expandir diff en línea', close: 'Contraer diff en línea',
    moreLines: 'Mostrar {n} líneas más',
  },
  fr: {
    worktree: 'Modifications depuis HEAD', staged: 'Modifications indexées', 'last-commit': 'Dernier commit du fichier', snapshot: 'Instantané actuel du fichier',
    clipped: 'Ligne longue tronquée', limited: 'Aperçu partiel des différences', binary: 'Aperçu binaire indisponible', protected: 'Aperçu bloqué pour des raisons de confidentialité',
    timeout: 'Délai dépassé. Réessayez.', busy: 'Aperçu occupé. Réessayez.', open: 'Déplier le diff en ligne', close: 'Replier le diff en ligne',
    moreLines: 'Afficher {n} lignes de plus',
  },
  de: {
    worktree: 'Änderungen gegenüber HEAD', staged: 'Vorgemerkte Änderungen', 'last-commit': 'Letzter Commit für diese Datei', snapshot: 'Aktueller Dateistand',
    clipped: 'Lange Zeile gekürzt', limited: 'Nur ein Teil des Diffs wird angezeigt', binary: 'Keine Vorschau für Binärdateien', protected: 'Vorschau aus Datenschutzgründen gesperrt',
    timeout: 'Zeitüberschreitung. Erneut versuchen.', busy: 'Vorschau ausgelastet. Erneut versuchen.', open: 'Inline-Diff ausklappen', close: 'Inline-Diff einklappen',
    moreLines: '{n} weitere Zeilen anzeigen',
  },
  tr: {
    worktree: 'HEAD’e göre değişiklikler', staged: 'Hazırlanan değişiklikler', 'last-commit': 'Dosyanın son işlemesi', snapshot: 'Dosyanın güncel görüntüsü',
    clipped: 'Uzun satır kısaltıldı', limited: 'Farkın bir bölümü gösteriliyor', binary: 'İkili dosya önizlenemez', protected: 'Önizleme gizlilik kuralları nedeniyle engellendi',
    timeout: 'Önizleme zaman aşımına uğradı. Tekrar deneyin.', busy: 'Önizleme meşgul. Tekrar deneyin.', open: 'Satır içi farkı genişlet', close: 'Satır içi farkı daralt',
    moreLines: 'Kalan {n} satırı göster',
  },
} satisfies Record<PrismLocaleCode, Record<string, string>>
