/**
 * Brand Model Glyphs controller (Feature #18, R2 zero-crab compliant).
 * Classifies active models into `deepseek | openai | gemini | antigravity | zcode`
 * and reasoning tiers (`low | medium | high | xhigh | auto | fixed`), constructing
 * SVG elements purely via `document.createElementNS` (zero raw HTML injection).
 * SPDX-License-Identifier: GPL-3.0-only
 * Adapted from RMvdesi / Obsidian Prism model-glyph-crystal.js (GPL-3.0-only).
 * Modified 2026-12-12: exclude decorative label text and retire stale effort markers.
 */

import { WHALE_BODY_PATH } from '../ui/PrismWhaleEmblem.tsx'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptBodyChurn } from './mutation-scope.ts'
import type { ModelBridgeSnapshot } from './effort-slider.ts'

/** Supported model brand identifiers (R2: zero `claude` / crab brand). */
export type ModelBrand = 'deepseek' | 'openai' | 'gemini' | 'antigravity' | 'zcode'

/** Visual reasoning effort tier rendered on model glyphs. */
export type ModelTier = 'low' | 'medium' | 'high' | 'xhigh' | 'auto' | 'fixed'

/** Parsed model brand, reasoning tier, and orchestrator flag. */
export interface ParsedModelInfo {
  readonly brand: ModelBrand
  readonly tier: ModelTier
  readonly isOrchestrator: boolean
}

const SVG_NS = 'http://www.w3.org/2000/svg'

const SPARK_PATH =
  'M12 1.2c.25 0 .47.17.53.41c.21.79.48 1.56.8 2.31c1.23 2.86 3.39 5.02 6.25 6.25c.75.32 1.52.59 2.31.8c.24.06.41.28.41.53s-.17.47-.41.53a16 16 0 0 0-2.31.8c-2.86 1.23-5.02 3.39-6.25 6.25c-.32.75-.59 1.52-.8 2.31a.55.55 0 0 1-.53.41a.55.55 0 0 1-.53-.41a16 16 0 0 0-.8-2.31c-1.23-2.86-3.39-5.02-6.25-6.25a16 16 0 0 0-2.31-.8A.55.55 0 0 1 1.2 12c0-.25.17-.47.41-.53c.79-.21 1.56-.48 2.31-.8c2.86-1.23 5.02-3.39 6.25-6.25c.32-.75.59-1.52.8-2.31c.06-.24.28-.41.53-.41Z'

/** Canonical 24x24 SVG paths per supported brand. */
export const BRAND_SVG_PATHS: Readonly<Record<ModelBrand, string>> = {
  deepseek: WHALE_BODY_PATH,
  gemini:
    'M24 12.024c-6.437.388-11.59 5.539-11.977 11.976h-.047C11.588 17.563 6.436 12.412 0 12.024v-.047C6.437 11.588 11.588 6.437 11.976 0h.047c.388 6.437 5.54 11.588 11.977 11.977z',
  openai:
    'M20.562 10.188c.25-.688.313-1.376.25-2.063c-.062-.687-.312-1.375-.625-2c-.562-.937-1.375-1.687-2.312-2.125c-1-.437-2.063-.562-3.125-.312c-.5-.5-1.063-.938-1.688-1.25S11.687 2 11 2a5.17 5.17 0 0 0-3 .938c-.875.624-1.5 1.5-1.813 2.5c-.75.187-1.375.5-2 .875c-.562.437-1 1-1.375 1.562c-.562.938-.75 2-.625 3.063a5.44 5.44 0 0 0 1.25 2.874a4.7 4.7 0 0 0-.25 2.063c.063.688.313 1.375.625 2c.563.938 1.375 1.688 2.313 2.125c1 .438 2.062.563 3.125.313c.5.5 1.062.937 1.687 1.25S12.312 22 13 22a5.17 5.17 0 0 0 3-.937c.875-.625 1.5-1.5 1.812-2.5a4.54 4.54 0 0 0 1.938-.875c.562-.438 1.062-.938 1.375-1.563c.562-.937.75-2 .625-3.062c-.125-1.063-.5-2.063-1.188-2.876m-7.5 10.5c-1 0-1.75-.313-2.437-.875c0 0 .062-.063.125-.063l4-2.312a.5.5 0 0 0 .25-.25a.57.57 0 0 0 .062-.313V11.25l1.688 1v4.625a3.685 3.685 0 0 1-3.688 3.813M5 17.25c-.438-.75-.625-1.625-.438-2.5c0 0 .063.063.125.063l4 2.312a.56.56 0 0 0 .313.063c.125 0 .25 0 .312-.063l4.875-2.812v1.937l-4.062 2.375A3.7 3.7 0 0 1 7.312 19c-1-.25-1.812-.875-2.312-1.75M3.937 8.563a3.8 3.8 0 0 1 1.938-1.626v4.751c0 .124 0 .25.062.312a.5.5 0 0 0 .25.25l4.875 2.813l-1.687 1l-4-2.313a3.7 3.7 0 0 1-1.75-2.25c-.25-.937-.188-2.062.312-2.937M17.75 11.75l-4.875-2.812l1.687-1l4 2.312c.625.375 1.125.875 1.438 1.5s.5 1.313.437 2.063a3.7 3.7 0 0 1-.75 1.937c-.437.563-1 1-1.687 1.25v-4.75c0-.125 0-.25-.063-.312c0 0-.062-.126-.187-.188m1.687-2.5s-.062-.062-.125-.062l-4-2.313c-.125-.062-.187-.062-.312-.062s-.25 0-.313.062L9.812 9.688V7.75l4.063-2.375c.625-.375 1.312-.5 2.062-.5c.688 0 1.375.25 2 .688c.563.437 1.063 1 1.313 1.625s.312 1.375.187 2.062m-10.5 3.5l-1.687-1V7.063c0-.688.187-1.438.562-2C8.187 4.438 8.75 4 9.375 3.688a3.37 3.37 0 0 1 2.062-.313c.688.063 1.375.375 1.938.813c0 0-.063.062-.125.062l-4 2.313a.5.5 0 0 0-.25.25c-.063.125-.063.187-.063.312zm.875-2L12 9.5l2.187 1.25v2.5L12 14.5l-2.188-1.25z',
  antigravity: SPARK_PATH,
  zcode:
    'M12.082 4.2L10.383 6.503H3.149L4.847 4.2zM20.778 17.497L19.081 19.8H11.872L13.568 17.497zM21.36 4.2L9.866 19.8H2.64L14.134 4.2z',
}

const ZH_EFFORT_PAREN_RE = /\s*[（(]\s*(超高|极高|超深|高思考|中思考|低思考|极低|最低|深度思考|思考中?|中等|高|中|低|自动)\s*[)）]/g

function normalizeModelEffortLabel(rawText: string): string {
  return rawText.replace(ZH_EFFORT_PAREN_RE, (_, t: string) => {
    if (t === '超高' || t === '极高' || t === '超深') return ' (xhigh)'
    if (t === '中' || t === '中等' || t === '中思考') return ' (medium)'
    if (t === '低' || t === '低思考' || t === '极低' || t === '最低') return ' (low)'
    if (t === '自动') return ' (auto)'
    return ' (high)'
  })
}

// Read only the model's label; periodic badges and SVG titles are decoration.
// Keep the existing native model/provider/effort metadata precedence at the call site.
function readModelLabelWithoutGlyph(element: Element): string {
  const parts: string[] = []
  const visit = (node: Node): void => {
    if (node.nodeType === 3) {
      parts.push(node.nodeValue ?? '')
      return
    }
    if (node.nodeType !== 1) return
    if ((node as Element).matches('.ag-cs-model-glyph, .ag-pp-mini-keycap, [data-testid="model-selector-icon"], [data-model-brand-icon]')) return
    for (const child of node.childNodes) visit(child)
  }
  visit(element)
  return parts.join(' ').trim()
    || element.getAttribute('data-model-label')?.trim()
    || (element.getAttribute('aria-label') ?? '').replace(/,\s*(?:model )?cannot be changed.*$/i, '').trim()
}

function modelBrand(raw: string): ModelBrand | undefined {
  const text = raw.toLowerCase()
  if (/\bdeepseek\b|深度求索/.test(text)) return 'deepseek'
  if (/\bgpt\b|\bopenai\b|\bo[134]\b|\bcodex\b/.test(text)) return 'openai'
  if (/\bzcode\b|\bchatglm\b|\bzhipu\b|\bglm\d*\b|z\.ai|智谱/.test(text)) return 'zcode'
  if (/\borchestrator\b|\bantigravity\b|编排|调度器/.test(text)) return 'antigravity'
  if (/\bgemini\b/.test(text)) return 'gemini'
  return undefined
}

// Localized tokens adapted from beta.10 vendor/effort-slider/slider-coexist.js.
// These aliases affect presentation only. A selection always sends the host's ID.
type EffortColor = ModelTier | 'off' | 'minimal' | 'max' | 'ultra'
function recognizedEffort(raw: string | undefined): EffortColor | undefined {
  const value = raw?.trim().replace(/^[(（]+|[)）]+$/g, '').trim().replace(/\s+thinking$/i, '').toLowerCase()
  if (!value) return undefined
  if (/^(0|off|none|disabled|关闭|關閉|关|關|无|無|不推理)$/.test(value)) return 'off'
  if (/^(minimal|极低|極低|最低|最小|极简|極簡)$/.test(value)) return 'minimal'
  if (/^(low|lite|light|低思考|低推理|低)$/.test(value)) return 'low'
  if (/^(medium|med|standard|中思考|中等思考|中推理|中等|中)$/.test(value)) return 'medium'
  if (/^(high|on|thinking|深度思考|思考中?|高思考|高推理|高强度|高強度|高)$/.test(value)) return 'high'
  if (/^(xhigh|extra(?:[-_ ]high)?|超高|极高|極高|特高|很高|超高思考|超深)$/.test(value)) return 'xhigh'
  if (/^(max|maximum|最高|最大|极限|極限)$/.test(value)) return 'max'
  if (/^(ultra|极致|極致)$/.test(value)) return 'ultra'
  if (/^(auto|自动|自動|adaptive|自适应|自適應)$/.test(value)) return 'auto'
  if (/^(fixed|固定)$/.test(value)) return 'fixed'
  return undefined
}

export function effortColor(id: string | undefined, label = ''): EffortColor {
  return recognizedEffort(id) ?? recognizedEffort(label) ?? 'auto'
}

export function effortGlyphTier(color: EffortColor): ModelTier {
  if (color === 'off' || color === 'minimal') return 'low'
  if (color === 'max' || color === 'ultra') return 'xhigh'
  return color
}

/**
 * Classify a model label / identifier and optional effort string into a
 * R2-compliant brand (`deepseek`, `openai`, `gemini`, `antigravity`, `zcode`)
 * and visual reasoning tier (`low`, `medium`, `high`, `xhigh`, `auto`, `fixed`).
 * @param rawLabel - Model display name or identifier.
 * @param effortHint - Recognized explicit effort id, taking precedence over words in the model name.
 * @returns Parsed brand, tier, and orchestrator metadata.
 */
export function parseModelBrandAndTier(rawLabel: string, effortHint = ''): ParsedModelInfo {
  const norm = normalizeModelEffortLabel(rawLabel).toLowerCase()
  const base = rawLabel.replace(ZH_EFFORT_PAREN_RE, '').toLowerCase()
  const isOrchestrator = /\borchestrator\b|编排|调度器/.test(base)

  const brand = modelBrand(base) ?? 'deepseek'

  let tier: ModelTier = 'medium'
  if (/\bfixed\b|\bgpt-oss\b|固定/.test(norm)) tier = 'fixed'
  else if (/\bxhigh\b|\bextra\b|\bmax\b|超高|极高|超深/.test(norm)) tier = 'xhigh'
  else if (/\bhigh\b|\bthinking\b|深度思考|高思考|思考|高/.test(norm)) tier = 'high'
  else if (/\blow\b|\blite\b|\bminimal\b|\boff\b|低思考|极低|最低|低/.test(norm)) tier = 'low'
  else if (/\bmedium\b|\bmed\b|中思考|中等|中/.test(norm)) tier = 'medium'
  else if (/\bauto\b/.test(norm) || isOrchestrator) tier = 'auto'

  const color = recognizedEffort(effortHint)
  return { brand, tier: color ? effortGlyphTier(color) : tier, isOrchestrator }
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = doc.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v)
  }
  return el
}

function createSparkSvg(doc: Document, size: number, tier: ModelTier, monochrome: boolean): SVGSVGElement {
  const mono = monochrome || tier === 'fixed'
  const svg = svgEl(doc, 'svg', {
    class: 'ag-spark-orbit-svg ag-cs-model-glyph-svg',
    'data-brand': 'antigravity',
    'data-tier': tier,
    'data-monochrome': String(mono),
    width: String(size),
    height: String(size),
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': 'true',
  })
  if (!mono && tier === 'xhigh') {
    svg.appendChild(svgEl(doc, 'path', {
      class: 'ai-part-orbit-outer', d: SPARK_PATH, stroke: '#4285F4',
      'stroke-width': '0.95', opacity: '0.62', transform: 'scale(1.06)',
      style: 'transform-origin:12px 12px',
    }))
  }
  const core = svgEl(doc, 'g', { class: 'ai-part-spark-core' })
  core.appendChild(svgEl(doc, 'path', {
    d: SPARK_PATH,
    fill: mono ? 'currentColor' : '#4285F4',
    'fill-opacity': mono ? (tier === 'low' ? '0.45' : '0.88') : '1',
  }))
  if (!mono) {
    const clipped = svgEl(doc, 'g', { style: `clip-path:path('${SPARK_PATH}')` })
    const mesh = svgEl(doc, 'g', { style: 'filter:blur(2.7px)' })
    for (const [cx, cy, rx, ry, fill] of [
      ['9.4', '4.4', '7.0', '6.0', '#EA4335'],
      ['4.6', '13.2', '6.2', '5.6', '#FBBC04'],
      ['10.4', '20.2', '6.6', '5.6', '#34A853'],
      ['18.0', '10.8', '6.8', '6.4', '#3B82F6'],
    ] as const) mesh.appendChild(svgEl(doc, 'ellipse', { cx, cy, rx, ry, fill }))
    clipped.appendChild(mesh)
    core.appendChild(clipped)
  }
  svg.appendChild(core)
  if (tier === 'fixed') {
    const lock = svgEl(doc, 'g', { class: 'ai-part-lock', opacity: '0.82' })
    lock.appendChild(svgEl(doc, 'rect', {
      x: '15.8', y: '16.4', width: '6.4', height: '5.2', rx: '1.3', fill: 'currentColor',
    }))
    lock.appendChild(svgEl(doc, 'path', {
      d: 'M17.4 16.4V15a1.6 1.6 0 0 1 3.2 0v1.4', stroke: 'currentColor',
      'stroke-width': '1.35', fill: 'none',
    }))
    svg.appendChild(lock)
  }
  return svg
}

/**
 * Construct a pure `createElementNS` SVG element for a brand glyph (zero raw HTML injection).
 * @param doc - Target Document instance.
 * @param brand - Classified model brand.
 * @param tier - Classified reasoning tier.
 * @param options - Optional size, monochrome flag, and row selection flags.
 * @returns Newly constructed `<svg>` element.
 */
export function createModelGlyphSvgElement(
  doc: Document,
  brand: ModelBrand,
  tier: ModelTier,
  options: { size?: number; isMono?: boolean; isRow?: boolean; isSelected?: boolean } = {},
): SVGSVGElement {
  const size = options.size ?? (options.isRow === true ? 15 : 16)
  const isMono = options.isMono === true
  const isRow = options.isRow === true
  const isSelected = options.isSelected === true

  if (brand === 'antigravity') {
    return createSparkSvg(doc, size, isRow && !isSelected ? 'low' : tier, isMono || (isRow && !isSelected))
  }

  if (isRow) {
    const svg = svgEl(doc, 'svg', {
      class: 'ag-cs-model-glyph-svg',
      width: String(size),
      height: String(size),
      viewBox: '0 0 24 24',
      fill: 'none',
      'aria-hidden': 'true',
    })
    const pathAttrs: Record<string, string> = {
      d: BRAND_SVG_PATHS[brand],
      'fill-rule': 'evenodd',
    }
    if (isSelected && !isMono) {
      pathAttrs.fill = 'var(--glyph-color-hi, var(--glyph-color))'
      pathAttrs['fill-opacity'] = '1'
    } else {
      pathAttrs.fill = 'currentColor'
      pathAttrs['fill-opacity'] = isSelected ? '0.95' : '0.72'
    }
    svg.appendChild(svgEl(doc, 'path', pathAttrs))
    return svg
  }

  const svg = svgEl(doc, 'svg', {
    class: 'ag-cs-model-glyph-svg',
    width: String(size),
    height: String(size),
    viewBox: '-4 -4 32 32',
    fill: 'none',
    'aria-hidden': 'true',
  })

  const orbitGroup = svgEl(doc, 'g', { class: 'ag-cs-glyph-orbit-group' })
  orbitGroup.appendChild(svgEl(doc, 'ellipse', {
    class: 'ag-cs-glyph-orbit',
    cx: '12',
    cy: '12',
    rx: '14.5',
    ry: '6.2',
    transform: 'rotate(-24 12 12)',
  }))
  orbitGroup.appendChild(svgEl(doc, 'circle', {
    class: 'ag-cs-glyph-sat is-a',
    cx: '25.2',
    cy: '6.1',
    r: '1.65',
  }))
  orbitGroup.appendChild(svgEl(doc, 'circle', {
    class: 'ag-cs-glyph-sat is-b',
    cx: '-1.2',
    cy: '17.9',
    r: '1.25',
  }))
  svg.appendChild(orbitGroup)

  svg.appendChild(svgEl(doc, 'path', {
    class: 'ag-cs-glyph-body',
    d: BRAND_SVG_PATHS[brand],
    'fill-rule': 'evenodd',
  }))
  svg.appendChild(svgEl(doc, 'circle', {
    class: 'ag-cs-glyph-core',
    cx: '12',
    cy: '12',
    r: brand === 'gemini' ? '2.7' : '2.1',
  }))

  if (tier === 'fixed') {
    const lockGroup = svgEl(doc, 'g', { class: 'ag-cs-glyph-lock' })
    lockGroup.appendChild(svgEl(doc, 'rect', {
      x: '15.2',
      y: '16.2',
      width: '8.6',
      height: '6.8',
      rx: '1.6',
    }))
    lockGroup.appendChild(svgEl(doc, 'path', {
      d: 'M17.3 16.2v-1.7a2.2 2.2 0 1 1 4.4 0v1.7',
      fill: 'none',
      'stroke-width': '1.5',
    }))
    svg.appendChild(lockGroup)
  }

  return svg
}

/** Configuration passed to {@link ModelGlyphController.configure}. */
export interface ModelGlyphConfig {
  readonly enabled: boolean
  readonly composerRestyle: boolean
  readonly accentTone: string
  readonly reduceMotion: boolean
}

/**
 * Attaches and synchronizes R2-compliant brand SVG glyphs on DSH's `ModelSelect`
 * trigger button and dropdown model rows without mutating React internals.
 */
export class ModelGlyphController {
  private config: ModelGlyphConfig = {
    enabled: true,
    composerRestyle: true,
    accentTone: 'follow',
    reduceMotion: false,
  }
  private domSubscription: PrismDomSubscription | null = null
  private destroyed = false
  private modelState: ModelBridgeSnapshot | null = null
  private effortLabels = new Set<HTMLElement>()

  private readonly onEvent = (event: Event): void => {
    const detail = (event as CustomEvent<ModelBridgeSnapshot | null | undefined>).detail
    if (detail != null) this.modelState = detail
    /* v8 ignore next -- detached on destroy */
    if (!this.destroyed) this.syncAll()
  }

  /**
   * @param doc - Target Document instance (optional in SSR environments).
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  constructor(
    private readonly doc: Document | undefined,
    private readonly observeDom?: PrismDomSubscribe,
  ) {}

  /** Attach DOM and `dsh:prism:model-state` listeners and run initial glyph sync. */
  attach(): void {
    /* v8 ignore next -- SSR or destroyed guard */
    if (this.destroyed || this.doc === undefined) return
    this.doc.addEventListener('dsh:prism:model-state', this.onEvent)
    /* v8 ignore next -- MutationObserver & body guard */
    if ((this.observeDom !== undefined || typeof MutationObserver !== 'undefined') && (this.doc.body as HTMLElement | null) !== null) {
      this.domSubscription?.unsubscribe()
      const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
      this.domSubscription = subscribe([{ target: this.doc.body, options: {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-model-id', 'data-provider-id', 'data-effort-id', 'data-selected', 'data-model-selector-pane', 'data-model-label', 'aria-label'],
      } }], (mutations) => {
        const relevant = mutations.some((mutation) => {
          const target = mutation.target.nodeType === 1
            ? mutation.target as Element
            : mutation.target.parentElement
          if (target !== null && target.closest('.ag-cs-model-glyph, .ag-cs-panel-row-glyph') !== null) return false
          if (mutation.type === 'childList' && [...mutation.addedNodes, ...mutation.removedNodes].every(node =>
            node.nodeType === 1 && (node as Element).matches('.ag-cs-model-glyph, .ag-cs-panel-row-glyph'))) return false
          if (isTranscriptBodyChurn(mutation)) return false
          if (mutation.type === 'attributes') {
            return target?.closest('[data-model-selector-root], [data-model-selector-panel], [data-model-selector-pane], [data-model-option], [data-slot="conversation.input.model"]') != null
          }
          return true
        })
        if (relevant) this.syncAll()
      })
    }
    this.doc.querySelector('[data-model-selector-root]')?.dispatchEvent(new CustomEvent('dsh:prism:query-model-state'))
    this.syncAll()
  }

  /**
   * Update active Prism configuration and immediately re-sync glyphs.
   * @param next - Updated glyph visibility/accent/motion settings.
   */
  configure(next: ModelGlyphConfig): void {
    this.config = next
    this.syncAll()
  }

  /** Synchronize trigger and model-option row glyphs across the current document. */
  syncAll(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined || this.destroyed) return
    const active = this.config.enabled && this.config.composerRestyle
    if (!active) {
      this.removeAllGlyphs()
      return
    }

    const isMono = this.config.accentTone === 'mono'
    const monoStr = isMono ? '1' : '0'
    const nextEffortLabels = new Set<HTMLElement>()

    // Harness marks the model seat with data-slot; the Antigravity attributes below only
    // exist on the forked host. Prefer whichever the running host actually renders so the
    // same build decorates both.
    const seatTriggers = this.doc.querySelectorAll<HTMLButtonElement>(
      '[data-slot="conversation.input.model"] button',
    )
    const triggers = seatTriggers.length > 0
      ? seatTriggers
      : this.doc.querySelectorAll<HTMLButtonElement>(
        '[data-model-selector-root] button[data-testid="model-selector-trigger"]',
      )
    for (const btn of triggers) {
      // Harness keeps effort in a separate, React-owned caption. Decorate that
      // existing node; never replace its text, selection behavior or focus owner.
      const identity = btn.querySelector<HTMLElement>('[data-provider-id][data-model-id]')
      const nativeLabel = identity?.parentElement
      const effortLabel = btn.querySelector('[data-model-effort]') ?? nativeLabel?.nextElementSibling
      const effortText = effortLabel?.textContent?.trim() ?? ''
      if (effortLabel instanceof HTMLElement && effortLabel.tagName === 'SPAN' && effortText) {
        // Match the displayed caption, not an unrelated pane or menu preview.
        const current = this.modelState?.current
        const levels = current && identity && identity.dataset.providerId === current.provider && identity.dataset.modelId === current.model
          ? this.modelState?.groups.find(group => group.id === current.provider)?.models.find(model => model.id === current.model)?.reasoning?.efforts
          : undefined
        const match = levels?.find(level => level.id === this.modelState?.effectiveEffort && level.name.trim() === effortText)
        const color = effortColor(btn.getAttribute('data-effort-id') || match?.id, effortText)
        const tier = effortGlyphTier(color)
        if (effortLabel.dataset.prismEffortColor !== color) effortLabel.dataset.prismEffortColor = color
        if (effortLabel.getAttribute('data-prism-effort-tier') !== tier) effortLabel.setAttribute('data-prism-effort-tier', tier)
        nextEffortLabels.add(effortLabel)
      }
      // Native catalog marks remain available when Prism is disabled.
      if (btn.querySelector('[data-model-brand-icon]') !== null) {
        btn.querySelector(':scope > .ag-cs-model-glyph')?.remove()
        continue
      }
      const modelId = btn.getAttribute('data-model-id') ?? ''
      const effortId = btn.getAttribute('data-effort-id') ?? ''
      const labelEl = btn.querySelector('[data-model-label]')
      const labelText = readModelLabelWithoutGlyph(labelEl ?? btn)
      const providerId = btn.getAttribute('data-provider-id')
        ?? (this.modelState?.current?.model === modelId ? this.modelState.current.provider : '')
      const info = this.modelInfo(modelId, providerId, labelText, effortId)

      let glyph = btn.querySelector<HTMLSpanElement>(':scope > .ag-cs-model-glyph')
      let created = false
      if (glyph === null) {
        glyph = this.doc.createElement('span')
        glyph.className = 'ag-cs-model-glyph'
        glyph.setAttribute('aria-hidden', 'true')
        glyph.setAttribute('data-ag-owned', '1')
        btn.insertBefore(glyph, btn.firstChild)
        created = true
      }

      const prevMono = glyph.getAttribute('data-mono')
      if (
        created
        || glyph.getAttribute('data-brand') !== info.brand
        || glyph.getAttribute('data-tier') !== info.tier
        || prevMono !== monoStr
      ) {
        glyph.setAttribute('data-brand', info.brand)
        glyph.setAttribute('data-tier', info.tier)
        glyph.setAttribute('data-mono', monoStr)
        glyph.replaceChildren(
          createModelGlyphSvgElement(this.doc, info.brand, info.tier, { isMono }),
        )
        if (!created && prevMono === monoStr && !this.config.reduceMotion) {
          glyph.classList.remove('is-pulsing')
          /* v8 ignore next 6 -- RAF & detached-element guard */
          if (typeof requestAnimationFrame === 'function') {
            const targetGlyph = glyph
            requestAnimationFrame(() => {
              if (targetGlyph.isConnected) targetGlyph.classList.add('is-pulsing')
            })
          }
        }
      }
    }

    for (const label of this.effortLabels) {
      if (!nextEffortLabels.has(label)) {
        label.removeAttribute('data-prism-effort-tier')
        delete label.dataset.prismEffortColor
      }
    }
    this.effortLabels = nextEffortLabels

    const rows = this.doc.querySelectorAll<HTMLElement>(
      '[data-model-selector-panel] [data-model-option]',
    )
    for (const row of rows) {
      if (row.querySelector('[data-model-brand-icon]') !== null) {
        row.querySelector('.ag-cs-panel-row-glyph')?.remove()
        continue
      }
      const indicator = row.querySelector<HTMLElement>('[data-model-indicator]')
      if (indicator === null) continue
      const modelId = row.getAttribute('data-model-id') ?? ''
      const providerId = row.getAttribute('data-provider-id') ?? ''
      const model = this.modelState?.groups.find(group => group.id === providerId)?.models.find(item => item.id === modelId)
      const labelText = model?.name ?? row.getAttribute('title')
        ?? row.querySelector('[data-model-label]')?.textContent
        ?? row.firstElementChild?.firstElementChild?.textContent
        ?? Array.from(row.childNodes).filter(node => node.nodeType === 3).map(node => node.textContent).join(' ')
      const info = this.modelInfo(modelId, providerId, labelText, row.getAttribute('data-effort-id') ?? '')
      const isSelected =
        row.getAttribute('data-selected') === 'true'
        || row.getAttribute('aria-checked') === 'true'
        || row.getAttribute('aria-selected') === 'true'
      const selStr = isSelected ? 'true' : 'false'

      let glyph = row.querySelector<HTMLSpanElement>('.ag-cs-panel-row-glyph')
      let created = false
      if (glyph === null) {
        glyph = this.doc.createElement('span')
        glyph.className = 'ag-cs-model-glyph ag-cs-panel-row-glyph'
        glyph.setAttribute('aria-hidden', 'true')
        glyph.setAttribute('data-ag-owned', '1')
        indicator.appendChild(glyph)
        created = true
      }

      if (
        created
        || glyph.getAttribute('data-brand') !== info.brand
        || glyph.getAttribute('data-tier') !== info.tier
        || glyph.getAttribute('data-selected') !== selStr
        || glyph.getAttribute('data-mono') !== monoStr
      ) {
        glyph.setAttribute('data-brand', info.brand)
        glyph.setAttribute('data-tier', info.tier)
        glyph.setAttribute('data-selected', selStr)
        glyph.setAttribute('data-mono', monoStr)
        glyph.hidden = isSelected
        glyph.replaceChildren(
          createModelGlyphSvgElement(this.doc, info.brand, info.tier, {
            isMono,
            isRow: true,
            isSelected,
          }),
        )
        glyph.style.opacity = isSelected ? '1' : '0.78'
        glyph.style.filter = isSelected && info.brand !== 'openai' && !isMono
          ? 'drop-shadow(0 0 3px var(--glyph-glow))'
          : 'none'
      }
    }
  }

  /** Remove all Prism-owned model glyph elements and disconnect observers. */
  destroy(): void {
    this.destroyed = true
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.doc?.removeEventListener('dsh:prism:model-state', this.onEvent)
    this.modelState = null
    this.removeAllGlyphs()
  }

  private modelInfo(modelId: string, providerId: string, label: string, effort: string): ParsedModelInfo {
    const parsed = parseModelBrandAndTier(`${modelId} ${label}`.trim(), effort)
    return { ...parsed, brand: modelBrand(modelId) ?? modelBrand(providerId) ?? parsed.brand }
  }

  private removeAllGlyphs(): void {
    /* v8 ignore next -- SSR document guard */
    if (this.doc === undefined) return
    for (const el of this.doc.querySelectorAll('.ag-cs-model-glyph')) {
      el.remove()
    }
    for (const label of this.effortLabels) {
      label.removeAttribute('data-prism-effort-tier')
      delete label.dataset.prismEffortColor
    }
    this.effortLabels.clear()
  }
}
