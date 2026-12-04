/** Native sidebar activity: selection alone never exposes a loading ring. */
import type { PropsStore, SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { createPrismStore } from '../store.ts'

interface SessionActivitySnapshot {
  byId: Readonly<Record<string, { running: boolean } | undefined>>
}

/**
 * Render activity from the host's published session list, independent of route selection.
 * @param props - Renderer-bound session list and Prism preference hooks.
 * @returns A rotating status indicator only while this session runs and Prism is enabled.
 */
export function NativeSessionActivity({ sessionId, useSessionList, useStore }: PropsStore<ReturnType<typeof createPrismStore>> & {
  sessionId: SessionId
  useSessionList: SnapshotSelectorHook<SessionActivitySnapshot>
}) {
  const enabled = useStore(state => state.settings.enabled)
  const locale = useStore(state => state.localeCode)
  const running = useSessionList(state => state.byId[sessionId]?.running === true)
  return enabled && running ? <span data-prism-session-ring="" data-prism-session-running="" role="status"
    aria-label={locale.startsWith('zh') ? '运行中' : 'Running'} /> : null
}
