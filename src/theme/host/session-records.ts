/** Harness 0.3 split the writable Session API out of the portable log types. */
type RecordWriter = typeof import('@deepseek-ai/dsh-session')['appendPluginRecord']
type RecordModule = { appendPluginRecord?: RecordWriter }

export async function sessionRecordWriter(session: RecordModule,
  loadStore: () => Promise<RecordModule> = () => import(sessionStorePackage)): Promise<RecordWriter> {
  if (typeof session.appendPluginRecord === 'function') return session.appendPluginRecord
  const store = await loadStore()
  if (typeof store.appendPluginRecord !== 'function') throw new Error('Harness session record writer unavailable')
  return store.appendPluginRecord
}

const sessionStorePackage = '@deepseek-ai/dsh-session-store'
