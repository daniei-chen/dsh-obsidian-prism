/**
 * Pure React TSX component rendering any of the 21 animated Lucide-style SVG icons.
 * Respects `motionLevel="off"` cleanly by clearing active icon-state motion triggers
 * while preserving crisp static vector geometry (zero raw HTML string sinks).
 */

import type { ReactNode } from 'react'
import type { PrismMotionLevel } from '../../shared/schema.ts'
import {
  getIconPrimitiveParts,
  resolveAnimatedIconName,
  type SvgPrimitiveNode,
} from '../runtime/animated-icons.ts'

/** Props for {@link AnimatedIcon}. */
export interface AnimatedIconProps {
  /** Canonical animated icon name or alias (e.g. `'settings-gear'`, `'copy'`). */
  name: string
  /** Rendered width and height in CSS pixels (default `15`). */
  size?: number | undefined
  /** SVG stroke width (default `1.8`). */
  strokeWidth?: number | undefined
  /** Active state (e.g. `copy-check` checkmark state). */
  active?: boolean | undefined
  /** Effective Prism motion level (`'off'` disables animated hover/trigger hooks). */
  motionLevel?: PrismMotionLevel | undefined
  /** Optional extra CSS class name. */
  className?: string | undefined
}

function toReactSvgProps(attrs: Readonly<Record<string, string | number>> | undefined): Record<string, string | number> {
  if (attrs === undefined) return {}
  const out: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'stroke-width') out.strokeWidth = v
    else if (k === 'stroke-opacity') out.strokeOpacity = v
    else out[k] = v
  }
  return out
}

function renderSvgPrimitive(node: SvgPrimitiveNode, idx: number): ReactNode {
  const props = toReactSvgProps(node.attrs)
  const style = node.opacity !== undefined ? { opacity: node.opacity } : undefined
  switch (node.tag) {
    case 'rect':
      return <rect key={idx} className={node.className} style={style} {...props} />
    case 'circle':
      return <circle key={idx} className={node.className} style={style} {...props} />
    case 'path':
      return <path key={idx} className={node.className} style={style} {...props} />
    case 'g':
      return (
        <g key={idx} className={node.className} style={style} {...props}>
          {node.children?.map((child, cIdx) => renderSvgPrimitive(child, cIdx))}
        </g>
      )
  }
}

/**
 * Render one of the 21 spring-animated SVG icons declaratively in React.
 * @param props - Component props.
 * @returns SVG element or `null` if `name` is unrecognized.
 */
export function AnimatedIcon({
  name,
  size = 15,
  strokeWidth = 1.8,
  active = false,
  motionLevel = 'ultra',
  className,
}: AnimatedIconProps) {
  const id = resolveAnimatedIconName(name)
  if (id === null) return null

  const motionOff = motionLevel === 'off'
  const extraClass = className !== undefined && className.trim() !== '' ? ` ${className.trim()}` : ''
  const iconState = id === 'copy-check'
    ? (active ? 'check' : 'copy')
    : (active ? 'active' : undefined)

  return (
    <svg
      className={`ag-anim-icon ag-icon-${id}${active ? ' is-active' : ''}${extraClass}`}
      data-anim-icon={motionOff ? undefined : id}
      data-icon-state={iconState}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {getIconPrimitiveParts(id, active).map((part, idx) => renderSvgPrimitive(part, idx))}
    </svg>
  )
}
