// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi/obsidian-prism beta.10 vendor/side-panel-vtabs/vtabs-constants.js
// and vtabs-collapsed-ux.js at 6a8919dd41ee5db907692d79cbf7094f18787456.

/** vtabs-constants.js: HOVER_EXPAND_DELAY_MS. */
export const SIDE_PANEL_VTABS_HOVER_EXPAND_MS = 180
/** vtabs-constants.js: HOVER_COLLAPSE_DELAY_MS. */
export const SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS = 260
/** vtabs-constants.js: CAUSTIC_DURATION_MS. */
export const SIDE_PANEL_VTABS_CAUSTIC_MS = 920
/** vtabs-constants.js: GLIDE_SAFETY_MS. */
export const SIDE_PANEL_VTABS_GLIDE_SAFETY_MS = 420
/** vtabs-motion.js adds this margin to the reported animation duration. */
export const SIDE_PANEL_VTABS_GLIDE_MARGIN_MS = 120
/** vtabs-collapsed-ux.js uses this window to separate pointer and keyboard intent. */
export const SIDE_PANEL_VTABS_KEY_INTENT_MS = 400
/** vtabs-collapsed-ux.js: maximum gap accepted by the pointer corridor. */
export const SIDE_PANEL_VTABS_SEAM_MAX_GAP_PX = 64
/** vtabs-collapsed-ux.js: facing-edge tolerance for the pointer corridor. */
export const SIDE_PANEL_VTABS_SEAM_TOLERANCE_PX = 4

/** Native-owned policy inputs that can change while a Prism animation is in flight. */
export const SIDE_PANEL_VTABS_MOTION_ATTRIBUTES = [
  'data-ag-cs-motion',
  'data-ag-cs-perf-mode',
  'data-ag-cs-battery-saving',
  'data-ag-cs-ignore-rm',
  'data-ag-cs-resizing',
  'data-ag-cs-win-blur',
  'data-prism-motion-occluded',
] as const

/** Native layout changes that retire a Prism flight without taking geometry ownership. */
export const SIDE_PANEL_VTABS_LAYOUT_ATTRIBUTES = [
  'data-ag-cs-sidebar-collapsed',
  'data-ag-cs-side-panel-vertical-tabs',
  'data-ag-dock-sheet-yield',
  'data-has-browser-hole',
  'data-has-drawer-browser-hole',
] as const
