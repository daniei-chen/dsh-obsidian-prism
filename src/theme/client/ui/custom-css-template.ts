import type { PrismLocaleCode } from '../../shared/i18n.ts'

// Adapted from RMvdesi / Obsidian Prism beta.10, src/utils/custom-css-io.cjs
// and vendor/prism-dock/dock-tab-appearance.js (6a8919dd41ee5db907692d79cbf7094f18787456, GPL-3.0-only).
// Host reads omit comment-only files. Keep the blocks, but opt in to each declaration separately.
export const CUSTOM_CSS_TEMPLATE = `/* Obsidian Prism - User Custom CSS (custom.css)
 * Local CSS only, up to 256 KiB. Avoid imports and remote URLs.
 * Uncomment the declarations you want, then save and enable Custom CSS.
 */

/* UI, chat and code fonts */
:root {
  /* --ag-prism-ui-font: "Inter", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif; */
  /* --ag-prism-chat-font: "Charter", "Georgia", "Noto Serif SC", serif; */
  /* --ag-prism-code-font: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace; */
}

/* Dark theme accent */
html:root[data-ag-cs-style][data-ag-cs-theme="dark"] {
  /* --ag-cs-accent: #669df6 !important; */
}

/* Composer corners */
html[data-ag-cs-style] [data-composer-card] {
  /* border-radius: 19px !important; */
}
`

type TemplateCopy = readonly [insert: string, hint: string, discard: string]

export const CSS_TEMPLATE_COPY: Record<PrismLocaleCode, TemplateCopy> = {
  'zh-CN': ['插入模板', '仅空白样式可插入模板。取消所需示例的注释后，点击“保存样式”写入文件。', '重新载入会丢弃未保存的样式，继续吗？'],
  'zh-TW': ['插入範本', '僅空白樣式可插入範本。取消所需範例的註解後，按「儲存樣式」寫入檔案。', '重新載入會捨棄未儲存的樣式，要繼續嗎？'],
  en: ['Insert template', 'Start with an empty stylesheet. Uncomment the examples you want, then select Save styles to write the file.', 'Reload and discard unsaved styles?'],
  ja: ['テンプレートを挿入', '空のスタイルシートに挿入できます。必要な例のコメントを外し、「スタイルを保存」でファイルに書き込みます。', '未保存のスタイルを破棄して再読み込みしますか？'],
  ko: ['템플릿 삽입', '빈 스타일시트에만 삽입할 수 있습니다. 원하는 예제의 주석을 해제하고 스타일 저장을 눌러 파일에 저장하세요.', '저장하지 않은 스타일을 버리고 새로고침할까요?'],
  es: ['Insertar plantilla', 'Empieza con una hoja vacía. Descomenta los ejemplos que quieras y pulsa Guardar estilos para escribir el archivo.', '¿Recargar y descartar los estilos sin guardar?'],
  fr: ['Insérer un modèle', 'Partez d’une feuille vide. Décommentez les exemples souhaités et cliquez sur Enregistrer pour écrire le fichier.', 'Recharger et abandonner les styles non enregistrés ?'],
  de: ['Vorlage einfügen', 'Mit einem leeren Stylesheet beginnen. Gewünschte Beispiele auskommentieren und mit „Stile speichern“ in die Datei schreiben.', 'Neu laden und ungespeicherte Stile verwerfen?'],
  tr: ['Şablon ekle', 'Boş bir stil sayfasıyla başlayın. İstediğiniz örnekleri yorumdan çıkarın ve dosyaya yazmak için Stilleri kaydet düğmesine basın.', 'Kaydedilmemiş stiller silinip dosya yeniden yüklensin mi?'],
}
