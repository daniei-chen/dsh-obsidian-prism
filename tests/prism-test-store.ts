import { createPrismStore } from '../src/theme/client/store.ts'

/** Create a UI-test store after a synthetic Host settings snapshot is confirmed. */
export function createReadyPrismTestStore() {
  const instance = createPrismStore({ settingsStatus: 'loading' }).create()
  instance.actions.syncSettings(instance.store.getSnapshot().settings, 'host', 1)
  instance.actions.syncSettingsStatus('ready', true, true)
  return instance
}
