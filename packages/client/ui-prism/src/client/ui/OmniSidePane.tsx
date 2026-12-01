/**
 * Feature #19 — Omni Link & File Side-Pane Viewer (10 preview modes).
 * HTML sandboxes enforce strictly `sandbox="allow-scripts allow-forms allow-modals"`
 * with ZERO `allow-same-origin`. Pure React DOM rendering only.
 */

import { useEffect, useMemo, useState } from 'react'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismMotionLevel } from '../../shared/schema.ts'
import { buildPrismApiUrl, callPrismApi } from '../runtime/prism-api.ts'
import type { OmniOpenDetail } from '../runtime/omni-client.ts'
import { AnimatedIcon } from './AnimatedIcon.tsx'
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

function parseCsvRows(raw: string): string[][] {
  return raw
    .split(/\r?\n/)
    .filter(line => line.length > 0)
    .slice(0, 200)
    .map(line => line.split(',').map(cell => cell.trim()))
}

function normalizePreviewKind(res: OmniMetaResponse): OmniPreviewKind {
  const raw = res.kind ?? res.previewKind ?? 'text'
  if (raw === 'table') return 'csv'
  if (raw === 'svg') return 'image'
  if (raw === 'font') return 'font'
  if (raw === 'text' && /\.(?:md|markdown|mdx)$/i.test(res.resolvedPath ?? res.path ?? '')) {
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
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) {
      setOpenDetail(null)
      setMeta(null)
      setSandboxUrl('')
      setError(null)
      return
    }
    const onOpen = (ev: Event): void => {
      const detail = (ev as CustomEvent<OmniOpenDetail | undefined>).detail
      if (!detail || !detail.target) return
      setOpenDetail(detail)
      setRawMode(false)
    }
    window.addEventListener('dsh:prism:omni-open', onOpen)
    return () => { window.removeEventListener('dsh:prism:omni-open', onOpen) }
  }, [enabled])

  useEffect(() => {
    if (!openDetail || !enabled) return
    const operation = new AbortController()
    const isCancelled = (): boolean => operation.signal.aborted
    setError(null)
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
          setError(res.error ?? 'Unable to preview resource')
          return
        }
        const kind = normalizePreviewKind(res)
        const resolvedPath = res.resolvedPath ?? res.path ?? openDetail.target
        const normalizedMeta: OmniMetaResponse = {
          ...res,
          kind,
          resolvedPath,
          text: res.text ?? res.textSlice ?? '',
          mimeType: res.mimeType ?? res.mime ?? 'text/plain',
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
          setError(err instanceof Error ? err.message : 'Unable to preview resource')
        }
      } finally {
        if (!isCancelled()) setLoading(false)
      }
    })()

    return () => {
      operation.abort()
    }
  }, [openDetail, enabled])

  const csvRows = useMemo(() => {
    if (!meta || normalizePreviewKind(meta) !== 'csv' || !meta.text) return []
    return parseCsvRows(meta.text)
  }, [meta])

  if (!enabled || !openDetail) return null

  const resolvedPath = meta?.resolvedPath ?? meta?.path ?? openDetail.target
  const streamUrl = meta
    ? buildPrismApiUrl(
      `/prism-api/omni/stream?path=${encodeURIComponent(resolvedPath)}`,
      true,
    )
    : ''

  const effectiveKind: OmniPreviewKind = meta ? normalizePreviewKind(meta) : 'text'
  const showRawToggle = effectiveKind === 'markdown' || effectiveKind === 'csv' || effectiveKind === 'json' || effectiveKind === 'html'
  const title = openDetail.title ?? (effectiveKind === 'url' ? resolvedPath : resolvedPath.split(/[\\/]/).at(-1) || resolvedPath)

  return (
    <aside
      className={css.pane}
      data-testid="prism-omni-side-pane"
      aria-label={openDetail.target}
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
            onClick={() =>{  setOpenDetail(null) }}
          >
            <AnimatedIcon name="x-close" size={13} motionLevel={motionLevel} />
            <span>{translatePrism(localeCode, 'omniClosePane')}</span>
          </button>
        </div>
      </header>

      <div className={css.body}>
        {loading && <div className={css.status}>Loading preview...</div>}
        {error && <div className={css.error} data-testid="prism-omni-error">{error}</div>}

        {!loading && !error && meta && rawMode && (
          <pre className={css.code} data-testid="prism-omni-raw-pre">
            {meta.text}
          </pre>
        )}

        {!loading && !error && meta && !rawMode && (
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
                    {csvRows.map((row, rIdx) => (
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
