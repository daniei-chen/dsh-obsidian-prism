// SPDX-License-Identifier: GPL-3.0-only
// Terminal presets adapted from RMvdesi / Obsidian Prism, vendor/custom-assets/terminal-font-sync.js
// at 6a8919dd41ee5db907692d79cbf7094f18787456. Copyright (C) 2026 RMvdesi.
// Modified 2026-12-13 for Harness theme preferences and legacy preset recognition.
import { CODE_FONT_STACKS, sanitizeCustomFontInput } from './fonts.ts'

/** Terminal presets have a different fallback order from code blocks. */
export const NATIVE_TERMINAL_FONTS = {
  default: '',
  jetbrains: "'JetBrains Mono', 'Cascadia Code', 'Fira Code', Consolas, ui-monospace, monospace",
  cascadia: "'Cascadia Code', 'Cascadia Mono', 'Fira Code', Consolas, ui-monospace, monospace",
  sfmono: "'SF Mono', SFMono-Regular, Menlo, Monaco, Consolas, ui-monospace, monospace",
  'nerd-mono': "'Symbols Nerd Font Mono', 'JetBrainsMono Nerd Font Mono', 'CaskaydiaCove Nerd Font Mono', 'Cascadia Code', Consolas, ui-monospace, monospace",
  custom: '',
} as const

type TerminalFontPreset = keyof typeof NATIVE_TERMINAL_FONTS

/** Resolve an imported choice. Missing or rejected input must leave the native preference alone. */
export function resolveTerminalFontFamily(mode: unknown, custom?: unknown): string | undefined {
  if (typeof mode !== 'string') return undefined
  const key = mode.trim()
  if (!Object.hasOwn(NATIVE_TERMINAL_FONTS, key)) return undefined
  if (key !== 'custom') return NATIVE_TERMINAL_FONTS[key as TerminalFontPreset]
  if (typeof custom !== 'string') return undefined
  const clean = sanitizeCustomFontInput(custom)
  // Harness quotes names and appends its own monospace stack when rendering.
  // Persisting that stack would grow the editable preference on each round trip.
  return clean.hadRejected ? undefined : clean.normalized
}

// Only compare complete lists. A user's custom stack may start with a preset's
// first family. The old SF Mono preset has nine entries including a second Menlo.
function stackKey(value: string): string {
  return value.split(',').map(part => part.trim().replace(/^(['"])(.*)\1$/, '$2').trim().toLowerCase()).join(',')
}

const presets = new Map<string, TerminalFontPreset>()
for (const key of ['jetbrains', 'cascadia', 'sfmono', 'nerd-mono'] as const) {
  presets.set(stackKey(NATIVE_TERMINAL_FONTS[key]), key)
  if (key !== 'nerd-mono') presets.set(stackKey(CODE_FONT_STACKS[key]), key)
}

/** Recognize a normalized native snapshot without migrating or rewriting stored settings. */
export function terminalFontPreset(family: string): TerminalFontPreset {
  if (!family.trim()) return 'default'
  return presets.get(stackKey(family)) ?? 'custom'
}
