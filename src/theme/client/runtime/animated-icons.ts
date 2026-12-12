/**
 * 22 Spring-Animated Lucide-style SVG Icons (Feature #21b-2).
 * Pure `document.createElementNS('http://www.w3.org/2000/svg', ...)` and
 * declarative React AST descriptors — ZERO raw HTML string sinks.
 * R2 compliant: zero crab/claude/legacy brand icons.
 * SPDX-License-Identifier: GPL-3.0-only
 * Adapted from RMvdesi / Obsidian Prism, pinned beta.10 animated-icons.js.
 * Modified 2026-12-12: mirrored right panel, own-name lookup and absent attributes.
 */

const SVG_NS = 'http://www.w3.org/2000/svg'

/** All 22 canonical animated icon identifiers ported from upstream `animated-icons.js`. */
export const ANIMATED_ICON_NAMES = [
  'panel-left',
  'panel-right',
  'sparkles-pen',
  'search',
  'pin',
  'clock-history',
  'folder-workspace',
  'settings-gear',
  'trash-sweep',
  'copy-check',
  'plus-spin',
  'arrow-up-launch',
  'chevron-right',
  'chevron-down',
  'more-horizontal',
  'radar-pulse',
  'sliders-tune',
  'sun-moon',
  'layers-stack',
  'zap-bolt',
  'alert-triangle',
  'x-close',
] as const

/** Canonical animated icon name. */
export type AnimatedIconName = typeof ANIMATED_ICON_NAMES[number]

/** Supported icon aliases mapping shorthand names to canonical {@link AnimatedIconName} values. */
export const ICON_ALIASES: Readonly<Record<string, AnimatedIconName>> = {
  trash: 'trash-sweep',
  copy: 'copy-check',
  settings: 'settings-gear',
  clock: 'clock-history',
  history: 'clock-history',
  folder: 'folder-workspace',
  plus: 'plus-spin',
  'arrow-up': 'arrow-up-launch',
  send: 'arrow-up-launch',
  sliders: 'sliders-tune',
  layers: 'layers-stack',
  zap: 'zap-bolt',
  alert: 'alert-triangle',
  close: 'x-close',
  x: 'x-close',
  sidebar: 'panel-left',
  'new-chat': 'sparkles-pen',
  automations: 'zap-bolt',
}

/** Single spring animation step targeting an internal `.ai-part-*` node. */
export interface IconAnimationStep {
  readonly part?: string | undefined
  readonly origin: string
  readonly keyframes: ReadonlyArray<Record<string, string | number>>
  readonly stiffness?: number | undefined
  readonly damping?: number | undefined
  readonly mass?: number | undefined
  readonly delay?: number | undefined
  readonly staggerMs?: number | undefined
  readonly fill?: FillMode | undefined
  readonly box?: string | undefined
  readonly slot?: string | undefined
  readonly drawStroke?: boolean | undefined
}

/** Hover and state animation specification for a canonical animated icon. */
export interface IconMotionSpec {
  readonly hover: readonly IconAnimationStep[]
  readonly trigger?: readonly IconAnimationStep[] | undefined
  readonly states?: Readonly<Record<string, readonly IconAnimationStep[]>> | undefined
}

/** Declarative SVG child element descriptor (0 raw HTML strings). */
export interface SvgPrimitiveNode {
  readonly tag: 'path' | 'rect' | 'circle' | 'g'
  readonly className?: string | undefined
  readonly attrs?: Readonly<Record<string, string | number>> | undefined
  readonly opacity?: number | undefined
  readonly children?: readonly SvgPrimitiveNode[] | undefined
}

/** Options for rendering an animated icon element. */
export interface AnimatedIconRenderOptions {
  readonly size?: number | undefined
  readonly strokeWidth?: number | undefined
  readonly active?: boolean | undefined
  readonly className?: string | undefined
  readonly attrs?: Readonly<Record<string, string | number | boolean | null | undefined>> | undefined
}

const GEAR_PATH =
  'M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Zm7.4 6.2a1.6 1.6 0 0 0 .32 1.76l.06.06a1.9 1.9 0 1 1-2.68 2.68l-.06-.06a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.98 1.46V21a1.9 1.9 0 1 1-3.8 0v-.08a1.6 1.6 0 0 0-.98-1.46 1.6 1.6 0 0 0-1.76.32l-.06.06a1.9 1.9 0 1 1-2.68-2.68l.06-.06a1.6 1.6 0 0 0 .32-1.76 1.6 1.6 0 0 0-1.46-.98H3a1.9 1.9 0 1 1 0-3.8h.08a1.6 1.6 0 0 0 1.46-.98 1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.9 1.9 0 1 1 2.68-2.68l.06.06a1.6 1.6 0 0 0 1.76.32h.08a1.6 1.6 0 0 0 .98-1.46V3a1.9 1.9 0 1 1 3.8 0v.08a1.6 1.6 0 0 0 .98 1.46h.08a1.6 1.6 0 0 0 1.76-.32l.06-.06a1.9 1.9 0 1 1 2.68 2.68l-.06.06a1.6 1.6 0 0 0-.32 1.76v.08a1.6 1.6 0 0 0 1.46.98H21a1.9 1.9 0 1 1 0 3.8h-.08a1.6 1.6 0 0 0-1.46.98Z'

const tf = (...transforms: string[]): ReadonlyArray<Record<string, string | number>> =>
  transforms.map(transform => ({ transform }))
const tx = (d: number) => tf('translateX(0px)', `translateX(${d}px)`, 'translateX(0px)')
const ty = (d: number) => tf('translateY(0px)', `translateY(${d}px)`, 'translateY(0px)')
const st = (
  part: string,
  origin: string,
  keyframes: ReadonlyArray<Record<string, string | number>>,
  ex?: Partial<IconAnimationStep>,
): IconAnimationStep => ({ part, origin, keyframes, ...ex })
const C = '12px 12px'

/** Per-icon spring animation specs matching upstream `ICON_SPECS`. */
export const ICON_SPECS: Readonly<Record<AnimatedIconName, IconMotionSpec>> = {
  'panel-left': {
    hover: [st('.ai-part-rail', '9.2px 12px', tx(1.9))],
    states: {
      collapse: [st('.ai-part-rail', '9.2px 12px', tx(-2.2))],
      expand: [st('.ai-part-rail', '9.2px 12px', tf('translateX(-2px)', 'translateX(2.2px)', 'translateX(0px)'))],
    },
  },
  'panel-right': {
    hover: [st('.ai-part-rail', '14.8px 12px', tx(-1.9))],
    states: {
      collapse: [st('.ai-part-rail', '14.8px 12px', tx(2.2))],
      expand: [st('.ai-part-rail', '14.8px 12px', tf('translateX(2px)', 'translateX(-2.2px)', 'translateX(0px)'))],
    },
  },
  'sparkles-pen': {
    hover: [
      st('.ai-part-pen', '11.5px 14px', tf('rotate(0deg)', 'rotate(-9deg) translate(0.6px,-0.6px)', 'rotate(4deg)', 'rotate(0deg)'), { damping: 20 }),
      st('.ai-part-spark', '19px 3.5px', tf('scale(1) rotate(0deg)', 'scale(1.32) rotate(22deg)', 'scale(1) rotate(0deg)'), { delay: 40, damping: 18 }),
    ],
  },
  search: {
    hover: [st('.ai-part-lens', '10.8px 10.8px', tf('scale(1) rotate(0deg)', 'scale(1.08) rotate(-11deg)', 'scale(1) rotate(0deg)'))],
  },
  pin: {
    hover: [st('.ai-part-pin', C, ty(2.2), { stiffness: 460, damping: 20 })],
  },
  'clock-history': {
    hover: [st('.ai-part-hand', C, tf('rotate(0deg)', 'rotate(360deg)'), { stiffness: 280, damping: 24 })],
  },
  'folder-workspace': {
    hover: [st('.ai-part-flap', '12px 19px', tf('translateY(0px) scaleY(1)', 'translateY(1.2px) scaleY(0.88)', 'translateY(0px) scaleY(1)'))],
  },
  'settings-gear': {
    hover: [st('.ai-part-gear', C, tf('rotate(0deg)', 'rotate(65deg)', 'rotate(0deg)'), { stiffness: 320 })],
  },
  'trash-sweep': {
    hover: [st('.ai-part-lid', '5px 6.5px', tf('translateY(0px) rotate(0deg)', 'translateY(-1.6px) rotate(-16deg)', 'translateY(0px) rotate(0deg)'), { damping: 18 })],
    states: {
      sweep: [
        st('.ai-part-lid', '5px 6.5px', tf('translateY(0px) rotate(0deg)', 'translateY(-2.4px) rotate(-20deg)', 'translateY(-1px) rotate(-8deg)', 'translateY(0px) rotate(0deg)'), { damping: 16 }),
        st('.ai-part-bin', '12px 14px', tf('rotate(0deg)', 'rotate(3.5deg)', 'rotate(-2.5deg)', 'rotate(0deg)'), { delay: 35 }),
      ],
    },
  },
  'copy-check': {
    hover: [
      st('.ai-part-copy-front', '10px 14px', tf('translate(0px,0px)', 'translate(-1.1px,1.1px)', 'translate(0px,0px)')),
      st('.ai-part-copy-back', '14px 10px', tf('translate(0px,0px)', 'translate(1.1px,-1.1px)', 'translate(0px,0px)')),
    ],
    states: {
      check: [st('.ai-part-check', C, tf('scale(0.84)', 'scale(1.06)', 'scale(1)'), { drawStroke: true, stiffness: 340 })],
      copy: [st('.ai-part-copy', C, [{ transform: 'scale(0.9)', opacity: 0.5 }, { transform: 'scale(1)', opacity: 1 }])],
    },
  },
  'plus-spin': {
    hover: [st('.ai-part-plus', C, tf('rotate(0deg)', 'rotate(90deg)'), { stiffness: 380 })],
  },
  'arrow-up-launch': {
    hover: [st('.ai-part-arrow', C, ty(-2.2))],
    states: {
      launch: [st('.ai-part-arrow', C, tf('translateY(0px) scale(1)', 'translateY(2.4px) scale(0.92)', 'translateY(-4.6px) scale(1.06)', 'translateY(0px) scale(1)'), { stiffness: 460, damping: 19 })],
    },
  },
  'chevron-right': {
    hover: [st('.ai-part-chevron', C, tx(1.9))],
    states: {
      open: [st('.ai-part-chevron', C, tf('rotate(0deg)', 'rotate(90deg)'), { fill: 'forwards' })],
      close: [st('.ai-part-chevron', C, tf('rotate(90deg)', 'rotate(0deg)'), { fill: 'forwards' })],
    },
  },
  'chevron-down': {
    hover: [st('.ai-part-chevron', C, ty(1.8))],
    states: {
      open: [st('.ai-part-chevron', C, tf('rotate(0deg)', 'rotate(180deg)'), { fill: 'forwards' })],
      close: [st('.ai-part-chevron', C, tf('rotate(180deg)', 'rotate(0deg)'), { fill: 'forwards' })],
    },
  },
  'more-horizontal': {
    hover: [
      st('.ai-part-d1', '5.5px 12px', ty(-2.4), { delay: 0, damping: 20 }),
      st('.ai-part-d2', C, ty(-2.4), { delay: 55, damping: 20 }),
      st('.ai-part-d3', '18.5px 12px', ty(-2.4), { delay: 110, damping: 20 }),
    ],
  },
  'radar-pulse': {
    hover: [
      st('.ai-part-wave', C, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.13)', opacity: 0.72 }, { transform: 'scale(1)', opacity: 1 }], { stiffness: 340, damping: 19 }),
    ],
  },
  'sliders-tune': {
    hover: [
      st('.ai-part-k1', '9px 6.5px', tx(3.2)),
      st('.ai-part-k2', '15px 12px', tx(-3.6), { delay: 25 }),
      st('.ai-part-k3', '10px 17.5px', tx(2.8), { delay: 50 }),
    ],
  },
  'sun-moon': {
    hover: [
      st('.ai-part-celestial', C, tf('rotate(0deg) scale(1)', 'rotate(-24deg) scale(1.08)', 'rotate(0deg) scale(1)'), { stiffness: 360, damping: 20 }),
      st('.ai-part-rays', C, tf('rotate(0deg) scale(1)', 'rotate(35deg) scale(1.08)', 'rotate(0deg) scale(1)'), { stiffness: 340 }),
    ],
  },
  'layers-stack': {
    hover: [
      st('.ai-part-top', '12px 8px', ty(-1.9)),
      st('.ai-part-bot', '12px 18px', ty(1.9)),
    ],
  },
  'zap-bolt': {
    hover: [
      st('.ai-part-bolt', C, tf('scale(1) rotate(0deg)', 'scale(1.15) rotate(-7deg)', 'scale(0.97) rotate(3deg)', 'scale(1) rotate(0deg)'), { stiffness: 480, damping: 18 }),
    ],
  },
  'alert-triangle': {
    hover: [
      st('.ai-part-triangle', '12px 13px', tf('rotate(0deg)', 'rotate(-9deg)', 'rotate(8deg)', 'rotate(-4deg)', 'rotate(0deg)'), { stiffness: 460, damping: 16 }),
    ],
  },
  'x-close': {
    hover: [st('.ai-part-cross', C, tf('rotate(0deg) scale(1)', 'rotate(90deg) scale(1.06)', 'rotate(90deg) scale(1)'))],
  },
}

const ANIMATED_ICON_SET = new Set<string>(ANIMATED_ICON_NAMES)

/**
 * Resolve a raw icon name or shorthand alias to its canonical {@link AnimatedIconName},
 * or `null` if unknown.
 * @param name - Raw icon name or alias.
 * @returns Canonical icon name or `null`.
 */
export function resolveAnimatedIconName(name: string): AnimatedIconName | null {
  const raw = name.trim()
  if (ANIMATED_ICON_SET.has(raw)) return raw as AnimatedIconName
  return Object.hasOwn(ICON_ALIASES, raw) ? ICON_ALIASES[raw]! : null
}

/**
 * Build declarative SVG primitive descriptors for a canonical animated icon.
 * Shared by both pure-DOM `createElementNS` builders and React `<AnimatedIcon />`.
 * @param id - Canonical animated icon ID.
 * @param active - Optional active state (switches `copy-check` opacity).
 * @returns Immutable array of SVG primitive descriptors.
 */
export function getIconPrimitiveParts(id: AnimatedIconName, active = false): readonly SvgPrimitiveNode[] {
  switch (id) {
    case 'panel-left':
    case 'panel-right':
      return [
        { tag: 'rect', className: 'ai-part-frame', attrs: { x: 3, y: 4, width: 18, height: 16, rx: 3 } },
        { tag: 'path', className: 'ai-part-rail', attrs: { d: id === 'panel-right' ? 'M14.8 4v16' : 'M9.2 4v16' } },
      ]
    case 'sparkles-pen':
      return [
        { tag: 'path', className: 'ai-part-board', attrs: { d: 'M11 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V13' } },
        {
          tag: 'g',
          className: 'ai-part-pen',
          children: [{ tag: 'path', attrs: { d: 'M16.4 3.9a1.9 1.9 0 0 1 2.7 2.7L11.5 14.2l-3.4.8.8-3.4 7.5-7.7Z' } }],
        },
        { tag: 'path', className: 'ai-part-spark', attrs: { d: 'M19 2.2v2.6M17.7 3.5h2.6', 'stroke-width': 1.6 } },
      ]
    case 'search':
      return [{
        tag: 'g',
        className: 'ai-part-lens',
        children: [
          { tag: 'circle', attrs: { cx: 10.8, cy: 10.8, r: 6.6 } },
          { tag: 'path', attrs: { d: 'm15.7 15.7 4.5 4.5' } },
        ],
      }]
    case 'pin':
      return [{
        tag: 'g',
        className: 'ai-part-pin',
        children: [
          { tag: 'path', attrs: { d: 'M9 4h6l-1 5.2 2.8 2.5v1.5H7.2v-1.5L10 9.2 9 4Z' } },
          { tag: 'path', attrs: { d: 'M12 13.2V20' } },
        ],
      }]
    case 'clock-history':
      return [
        {
          tag: 'g',
          className: 'ai-part-dial',
          children: [
            { tag: 'path', attrs: { d: 'M3.4 11a8.8 8.8 0 1 1 2 6.2' } },
            { tag: 'path', attrs: { d: 'M3.2 6.8V11h4.2' } },
          ],
        },
        { tag: 'path', className: 'ai-part-hand', attrs: { d: 'M12 7.4V12l3.1 1.9' } },
      ]
    case 'folder-workspace':
      return [
        { tag: 'path', className: 'ai-part-back', attrs: { d: 'M3.5 18.5V6.5A2 2 0 0 1 5.5 4.5h4.1l2 2.2h6.9a2 2 0 0 1 2 2v9.8a1.5 1.5 0 0 1-1.5 1.5h-14a1.5 1.5 0 0 1-1.5-1.5Z' } },
        { tag: 'path', className: 'ai-part-flap', attrs: { d: 'M3.7 10.6h16.6' } },
      ]
    case 'settings-gear':
      return [{
        tag: 'g',
        className: 'ai-part-gear',
        children: [{ tag: 'path', attrs: { d: GEAR_PATH } }],
      }]
    case 'trash-sweep':
      return [
        {
          tag: 'g',
          className: 'ai-part-lid',
          children: [
            { tag: 'path', attrs: { d: 'M4 6.5h16' } },
            { tag: 'path', attrs: { d: 'M9 6.5V4.8c0-.7.6-1.3 1.3-1.3h3.4c.7 0 1.3.6 1.3 1.3v1.7' } },
          ],
        },
        {
          tag: 'g',
          className: 'ai-part-bin',
          children: [
            { tag: 'path', attrs: { d: 'M6.2 6.5 7 19.2c.06 1 .88 1.8 1.9 1.8h6.2c1.02 0 1.84-.8 1.9-1.8L17.8 6.5' } },
            { tag: 'path', attrs: { d: 'M10 10.5v6M14 10.5v6' } },
          ],
        },
      ]
    case 'copy-check':
      return [
        {
          tag: 'g',
          className: 'ai-part-copy',
          opacity: active ? 0 : 1,
          children: [
            { tag: 'path', className: 'ai-part-copy-back', attrs: { d: 'M8 8V5.8C8 4.8 8.8 4 9.8 4h8.4C19.2 4 20 4.8 20 5.8v8.4c0 1-.8 1.8-1.8 1.8H16' } },
            { tag: 'rect', className: 'ai-part-copy-front', attrs: { x: 4, y: 8, width: 12, height: 12, rx: 2 } },
          ],
        },
        {
          tag: 'path',
          className: 'ai-part-check',
          opacity: active ? 1 : 0,
          attrs: { d: 'M5 12.8l4.4 4.4L19.4 7.2', 'data-path-length': 22 },
        },
      ]
    case 'plus-spin':
      return [{
        tag: 'g',
        className: 'ai-part-plus',
        children: [{ tag: 'path', attrs: { d: 'M12 5v14M5 12h14' } }],
      }]
    case 'arrow-up-launch':
      return [{
        tag: 'g',
        className: 'ai-part-arrow',
        children: [
          { tag: 'path', attrs: { d: 'M12 19V5' } },
          { tag: 'path', attrs: { d: 'm6.2 10.8 5.8-5.8 5.8 5.8' } },
        ],
      }]
    case 'chevron-right':
      return [{ tag: 'path', className: 'ai-part-chevron', attrs: { d: 'm9 6 6 6-6 6' } }]
    case 'chevron-down':
      return [{ tag: 'path', className: 'ai-part-chevron', attrs: { d: 'm6 9 6 6 6-6' } }]
    case 'more-horizontal':
      return [5.5, 12, 18.5].map((cx, i) => ({
        tag: 'circle' as const,
        className: `ai-part-d${i + 1}`,
        attrs: { cx, cy: 12, r: 1.35, fill: 'currentColor' },
      }))
    case 'radar-pulse':
      return [
        { tag: 'circle', className: 'ai-part-core', attrs: { cx: 12, cy: 12, r: 2.3 } },
        {
          tag: 'g',
          className: 'ai-part-wave',
          children: [
            { tag: 'path', attrs: { d: 'M7.6 7.6a6.2 6.2 0 0 0 0 8.8M16.4 7.6a6.2 6.2 0 0 1 0 8.8' } },
            { tag: 'path', attrs: { d: 'M4.6 4.6a10.4 10.4 0 0 0 0 14.8M19.4 4.6a10.4 10.4 0 0 1 0 14.8' } },
          ],
        },
      ]
    case 'sliders-tune':
      return [
        {
          tag: 'g',
          className: 'ai-part-tracks',
          children: [{ tag: 'path', attrs: { d: 'M4 6.5h16M4 12h16M4 17.5h16', 'stroke-opacity': 0.72 } }],
        },
        ...([
          [9, 6.5],
          [15, 12],
          [10, 17.5],
        ] as const).map(([cx, cy], i) => ({
          tag: 'circle' as const,
          className: `ai-part-k${i + 1}`,
          attrs: { cx, cy, r: 2.1, fill: 'var(--dsw-alias-bg-layer-1, var(--card, #141518))' },
        })),
      ]
    case 'sun-moon':
      return [
        {
          tag: 'g',
          className: 'ai-part-celestial',
          children: [{ tag: 'path', attrs: { d: 'M12 7.6a4.4 4.4 0 1 0 4.4 4.4 3.4 3.4 0 0 1-4.4-4.4Z' } }],
        },
        {
          tag: 'g',
          className: 'ai-part-rays',
          children: [{ tag: 'path', attrs: { d: 'M12 2.8v1.8M12 19.4v1.8M4.2 12H2.4M21.6 12h-1.8M6.1 6.1 4.8 4.8M19.2 19.2l-1.3-1.3M17.9 6.1l1.3-1.3M4.8 19.2l1.3-1.3' } }],
        },
      ]
    case 'layers-stack':
      return [
        { tag: 'path', className: 'ai-part-top', attrs: { d: 'M12 3.5 3.2 8 12 12.5 20.8 8 12 3.5Z' } },
        { tag: 'path', className: 'ai-part-mid', attrs: { d: 'm3.2 12 8.8 4.5 8.8-4.5' } },
        { tag: 'path', className: 'ai-part-bot', attrs: { d: 'm3.2 16 8.8 4.5 8.8-4.5' } },
      ]
    case 'zap-bolt':
      return [{ tag: 'path', className: 'ai-part-bolt', attrs: { d: 'M13.2 2.8 4.8 13.4h6.3L10.3 21.2l8.9-10.6h-6.3l.3-7.8Z' } }]
    case 'alert-triangle':
      return [{
        tag: 'g',
        className: 'ai-part-triangle',
        children: [
          { tag: 'path', attrs: { d: 'M10.3 4.2 2.9 17.2a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z' } },
          { tag: 'path', className: 'ai-part-mark', attrs: { d: 'M12 9.5v4.2M12 17h.01' } },
        ],
      }]
    case 'x-close':
      return [{
        tag: 'g',
        className: 'ai-part-cross',
        children: [{ tag: 'path', attrs: { d: 'M17.5 6.5 6.5 17.5M6.5 6.5l11 11' } }],
      }]
  }
}

function buildSvgNode(doc: Document, spec: SvgPrimitiveNode): SVGElement {
  const el = doc.createElementNS(SVG_NS, spec.tag)
  if (spec.className !== undefined) {
    el.setAttribute('class', spec.className)
  }
  if (spec.opacity !== undefined) {
    el.style.opacity = String(spec.opacity)
  }
  if (spec.attrs !== undefined) {
    for (const [k, v] of Object.entries(spec.attrs)) {
      el.setAttribute(k, String(v))
    }
  }
  if (spec.children !== undefined) {
    for (const child of spec.children) {
      el.appendChild(buildSvgNode(doc, child))
    }
  }
  return el
}

/**
 * Construct an animated `<svg>` element purely via `document.createElementNS` (zero raw HTML sinks).
 * @param doc - Target Document instance.
 * @param name - Canonical icon name or alias.
 * @param opts - Optional size, stroke width, active state, className, and extra attributes.
 * @returns Newly created `<svg>` element, or `null` when `name` is unknown.
 */
export function createAnimatedIconSvg(
  doc: Document,
  name: string,
  opts: AnimatedIconRenderOptions = {},
): SVGSVGElement | null {
  const id = resolveAnimatedIconName(name)
  if (id === null) return null

  const size = opts.size !== undefined && opts.size > 0 ? opts.size : 15
  const sw = opts.strokeWidth !== undefined && opts.strokeWidth > 0 ? opts.strokeWidth : 1.8
  const active = Boolean(opts.active)

  const svg = doc.createElementNS(SVG_NS, 'svg')
  const extraClass = opts.className !== undefined && opts.className.trim() !== '' ? ` ${opts.className.trim()}` : ''
  svg.setAttribute('class', `ag-anim-icon ag-icon-${id}${active ? ' is-active' : ''}${extraClass}`)
  svg.setAttribute('data-anim-icon', id)
  if (id === 'copy-check') {
    svg.setAttribute('data-icon-state', active ? 'check' : 'copy')
  } else if (active) {
    svg.setAttribute('data-icon-state', 'active')
  }
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', String(sw))
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')

  if (opts.attrs !== undefined) {
    for (const [k, v] of Object.entries(opts.attrs)) {
      if (v == null || v === false) continue
      svg.setAttribute(k, v === true ? '' : String(v))
    }
  }

  for (const part of getIconPrimitiveParts(id, active)) {
    svg.appendChild(buildSvgNode(doc, part))
  }
  return svg
}
