import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { formatCompactTokens, formatHomeCount, type HeatmapCell } from '../runtime/usage-core.ts'
import css from './HomeStudio.module.css'

function moveCell(event: KeyboardEvent<HTMLButtonElement>, index: number, last: number) {
  if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.shiftKey) return
  const global = event.ctrlKey || event.metaKey
  const start = index - index % 7
  let target: number
  if (event.key === 'Home') target = global ? 0 : start
  else if (event.key === 'End') target = global ? last : Math.min(last, start + 6)
  else if (global) return
  else if (event.key === 'ArrowLeft') target = index - 7
  else if (event.key === 'ArrowRight') target = index + 7
  else if (event.key === 'ArrowUp') target = Math.max(start, index - 1)
  else if (event.key === 'ArrowDown') target = Math.min(start + 6, index + 1)
  else return
  event.preventDefault()
  if (target < 0 || target > last) return
  const button = event.currentTarget.parentElement?.children[target] as HTMLButtonElement | undefined
  button?.focus()
}

/** One tab stop for the contribution grid; resolve the active date against the latest rollup. */
export function HomeStudioHeatmap({ cells, localeCode }: { cells: readonly HeatmapCell[]; localeCode: PrismLocaleCode }) {
  const [focusedDate, setFocusedDate] = useState<string>()
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const tip = useRef<HTMLDivElement>(null)
  const tipId = useId()
  const tabDate = cells.find(cell => cell.date === focusedDate)?.date ?? cells.at(-1)?.date
  const active = anchor && cells.find(cell => cell.date === anchor.dataset.date)
  const label = translatePrism(localeCode, 'homeHeatmapTitle')
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

  useLayoutEffect(() => {
    const node = tip.current
    const win = anchor?.ownerDocument.defaultView
    if (!anchor || !win || !node) return
    const panel = anchor.closest('[data-ag-cs-home-panel]')
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const { innerWidth, innerHeight } = win
      const clip = panel?.getBoundingClientRect()
      const clipped = clip && clip.height > 0 && (rect.bottom <= clip.top || rect.top >= clip.bottom)
      if (clipped || !anchor.isConnected || rect.right < 0 || rect.left > innerWidth || rect.bottom < 0 || rect.top > innerHeight) {
        setAnchor(null)
        return
      }
      const { width, height } = node.getBoundingClientRect()
      const left = rect.left + (rect.width - width) / 2
      const above = rect.top - height - 6
      const top = above >= 6 ? above : rect.bottom + 6
      node.style.left = `${Math.max(6, Math.min(left, innerWidth - width - 6))}px`
      node.style.top = `${Math.max(6, Math.min(top, innerHeight - height - 6))}px`
    }
    const dismiss = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      event.preventDefault()
      setAnchor(null)
    }
    place()
    const observer = win.ResizeObserver && new win.ResizeObserver(place)
    observer?.observe(anchor)
    observer?.observe(node)
    win.addEventListener('scroll', place, true)
    win.addEventListener('resize', place)
    win.addEventListener('keydown', dismiss)
    return () => {
      observer?.disconnect()
      win.removeEventListener('scroll', place, true)
      win.removeEventListener('resize', place)
      win.removeEventListener('keydown', dismiss)
    }
  }, [anchor, active])

  return <div className={css.heatSection}>
    <div className={css.heatHeader}>
      <span>{label}</span>
      <span className={css.heatLegend}>
        <span>{translatePrism(localeCode, 'homeHeatmapLess')}</span>
        {[0, 1, 2, 3, 4, 5].map(level => <span key={level} className={css.heatLegendSwatch}
          style={level > 0 ? { background: `color-mix(in srgb, var(--dsw-alias-brand-primary, #4F8BFF) ${10 + level * 18}%, transparent)` } : undefined} />)}
        <span>{translatePrism(localeCode, 'homeHeatmapMore')}</span>
      </span>
    </div>
    <div className={clsx(css.heatGrid, 'ag-cs-home-heat')} data-ag-cs-home-heat="" role="group" aria-label={label}>
      {cells.map((cell, index) => {
        const hide = () => { if (active === cell) setAnchor(null) }
        return <button key={cell.date} type="button" className={css.heatCell}
          data-level={cell.level} data-date={cell.date} tabIndex={cell.date === tabDate ? 0 : -1}
          aria-current={cell.date === today ? 'date' : undefined}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End Escape"
          aria-label={`${cell.date}: ${formatHomeCount(cell.tokens)}`}
          aria-describedby={active === cell ? tipId : undefined}
          onPointerEnter={event => setAnchor(event.currentTarget)} onPointerLeave={hide}
          onMouseEnter={event => setAnchor(event.currentTarget)} onMouseLeave={hide}
          onFocus={event => { setFocusedDate(cell.date); setAnchor(event.currentTarget) }} onBlur={hide}
          onClick={event => setAnchor(event.currentTarget)} onKeyDown={event => moveCell(event, index, cells.length - 1)} />
      })}
    </div>
    {active && anchor && createPortal(
      <div ref={tip} id={tipId} role="tooltip" className={css.heatTooltip}>
        {`${active.date} · ${formatCompactTokens(active.tokens)}`}
      </div>, anchor.ownerDocument.body,
    )}
  </div>
}
