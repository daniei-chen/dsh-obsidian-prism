import type { PrismLocaleCode } from '../../shared/i18n.ts'
import type { WallpaperWorkshopRootSource } from '../../shared/wallpaper-workshop.ts'

export const WALLPAPER_GALLERY_RESTORED_COPY: Record<PrismLocaleCode, string> = {
  'zh-CN': '已恢复最近壁纸',
  'zh-TW': '已恢復最近桌布',
  en: 'Recent item restored',
  ja: '最近の壁紙を復元しました',
  ko: '최근 배경화면을 복원했습니다',
  es: 'Elemento reciente restaurado',
  fr: 'Élément récent restauré',
  de: 'Letztes Element wiederhergestellt',
  tr: 'Son öğe geri yüklendi',
}

export interface WallpaperWorkshopStatsCopy {
  scanned: string
  items: string
  playable: string
  coverOnly: string
  web: string
  filtered: string
  truncated: string
  sources: Record<WallpaperWorkshopRootSource, string>
}

export const WALLPAPER_WORKSHOP_STATS_COPY: Record<PrismLocaleCode, WallpaperWorkshopStatsCopy> = {
  'zh-CN': {
    scanned: '已扫描', items: '条目', playable: '可播放', coverOnly: '仅封面', web: '网页项已过滤',
    filtered: '已过滤', truncated: '已达扫描上限',
    sources: { 'steam-root': 'Steam 根目录', 'steamapps-library-folders': 'Steam 库清单', 'config-library-folders': 'Steam 配置库清单' },
  },
  'zh-TW': {
    scanned: '已掃描', items: '項目', playable: '可播放', coverOnly: '僅封面', web: '網頁項目已過濾',
    filtered: '已過濾', truncated: '已達掃描上限',
    sources: { 'steam-root': 'Steam 根目錄', 'steamapps-library-folders': 'Steam 收藏庫清單', 'config-library-folders': 'Steam 設定收藏庫清單' },
  },
  en: {
    scanned: 'scanned', items: 'items', playable: 'playable', coverOnly: 'cover-only', web: 'web filtered',
    filtered: 'filtered', truncated: 'scan limit reached',
    sources: { 'steam-root': 'Steam root', 'steamapps-library-folders': 'Steam library list', 'config-library-folders': 'Steam config list' },
  },
  ja: {
    scanned: 'スキャン済み', items: '項目', playable: '再生可能', coverOnly: 'カバーのみ', web: 'Web は除外',
    filtered: '除外', truncated: 'スキャン上限に到達',
    sources: { 'steam-root': 'Steam ルート', 'steamapps-library-folders': 'Steam ライブラリ一覧', 'config-library-folders': 'Steam 設定ライブラリ一覧' },
  },
  ko: {
    scanned: '스캔됨', items: '항목', playable: '재생 가능', coverOnly: '커버 전용', web: '웹 항목 제외',
    filtered: '제외됨', truncated: '스캔 한도 도달',
    sources: { 'steam-root': 'Steam 루트', 'steamapps-library-folders': 'Steam 라이브러리 목록', 'config-library-folders': 'Steam 설정 라이브러리 목록' },
  },
  es: {
    scanned: 'escaneados', items: 'elementos', playable: 'reproducible', coverOnly: 'solo portada', web: 'web filtrada',
    filtered: 'filtrados', truncated: 'límite de escaneo alcanzado',
    sources: { 'steam-root': 'Raíz de Steam', 'steamapps-library-folders': 'Lista de bibliotecas de Steam', 'config-library-folders': 'Lista de configuración de Steam' },
  },
  fr: {
    scanned: 'analysés', items: 'éléments', playable: 'lisible', coverOnly: 'couverture seule', web: 'web filtré',
    filtered: 'filtrés', truncated: 'limite d’analyse atteinte',
    sources: { 'steam-root': 'Racine Steam', 'steamapps-library-folders': 'Liste des bibliothèques Steam', 'config-library-folders': 'Liste de configuration Steam' },
  },
  de: {
    scanned: 'gescannt', items: 'Einträge', playable: 'abspielbar', coverOnly: 'nur Vorschau', web: 'Web gefiltert',
    filtered: 'gefiltert', truncated: 'Scanlimit erreicht',
    sources: { 'steam-root': 'Steam-Stammordner', 'steamapps-library-folders': 'Steam-Bibliotheksliste', 'config-library-folders': 'Steam-Konfigurationsliste' },
  },
  tr: {
    scanned: 'taranan', items: 'öğe', playable: 'oynatılabilir', coverOnly: 'yalnızca kapak', web: 'web filtrelendi',
    filtered: 'filtrelenen', truncated: 'tarama sınırına ulaşıldı',
    sources: { 'steam-root': 'Steam kökü', 'steamapps-library-folders': 'Steam kütüphane listesi', 'config-library-folders': 'Steam yapılandırma listesi' },
  },
}
