/** Theme-only permission artwork. Harness retains every selection and confirmation handler. */
import { createDuotonePermSvg } from './theme/client/runtime/upstream-permission-artwork.ts'

type Kind = 'request_review' | 'default' | 'auto' | 'turbo'

/** Identify only the four shipped native permission drawings, independently of translated labels. */
function nativeKind(svg: SVGElement): Kind | undefined {
  if (svg.getAttribute('viewBox') !== '0 0 16 16') return
  const paths = [...svg.querySelectorAll('path')].map(path => path.getAttribute('d') ?? '')
  if (paths[0]?.startsWith('M5.08545 8.13775L7.18455')) return 'request_review'
  if (paths[0]?.startsWith('M6.4209 1.68067C7.43922')) return 'default'
  if (!paths[0]?.startsWith('M6.59624 2.14853C7.50155')) return
  if (paths.includes('M5.75 10.15L8 4.95L10.25 10.15M6.43 8.59H9.57')) return 'auto'
  if (paths.includes('M8 4.39209V9.89209')) return 'turbo'
}

interface Icon {
  owned: SVGElement
  kind: Kind
  attributes: Map<Element, Map<string, string | null>>
}

/** Reversible decoration of native access controls, with the pinned upstream SVG factory. */
export class NativePermissionIcons {
  private readonly icons = new Map<SVGElement, Icon>()

  constructor(private readonly doc: Document) {}

  sync(enabled: boolean): void {
    for (const [svg, icon] of this.icons) {
      if (!enabled || !svg.isConnected || icon.kind !== nativeKind(svg)) this.restore(svg, icon)
    }
    if (!enabled) return
    const candidates = this.doc.querySelectorAll<SVGElement>(
      '[data-slot="conversation.input.permission"] button svg:not([data-ag-prism-va-icon]), [role="menu"][data-anchor-side="top"] [role="menuitem"] svg:not([data-ag-prism-va-icon])',
    )
    for (const svg of candidates) {
      const kind = nativeKind(svg)
      const button = svg.closest('button, [role="menuitem"]')
      if (!kind || !button || !svg.parentElement) continue
      const previous = this.icons.get(svg)
      if (previous) {
        // The renderer can replace an icon seat while retaining its original SVG.
        if (previous.owned.parentElement !== svg.parentElement) svg.after(previous.owned)
        continue
      }
      const icon: Icon = { owned: createDuotonePermSvg(this.doc, kind, Number(svg.getAttribute('width')) || 16), kind, attributes: new Map() }
      const stamp = (element: Element, key: string, value: string) => {
        const attributes = icon.attributes.get(element) ?? new Map<string, string | null>()
        if (!attributes.has(key)) attributes.set(key, element.getAttribute(key))
        icon.attributes.set(element, attributes)
        element.setAttribute(key, value)
      }
      stamp(svg, 'data-ag-prism-va-orig-svg', '1')
      stamp(button, 'data-ag-prism-perm-preset', kind)
      const menu = button.closest('[role="menu"]')
      if (menu) {
        stamp(button, 'data-prism-permission-option', '')
      } else stamp(button, 'data-prism-permission-trigger', '')
      svg.after(icon.owned)
      this.icons.set(svg, icon)
    }
  }

  private restore(svg: SVGElement, icon: Icon): void {
    icon.owned.remove()
    for (const [element, attributes] of icon.attributes) for (const [key, original] of attributes) {
      if (original === null) element.removeAttribute(key)
      else element.setAttribute(key, original)
    }
    this.icons.delete(svg)
  }

  destroy(): void { this.sync(false) }
}
