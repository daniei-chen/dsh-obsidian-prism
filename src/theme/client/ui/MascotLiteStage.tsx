// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi/obsidian-prism, vendor/prism-dock/dock-tab-mascot.js (liteStage, 6a8919dd).
import { resolvePrismLocale, translatePrism } from '../../shared/i18n.ts'
import { encodePrismMascotRoster, parsePrismMascotRoster, type PrismSettings } from '../../shared/schema.ts'
import styles from './MascotLiteStage.module.css'

const slots = [
  ['c', 'mascotClawd'],
  ['k', 'mascotCat'],
  ['d', 'mascotDragon'],
  ['w', 'mascotWhale'],
  ['m', 'mascotRosterMinis'],
] as const

interface MascotLiteStageProps {
  value: PrismSettings['mascot']
  onChange: (value: PrismSettings['mascot']) => void
  locale: string
}

/** Controlled roster editor available even when the optional stage module cannot load. */
export function MascotLiteStage({ value, onChange, locale }: MascotLiteStageProps) {
  const language = resolvePrismLocale(locale)
  const roster = parsePrismMascotRoster(value) ?? parsePrismMascotRoster('crab')!

  return (
    <div data-prism-mascot-lite-stage="" data-testid="prism-star-tavern-stage">
      <div className={styles.slots} role="group" aria-label={translatePrism(language, 'mascotTitle')}
        data-testid="prism-star-tavern-slots">
        {slots.map(([key, label]) => {
          const active = key === 'm' ? roster.minis : roster[key] > 0
          return (
            <button
              key={key}
              type="button"
              className={styles.slot}
              data-testid={`prism-tavern-slot-${key}`}
              data-tavern-slot={key}
              data-active={active ? '1' : '0'}
              aria-pressed={active}
              onClick={event => {
                event.stopPropagation()
                const next = { ...roster }
                if (key === 'm') next.minis = !active
                else next[key] = active ? 0 : 1
                onChange(encodePrismMascotRoster(next))
              }}
            >
              <span className={styles.mark} aria-hidden="true">{active ? '✓' : ''}</span>
              <span>{translatePrism(language, label)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
