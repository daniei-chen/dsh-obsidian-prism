// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi / Obsidian Prism, vendor/prism-dock/dock-tab-mascot.js
// 6a8919dd41ee5db907692d79cbf7094f18787456. Retain native single/crew presets.
import { useEffect, useRef, useState } from 'react'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { encodePrismMascotRoster, parsePrismMascotRoster, type PrismMascotMode } from '../../shared/schema.ts'
import { mascotRosterCopy } from './mascot-roster-copy.ts'
import css from './MascotRoster.module.css'

const roles = [
  ['c', 'mascotClawd', '#d97757'], ['k', 'mascotCat', '#947fd6'],
  ['d', 'mascotDragon', '#d7dfef'], ['w', 'mascotWhale', '#4e6fff'],
  ['minis', 'mascotRosterMinis', '#fb923c'],
] as const
const cards = ['crab', 'minis', 'quad', 'quad-minis', 'off'] as const
const keywords = ['crab cat dual', 'minis mini', 'quad dragon whale', 'quad-minis full', 'off resting']

interface Props {
  value: PrismMascotMode
  locale: PrismLocaleCode
  onChange: (value: PrismMascotMode) => Promise<void>
}

/** Expose choices separately to search without inventing additional settings keys. */
export function rosterSearchItems(locale: PrismLocaleCode) {
  const copy = mascotRosterCopy(locale)
  return cards.map((id, index) => ({
    target: id, label: copy.presets[id].title,
    terms: `${copy.group} ${copy.presets[id].subtitle} ${keywords[index]}`,
  }))
}

export function MascotRoster({ value, locale, onChange }: Props) {
  const copy = mascotRosterCopy(locale)
  const roster = parsePrismMascotRoster(value)!
  const active = encodePrismMascotRoster(roster)
  const tabStop = cards.find(id => id === active) ?? cards[0]
  const [undo, setUndo] = useState<PrismMascotMode>()
  const change = useRef(0)
  const previous = useRef(value)
  useEffect(() => {
    if (previous.current !== value && value !== 'off') {
      change.current++
      setUndo(undefined)
    }
    previous.current = value
  }, [value])
  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => setUndo(undefined), 8000)
    return () => clearTimeout(timer)
  }, [undo])
  const select = (next: PrismMascotMode) => {
    if (next === active) return
    const ticket = ++change.current
    void onChange(next).then(() => {
      if (ticket === change.current) setUndo(next === 'off' ? value : undefined)
    }, () => { /* The shared settings owner reports the failure and retains the current roster. */ })
  }
  return <div className={css.root} data-prism-roster="">
    <div className={css.lineup} aria-live="polite">
      <span>{copy.lineup}</span>
      {roles.map(([key, label, color]) => roster[key] ? <span className={css.chip} key={key}
        data-mascot-role={key === 'minis' ? 'm' : key} style={{ borderColor: color }}>
        {translatePrism(locale, label)}
      </span> : null)}
      {active === 'off' && <span className={css.chip} data-mascot-role="off">{translatePrism(locale, 'mascotOff')}</span>}
      {value.startsWith('r:') && <span data-prism-roster-custom="">{translatePrism(locale, 'mascotCustom')} · {copy.customHint}</span>}
      {active !== 'off' ? <button type="button" className={css.quiet} data-prism-mascot-disable=""
        data-roster-target="disable" onClick={() => select('off')}>{copy.disable}</button>
        : undo && <button type="button" className={css.quiet} data-prism-mascot-undo=""
          onClick={() => select(undo)}>{copy.undo}</button>}
    </div>
    <div role="radiogroup" aria-label={copy.group} className={css.cards}>
      {cards.map((id, index) => {
        const preset = parsePrismMascotRoster(id)!
        return <button type="button" role="radio" key={id} className={css.card}
          data-mascot-preset={id} data-roster-target={id} aria-checked={active === id}
          tabIndex={tabStop === id ? 0 : -1} onClick={() => select(id)}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? cards.length - 1
              : ['ArrowDown', 'ArrowRight'].includes(event.key) ? (index + 1) % cards.length
              : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? (index + cards.length - 1) % cards.length : -1
            if (next < 0) return
            event.preventDefault(); event.stopPropagation()
            event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
            select(cards[next]!)
          }}>
          <span aria-hidden="true" className={css.symbol}>
            {id === 'off' ? <i className={css.bar} /> : roles.slice(0, 4).map(([key, , color]) => preset[key]
              ? <i key={key} style={{ background: color }} /> : null)}
            {preset.minis && [1, 2, 3].map(n => <i key={n} className={css.mini} />)}
          </span>
          <strong>{copy.presets[id].title}</strong><span>{copy.presets[id].subtitle}</span>
        </button>
      })}
    </div>
  </div>
}
