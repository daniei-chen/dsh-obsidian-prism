/** Copy for explicit local-font enumeration and resetting a font to its default. */
import type { PrismLocaleCode } from './i18n.ts'

interface FontSettingsCopy {
  resetDefault: string
  loading: string
  unsupported: string
  denied: string
  empty: string
  success: (count: number) => string
  error: string
}

/** Nine-language font feedback; format at render time so pending results follow locale changes. */
export const FONT_SETTINGS_COPY: Record<PrismLocaleCode, FontSettingsCopy> = {
  'zh-CN': {
    resetDefault: '恢复默认字体', loading: '正在读取本地字体…',
    unsupported: '当前浏览器不支持读取本地字体。可手动输入字体名称。',
    denied: '本地字体访问被权限或浏览器策略阻止。请允许访问后重试，或手动输入字体名称。',
    empty: '未找到可用的本地字体。可手动输入字体名称。',
    success: count => `已读取 ${count} 个本地字体族。`, error: '读取本地字体失败。请重试，或手动输入字体名称。',
  },
  'zh-TW': {
    resetDefault: '還原預設字型', loading: '正在讀取本機字型…',
    unsupported: '目前瀏覽器不支援讀取本機字型。可手動輸入字型名稱。',
    denied: '本機字型存取遭權限或瀏覽器政策封鎖。請允許存取後重試，或手動輸入字型名稱。',
    empty: '找不到可用的本機字型。可手動輸入字型名稱。',
    success: count => `已讀取 ${count} 個本機字型家族。`, error: '讀取本機字型失敗。請重試，或手動輸入字型名稱。',
  },
  en: {
    resetDefault: 'Reset to default font', loading: 'Reading local fonts…',
    unsupported: 'This browser does not support local font access. You can enter a font name manually.',
    denied: 'Local font access was blocked by permissions or browser policy. Allow access and retry, or enter a font name manually.',
    empty: 'No usable local fonts were found. You can enter a font name manually.',
    success: count => `Loaded ${count} local font families.`, error: 'Could not read local fonts. Retry or enter a font name manually.',
  },
  ja: {
    resetDefault: '既定のフォントに戻す', loading: 'ローカルフォントを読み込み中…',
    unsupported: 'このブラウザーはローカルフォントの取得に対応していません。フォント名を手動で入力できます。',
    denied: '権限またはブラウザーのポリシーによりアクセスが拒否されました。許可して再試行するか、フォント名を手動で入力してください。',
    empty: '利用可能なローカルフォントが見つかりません。フォント名を手動で入力できます。',
    success: count => `${count} 個のローカルフォントファミリーを読み込みました。`, error: 'ローカルフォントを取得できませんでした。再試行するか、フォント名を手動で入力してください。',
  },
  ko: {
    resetDefault: '기본 글꼴로 복원', loading: '로컬 글꼴을 읽는 중…',
    unsupported: '이 브라우저는 로컬 글꼴 접근을 지원하지 않습니다. 글꼴 이름을 직접 입력할 수 있습니다.',
    denied: '권한 또는 브라우저 정책으로 글꼴 접근이 차단되었습니다. 접근을 허용한 후 다시 시도하거나 글꼴 이름을 직접 입력하세요.',
    empty: '사용 가능한 로컬 글꼴을 찾지 못했습니다. 글꼴 이름을 직접 입력할 수 있습니다.',
    success: count => `로컬 글꼴 모음 ${count}개를 불러왔습니다.`, error: '로컬 글꼴을 읽지 못했습니다. 다시 시도하거나 글꼴 이름을 직접 입력하세요.',
  },
  es: {
    resetDefault: 'Restablecer fuente predeterminada', loading: 'Leyendo fuentes locales…',
    unsupported: 'Este navegador no permite consultar fuentes locales. Puedes escribir el nombre manualmente.',
    denied: 'Los permisos o la política del navegador bloquearon el acceso. Permítelo e inténtalo de nuevo, o escribe el nombre manualmente.',
    empty: 'No se encontraron fuentes locales utilizables. Puedes escribir el nombre manualmente.',
    success: count => `Se cargaron ${count} familias de fuentes locales.`, error: 'No se pudieron leer las fuentes locales. Reinténtalo o escribe el nombre manualmente.',
  },
  fr: {
    resetDefault: 'Rétablir la police par défaut', loading: 'Lecture des polices locales…',
    unsupported: 'Ce navigateur ne permet pas de consulter les polices locales. Vous pouvez saisir leur nom.',
    denied: 'Les autorisations ou la politique du navigateur ont bloqué l’accès. Autorisez-le puis réessayez, ou saisissez le nom de la police.',
    empty: 'Aucune police locale utilisable trouvée. Vous pouvez saisir son nom.',
    success: count => `${count} familles de polices locales chargées.`, error: 'Impossible de lire les polices locales. Réessayez ou saisissez le nom de la police.',
  },
  de: {
    resetDefault: 'Standardschrift wiederherstellen', loading: 'Lokale Schriften werden gelesen…',
    unsupported: 'Dieser Browser unterstützt keinen Zugriff auf lokale Schriften. Sie können den Schriftnamen eingeben.',
    denied: 'Berechtigungen oder Browserrichtlinien haben den Zugriff blockiert. Erlauben Sie ihn und versuchen Sie es erneut, oder geben Sie den Schriftnamen ein.',
    empty: 'Keine nutzbaren lokalen Schriften gefunden. Sie können den Schriftnamen eingeben.',
    success: count => `${count} lokale Schriftfamilien geladen.`, error: 'Lokale Schriften konnten nicht gelesen werden. Versuchen Sie es erneut oder geben Sie den Schriftnamen ein.',
  },
  tr: {
    resetDefault: 'Varsayılan yazı tipine dön', loading: 'Yerel yazı tipleri okunuyor…',
    unsupported: 'Bu tarayıcı yerel yazı tipi erişimini desteklemiyor. Yazı tipi adını elle girebilirsiniz.',
    denied: 'İzinler veya tarayıcı politikası erişimi engelledi. Erişime izin verip yeniden deneyin ya da yazı tipi adını elle girin.',
    empty: 'Kullanılabilir yerel yazı tipi bulunamadı. Yazı tipi adını elle girebilirsiniz.',
    success: count => `${count} yerel yazı tipi ailesi yüklendi.`, error: 'Yerel yazı tipleri okunamadı. Yeniden deneyin veya yazı tipi adını elle girin.',
  },
}
