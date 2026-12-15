import clsx from 'clsx'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismSettings } from '../../shared/schema.ts'
import { nativeSidebarCopy } from '../../shared/native-sidebar.ts'
import { runtimeSettingsCopy } from './runtime-settings-copy.ts'
import css from './PrismSettings.module.css'

const COPY: Record<PrismLocaleCode, readonly string[]> = {
  'zh-CN': ['差异预览', '独立控制对话内的文件差异展开，不受右键菜单开关影响。', '离电省电', '使用电池供电时暂停主题动效，接通电源后恢复原有设置。'],
  'zh-TW': ['差異預覽', '獨立控制對話內的檔案差異展開，不受右鍵選單開關影響。', '離電省電', '使用電池供電時暫停主題動效，接通電源後恢復原有設定。'],
  en: ['Inline diff', 'Control in-conversation file diffs independently of the context menu.', 'Battery saver', 'Pause theme motion on battery power and restore your preferences when charging.'],
  ja: ['差分プレビュー', 'コンテキストメニューとは独立して会話内の差分を制御します。', 'バッテリー節約', 'バッテリー使用中は動きを停止し、充電時に元の設定に戻します。'],
  ko: ['인라인 차이', '상황에 맞는 메뉴와 별도로 대화의 파일 차이를 제어합니다.', '배터리 절약', '배터리 사용 시 테마 동작을 멈추고 충전 시 원래 설정으로 돌아갑니다.'],
  es: ['Diferencias integradas', 'Controla las diferencias de archivos sin depender del menú contextual.', 'Ahorro de batería', 'Pausa las animaciones al usar batería y restaura tus ajustes al cargar.'],
  fr: ['Diff intégré', 'Contrôlez les différences de fichiers indépendamment du menu contextuel.', 'Économie de batterie', 'Suspendez les animations sur batterie et restaurez vos préférences en charge.'],
  de: ['Inline-Diff', 'Dateiunterschiede unabhängig vom Kontextmenü steuern.', 'Akkusparmodus', 'Bewegung im Akkubetrieb anhalten und beim Laden die Einstellungen wiederherstellen.'],
  tr: ['Satır içi fark', 'Dosya farklarını bağlam menüsünden bağımsız olarak denetleyin.', 'Pil tasarrufu', 'Pilde tema hareketini duraklatın, şarj sırasında tercihlerinizi geri yükleyin.'],
}

const EXTRA = {
  "zh-CN": [
    "提示词增强",
    "使用上游原版增强、预览和还原流程；端点和模型在下方配置。",
    "上下文保护",
    "使用实际采样容量触发可取消的八秒压缩倒计时；草稿、生成和待审批时暂停。",
    "禁止输入框抢焦点",
    "保留点击、Tab 和输入法，只阻止非主动的输入框自动聚焦。",
    "宿主动效优化",
    "沿用上游可视区观察器，暂停屏外的非运行指示动画。"
  ],
  "zh-TW": [
    "提示詞增強",
    "使用原版增強、預覽及還原流程。",
    "上下文保護",
    "依實際容量啟動可取消的八秒壓縮倒數。",
    "禁止輸入框搶焦點",
    "保留點擊、Tab 及輸入法。",
    "宿主動效最佳化",
    "暫停畫面外非執行中的動畫。"
  ],
  "en": [
    "Prompt enhancer",
    "Original enhance, preview and restore workflow; configure the endpoint and model below.",
    "Context guard",
    "Cancellable eight-second compact countdown using real capacity; pauses for drafts, generation and approvals.",
    "Strict input focus",
    "Preserve clicks, Tab and IME while blocking unsolicited composer focus.",
    "Host animation optimization",
    "Original viewport observer pauses offscreen animations while retaining active indicators."
  ],
  "ja": [
    "プロンプト改善",
    "元の改善・プレビュー・復元フローです。",
    "コンテキスト保護",
    "実容量によるキャンセル可能な8秒カウントダウンです。",
    "入力フォーカス保護",
    "クリック、Tab、IMEは維持します。",
    "ホスト動作最適化",
    "画面外の非アクティブなアニメーションを停止します。"
  ],
  "ko": [
    "프롬프트 개선",
    "원본 개선, 미리 보기, 복원 흐름입니다.",
    "컨텍스트 보호",
    "실제 용량을 기준으로 취소 가능한 8초 카운트다운입니다.",
    "입력 포커스 보호",
    "클릭, Tab, IME를 유지합니다.",
    "호스트 애니메이션 최적화",
    "화면 밖 비활성 애니메이션을 일시 중지합니다."
  ],
  "es": [
    "Mejorar prompt",
    "Flujo original con vista previa y restauración.",
    "Protección del contexto",
    "Cuenta atrás cancelable de ocho segundos basada en capacidad real.",
    "Proteger foco",
    "Conserva clics, Tab e IME.",
    "Optimizar animaciones",
    "Pausa las animaciones inactivas fuera de pantalla."
  ],
  "fr": [
    "Améliorer le prompt",
    "Flux original avec aperçu et restauration.",
    "Protection du contexte",
    "Compte à rebours annulable de huit secondes avec capacité réelle.",
    "Protéger le focus",
    "Conserve les clics, Tab et IME.",
    "Optimiser les animations",
    "Suspend les animations inactives hors écran."
  ],
  "de": [
    "Prompt verbessern",
    "Originalablauf mit Vorschau und Wiederherstellung.",
    "Kontextschutz",
    "Abbrechbarer Acht-Sekunden-Countdown mit echter Kapazität.",
    "Fokus schützen",
    "Klicks, Tab und IME bleiben erhalten.",
    "Animationen optimieren",
    "Inaktive Animationen außerhalb des Bilds pausieren."
  ],
  "tr": [
    "İstemi geliştir",
    "Önizleme ve geri yükleme içeren özgün akış.",
    "Bağlam koruması",
    "Gerçek kapasiteyle iptal edilebilir sekiz saniyelik geri sayım.",
    "Odağı koru",
    "Tıklama, Tab ve IME korunur.",
    "Animasyonları iyileştir",
    "Ekran dışındaki etkin olmayan animasyonları duraklatır."
  ]
} as const

const NATIVE: Record<PrismLocaleCode, readonly string[]> = {
  'zh-CN': ['侧栏标签纵向导航', '从会话顶部查看并切换已经打开的原生侧栏标签。', '日志大小只读监测', '在设置中按需读取当前会话文件的大小，不自动归档。', '使用原生侧栏起始页', '显示 Harness 的工具卡片和“更多”菜单，保留 Prism 的入口设置。'],
  'zh-TW': ['側欄分頁縱向導覽', '從對話頂端查看並切換已開啟的原生側欄分頁。', '記錄大小唯讀監測', '在設定中按需讀取目前對話檔案的大小，不自動封存。', '使用原生側欄起始頁', '顯示 Harness 工具卡片與「更多」選單，保留 Prism 的入口設定。'],
  en: ['Vertical sidebar navigation', 'View and focus open native sidebar tabs from the session header.', 'Read-only log sizes', 'Read current session file sizes on demand in settings. No automatic archive.', 'Use the native sidebar start page', 'Show Harness tool cards and the More menu. Keep your Prism launcher preferences.'],
  ja: ['サイドバーの縦型ナビゲーション', '会話ヘッダーから開いているサイドバータブに移動します。', 'ログサイズの読み取り', '設定画面で必要な時に会話ファイルのサイズを確認します。自動アーカイブは行いません。', '標準のサイドバー開始ページ', 'Harness のツールとその他メニューを表示します。Prism の設定は保持されます。'],
  ko: ['세로 사이드바 탐색', '대화 헤더에서 열린 기본 사이드바 탭을 보고 전환합니다.', '로그 크기 읽기', '설정에서 필요할 때 대화 파일 크기를 확인합니다. 자동 보관하지 않습니다.', '기본 사이드바 시작 페이지 사용', 'Harness 도구 및 더보기 메뉴를 표시합니다. Prism 설정은 유지됩니다.'],
  es: ['Navegación lateral vertical', 'Consulta y selecciona las pestañas laterales abiertas desde la cabecera.', 'Tamaño de registros', 'Consulta el tamaño de los archivos de sesión desde los ajustes, sin archivado automático.', 'Página inicial nativa de la barra lateral', 'Muestra las herramientas y el menú Más de Harness. Conserva tus preferencias de Prism.'],
  fr: ['Navigation latérale verticale', 'Consultez et sélectionnez les onglets latéraux ouverts depuis l’en-tête.', 'Taille des journaux', 'Consultez la taille des fichiers de session à la demande, sans archivage automatique.', 'Accueil natif du panneau latéral', 'Affiche les outils et le menu Plus de Harness. Vos réglages Prism sont conservés.'],
  de: ['Vertikale Seitennavigation', 'Offene Seitenleisten-Tabs über die Sitzungsüberschrift anzeigen und auswählen.', 'Protokollgrößen lesen', 'Größe der Sitzungsdateien bei Bedarf in den Einstellungen lesen, ohne automatische Archivierung.', 'Native Seitenleisten-Startseite', 'Zeigt die Werkzeuge und das Mehr-Menü von Harness. Die Prism-Einstellungen bleiben erhalten.'],
  tr: ['Dikey kenar çubuğu gezinmesi', 'Oturum başlığından açık yerel kenar çubuğu sekmelerini görüntüleyin ve seçin.', 'Günlük boyutlarını oku', 'Ayarlarda oturum dosyası boyutlarını gerektiğinde okuyun. Otomatik arşivleme yapılmaz.', 'Yerel kenar çubuğu başlangıç sayfası', 'Harness araçlarını ve Daha fazla menüsünü gösterir. Prism tercihleri korunur.'],
}

const HOVER_EXPAND_HINT: Record<PrismLocaleCode, string> = {
  'zh-CN': '悬停在纵向标签栏上时自动展开侧栏。',
  'zh-TW': '將游標停留在縱向分頁列上時，自動展開側欄。',
  en: 'Hover over the vertical tab rail to expand the sidebar automatically.',
  ja: '縦型タブにカーソルを合わせると、サイドバーを自動で展開します。',
  ko: '세로 탭 위에 포인터를 두면 사이드바가 자동으로 펼쳐집니다.',
  es: 'Pasa el cursor sobre las pestañas verticales para expandir la barra lateral automáticamente.',
  fr: 'Survolez les onglets verticaux pour déployer automatiquement le panneau latéral.',
  de: 'Beim Überfahren der vertikalen Tabs wird die Seitenleiste automatisch ausgeklappt.',
  tr: 'Dikey sekmelerin üzerine gelince kenar çubuğu otomatik genişler.',
}

export function RuntimeSettings({ settings, locale, setField, nativeHost = false }: {
  settings: PrismSettings
  locale: PrismLocaleCode
  nativeHost?: boolean
  setField: <Key extends keyof PrismSettings>(key: Key, value: PrismSettings[Key]) => void
}) {
  const copy = [...COPY[locale], ...EXTRA[locale]]
  return <>{(['inlineDiff', 'batterySaver', 'promptEnhancer', 'contextGuard', 'strictInputFocus', 'hostPerf'] as const).map((key, index) => <div className={css.row} key={key}>
    <div className={css.rowLabel}><span className={css.rowTitle}>{copy[index * 2]}</span><span className={css.rowHint}>{copy[index * 2 + 1]}</span></div>
    <div className={css.segmented}>{(['off', 'on'] as const).map(value => <button key={value} type="button"
      className={clsx(css.segBtn, settings[key] === value && css.segBtnActive)} aria-pressed={settings[key] === value}
      data-prism-setting={key} data-prism-setting-value={value} onClick={() => { setField(key, value) }}>
      {translatePrism(locale, value === 'on' ? 'onLabel' : 'offLabel')}
    </button>)}</div>
  </div>)}{nativeHost && (['sidePanelVerticalTabs', 'storageGuard', 'nativeSidebarGuide', 'sidePanelHoverExpand'] as const).map((key, index) => key === 'sidePanelHoverExpand' && settings.sidePanelVerticalTabs !== 'on' ? null : <div className={css.row} key={key}>
    <div className={css.rowLabel}>{key === 'sidePanelHoverExpand'
      ? <><span className={css.rowTitle}>{nativeSidebarCopy(locale).hoverAutoExpand}</span><span className={css.rowHint}>{HOVER_EXPAND_HINT[locale]}</span></>
      : <><span className={css.rowTitle}>{NATIVE[locale][index * 2]}</span><span className={css.rowHint}>{NATIVE[locale][index * 2 + 1]}</span></>}</div>
    <div className={css.segmented}>{(['off', 'on'] as const).map(value => <button key={value} type="button"
      className={clsx(css.segBtn, settings[key] === value && css.segBtnActive)} aria-pressed={settings[key] === value}
      data-prism-setting={key} data-prism-setting-value={value} onClick={() => { setField(key, value) }}>
      {translatePrism(locale, value === 'on' ? 'onLabel' : 'offLabel')}
    </button>)}</div>
  </div>)}{settings.contextGuard === 'on' && <div className={css.row}>
    <label className={css.rowTitle} htmlFor="prism-compact-threshold">{runtimeSettingsCopy[locale].compactThreshold}</label>
    <select id="prism-compact-threshold" className={css.select} data-prism-compact-threshold="" data-prism-setting="compactThreshold" data-prism-setting-value={settings.compactThreshold} value={settings.compactThreshold}
      onChange={event => setField('compactThreshold', event.target.value as PrismSettings['compactThreshold'])}>
      {(['off','75','80','85','90'] as const).map(value => <option key={value} value={value}>{value === 'off' ? translatePrism(locale, 'offLabel') : value + '%'}</option>)}
    </select></div>}</>
}
