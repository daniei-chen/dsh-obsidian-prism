/**
 * Feature #19 — Omni Link & File Side-Pane Viewer (10 preview modes).
 * HTML sandboxes enforce strictly `sandbox="allow-scripts allow-forms allow-modals"`
 * with ZERO `allow-same-origin`. Pure React DOM rendering only.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type SyntheticEvent,
} from 'react'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismMotionLevel } from '../../shared/schema.ts'
import { buildPrismApiUrl, callPrismApi } from '../runtime/prism-api.ts'
import type { OmniOpenDetail } from '../runtime/omni-client.ts'
import { splitOmniLineSuffix } from '../runtime/omni-target.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
import { HumanErrorCard } from './HumanErrorCard.tsx'
import css from './OmniSidePane.module.css'

export type OmniPreviewKind =
  | 'text'
  | 'markdown'
  | 'csv'
  | 'json'
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'html'
  | 'font'
  | 'mermaid'
  | 'url'

interface OmniMetaResponse {
  ok?: boolean
  kind?: OmniPreviewKind
  previewKind?: OmniPreviewKind | 'table' | 'svg' | 'font' | 'binary'
  mime?: string
  mimeType?: string
  path?: string
  resolvedPath?: string
  size: number
  textSlice?: string
  text?: string
  truncated?: boolean
  nextOffset?: number | null
  lineStart?: number | null
  lineEnd?: number | null
  col?: number | null
  error?: string
}

interface OmniSandboxInitResponse {
  sandboxUrl: string
}

export interface OmniSidePaneProps {
  enabled: boolean
  localeCode: PrismLocaleCode
  motionLevel?: PrismMotionLevel | undefined
}

export interface OmniTable {
  headers: string[]
  rows: string[][]
  delimiter?: string
  malformedCount?: number
}

const OMNI_TABLE_MAX_ROWS = 2_000

/** RFC4180 parser retained from beta.10; it preserves quoted commas/newlines. */
export function parseDelimitedTable(raw = '', delimiterHint = '', maxRows = OMNI_TABLE_MAX_ROWS): OmniTable {
  const text = raw.replace(/^\uFEFF/, '')
  if (!text.trim()) return { headers: [], rows: [], delimiter: delimiterHint || ',' }
  const first = text.indexOf('\n'), sample = first >= 0 ? text.slice(0, first) : text.slice(0, 2048)
  const delimiter = delimiterHint || ((sample.match(/\t/g)?.length ?? 0) > (sample.match(/,/g)?.length ?? 0) ? '\t' : ',')
  const all: string[][] = []; let row: string[] = []; let field = ''; let quoted = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { field += '"'; index++ } else quoted = false
      } else field += char
    } else if (char === '"' && field.length === 0) quoted = true
    else if (char === delimiter) { row.push(field); field = '' }
    else if (char === '\r' || char === '\n') { if (char === '\r' && text[index + 1] === '\n') index++; row.push(field); all.push(row); row = []; field = '' }
    else field += char
  }
  if (field.length || row.length) { row.push(field); all.push(row) }
  while (all.at(-1)?.length === 1 && all.at(-1)?.[0] === '') all.pop()
  const width = Math.max(0, ...all.map(item => item.length)), firstRow = all[0] ?? []
  const headers = Array.from({ length: width }, (_, index) => firstRow[index]?.trim() || `Col ${index + 1}`)
  return {
    headers,
    rows: all.slice(1, Math.max(0, maxRows) + 1).map(item => headers.map((_, index) => item[index] ?? '')),
    delimiter,
  }
}

/** JSONL/NDJSON table view with a stable union of fields and malformed rows retained. */
export function parseJsonLinesTable(raw = '', maxRows = OMNI_TABLE_MAX_ROWS): OmniTable {
  const keys: string[] = [], seen = new Set<string>(), rows: Record<string, unknown>[] = []
  let malformedCount = 0
  for (const line of raw.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).slice(0, Math.max(0, maxRows))) {
    try {
      const value: unknown = JSON.parse(line)
      const item = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : { value }
      for (const key of Object.keys(item)) if (!seen.has(key)) { seen.add(key); keys.push(key) }
      rows.push(item)
    } catch { malformedCount++; if (!seen.has('_raw_invalid')) { seen.add('_raw_invalid'); keys.push('_raw_invalid') }; rows.push({ _raw_invalid: line.slice(0, 500) }) }
  }
  return { headers: keys, rows: rows.map(item => keys.map(key => { const value = item[key]; return value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value) })), malformedCount }
}

export function parseTable(raw: string, path: string, maxRows = OMNI_TABLE_MAX_ROWS): OmniTable {
  return /\.(?:jsonl|ndjson)$/i.test(path)
    ? parseJsonLinesTable(raw, maxRows)
    : parseDelimitedTable(raw, /\.(?:tsv|tab)$/i.test(path) ? '\t' : '', maxRows)
}

const FALLBACK_EXTENSION_KINDS: Readonly<Record<string, OmniPreviewKind>> = {
  mp4: 'video', webm: 'video', mov: 'video', m4v: 'video', mkv: 'video', ogv: 'video', avi: 'video',
  mp3: 'audio', wav: 'audio', ogg: 'audio', opus: 'audio', m4a: 'audio', aac: 'audio', flac: 'audio', weba: 'audio',
  svg: 'image', svgz: 'image', png: 'image', jpg: 'image', jpeg: 'image', webp: 'image',
  gif: 'image', ico: 'image', avif: 'image', bmp: 'image', apng: 'image',
  html: 'html', htm: 'html', xhtml: 'html', pdf: 'pdf',
  csv: 'csv', tsv: 'csv', tab: 'csv', jsonl: 'csv', ndjson: 'csv', json: 'json',
  ttf: 'font', otf: 'font', woff: 'font', woff2: 'font',
  md: 'markdown', markdown: 'markdown', mdx: 'markdown',
}

function cleanPreviewPath(path: string): string {
  return path.split(/[?#]/)[0]?.trim().toLowerCase() ?? ''
}

function normalizeMimeValue(mime: string | undefined): string {
  return (mime ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
}

/** Upstream beta.10 PDF gate: explicit kind=pdf must never bypass the HTML sandbox. */
function isVerifiedPdfResource(path: string, mime: string | undefined): boolean {
  const cleanPath = cleanPreviewPath(path)
  if (/\.(?:html?|xhtml|svg)$/i.test(cleanPath)) return false
  const normalizedMime = normalizeMimeValue(mime)
  if (normalizedMime) return normalizedMime === 'application/pdf'
  return Boolean(cleanPath) && cleanPath.endsWith('.pdf')
}

function detectFallbackPreviewKind(path: string, mime: string | undefined): OmniPreviewKind {
  const cleanPath = cleanPreviewPath(path)
  const dotIndex = cleanPath.lastIndexOf('.')
  const slashIndex = Math.max(cleanPath.lastIndexOf('/'), cleanPath.lastIndexOf('\\'))
  const ext = dotIndex > slashIndex ? cleanPath.slice(dotIndex + 1) : ''
  const byExtension = ext ? FALLBACK_EXTENSION_KINDS[ext] : undefined
  if (byExtension !== undefined) return byExtension
  const normalizedMime = normalizeMimeValue(mime)
  if (!normalizedMime) return 'text'
  if (normalizedMime === 'image/svg+xml') return 'image'
  if (normalizedMime.startsWith('video/')) return 'video'
  if (normalizedMime.startsWith('audio/')) return 'audio'
  if (normalizedMime.startsWith('image/')) return 'image'
  if (normalizedMime === 'text/html' || normalizedMime === 'application/xhtml+xml') return 'html'
  if (normalizedMime === 'application/pdf') return 'pdf'
  if (normalizedMime === 'text/csv' || normalizedMime === 'text/tab-separated-values'
    || normalizedMime.includes('jsonl') || normalizedMime.includes('ndjson')) return 'csv'
  if (normalizedMime === 'application/json' || normalizedMime.endsWith('+json')) return 'json'
  if (normalizedMime.startsWith('font/') || normalizedMime.includes('opentype')
    || normalizedMime.includes('truetype') || normalizedMime.includes('font-woff')) return 'font'
  return 'text'
}

function normalizePreviewKind(res: OmniMetaResponse, fallbackPath = ''): OmniPreviewKind {
  const raw = res.kind ?? res.previewKind ?? 'text'
  const path = res.resolvedPath ?? res.path ?? fallbackPath
  const mime = res.mime ?? res.mimeType
  if (raw === 'pdf' && !isVerifiedPdfResource(path, mime)) {
    const detected = detectFallbackPreviewKind(path, mime)
    return detected === 'pdf' ? 'text' : detected
  }
  if (raw === 'table') return 'csv'
  if (raw === 'svg') return 'image'
  if (raw === 'font') return 'font'
  if (raw === 'text' && /\.(?:md|markdown|mdx)$/i.test(cleanPreviewPath(path))) {
    return 'markdown'
  }
  if (raw === 'binary') return 'text'
  return raw
}

function resolvePreviewTarget(target: string, workspaceRoot?: string): string {
  const trimmed = target.trim()
  if (!workspaceRoot || /^(?:https?:\/\/|file:\/\/|[a-z]:[\\/]|\/|\\\\)/i.test(trimmed)) {
    return trimmed
  }
  const cleanRel = trimmed.replace(/^(?:\.[\\/])+/, '')
  const root = workspaceRoot.replace(/[\\/]+$/, '')
  const useBackslash = /^[A-Za-z]:[\\/]|\\/.test(root)
  const sep = useBackslash ? '\\' : '/'
  const normalizedRel = useBackslash ? cleanRel.replaceAll('/', '\\') : cleanRel.replaceAll('\\', '/')
  return `${root}${sep}${normalizedRel}`
}

function positiveLine(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00'
  const wholeMinutes = Math.floor(seconds / 60)
  const wholeSeconds = Math.floor(seconds % 60)
  return `${String(wholeMinutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}`
}

function withReloadToken(url: string, reloadKey: number): string {
  if (reloadKey <= 0) return url
  return `${url}${url.includes('?') ? '&' : '?'}_t=${String(reloadKey)}`
}

interface OmniLinePreviewProps {
  text: string
  lineStart: number | null
  lineEnd: number | null
  testId: string
}

/** Plain source view with an opt-in gutter and a scroll target for linked line ranges. */
function OmniLinePreview({ text, lineStart, lineEnd, testId }: OmniLinePreviewProps) {
  const activeLineRef = useRef<HTMLSpanElement>(null)
  const lines = useMemo(() => text.split(/\r?\n/), [text])
  const normalizedStart = lineStart !== null && lineStart > 0 ? lineStart : null
  const normalizedEnd = normalizedStart !== null
    ? Math.max(normalizedStart, lineEnd ?? normalizedStart)
    : null
  const activeStart = normalizedStart !== null && normalizedStart <= lines.length ? normalizedStart : null
  const activeEnd = activeStart !== null ? Math.min(lines.length, normalizedEnd ?? activeStart) : null
  const windowed = lines.length > 3_000
  const firstLine = windowed
    ? Math.max(1, (activeStart ?? 1) - 200)
    : 1
  const lastLine = windowed
    ? Math.min(lines.length, Math.max(firstLine + 1_999, (activeEnd ?? firstLine) + 500))
    : lines.length

  useEffect(() => {
    if (activeStart === null || typeof window.requestAnimationFrame !== 'function') return
    const frame = window.requestAnimationFrame(() => {
      activeLineRef.current?.scrollIntoView?.({ block: 'center' })
    })
    return () => { window.cancelAnimationFrame(frame) }
  }, [activeStart, activeEnd, text])

  if (normalizedStart === null) {
    return <pre className={css.code} data-testid={testId}>{text}</pre>
  }

  return (
    <div className={css.lineSource} data-testid={testId}>
      {windowed && (
        <div className={css.lineWindowNotice} role="note">
          Showing lines {firstLine}-{lastLine} of {lines.length}
        </div>
      )}
      <pre className={`${css.code} ${css.lineCode}`} aria-label="Source preview with line numbers">
        {lines.slice(firstLine - 1, lastLine).map((line, offset) => {
          const lineNumber = firstLine + offset
          const active = activeStart !== null
            && lineNumber >= activeStart
            && lineNumber <= (activeEnd ?? activeStart)
          return (
            <span
              key={lineNumber}
              className={`${css.sourceLine}${active ? ` ${css.sourceLineActive}` : ''}`}
              data-line-number={lineNumber}
              data-line-active={active ? 'true' : undefined}
              ref={active ? activeLineRef : undefined}
            >
              <span className={css.lineNumber} aria-hidden="true">{lineNumber}</span>
              <span className={css.lineContent}>{line || '\u00a0'}</span>
            </span>
          )
        })}
      </pre>
    </div>
  )
}

interface OmniImagePreviewProps {
  src: string
  alt: string
  imageTestId?: string
}

/** Focusable image surface with the practical zoom subset of the upstream pan-zoom stage. */
function OmniImagePreview({ src, alt, imageTestId }: OmniImagePreviewProps) {
  const [zoom, setZoom] = useState(1)
  const [loadFailed, setLoadFailed] = useState(false)
  const setBoundedZoom = (next: number): void => {
    setZoom(Math.max(0.25, Math.min(8, Math.round(next * 100) / 100)))
  }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.altKey || event.metaKey) return
    if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      setBoundedZoom(zoom * 1.25)
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault()
      setBoundedZoom(zoom / 1.25)
    } else if (event.key === '0') {
      event.preventDefault()
      setBoundedZoom(1)
    }
  }

  return (
    <div
      className={css.interactivePreview}
      data-testid="prism-omni-image-region"
      role="region"
      aria-label="Image preview"
      aria-keyshortcuts="+ - 0"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div className={css.previewToolbar}>
        <button type="button" className={css.btn} aria-label="Zoom out" onClick={() => { setBoundedZoom(zoom / 1.25) }}>−</button>
        <output className={css.readout} aria-live="polite">{`${String(Math.round(zoom * 100))}%`}</output>
        <button type="button" className={css.btn} aria-label="Zoom in" onClick={() => { setBoundedZoom(zoom * 1.25) }}>+</button>
        <button type="button" className={css.btn} aria-label="Reset zoom" onClick={() => { setBoundedZoom(1) }}>Reset</button>
      </div>
      {loadFailed
        ? <div className={css.error} role="status">Image preview could not be loaded.</div>
        : (
          <div className={css.imageViewport}>
            <img
              className={css.zoomImage}
              style={{
                width: `${String(zoom * 100)}%`,
                maxWidth: zoom > 1 ? 'none' : '100%',
                maxHeight: zoom > 1 ? 'none' : '100%',
              }}
              src={src}
              alt={alt}
              data-testid={imageTestId}
              draggable={false}
              onError={() => { setLoadFailed(true) }}
            />
          </div>
        )}
    </div>
  )
}

interface OmniMediaPreviewProps {
  kind: 'video' | 'audio'
  src: string
  name: string
}

/** Keyboard-operable media deck with rate, loop, frame stepping and deterministic teardown. */
function OmniMediaPreview({ kind, src, name }: OmniMediaPreviewProps) {
  const mediaRef = useRef<HTMLMediaElement | null>(null)
  const [rate, setRate] = useState(1)
  const [loop, setLoop] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(Number.NaN)
  const [loadFailed, setLoadFailed] = useState(false)
  const isVideo = kind === 'video'

  useEffect(() => {
    const media = mediaRef.current
    return () => {
      if (!media) return
      try {
        if (!media.paused) media.pause()
      } catch {
        /* detached media elements can reject pause during teardown */
      }
      media.removeAttribute('src')
      if (media.readyState !== 0) {
        try { media.load() } catch { /* browser teardown remains best effort */ }
      }
    }
  }, [src])

  useEffect(() => {
    if (mediaRef.current) mediaRef.current.playbackRate = rate
  }, [rate, src])

  const stepFrame = (direction: -1 | 1): void => {
    const media = mediaRef.current
    if (!media) return
    try {
      if (!media.paused) media.pause()
    } catch {
      /* optional media operation */
    }
    const max = Number.isFinite(media.duration) ? media.duration : Number.POSITIVE_INFINITY
    media.currentTime = Math.max(0, Math.min(max, media.currentTime + direction / 30))
    setCurrentTime(media.currentTime)
  }

  const togglePlayback = (): void => {
    const media = mediaRef.current
    if (!media) return
    try {
      if (media.paused) {
        const started = media.play()
        if (started && typeof started.catch === 'function') started.catch(() => undefined)
      } else {
        media.pause()
      }
    } catch {
      /* media availability remains visible through the native controls */
    }
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return
    if (event.key === ' ') {
      event.preventDefault()
      togglePlayback()
    } else if (event.key === 'ArrowLeft' && isVideo) {
      event.preventDefault()
      stepFrame(-1)
    } else if (event.key === 'ArrowRight' && isVideo) {
      event.preventDefault()
      stepFrame(1)
    } else if (event.key.toLowerCase() === 'l') {
      event.preventDefault()
      setLoop(value => !value)
    }
  }

  const mediaProps = {
    controls: true,
    preload: 'metadata' as const,
    src,
    loop,
    onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) => {
      setDuration(event.currentTarget.duration)
    },
    onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) => {
      setCurrentTime(event.currentTarget.currentTime)
    },
    onError: () => { setLoadFailed(true) },
    ref: (element: HTMLMediaElement | null) => { mediaRef.current = element },
  }

  return (
    <div
      className={css.interactivePreview}
      data-testid="prism-omni-media-region"
      role="region"
      aria-label={`${isVideo ? 'Video' : 'Audio'} preview: ${name}`}
      aria-keyshortcuts={isVideo ? 'Space ArrowLeft ArrowRight L' : 'Space L'}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      {isVideo
        ? <video className={css.mediaVideo} {...mediaProps} playsInline />
        : <audio className={css.mediaAudio} {...mediaProps} />}
      <div className={css.mediaDeck}>
        {isVideo && (
          <>
            <button type="button" className={css.btn} data-testid="prism-omni-prev-frame" onClick={() => { stepFrame(-1) }}>
              Prev frame
            </button>
            <button type="button" className={css.btn} data-testid="prism-omni-next-frame" onClick={() => { stepFrame(1) }}>
              Next frame
            </button>
          </>
        )}
        <label className={css.compactLabel}>
          <span>Rate</span>
          <select
            className={css.select}
            data-testid="prism-omni-media-rate"
            value={String(rate)}
            onChange={(event) => { setRate(Number(event.target.value) || 1) }}
          >
            {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map(value => (
              <option key={value} value={String(value)}>{value}x</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={css.btn}
          data-testid="prism-omni-media-loop"
          aria-pressed={loop}
          onClick={() => { setLoop(value => !value) }}
        >
          Loop
        </button>
        <span className={css.readout}>
          {`${formatMediaTime(currentTime)} / ${Number.isFinite(duration) ? formatMediaTime(duration) : '--:--'}`}
        </span>
      </div>
      {loadFailed && <div className={css.error} role="status">Media preview could not be loaded.</div>}
    </div>
  )
}

const FONT_WATERFALL_SIZES = [12, 16, 20, 28, 36, 48] as const

export function OmniSidePane({ enabled, localeCode, motionLevel = 'ultra' }: OmniSidePaneProps) {
  const [openDetail, setOpenDetail] = useState<OmniOpenDetail | null>(null)
  const [meta, setMeta] = useState<OmniMetaResponse | null>(null)
  const [sandboxUrl, setSandboxUrl] = useState<string>('')
  const [mermaidUrl, setMermaidUrl] = useState<string>('')
  const [rawMode, setRawMode] = useState(false)
  const [fontSample, setFontSample] = useState('The quick brown fox jumps over the lazy dog 0123456789')
  const [fontLigatures, setFontLigatures] = useState(true)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreFailure, setLoadMoreFailure] = useState(false)
  const [failure, setFailure] = useState<{ payload: unknown } | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [frameReloadKey, setFrameReloadKey] = useState(0)
  const [tableQuery, setTableQuery] = useState('')
  const [tableSort, setTableSort] = useState<{ column: number; direction: 1 | -1 } | null>(null)
  const [tablePage, setTablePage] = useState(0)
  const openerRef = useRef<HTMLElement | null>(null)
  const paneOpenRef = useRef(false)
  const paneWasOpenRef = useRef(false)
  const paneRef = useRef<HTMLElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const loadMoreAbortRef = useRef<AbortController | null>(null)
  const markdownLineRef = useRef<HTMLParagraphElement | null>(null)
  const paneOpen = enabled && openDetail !== null
  const closePane = (): void => {
    paneOpenRef.current = false
    setOpenDetail(null)
  }

  useEffect(() => {
    if (!enabled) {
      paneOpenRef.current = false
      setOpenDetail(null)
      setMeta(null)
      setSandboxUrl('')
      setFailure(null)
      return
    }
    const onOpen = (ev: Event): void => {
      const detail = (ev as CustomEvent<OmniOpenDetail | undefined>).detail
      if (!detail || !detail.target) return
      if (!paneOpenRef.current) {
        const active = document.activeElement
        openerRef.current = active instanceof HTMLElement
          && active !== document.body
          && active !== document.documentElement
          ? active
          : null
        paneOpenRef.current = true
      }
      setOpenDetail(detail)
      setRawMode(false)
      setFrameReloadKey(0)
      setTableQuery('')
      setTableSort(null)
      setTablePage(0)
    }
    window.addEventListener('dsh:prism:omni-open', onOpen)
    return () => { window.removeEventListener('dsh:prism:omni-open', onOpen) }
  }, [enabled])

  useEffect(() => {
    if (paneOpen) {
      paneWasOpenRef.current = true
      closeButtonRef.current?.focus({ preventScroll: true })
      return
    }
    if (!paneWasOpenRef.current) return
    paneWasOpenRef.current = false
    const opener = openerRef.current
    openerRef.current = null
    if (opener?.isConnected) {
      opener.focus({ preventScroll: true })
    }
  }, [paneOpen])

  useEffect(() => {
    if (!paneOpen) return
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const active = document.activeElement
      if (!active || !paneRef.current?.contains(active)) return
      event.preventDefault()
      event.stopPropagation()
      paneOpenRef.current = false
      setOpenDetail(null)
    }
    window.addEventListener('keydown', onEscape)
    return () => { window.removeEventListener('keydown', onEscape) }
  }, [paneOpen])

  useEffect(() => {
    if (!openDetail || !enabled) return
    const operation = new AbortController()
    const isCancelled = (): boolean => operation.signal.aborted
    setFailure(null)
    setMeta(null)
    setSandboxUrl('')
    setLoading(false)
    setFrameReloadKey(0)

    if (openDetail.kindOverride === 'mermaid' && openDetail.inlineText) {
      const blob = new Blob([openDetail.inlineText], { type: 'image/svg+xml;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      setMermaidUrl(url)
      setMeta({
        kind: 'mermaid',
        mimeType: 'image/svg+xml',
        resolvedPath: openDetail.title ?? 'Mermaid Diagram',
        size: openDetail.inlineText.length,
        text: openDetail.inlineText,
      })
      return () => {
        URL.revokeObjectURL(url)
        setMermaidUrl('')
      }
    }

    if (/^https?:\/\//i.test(openDetail.target)) {
      setMeta({
        kind: 'url',
        mimeType: 'text/html',
        resolvedPath: openDetail.target,
        size: 0,
      })
      return
    }

    setLoading(true)
    const requestTarget = resolvePreviewTarget(openDetail.target, openDetail.workspaceRoot)
    void (async () => {
      try {
        const res = await callPrismApi<OmniMetaResponse>(
          `/prism-api/omni/meta?path=${encodeURIComponent(requestTarget)}`,
          { method: 'GET', signal: operation.signal },
        )
        if (isCancelled()) return
        if (res.ok === false) {
          setFailure({ payload: res })
          return
        }
        const resolvedPath = res.resolvedPath ?? res.path ?? openDetail.target
        const kind = normalizePreviewKind(res, resolvedPath)
        const normalizedMime = res.mimeType ?? res.mime
        const normalizedMeta: OmniMetaResponse = {
          ...res,
          kind,
          resolvedPath,
          text: res.text ?? res.textSlice ?? '',
          ...(normalizedMime ? { mimeType: normalizedMime } : {}),
        }
        setMeta(normalizedMeta)
        if (kind === 'html') {
          const sb = await callPrismApi<OmniSandboxInitResponse>(
            `/prism-api/omni/sandbox-init?path=${encodeURIComponent(resolvedPath)}`,
            { method: 'GET', signal: operation.signal },
          )
          if (!isCancelled()) {
            setSandboxUrl(sb.sandboxUrl)
          }
        }
      } catch (err) {
        if (!isCancelled()) {
          setFailure({ payload: err })
        }
      } finally {
        if (!isCancelled()) setLoading(false)
      }
    })()

    return () => {
      operation.abort()
    }
  }, [openDetail, enabled, retryKey])

  useEffect(() => {
    loadMoreAbortRef.current?.abort()
    loadMoreAbortRef.current = null
    setLoadingMore(false)
    setLoadMoreFailure(false)
    return () => {
      loadMoreAbortRef.current?.abort()
      loadMoreAbortRef.current = null
    }
  }, [openDetail, enabled, retryKey])

  const table = useMemo(() => {
    if (!meta || normalizePreviewKind(meta, openDetail?.target ?? '') !== 'csv') return { headers: [], rows: [] }
    return parseTable(meta.text ?? '', meta.resolvedPath ?? meta.path ?? openDetail?.target ?? '')
  }, [meta, openDetail?.target])

  const filteredTableRows = useMemo(() => {
    const query = tableQuery.trim().toLocaleLowerCase()
    const indexed = table.rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => query === '' || row.some(cell => cell.toLocaleLowerCase().includes(query)))
    if (tableSort !== null) {
      const { column, direction } = tableSort
      indexed.sort((left, right) => {
        const a = left.row[column] ?? ''
        const b = right.row[column] ?? ''
        const numberA = Number(a)
        const numberB = Number(b)
        const result = a !== '' && b !== '' && Number.isFinite(numberA) && Number.isFinite(numberB)
          ? numberA - numberB
          : a.localeCompare(b)
        return result * direction || left.index - right.index
      })
    }
    return indexed
  }, [table.rows, tableQuery, tableSort])

  const tablePageSize = 200
  const tablePageCount = Math.max(1, Math.ceil(filteredTableRows.length / tablePageSize))
  const activeTablePage = Math.min(tablePage, tablePageCount - 1)
  const visibleTableRows = filteredTableRows.slice(
    activeTablePage * tablePageSize,
    (activeTablePage + 1) * tablePageSize,
  )

  const resolvedPath = meta?.resolvedPath ?? meta?.path ?? openDetail?.target ?? ''
  const streamUrl = meta
    ? buildPrismApiUrl(
      `/prism-api/omni/stream?path=${encodeURIComponent(resolvedPath)}`,
      true,
    )
    : ''

  const effectiveKind: OmniPreviewKind = meta ? normalizePreviewKind(meta, openDetail?.target ?? '') : 'text'
  const targetPosition = openDetail !== null ? splitOmniLineSuffix(openDetail.target) : null
  const effectiveLineStart = positiveLine(openDetail?.lineStart ?? meta?.lineStart ?? targetPosition?.lineStart)
  const effectiveLineEnd = effectiveLineStart !== null
    ? Math.max(effectiveLineStart, positiveLine(openDetail?.lineEnd ?? meta?.lineEnd) ?? effectiveLineStart)
    : null
  const effectiveColumn = positiveLine(openDetail?.column ?? meta?.col)
  const rangeLabel = effectiveLineStart === null
    ? ''
    : effectiveLineEnd !== null && effectiveLineEnd > effectiveLineStart
      ? `L${String(effectiveLineStart)}-L${String(effectiveLineEnd)}`
      : `L${String(effectiveLineStart)}`
  const showRawToggle = effectiveKind === 'markdown' || effectiveKind === 'csv' || effectiveKind === 'json' || effectiveKind === 'html'
  const showFrameReload = effectiveKind === 'pdf' || effectiveKind === 'html'
  const frameSrc = effectiveKind === 'html'
    ? withReloadToken(sandboxUrl, frameReloadKey)
    : withReloadToken(streamUrl, frameReloadKey)
  const title = openDetail?.title ?? (effectiveKind === 'url' ? resolvedPath : resolvedPath.split(/[\\/]/).at(-1) || resolvedPath)

  useEffect(() => {
    if (effectiveKind !== 'markdown' || effectiveLineStart === null || typeof window.requestAnimationFrame !== 'function') return
    const frame = window.requestAnimationFrame(() => {
      markdownLineRef.current?.scrollIntoView?.({ block: 'center' })
    })
    return () => { window.cancelAnimationFrame(frame) }
  }, [effectiveKind, effectiveLineStart, effectiveLineEnd, meta?.text])

  const loadNextSlice = async (): Promise<void> => {
    const nextOffset = meta?.nextOffset
    if (!openDetail || loadingMore || !meta?.truncated || typeof nextOffset !== 'number' || nextOffset <= 0) return
    loadMoreAbortRef.current?.abort()
    const operation = new AbortController()
    loadMoreAbortRef.current = operation
    setLoadingMore(true)
    setLoadMoreFailure(false)
    const requestTarget = resolvePreviewTarget(openDetail.target, openDetail.workspaceRoot)
    try {
      const next = await callPrismApi<OmniMetaResponse>(
        `/prism-api/omni/meta?path=${encodeURIComponent(requestTarget)}&offset=${String(nextOffset)}`,
        { method: 'GET', signal: operation.signal },
      )
      if (operation.signal.aborted) return
      if (next.ok === false || typeof (next.textSlice ?? next.text) !== 'string') {
        setLoadMoreFailure(true)
        return
      }
      setMeta(current => {
        if (!current) return current
        const appended = `${current.text ?? ''}${next.textSlice ?? next.text ?? ''}`
        return {
          ...current,
          text: appended,
          textSlice: appended,
          truncated: Boolean(next.truncated),
          nextOffset: typeof next.nextOffset === 'number' ? next.nextOffset : null,
        }
      })
    } catch {
      if (!operation.signal.aborted) setLoadMoreFailure(true)
    } finally {
      if (!operation.signal.aborted) setLoadingMore(false)
      if (loadMoreAbortRef.current === operation) loadMoreAbortRef.current = null
    }
  }

  if (!enabled || !openDetail) return null

  return (
    <aside
      ref={paneRef}
      className={css.pane}
      data-testid="prism-omni-side-pane"
      aria-label={openDetail.target}
      aria-busy={loading}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        closePane()
      }}
    >
      <header className={css.header}>
        <div className={css.titleGroup}>
          <span className={css.kindBadge} data-testid="prism-omni-kind">{effectiveKind}</span>
          <span className={css.pathText} title={resolvedPath}>
            {title}
          </span>
          {rangeLabel && (
            <span
              className={css.rangeBadge}
              data-testid="prism-omni-line-range"
              title={effectiveColumn === null ? rangeLabel : `Column ${String(effectiveColumn)}`}
            >
              {rangeLabel}
            </span>
          )}
        </div>
        <div className={css.actions}>
          {showRawToggle && (
            <button
              type="button"
              className={css.btn}
              data-testid="prism-omni-raw-toggle"
              onClick={() =>{  setRawMode(v => !v) }}
            >
              <AnimatedIcon name="layers-stack" size={13} motionLevel={motionLevel} />
              <span>
                {rawMode
                  ? translatePrism(localeCode, 'omniRenderedView')
                  : translatePrism(localeCode, 'omniRawSource')}
              </span>
            </button>
          )}
          {showFrameReload && meta && (
            <button
              type="button"
              className={css.btn}
              data-testid="prism-omni-frame-reload"
              disabled={effectiveKind === 'html' && sandboxUrl === ''}
              onClick={() => { setFrameReloadKey(value => value + 1) }}
            >
              Reload
            </button>
          )}
          <button
            type="button"
            className={css.btn}
            onClick={() => {
              void navigator.clipboard.writeText(resolvedPath).catch(() => undefined)
            }}
          >
            <AnimatedIcon name="copy-check" size={13} motionLevel={motionLevel} />
            <span>{translatePrism(localeCode, 'omniCopyPath')}</span>
          </button>
          <button
            type="button"
            className={css.btn}
            data-testid="prism-omni-close"
            ref={closeButtonRef}
            onClick={closePane}
          >
            <AnimatedIcon name="x-close" size={13} motionLevel={motionLevel} />
            <span>{translatePrism(localeCode, 'omniClosePane')}</span>
          </button>
        </div>
      </header>

      <div className={css.body}>
        {loading && (
          <div className={css.status} role="status" aria-live="polite" aria-atomic="true">
            Loading preview...
          </div>
        )}
        {failure && (
          <HumanErrorCard
            error={failure.payload}
            locale={localeCode}
            dataAttributes={{ 'data-testid': 'prism-omni-error' }}
            onRetry={() => {
              setFailure(null)
              setRetryKey(value => value + 1)
            }}
            onDismiss={() => { setFailure(null) }}
          />
        )}

        {!loading && !failure && meta && rawMode && (
          <pre className={css.code} data-testid="prism-omni-raw-pre">
            {meta.text}
          </pre>
        )}

        {!loading && !failure && meta && !rawMode && (
          <>
            {(effectiveKind === 'text' || effectiveKind === 'json') && (
              <OmniLinePreview
                text={meta.text ?? ''}
                lineStart={effectiveLineStart}
                lineEnd={effectiveLineEnd}
                testId="prism-omni-text-pre"
              />
            )}

            {effectiveKind === 'markdown' && (
              <div className={css.markdown} data-testid="prism-omni-markdown">
                {(meta.text || '').split(/\r?\n/).map((line, idx) => {
                  const lineNumber = idx + 1
                  const active = effectiveLineStart !== null
                    && lineNumber >= effectiveLineStart
                    && lineNumber <= (effectiveLineEnd ?? effectiveLineStart)
                  return (
                    <p
                      key={idx}
                      className={`${line.startsWith('#') ? css.mdHeading : css.mdLine}${active ? ` ${css.mdLineActive}` : ''}`}
                      data-line-number={lineNumber}
                      data-line-active={active ? 'true' : undefined}
                      ref={active && lineNumber === effectiveLineStart ? markdownLineRef : undefined}
                    >
                      {line}
                    </p>
                  )
                })}
              </div>
            )}

            {effectiveKind === 'csv' && (
              <div data-testid="prism-omni-csv">
                <div className={css.tableTools}>
                  <input
                    type="search"
                    className={css.tableSearch}
                    data-testid="prism-omni-table-search"
                    aria-label="Filter table rows"
                    placeholder="Filter rows..."
                    value={tableQuery}
                    onChange={(event) => {
                      setTableQuery(event.target.value)
                      setTablePage(0)
                    }}
                  />
                  <span className={css.readout}>
                    {`${String(filteredTableRows.length)} row${filteredTableRows.length === 1 ? '' : 's'}`}
                  </span>
                  <div className={css.pagination}>
                    <button
                      type="button"
                      className={css.btn}
                      aria-label="Previous table page"
                      disabled={activeTablePage <= 0}
                      onClick={() => { setTablePage(page => Math.max(0, page - 1)) }}
                    >
                      Prev
                    </button>
                    <span className={css.readout} data-testid="prism-omni-table-page">
                      {`${String(activeTablePage + 1)} / ${String(tablePageCount)}`}
                    </span>
                    <button
                      type="button"
                      className={css.btn}
                      aria-label="Next table page"
                      disabled={activeTablePage >= tablePageCount - 1}
                      onClick={() => { setTablePage(page => Math.min(tablePageCount - 1, page + 1)) }}
                    >
                      Next
                    </button>
                  </div>
                </div>
                <div className={css.tableWrap}>
                  <table className={css.csvTable}>
                    <thead>
                      <tr>
                        {table.headers.map((header, column) => {
                          const direction = tableSort?.column === column ? tableSort.direction : 0
                          return (
                            <th
                              key={column}
                              aria-sort={direction === 1 ? 'ascending' : direction === -1 ? 'descending' : 'none'}
                            >
                              <button
                                type="button"
                                className={css.sortButton}
                                onClick={() => {
                                  setTablePage(0)
                                  setTableSort(current => {
                                    if (!current || current.column !== column) return { column, direction: 1 }
                                    if (current.direction === 1) return { column, direction: -1 }
                                    return null
                                  })
                                }}
                              >
                                {header}
                                {direction === 1 ? ' ↑' : direction === -1 ? ' ↓' : ''}
                              </button>
                            </th>
                          )
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleTableRows.map(({ row, index }) => (
                        <tr key={index}>
                          {row.map((cell, column) => <td key={column}>{cell}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {effectiveKind === 'image' && (
              <OmniImagePreview src={streamUrl} alt={resolvedPath} imageTestId="prism-omni-image" />
            )}

            {effectiveKind === 'mermaid' && mermaidUrl && (
              <OmniImagePreview
                src={mermaidUrl}
                alt="Mermaid Diagram"
                imageTestId="prism-omni-mermaid-img"
              />
            )}

            {effectiveKind === 'video' && (
              <OmniMediaPreview kind="video" src={streamUrl} name={resolvedPath} />
            )}

            {effectiveKind === 'audio' && (
              <OmniMediaPreview kind="audio" src={streamUrl} name={resolvedPath} />
            )}

            {effectiveKind === 'pdf' && (
              <iframe
                className={css.frame}
                data-testid="prism-omni-pdf-iframe"
                title={resolvedPath}
                src={frameSrc}
              />
            )}

            {effectiveKind === 'html' && sandboxUrl && (
              <iframe
                className={css.frame}
                data-testid="prism-omni-sandbox-iframe"
                title={resolvedPath}
                src={frameSrc}
                sandbox="allow-scripts allow-forms allow-modals"
                referrerPolicy="no-referrer"
              />
            )}

            {effectiveKind === 'font' && (
              <div className={css.fontPane} data-testid="prism-omni-font-waterfall">
                <style>{`@font-face { font-family: "prism-omni-preview-font"; src: url("${streamUrl.replace(/["\\\n\r]/g, '')}"); font-display: swap; }`}</style>
                <div className={css.fontControls}>
                  <input
                    type="text"
                    className={css.fontInput}
                    value={fontSample}
                    placeholder={translatePrism(localeCode, 'omniFontSamplePlaceholder')}
                    aria-label={translatePrism(localeCode, 'omniFontSamplePlaceholder')}
                    onChange={(e) => { setFontSample(e.target.value) }}
                  />
                  <button
                    type="button"
                    className={css.btn}
                    data-testid="prism-omni-font-ligatures"
                    aria-pressed={fontLigatures}
                    onClick={() => { setFontLigatures(v => !v) }}
                  >
                    {translatePrism(localeCode, 'omniFontLigatures')}
                  </button>
                </div>
                <div
                  className={css.fontList}
                  style={{
                    fontFamily: '"prism-omni-preview-font", sans-serif',
                    fontVariantLigatures: fontLigatures ? 'normal' : 'none',
                  }}
                >
                  {FONT_WATERFALL_SIZES.map(sz => (
                    <div key={sz} className={css.fontRow}>
                      <span className={css.fontSizeTag}>{`${String(sz)}px`}</span>
                      <span className={css.fontSample} style={{ fontSize: `${String(sz)}px` }}>
                        {fontSample || 'AaBbCc 0123 -> !== ==='}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {effectiveKind === 'url' && (
              <div className={css.urlCard} data-testid="prism-omni-url-card">
                <p className={css.urlLabel}>{resolvedPath}</p>
                <button
                  type="button"
                  className={css.btn}
                  onClick={() => {
                    void callPrismApi('/prism-api/omni/rpc', {
                      method: 'POST',
                      body: { action: 'openExternal', target: resolvedPath },
                    }).catch(() => undefined)
                  }}
                >
                  {translatePrism(localeCode, 'omniOpenExternal')}
                </button>
              </div>
            )}
          </>
        )}
        {!loading && !failure && meta?.truncated && typeof meta.nextOffset === 'number' && meta.nextOffset > 0 && (
          <div className={css.loadMoreRow}>
            <button
              type="button"
              className={css.btn}
              data-testid="prism-omni-load-more"
              disabled={loadingMore}
              onClick={() => { void loadNextSlice() }}
            >
              {loadingMore ? 'Loading more...' : 'Load more'}
            </button>
            {loadingMore && <span className={css.status} role="status" aria-live="polite">Loading next slice...</span>}
            {loadMoreFailure && <span className={css.error} role="status">Could not load the next slice.</span>}
          </div>
        )}
      </div>
    </aside>
  )
}
