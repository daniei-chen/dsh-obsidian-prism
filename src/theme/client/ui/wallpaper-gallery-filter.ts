import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { workshopDeclaredType, type WallpaperWorkshopFilter, type WallpaperWorkshopItem } from '../../shared/wallpaper-workshop.ts'

export type WallpaperGallerySource = 'all' | 'builtin' | 'local' | 'steam-media' | 'scene' | 'fav' | 'steam'

type FilterCopy = readonly [media: string, scenes: string, clearSearch: string, clearFilters: string, removed: string]
export const GALLERY_FILTER_COPY: Record<PrismLocaleCode, FilterCopy> = {
  'zh-CN': ['Steam 媒体', '场景', '清除搜索', '清除筛选', '已从最近使用中移除'],
  'zh-TW': ['Steam 媒體', '場景', '清除搜尋', '清除篩選', '已從最近使用中移除'],
  en: ['Steam media', 'Scenes', 'Clear search', 'Clear filters', 'Removed from Recent'],
  ja: ['Steam メディア', 'シーン', '検索をクリア', 'フィルターをクリア', '最近の項目から削除しました'],
  ko: ['Steam 미디어', '장면', '검색어 지우기', '필터 지우기', '최근 사용에서 삭제했습니다'],
  es: ['Medios de Steam', 'Escenas', 'Borrar búsqueda', 'Borrar filtros', 'Eliminado de recientes'],
  fr: ['Médias Steam', 'Scènes', 'Effacer la recherche', 'Effacer les filtres', 'Retiré des récents'],
  de: ['Steam-Medien', 'Szenen', 'Suche löschen', 'Filter löschen', 'Aus „Zuletzt“ entfernt'],
  tr: ['Steam medyası', 'Sahneler', 'Aramayı temizle', 'Filtreleri temizle', 'Son kullanılanlardan kaldırıldı'],
}

export function recentTitle(item: { name: string; path: string; id: string }): string {
  return item.name.trim() || item.path.split(/[\\/]/).pop() || item.id
}

// The saved Workshop preference belongs only to the native Steam view. The two
// gallery shortcuts must still find all matching items, including cover-only media.
export function matchesWorkshopSource(itemOrKind: WallpaperWorkshopItem['kind'] | Pick<WallpaperWorkshopItem, 'kind' | 'declaredType'>,
  source: WallpaperGallerySource,
  preference: WallpaperWorkshopFilter): boolean {
  const kind = typeof itemOrKind === 'string' ? itemOrKind : itemOrKind.kind
  const declaredType = typeof itemOrKind === 'string'
    ? (itemOrKind === 'scene' ? 'scene' : 'video') : workshopDeclaredType(itemOrKind)
  switch (source) {
    case 'steam': return preference === 'all' || preference === declaredType
    case 'steam-media': return declaredType === 'video' || kind === 'cover'
    case 'scene': return declaredType === 'scene'
    default: return source === 'all' || source === 'fav'
  }
}

export function galleryMatcher(query: string, favorites: ReadonlySet<string>, favoritesOnly: boolean, recentFavorites: boolean) {
  const needle = query.trim().toLowerCase()
  const seen = new Set<string>()
  return (kind: 'builtin' | 'recent' | 'steam', id: string, title: string, extra = '') => {
    const key = `${kind}:${id}`
    const onlyStarred = favoritesOnly || (kind === 'recent' && recentFavorites)
    if (seen.has(key) || (onlyStarred && !favorites.has(key))) return false
    if (needle && !`${title} ${id} ${extra}`.toLowerCase().includes(needle)) return false
    seen.add(key)
    return true
  }
}
