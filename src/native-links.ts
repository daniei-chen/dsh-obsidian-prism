/** Route web URLs through the same services and preference as native Harness conversation links. */
export function openNativeWebLink(url: string, services: {
  preference: () => string | undefined
  browserAvailable: () => boolean
  openSidebar: (url: string) => void
  openExternal: (url: string) => void
}, destination?: 'builtin' | 'external'): void {
  let parsed: URL
  try { parsed = new URL(url) } catch { return }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return
  const sidebar = destination === 'builtin' || (destination === undefined && (services.preference() ?? 'sidebar') === 'sidebar')
  if (sidebar && services.browserAvailable()) services.openSidebar(parsed.href)
  else services.openExternal(parsed.href)
}
