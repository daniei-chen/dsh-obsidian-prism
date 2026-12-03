// SPDX-License-Identifier: GPL-3.0-only
// Type declaration for the vendored Obsidian Prism rim canvas adapter.
declare const upstreamRim: {
  createPrismRimCanvasController(options: Record<string, unknown>): {
    onPointerMove?: (event: PointerEvent) => void
    mountNewBoxes?: () => void
    rescanNow?: () => void
    invalidateMetrics?: () => void
    teardown?: () => void
  }
}

export = upstreamRim
