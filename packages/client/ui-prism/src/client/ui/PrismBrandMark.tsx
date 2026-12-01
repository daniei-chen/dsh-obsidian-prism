/**
 * Prism brand mark occupant registered into `sidebar.brand.mark` and
 * `conversation.hero.brand.mark` (`priority: -10` so it cleanly shadows
 * `ui-brand-official` when Prism is enabled and falls back to `<FishLogo />`
 * when Prism is disabled).
 */

import { FishLogo } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { createPrismStore } from '../store.ts'
import { PrismWhaleEmblem } from './PrismWhaleEmblem.tsx'

/** Full props for {@link PrismBrandMark}. */
export type PrismBrandMarkComponentProps =
  PropsRuntime<'sidebar.brand.mark'>
  & Omit<HeroBrandMarkOwnerProps, 'className'>
  & SidebarBrandMarkOwnerProps
  & { className?: string | undefined }
  & PropsStore<ReturnType<typeof createPrismStore>>

/**
 * Render the DeepSeek Whale + Prism Emblem when enabled, or delegate to
 * DSH's native `<FishLogo />` when disabled.
 * @param props - Host slot presentation & Prism store props.
 * @returns Brand mark SVG element.
 */
export function PrismBrandMark({ size, className, useStore }: PrismBrandMarkComponentProps) {
  const enabled = useStore(s => s.settings.enabled)
  const logoInk = useStore(s => s.settings.logoInk)
  const accentTone = useStore(s => s.settings.accentTone)

  if (!enabled) {
    return <FishLogo size={size} className={className} />
  }

  return (
    <span
      aria-hidden="true"
      data-prism-brand-seat=""
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size * 17.04 / 23.16 }}
    >
      <PrismWhaleEmblem
        size={size}
        className={className}
        logoInk={logoInk}
        accentTone={accentTone}
      />
    </span>
  )
}
