/**
 * Feature #19 — Omni Link & File Side-Pane Viewer (10 preview modes).
 * HTML sandboxes enforce strictly `sandbox="allow-scripts allow-forms allow-modals"`
 * with ZERO `allow-same-origin`. Pure React DOM rendering only.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismMotionLevel } from '../../shared/schema.ts'
import { buildPrismApiUrl, callPrismApi } from '../runtime/prism-api.ts'
import type { OmniOpenDetail } from '../runtime/omni-client.ts'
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

/** RFC4180 parser retained from beta.10; it preserves quoted commas/newlines. */
export function parseDelimitedTable(raw = '', delimiterHint = ''): OmniTable {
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
  return { headers, rows: all.slice(1, 201).map(item => headers.map((_, index) => item[index] ?? '')), delimiter }
}

/** JSONL/NDJSON table view with a stable union of fields and malformed rows retained. */
export function parseJsonLinesTable(raw = ''): OmniTable {
  const keys: string[] = [], seen = new Set<string>(), rows: Record<string, unknown>[] = []
  let malformedCount = 0
  for (const line of raw.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).slice(0, 200)) {
    try {
      const value: unknown = JSON.parse(line)
      const item = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : { value }
      for (const key of Object.keys(item)) if (!seen.has(key)) { seen.add(key); keys.push(key) }
      rows.push(item)
    } catch { malformedCount++; if (!seen.has('_raw_invalid')) { seen.add('_raw_invalid'); keys.push('_raw_invalid') }; rows.push({ _raw_invalid: line.slice(0, 500) }) }
  }
  return { headers: keys, rows: rows.map(item => keys.map(key => { const value = item[key]; return value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value) })), malformedCount }
}

export function parseTable(raw: string, path: string): OmniTable {
  return /\.(?:jsonl|ndjson)$/i.test(path) ? parseJsonLinesTable(raw) : parseDelimitedTable(raw, /\.(?:tsv|tab)$/i.test(path) ? '\t' : '')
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
  const [failure, setFailure] = useState<{ payload: unknown } | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const openerRef = useRef<HTMLElement | null>(null)
  const paneOpenRef = useRef(false)
  const paneWasOpenRef = useRef(false)
  const paneRef = useRef<HTMLElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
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

  const table = useMemo(() => {
    if (!meta || normalizePreviewKind(meta, openDetail?.target ?? '') !== 'csv') return { headers: [], rows: [] }
    return parseTable(meta.text ?? '', meta.resolvedPath ?? meta.path ?? openDetail?.target ?? '')
  }, [meta, openDetail?.target])

  if (!enabled || !openDetail) return null

  const resolvedPath = meta?.resolvedPath ?? meta?.path ?? openDetail.target
  const streamUrl = meta
    ? buildPrismApiUrl(
      `/prism-api/omni/stream?path=${encodeURIComponent(resolvedPath)}`,
      true,
    )
    : ''

  const effectiveKind: OmniPreviewKind = meta ? normalizePreviewKind(meta, openDetail.target) : 'text'
  const showRawToggle = effectiveKind === 'markdown' || effectiveKind === 'csv' || effectiveKind === 'json' || effectiveKind === 'html'
  const title = openDetail.title ?? (effectiveKind === 'url' ? resolvedPath : resolvedPath.split(/[\\/]/).at(-1) || resolvedPath)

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
              <pre className={css.code} data-testid="prism-omni-text-pre">
                {meta.text}
              </pre>
            )}

            {effectiveKind === 'markdown' && (
              <div className={css.markdown} data-testid="prism-omni-markdown">
                {(meta.text || '').split(/\r?\n/).map((line, idx) => (
                  <p key={idx} className={line.startsWith('#') ? css.mdHeading : css.mdLine}>
                    {line}
                  </p>
                ))}
              </div>
            )}

            {effectiveKind === 'csv' && (
              <div className={css.tableWrap} data-testid="prism-omni-csv">
                <table className={css.csvTable}>
                  <tbody>
                    {[table.headers, ...table.rows].map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          rIdx === 0
                            ? <th key={cIdx}>{cell}</th>
                            : <td key={cIdx}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {effectiveKind === 'image' && (
              <img className={css.mediaImg} src={streamUrl} alt={resolvedPath} />
            )}

            {effectiveKind === 'mermaid' && mermaidUrl && (
              <img
                className={css.mediaImg}
                data-testid="prism-omni-mermaid-img"
                src={mermaidUrl}
                alt="Mermaid Diagram"
              />
            )}

            {effectiveKind === 'video' && (
              <video className={css.mediaVideo} src={streamUrl} controls playsInline />
            )}

            {effectiveKind === 'audio' && (
              <audio className={css.mediaAudio} src={streamUrl} controls />
            )}

            {effectiveKind === 'pdf' && (
              <iframe
                className={css.frame}
                data-testid="prism-omni-pdf-iframe"
                title={resolvedPath}
                src={streamUrl}
              />
            )}

            {effectiveKind === 'html' && sandboxUrl && (
              <iframe
                className={css.frame}
                data-testid="prism-omni-sandbox-iframe"
                title={resolvedPath}
                src={sandboxUrl}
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
      </div>
    </aside>
  )
}
