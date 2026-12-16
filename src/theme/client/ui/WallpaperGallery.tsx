import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import {
  WALLPAPER_WORKSHOP_REJECTION_REASONS, createEmptyWallpaperWorkshopStats, sortWorkshopItems,
  workshopDeclaredType, workshopIsCoverOnly, workshopIsPlayable,
  type WallpaperWorkshopDetectedCandidate, type WallpaperWorkshopFilter, type WallpaperWorkshopItem,
  type WallpaperWorkshopRootSource, type WallpaperWorkshopScanStats,
} from '../../shared/wallpaper-workshop.ts'
import { buildPrismApiUrl, callPrismApi } from '../runtime/prism-api.ts'
import { createWallpaperThumbnailPool } from '../runtime/wallpaper-thumbnail-pool.ts'
import { GALLERY_FILTER_COPY, galleryMatcher, matchesWorkshopSource, recentTitle, type WallpaperGallerySource } from './wallpaper-gallery-filter.ts'
import { WALLPAPER_GALLERY_RESTORED_COPY, WALLPAPER_WORKSHOP_STATS_COPY } from './wallpaper-gallery-copy.ts'
import { WORKSHOP_COPY } from './wallpaper-workshop-copy.ts'
import { HumanErrorCard } from './HumanErrorCard.tsx'
import { WallpaperSceneProperties } from './WallpaperSceneProperties.tsx'
import css from './PrismSettings.module.css'

export interface WallpaperGalleryRecentEntry {
  id: string
  path: string
  kind: 'image' | 'video'
  name: string
  addedAt: number
}

export interface WallpaperGalleryLibrary {
  recent: WallpaperGalleryRecentEntry[]
  favorites: string[]
}

type WorkshopCatalog = { root: string; version: number; items: Array<WallpaperWorkshopItem & { mediaId: string }>; stats?: WallpaperWorkshopScanStats }
type WorkshopRead = Partial<WorkshopCatalog> & { ok?: boolean; candidates?: unknown; candidateCount?: number }
type WorkshopAction = 'get-steam' | 'detect-steam' | 'scan-steam'
const WORKSHOP_PAGE_SIZE = 48
export type WallpaperGalleryBuiltinId = 'obsidian-caustics' | 'daylight-blinds' | 'liquid-mica'
type BuiltinId = WallpaperGalleryBuiltinId

const WORKSHOP_ROOT_SOURCES: readonly WallpaperWorkshopRootSource[] = [
  'steam-root', 'steamapps-library-folders', 'config-library-folders',
]

function isWorkshopCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function readDetectedCandidates(value: unknown): WallpaperWorkshopDetectedCandidate[] {
  if (!Array.isArray(value)) return []
  const candidates: WallpaperWorkshopDetectedCandidate[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
    const raw = entry as Record<string, unknown>
    if (typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(raw.id) || seen.has(raw.id)) continue
    if (typeof raw.source !== 'string' || !WORKSHOP_ROOT_SOURCES.includes(raw.source as WallpaperWorkshopRootSource)) continue
    if (!isWorkshopCount(raw.totalDirs) || !isWorkshopCount(raw.videoCount)) continue
    seen.add(raw.id)
    candidates.push({
      id: raw.id, source: raw.source as WallpaperWorkshopRootSource,
      totalDirs: raw.totalDirs, videoCount: raw.videoCount,
    })
  }
  return candidates
}

function readWorkshopStats(value: unknown): WallpaperWorkshopScanStats | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return
  const raw = value as Record<string, unknown>
  const numericKeys = ['total', 'video', 'scene', 'web', 'filtered', 'scannedDirs', 'candidateCount', 'playable', 'coverOnly'] as const
  if (!numericKeys.some(key => isWorkshopCount(raw[key]))) return
  const stats = createEmptyWallpaperWorkshopStats()
  for (const key of numericKeys) stats[key] = isWorkshopCount(raw[key]) ? raw[key] : 0
  stats.truncated = raw.truncated === true
  const rejected = raw.rejected
  if (rejected !== null && typeof rejected === 'object' && !Array.isArray(rejected)) {
    const source = rejected as Record<string, unknown>
    for (const reason of WALLPAPER_WORKSHOP_REJECTION_REASONS) {
      stats.rejected[reason] = isWorkshopCount(source[reason]) ? source[reason] : 0
    }
  }
  return stats
}

const BUILTINS: Array<{ id: BuiltinId; title: Record<PrismLocaleCode, string>; gradient: string }> = [
  { id: 'obsidian-caustics', title: { 'zh-CN': '黑曜焦散', 'zh-TW': '黑曜焦散', en: 'Obsidian caustics', ja: '黒曜の光', ko: '흑요석 빛', es: 'Cáusticas de obsidiana', fr: 'Caustiques d’obsidienne', de: 'Obsidianlicht', tr: 'Obsidyen ışığı' }, gradient: 'linear-gradient(135deg,#0f1628,#23498f 55%,#5b8ff9)' },
  { id: 'daylight-blinds', title: { 'zh-CN': '日光百叶', 'zh-TW': '日光百葉', en: 'Daylight blinds', ja: '日光ブラインド', ko: '햇빛 블라인드', es: 'Persianas de luz', fr: 'Stores de lumière', de: 'Sonnenjalousien', tr: 'Gün ışığı panjurları' }, gradient: 'linear-gradient(135deg,#e5ecf6,#c7d6ec 52%,#f4e6d2)' },
  { id: 'liquid-mica', title: { 'zh-CN': '液态云母', 'zh-TW': '液態雲母', en: 'Liquid mica', ja: '液体マイカ', ko: '액체 운모', es: 'Mica líquida', fr: 'Mica liquide', de: 'Flüssiger Glimmer', tr: 'Sıvı mika' }, gradient: 'linear-gradient(135deg,#171c2b,#3c4d73 50%,#8fa8d8)' },
]

const COPY: Record<PrismLocaleCode, { title: string; search: string; all: string; builtin: string; local: string; fav: string; recent: string; empty: string; favorite: string; unfavorite: string; remove: string; undo: string; restored: string; image: string; video: string }> = {
  'zh-CN': { title: '壁纸图库', search: '搜索名称或路径', all: '全部', builtin: '内置', local: '本地', fav: '收藏', recent: '最近使用', empty: '没有匹配的壁纸', favorite: '收藏', unfavorite: '取消收藏', remove: '移除最近项', undo: '撤销', restored: '已恢复最近项', image: '图片', video: '视频' },
  'zh-TW': { title: '桌布圖庫', search: '搜尋名稱或路徑', all: '全部', builtin: '內建', local: '本機', fav: '收藏', recent: '最近使用', empty: '沒有符合的桌布', favorite: '收藏', unfavorite: '取消收藏', remove: '移除最近項', undo: '復原', restored: '已恢復最近項', image: '圖片', video: '影片' },
  en: { title: 'Wallpaper gallery', search: 'Search name or path', all: 'All', builtin: 'Built-in', local: 'Local', fav: 'Favorites', recent: 'Recent', empty: 'No matching wallpapers', favorite: 'Favorite', unfavorite: 'Unfavorite', remove: 'Remove from Recent', undo: 'Undo', restored: 'Recent item restored', image: 'Image', video: 'Video' },
  ja: { title: '壁紙ギャラリー', search: '名前またはパスを検索', all: 'すべて', builtin: '内蔵', local: 'ローカル', fav: 'お気に入り', recent: '最近使用', empty: '一致する壁紙がありません', favorite: 'お気に入り', unfavorite: 'お気に入り解除', remove: '最近から削除', undo: '元に戻す', restored: '最近の項目を復元しました', image: '画像', video: '動画' },
  ko: { title: '배경화면 갤러리', search: '이름 또는 경로 검색', all: '전체', builtin: '내장', local: '로컬', fav: '즐겨찾기', recent: '최근 사용', empty: '일치하는 배경화면이 없습니다', favorite: '즐겨찾기', unfavorite: '즐겨찾기 해제', remove: '최근 항목에서 제거', undo: '실행 취소', restored: '최근 항목을 복원했습니다', image: '이미지', video: '동영상' },
  es: { title: 'Galería de fondos', search: 'Buscar nombre o ruta', all: 'Todo', builtin: 'Integrado', local: 'Local', fav: 'Favoritos', recent: 'Recientes', empty: 'No hay fondos coincidentes', favorite: 'Favorito', unfavorite: 'Quitar favorito', remove: 'Quitar de recientes', undo: 'Deshacer', restored: 'Elemento reciente restaurado', image: 'Imagen', video: 'Vídeo' },
  fr: { title: 'Galerie de fonds', search: 'Rechercher un nom ou chemin', all: 'Tous', builtin: 'Intégré', local: 'Local', fav: 'Favoris', recent: 'Récents', empty: 'Aucun fond correspondant', favorite: 'Favori', unfavorite: 'Retirer des favoris', remove: 'Retirer des récents', undo: 'Annuler', restored: 'Élément récent restauré', image: 'Image', video: 'Vidéo' },
  de: { title: 'Wallpaper-Galerie', search: 'Name oder Pfad suchen', all: 'Alle', builtin: 'Integriert', local: 'Lokal', fav: 'Favoriten', recent: 'Zuletzt', empty: 'Keine passenden Wallpaper', favorite: 'Favorisieren', unfavorite: 'Favorit entfernen', remove: 'Aus zuletzt entfernen', undo: 'Rückgängig', restored: 'Letztes Element wiederhergestellt', image: 'Bild', video: 'Video' },
  tr: { title: 'Duvar kağıdı galerisi', search: 'Ad veya yol ara', all: 'Tümü', builtin: 'Dahili', local: 'Yerel', fav: 'Favoriler', recent: 'Son kullanılanlar', empty: 'Eşleşen duvar kağıdı yok', favorite: 'Favori', unfavorite: 'Favoriden çıkar', remove: 'Son kullanılanlardan kaldır', undo: 'Geri al', restored: 'Son öğe geri yüklendi', image: 'Görsel', video: 'Video' },
}

function normalized(value: string): string { return value.trim().toLowerCase().replaceAll('\\', '/') }

function GalleryThumbnail({ url, pool }: { url: string; pool: ReturnType<typeof createWallpaperThumbnailPool> }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => image.current ? pool.add(image.current, url) : undefined, [pool, url])
  return <img ref={image} alt="" decoding="async" />
}

export function WallpaperGallery({
  locale,
  library,
  source,
  builtinId,
  mediaPath,
  activeRecentId,
  steamRoot,
  steamFilter,
  steamSceneId,
  steamArtworkId,
  onScenePropertiesSaved,
  onBakeScene,
  onResumeScene,
  onApplySceneRecording,
  undo,
  onSelectBuiltin,
  onSelectRecent,
  onToggleFavorite,
  onRemoveRecent,
  onRestoreRecent,
  onAuthorizeSteam,
  onSteamFilterChange,
  onSelectSteam,
}: {
  locale: PrismLocaleCode
  library: WallpaperGalleryLibrary
  source: 'local' | 'builtin'
  builtinId: BuiltinId
  mediaPath: string
  activeRecentId: string
  steamRoot: string
  steamFilter: WallpaperWorkshopFilter
  steamSceneId?: string
  steamArtworkId?: string
  onScenePropertiesSaved?: (revision: string) => void
  onBakeScene?: (id: string) => Promise<void>
  onResumeScene?: (id: string) => Promise<void>
  onApplySceneRecording?: (id: string) => Promise<void>
  undo?: { token: string; id: string } | undefined
  onSelectBuiltin(id: BuiltinId): void
  onSelectRecent(id: string): void
  onToggleFavorite(key: string): void
  onRemoveRecent(id: string): void
  onRestoreRecent(token: string): void
  onAuthorizeSteam(path: string): void
  onSteamFilterChange(filter: WallpaperWorkshopFilter): void
  onSelectSteam(selection: { id: string; root: string; version: number }): void
}) {
  const copy = COPY[locale] ?? COPY.en
  const statsCopy = WALLPAPER_WORKSHOP_STATS_COPY[locale] ?? WALLPAPER_WORKSHOP_STATS_COPY.en
  const [directoryLabel, detectLabel, connectLabel, disconnectLabel, scanLabel, scanningLabel,
    noLibrariesLabel, sceneLabel, coverLabel, moreLabel] = WORKSHOP_COPY[locale] ?? WORKSHOP_COPY.en
  const [mediaLabel, scenesLabel, clearSearch, clearFilters, removed] = GALLERY_FILTER_COPY[locale] ?? GALLERY_FILTER_COPY.en
  const searchInput = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<WallpaperGallerySource>('all')
  const [recentFavorites, setRecentFavorites] = useState(false)
  const [workshopLimit, setWorkshopLimit] = useState(WORKSHOP_PAGE_SIZE)
  const [directoryDraft, setDirectoryDraft] = useState<string>()
  const [catalog, setCatalog] = useState<WorkshopCatalog>()
  const [candidates, setCandidates] = useState<WallpaperWorkshopDetectedCandidate[]>()
  const [workshopBusy, setWorkshopBusy] = useState(false)
  const [workshopFailed, setWorkshopFailed] = useState(false)
  const [workshopErrorValue, setWorkshopErrorValue] = useState<unknown>(null)
  const request = useRef<AbortController | undefined>(undefined)
  const lastWorkshopRequest = useRef<{ action: WorkshopAction; root: string } | undefined>(undefined)
  const [restoreNoticeGeneration, setRestoreNoticeGeneration] = useState(0)
  const pendingRestore = useRef<{ token: string; id: string; wasRecent: boolean } | undefined>(undefined)
  const restoreNoticeTimer = useRef<ReturnType<typeof window.setTimeout> | undefined>(undefined)
  const restoreNoticeSequence = useRef(0)
  useEffect(() => {
    const pending = pendingRestore.current
    if (pending === undefined || undo?.token === pending.token) return
    if (undo !== undefined) {
      pendingRestore.current = undefined
      return
    }
    const restored = library.recent.some(item => item.id === pending.id)
    pendingRestore.current = undefined
    if (pending.wasRecent || !restored) return

    if (restoreNoticeTimer.current !== undefined) window.clearTimeout(restoreNoticeTimer.current)
    const sequence = ++restoreNoticeSequence.current
    setRestoreNoticeGeneration(sequence)
    restoreNoticeTimer.current = window.setTimeout(() => {
      if (restoreNoticeSequence.current !== sequence) return
      setRestoreNoticeGeneration(0)
      restoreNoticeTimer.current = undefined
    }, 6_000)
  }, [library.recent, undo])
  useEffect(() => () => {
    restoreNoticeSequence.current++
    if (restoreNoticeTimer.current !== undefined) window.clearTimeout(restoreNoticeTimer.current)
    restoreNoticeTimer.current = undefined
    pendingRestore.current = undefined
  }, [])
  const [thumbnailPool] = useState(createWallpaperThumbnailPool)
  const fetchWorkshop = useCallback((action: WorkshopAction, root: string) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    lastWorkshopRequest.current = { action, root }
    setWorkshopBusy(true)
    setWorkshopFailed(false)
    setWorkshopErrorValue(null)
    void callPrismApi<WorkshopRead>('/prism-api/wallpaper/rpc', {
      body: { action, params: { root } }, signal: controller.signal,
    }).then(result => {
      if (controller.signal.aborted) return
      if (!result || result.ok !== true) {
        setWorkshopFailed(true)
        setWorkshopErrorValue(result ?? { code: 'invalid_response' })
        return
      }
      if (action === 'detect-steam') setCandidates(readDetectedCandidates(result.candidates))
      else if (result.root === root && typeof result.version === 'number' && Array.isArray(result.items)) {
        setCatalog({ root, version: result.version, items: result.items, stats: readWorkshopStats(result.stats) })
        setWorkshopLimit(WORKSHOP_PAGE_SIZE)
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setWorkshopFailed(true)
        setWorkshopErrorValue(error)
      }
    }).finally(() => {
      if (request.current === controller) {
        request.current = undefined
        setWorkshopBusy(false)
      }
    })
  }, [])
  const retryWorkshop = useCallback(() => {
    const last = lastWorkshopRequest.current
    if (last) fetchWorkshop(last.action, last.root)
  }, [fetchWorkshop])
  const dismissWorkshopError = useCallback(() => {
    setWorkshopFailed(false)
    setWorkshopErrorValue(null)
  }, [])
  useEffect(() => {
    setCatalog(undefined)
    setDirectoryDraft(undefined)
    setCandidates(undefined)
    if (steamRoot) fetchWorkshop('get-steam', steamRoot)
    else {
      lastWorkshopRequest.current = undefined
      setWorkshopBusy(false)
      setWorkshopFailed(false)
      setWorkshopErrorValue(null)
    }
    return () => {
      request.current?.abort()
      request.current = undefined
    }
  }, [steamRoot, fetchWorkshop])
  const favorites = useMemo(() => new Set(library.favorites), [library.favorites])
  const matches = galleryMatcher(query, favorites, filter === 'fav', recentFavorites)
  const showBuiltin = filter === 'all' || filter === 'builtin' || filter === 'fav'
  const showLocal = filter === 'all' || filter === 'local' || filter === 'fav'
  const builtinCards = showBuiltin ? BUILTINS.filter(item => matches('builtin', item.id, item.title[locale])) : []
  const recentCards = showLocal ? library.recent.filter(item =>
    matches('recent', item.id, recentTitle(item), item.path)) : []
  const currentCatalog = steamRoot && catalog?.root === steamRoot ? catalog : undefined
  const workshopStats = currentCatalog?.stats
  const workshopStatsText = workshopStats ? [
    `${statsCopy.scanned} ${workshopStats.scannedDirs}`,
    `${statsCopy.items} ${workshopStats.total}`,
    `${statsCopy.playable} ${workshopStats.playable}`,
    `${statsCopy.coverOnly} ${workshopStats.coverOnly}`,
    ...(workshopStats.web > 0 ? [`${statsCopy.web} ${workshopStats.web}`] : []),
    ...(workshopStats.filtered > 0 ? [`${statsCopy.filtered} ${workshopStats.filtered}`] : []),
    ...(workshopStats.truncated ? [statsCopy.truncated] : []),
  ].join(' · ') : ''
  const selectedWorkshopItem = useMemo(() => {
    if (source !== 'local' || !currentCatalog) return
    const { items } = currentCatalog
    if (steamSceneId) return items.find(item => item.kind === 'scene' && item.id === steamSceneId)
    const media = activeRecentId && items.find(item => item.mediaId === activeRecentId)
    if (media) return media
    // A video can fall back to its cover after the scan, changing only the media ID.
    if (steamArtworkId) return items.find(item => item.kind !== 'scene' && item.id === steamArtworkId)
  }, [source, currentCatalog, steamSceneId, activeRecentId, steamArtworkId])
  const workshopCards = currentCatalog
    ? sortWorkshopItems(currentCatalog.items.filter(item => matchesWorkshopSource(item, filter, steamFilter)
      && matches('steam', item.id, item.title, item.tags.join(' '))))
    : []
  const workshopPage = workshopCards.slice(0, workshopLimit)
  const sceneCount = workshopCards.reduce((count, item) => count + Number(workshopDeclaredType(item) === 'scene'), 0)
  const workshopGroups = [
    ['steam-media', mediaLabel, workshopCards.length - sceneCount],
    ['scene', scenesLabel, sceneCount],
  ] as const
  const workshopShortcut = filter === 'steam-media' || filter === 'scene'
  const showDirectory = filter === 'steam' || (workshopShortcut && (!currentCatalog?.items.length || workshopFailed))
  const total = builtinCards.length + recentCards.length + workshopCards.length
  const changeQuery = (value: string) => {
    setQuery(value)
    setWorkshopLimit(WORKSHOP_PAGE_SIZE)
  }
  const resetSearch = () => {
    changeQuery('')
    searchInput.current?.focus()
  }
  const connect = () => {
    const directory = directoryDraft?.trim()
    if (!directory || directory === steamRoot) return
    onAuthorizeSteam(directory)
  }

  const cardButton = (selected: boolean, title: string, onClick: () => void, children: ReactNode, testId: string) => (
    <button type="button" className={`${css.wallpaperGalleryCard} ${selected ? css.wallpaperGalleryCardSelected : ''}`} aria-pressed={selected} aria-label={title} data-prism-wallpaper-gallery-card={testId} onClick={onClick}>
      <span className={css.wallpaperGalleryThumb}>{children}</span>
      <span className={css.wallpaperGalleryCardBody}><strong title={title}>{title}</strong><span>{selected ? '✓' : ''}</span></span>
    </button>
  )
  const favoriteButton = (key: string) => {
    const starred = favorites.has(key)
    const label = starred ? copy.unfavorite : copy.favorite
    return <button type="button" className={css.actionBtn} aria-label={label} title={label}
      aria-pressed={starred} onClick={() => onToggleFavorite(key)}>{starred ? '★' : '☆'}</button>
  }

  return <div className={css.wallpaperGallery} data-prism-wallpaper-gallery="">
    <div className={css.wallpaperGalleryHeader}>
      <span className={css.wbTitle}>{copy.title}</span>
      <div className={css.wbRangeRow} style={{ minWidth: 0, flexWrap: 'nowrap' }}>
        <input ref={searchInput} className={css.wbInput} type="search" value={query} placeholder={copy.search}
          style={{ flex: '1 1 180px' }} autoComplete="off" spellCheck={false} aria-label={copy.search}
          data-prism-wallpaper-gallery-search="" onChange={event => changeQuery(event.target.value)} />
        {query && <button type="button" className={css.actionBtn} data-prism-wallpaper-gallery-search-clear=""
          aria-label={clearSearch} title={clearSearch} onClick={resetSearch}>×</button>}
      </div>
    </div>
    <div className={css.wallpaperGalleryFilters} role="group" aria-label={copy.title}>
      {([['all', copy.all], ['builtin', copy.builtin], ['local', copy.local], ['steam-media', mediaLabel],
        ['scene', scenesLabel], ['fav', copy.fav], ['steam', 'Steam Workshop']] as const).map(([id, label]) =>
        <button key={id} type="button" className={filter === id ? css.segBtn + ' ' + css.segBtnActive : css.segBtn}
          aria-pressed={filter === id} data-prism-wallpaper-gallery-filter={id} onClick={() => {
            if (filter === id) return
            setFilter(id)
            setWorkshopLimit(WORKSHOP_PAGE_SIZE)
          }}>{label}</button>)}
    </div>
    {showDirectory && <div className={css.wallpaperGallerySection} data-prism-workshop-controls="">
      <input className={css.wbInput} aria-label={directoryLabel} placeholder={directoryLabel} value={directoryDraft ?? steamRoot}
        onChange={event => setDirectoryDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          event.preventDefault()
          connect()
        }} />
      <div className={css.wallpaperGalleryFilters}>
        <button type="button" className={css.actionBtn} onClick={() => fetchWorkshop('detect-steam', steamRoot)} disabled={workshopBusy}>{detectLabel}</button>
        <button type="button" className={css.actionBtn} onClick={connect} disabled={!directoryDraft?.trim() || directoryDraft.trim() === steamRoot}>{connectLabel}</button>
        {steamRoot && <>
          <button type="button" className={css.actionBtn} onClick={() => fetchWorkshop('scan-steam', steamRoot)} disabled={workshopBusy}>{scanLabel}</button>
          <button type="button" className={css.actionBtn} onClick={() => {
            setDirectoryDraft(undefined)
            setWorkshopBusy(false)
            setWorkshopFailed(false)
            setWorkshopErrorValue(null)
            lastWorkshopRequest.current = undefined
            onAuthorizeSteam('')
          }}>{disconnectLabel}</button>
        </>}
      </div>
      {candidates?.length === 0 && <span className={css.rowHint} role="status">{noLibrariesLabel}</span>}
      {candidates && candidates.length > 0 && <select className={css.wbInput} aria-label={detectLabel} value=""
        onChange={event => { if (event.target.value) setDirectoryDraft(event.target.value) }}>
        <option value="">{directoryLabel}</option>
        {candidates.map(candidate => <option key={candidate.id} value={candidate.id}>
          {statsCopy.sources[candidate.source]} · {candidate.totalDirs} {statsCopy.items} · {candidate.videoCount} {copy.video}
        </option>)}
      </select>}
      {workshopBusy && <span className={css.rowHint} role="status">{scanningLabel}</span>}
      {workshopFailed && <div data-prism-workshop-error="">
        <HumanErrorCard
          locale={locale}
          error={workshopErrorValue ?? { code: 'invalid_response' }}
          onRetry={retryWorkshop}
          onDismiss={dismissWorkshopError}
        />
      </div>}
      {filter === 'steam' && currentCatalog && currentCatalog.items.length > 0 && <div className={css.wallpaperGalleryFilters} role="group" aria-label="Steam">
        {([['all', copy.all], ['video', copy.video], ['scene', sceneLabel]] as const).map(([id, label]) =>
          <button key={id} type="button" className={id === steamFilter ? css.segBtn + ' ' + css.segBtnActive : css.segBtn}
            data-prism-workshop-filter={id} aria-pressed={id === steamFilter} onClick={() => {
              if (id !== steamFilter) onSteamFilterChange(id)
              setWorkshopLimit(WORKSHOP_PAGE_SIZE)
            }}>{label}</button>)}
      </div>}
    </div>}
    {workshopStats && <div className={css.wallpaperGallerySection} data-prism-workshop-stats=""
      data-prism-workshop-scanned-dirs={workshopStats.scannedDirs}
      data-prism-workshop-candidates={workshopStats.candidateCount}
      data-prism-workshop-total={workshopStats.total}
      data-prism-workshop-playable={workshopStats.playable}
      data-prism-workshop-cover-only={workshopStats.coverOnly}
      data-prism-workshop-filtered={workshopStats.filtered}>
      <span className={css.rowHint}>{workshopStatsText}</span>
    </div>}
    {builtinCards.length > 0 && <div className={css.wallpaperGallerySection}><span className={css.rowHint}>{copy.builtin}</span><div className={css.wallpaperGalleryGrid}>
      {builtinCards.map(item => {
        const key = `builtin:${item.id}`
        return <div key={item.id} className={css.wallpaperGalleryItem}>
          {cardButton(source === 'builtin' && builtinId === item.id, item.title[locale], () => onSelectBuiltin(item.id), <span className={css.wallpaperGalleryBuiltin} style={{ background: item.gradient }} aria-hidden="true" />, `builtin-${item.id}`)}
          <div className={css.wallpaperGalleryActions}>{favoriteButton(key)}</div>
        </div>
      })}
    </div></div>}
    {(recentCards.length > 0 || (showLocal && recentFavorites && filter !== 'fav')) && <div className={css.wallpaperGallerySection}>
      {filter === 'fav' ? <span className={css.rowHint}>{copy.recent}</span>
        : <div className={css.wallpaperGalleryFilters} role="group" aria-label={copy.recent}>
          {([false, true] as const).map(starred => <button key={String(starred)} type="button"
            className={recentFavorites === starred ? css.segBtn + ' ' + css.segBtnActive : css.segBtn}
            aria-pressed={recentFavorites === starred} onClick={() => setRecentFavorites(starred)}
            aria-label={starred ? copy.fav : copy.recent}>{starred ? '★' : copy.recent}</button>)}
        </div>}
      {recentCards.length === 0 && total > 0 && <span className={css.rowHint} role="status">{copy.empty}</span>}
      <div className={css.wallpaperGalleryGrid}>
        {recentCards.map(item => {
          const selected = source === 'local' && normalized(mediaPath) === normalized(item.path)
          const mediaUrl = item.kind === 'image' ? buildPrismApiUrl(`/prism-api/wallpaper/media/recent/${encodeURIComponent(item.id)}`, true) : ''
          return <div key={item.id} className={css.wallpaperGalleryItem}>
            {cardButton(selected, recentTitle(item), () => onSelectRecent(item.id), mediaUrl
              ? <GalleryThumbnail url={mediaUrl} pool={thumbnailPool} />
              : <span className={css.wallpaperGalleryVideo} aria-hidden="true">▶</span>, `recent-${item.id}`)}
            <span className={css.wallpaperWorkshopKind}>{item.kind === 'video' ? copy.video : copy.image}</span>
            <div className={css.wallpaperGalleryActions}>
              {favoriteButton(`recent:${item.id}`)}
              {(!recentFavorites || filter === 'fav') && <button type="button" className={css.actionBtn}
                aria-label={copy.remove} title={copy.remove} onClick={() => onRemoveRecent(item.id)}>×</button>}
            </div>
          </div>
        })}
      </div>
    </div>}
    {currentCatalog && workshopGroups.map(([group, title, count]) => {
      const items = workshopPage.filter(item => matchesWorkshopSource(item, group, 'all'))
      if (!items.length) return null
      return <div key={group} className={css.wallpaperGallerySection} data-prism-workshop-section={group}>
        <span className={css.rowHint}>{title} ({count})</span>
        <div className={css.wallpaperGalleryGrid}>
          {items.map(item => {
            const label = item.kind === 'video' ? copy.video : item.kind === 'scene' ? sceneLabel : coverLabel
            const preview = item.hasPreview
              ? buildPrismApiUrl('/prism-api/wallpaper/media/steam/' + currentCatalog.version + '/' + item.id, true)
              : ''
            const selected = item === selectedWorkshopItem
            const declaredType = workshopDeclaredType(item)
            const playable = workshopIsPlayable(item)
            const coverOnly = workshopIsCoverOnly(item)
            return <div key={item.id} className={css.wallpaperGalleryItem} data-prism-workshop-kind={item.kind}
              data-prism-workshop-declared-type={declaredType}
              data-prism-workshop-playable={String(playable)}
              data-prism-workshop-cover-only={String(coverOnly)}
              data-prism-workshop-preview-ext={item.previewExt ?? ''}
              data-prism-workshop-size-bytes={item.sizeBytes ?? 0}>
              {cardButton(selected, item.title, () => onSelectSteam({
                id: item.id, root: currentCatalog.root, version: currentCatalog.version,
              }), preview ? <GalleryThumbnail url={preview} pool={thumbnailPool} />
                : <span className={css.wallpaperGalleryVideo} aria-hidden="true">▶</span>, 'steam-' + item.id)}
              <span className={css.wallpaperWorkshopKind}>{label}</span>
              <div className={css.wallpaperGalleryActions}>{favoriteButton(`steam:${item.id}`)}</div>
            </div>
          })}
        </div>
      </div>
    })}
    {workshopCards.length > workshopLimit && <button type="button" className={css.actionBtn}
      onClick={() => setWorkshopLimit(limit => limit + WORKSHOP_PAGE_SIZE)}>{moreLabel}</button>}
    {steamSceneId && onScenePropertiesSaved && <WallpaperSceneProperties key={steamSceneId} id={steamSceneId}
      mediaPath={mediaPath} locale={locale} onSaved={onScenePropertiesSaved}
      onBake={onBakeScene && (() => onBakeScene(steamSceneId))}
      onResume={onResumeScene && (() => onResumeScene(steamSceneId))}
      onApplyRecording={onApplySceneRecording && (() => onApplySceneRecording(steamSceneId))} />}
    {total === 0 && !(showDirectory && workshopBusy) && <div className={css.wallpaperGalleryFilters} data-prism-wallpaper-gallery-empty="">
      <span className={css.wbStatus} role="status">{copy.empty}</span>
      <button type="button" className={css.actionBtn} data-prism-wallpaper-gallery-filter-clear="" onClick={() => {
        setFilter('all')
        setRecentFavorites(false)
        resetSearch()
      }}>{clearFilters}</button>
    </div>}
    {undo !== undefined && <div className={css.wallpaperGalleryUndo} role="status" data-prism-wallpaper-gallery-undo=""><span>{removed}</span><button type="button" className={css.actionBtn} onClick={() => {
      pendingRestore.current = {
        token: undo.token,
        id: undo.id,
        wasRecent: library.recent.some(item => item.id === undo.id),
      }
      onRestoreRecent(undo.token)
    }}>{copy.undo}</button></div>}
    {restoreNoticeGeneration !== 0 && <div className={css.wallpaperGalleryUndo} role="status" data-prism-wallpaper-gallery-restored="">
      {WALLPAPER_GALLERY_RESTORED_COPY[locale] ?? WALLPAPER_GALLERY_RESTORED_COPY.en}
    </div>}
  </div>
}
