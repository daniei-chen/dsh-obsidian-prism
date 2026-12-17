// SPDX-License-Identifier: GPL-3.0-only
// Resource identity is native-owned. These helpers only fence Prism state; they
// never open, close, retain or recreate a terminal, browser or pane.

export interface NativeTabResourceLike {
  readonly id: string
  readonly kind: string
  readonly contentId: string
}

export function nativeTabResourceFingerprint(tab: Pick<NativeTabResourceLike, 'kind' | 'contentId'>): string {
  return `${tab.kind}\u0000${tab.contentId}`
}

export function sameNativeTabResource(
  left: Pick<NativeTabResourceLike, 'kind' | 'contentId'>,
  right: Pick<NativeTabResourceLike, 'kind' | 'contentId'>,
): boolean {
  return left.kind === right.kind && left.contentId === right.contentId
}

export function nativeTabPaneKey(sessionId: string, paneId: string): string {
  return JSON.stringify([sessionId, paneId])
}

export function nativeTabSelectionKey(sessionId: string, paneId: string, tabId: string, occurrence: string): string {
  return JSON.stringify([sessionId, paneId, tabId, occurrence])
}

export function findNativeTabResource<T extends NativeTabResourceLike>(
  records: readonly T[], tabId: string, expected?: Pick<NativeTabResourceLike, 'kind' | 'contentId'>,
): T | undefined {
  const record = records.find(candidate => candidate.id === tabId)
  return record && (!expected || sameNativeTabResource(record, expected)) ? record : undefined
}
