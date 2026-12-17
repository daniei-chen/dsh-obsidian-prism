// SPDX-License-Identifier: GPL-3.0-only
/** Pure SVG artwork from RMvdesi/obsidian-prism src/runtime/visual-accents.js,
 * f9294d6bb617ed45a1830b441ac5e1ca2795d6b7. Only TypeScript signatures and exports change.
 * Native Harness ownership/detection is implemented separately; no React internals. */
const SVG_NS = 'http://www.w3.org/2000/svg', ATTR_OWNED_ICON = 'data-ag-prism-va-icon';
let svgUidSeq = 0;
const SF_SHIELD_PATH = 'M12 2.25 C12.35 2.25 12.68 2.34 13.02 2.48 L18.88 4.82 C19.48 5.06 19.85 5.62 19.85 6.26 V11.2 C19.85 16.05 16.72 19.85 12.56 21.56 C12.2 21.71 11.8 21.71 11.44 21.56 C7.28 19.85 4.15 16.05 4.15 11.2 V6.26 C4.15 5.62 4.52 5.06 5.12 4.82 L10.98 2.48 C11.32 2.34 11.65 2.25 12 2.25 Z';
const SF_REVIEW_CUT = 'M8.65 12.05 L10.95 14.35 L15.65 9.35';
const SF_DEFAULT_CUT = 'M12 8.25 V14.85 M8.7 11.55 H15.3';
const SF_AUTO_MAIN = 'M9.8 3.9 C10.12 3.9 10.35 4.12 10.45 4.52 C10.75 8.85 12.83 10.93 17.16 11.23 C17.56 11.33 17.78 11.56 17.78 11.88 C17.78 12.2 17.56 12.43 17.16 12.53 C12.83 12.83 10.75 14.91 10.45 19.24 C10.35 19.64 10.12 19.86 9.8 19.86 C9.48 19.86 9.25 19.64 9.15 19.24 C8.85 14.91 6.77 12.83 2.44 12.53 C2.04 12.43 1.82 12.2 1.82 11.88 C1.82 11.56 2.04 11.33 2.44 11.23 C6.77 10.93 8.85 8.85 9.15 4.52 C9.25 4.12 9.48 3.9 9.8 3.9 Z';
const SF_AUTO_MINI = 'M18.6 1.95 C18.88 1.95 19.04 2.18 19.14 2.58 C19.42 3.82 20.18 4.58 21.42 4.86 C21.82 4.96 22.05 5.12 22.05 5.4 C22.05 5.68 21.82 5.84 21.42 5.94 C20.18 6.22 19.42 6.98 19.14 8.22 C19.04 8.62 18.88 8.85 18.6 8.85 C18.32 8.85 18.16 8.62 18.06 8.22 C17.78 6.98 17.02 6.22 15.78 5.94 C15.38 5.84 15.15 5.68 15.15 5.4 C15.15 5.12 15.38 4.96 15.78 4.86 C17.02 4.58 17.78 3.82 18.06 2.58 C18.16 2.18 18.32 1.95 18.6 1.95 Z';
const SF_TURBO_BOLT = 'M13.38 2.68 L5.22 11.92 Q4.56 12.7 5.66 12.8 L11.18 13.25 L10.08 21.12 Q9.94 22.1 10.62 21.32 L18.78 12.08 Q19.44 11.3 18.34 11.2 L12.82 10.75 L13.92 2.88 Q14.06 1.9 13.38 2.68 Z';
export type PermissionArtworkKind = 'request_review' | 'default' | 'auto' | 'turbo' | 'globe';
const PERMISSION_ARTWORK_ALIASES: Readonly<Record<string, PermissionArtworkKind>> = Object.freeze({
  request_review: 'request_review', requestreview: 'request_review', review: 'request_review', ask: 'request_review', manual: 'request_review',
  default: 'default', balanced: 'default', standard: 'default',
  auto: 'auto', autonomous: 'auto', agent_decides: 'auto',
  turbo: 'turbo', fast: 'turbo', full_auto: 'turbo',
  globe: 'globe', global: 'globe', global_settings: 'globe',
});
function makeSvgNode(doc: Document, tag: string, attrs?: Record<string, string | number> | null, kids?: SVGElement[]): SVGElement {
const el = doc.createElementNS(SVG_NS, tag);
if (attrs) for (const k of Object.keys(attrs)) el.setAttribute(k, String(attrs[k]));
if (Array.isArray(kids)) for (let i = 0; i < kids.length; i++) if (kids[i]) el.appendChild(kids[i]);
return el;
}
export function normalizePermissionArtworkKind(raw: unknown): PermissionArtworkKind {
const value = typeof raw === 'string'
  ? raw.trim().replace(/\u0130/g, 'i').toLowerCase().replace(/[\s-]+/g, '_')
  : '';
return PERMISSION_ARTWORK_ALIASES[value] ?? 'globe';
}

export function createDuotonePermSvg(doc: Document, kind: string, size = 16): SVGElement {
const s = String(size || 16), uid = 'agp-sf-' + (++svgUidSeq), key = normalizePermissionArtworkKind(kind);
const gRef = 'url(#' + uid + '-g)', mk = (t: string, a?: Record<string, string | number> | null, c?: SVGElement[]) => makeSvgNode(doc, t, a, c);
const defs = [mk('linearGradient', { id: uid + '-g', gradientUnits: 'userSpaceOnUse', x1: '4', y1: '2', x2: '20', y2: '22' }, [mk('stop', { offset: '0%', class: 'ag-prism-va-stop-a' }), mk('stop', { offset: '100%', class: 'ag-prism-va-stop-b' })])];
let sh: SVGElement[];
if (key === 'request_review' || key === 'default') {
defs.push(mk('mask', { id: uid + '-m', maskUnits: 'userSpaceOnUse', x: '0', y: '0', width: '24', height: '24' }, [
mk('rect', { x: '0', y: '0', width: '24', height: '24', fill: 'white' }),
mk('path', { d: key === 'request_review' ? SF_REVIEW_CUT : SF_DEFAULT_CUT, fill: 'none', stroke: 'black', 'stroke-width': '2.25', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
]));
sh = [mk('path', { d: SF_SHIELD_PATH, fill: gRef, mask: 'url(#' + uid + '-m)' })];
} else if (key === 'auto') {
sh = [mk('path', { d: SF_AUTO_MAIN, fill: gRef }), mk('path', { d: SF_AUTO_MINI, fill: gRef, opacity: '0.72' })];
} else if (key === 'turbo') {
sh = [mk('path', { d: SF_TURBO_BOLT, fill: gRef })];
} else {
const st = { fill: 'none', stroke: gRef, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
sh = [mk('circle', Object.assign({ cx: '12', cy: '12', r: '8.7', 'stroke-width': '1.65' }, st)), mk('ellipse', Object.assign({ cx: '12', cy: '12', rx: '3.8', ry: '8.5', 'stroke-width': '1.45' }, st)), mk('path', Object.assign({ d: 'M3.7 9.2 H20.3 M3.7 14.8 H20.3', 'stroke-width': '1.4' }, st))];
}
return mk('svg', { class: 'ag-prism-va-svg', [ATTR_OWNED_ICON]: '1', 'data-kind': key, width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, [mk('defs', null, defs)].concat(sh));
}
