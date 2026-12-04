/** Pinned upstream choreography; only host selectors differ from the original. */
interface StreamChoreography {
  triggerSendLaunch(scope: Element, button: Element | null): void
  triggerHomeLiftoffRippleBurst(): void
  prepareConvPressDip(row: Element | null): void
  prepareConvSwitchExit(row: Element): void
  syncHeroRouteChoreography(measured?: Record<string, unknown>): void
  measureSidebarSelectionSnapshot(): Record<string, unknown> | null
  suppressEntryMotion(ms: number): void
  flushAllStreamArtifacts(immediate: boolean): void
  clearTransientTimers(): void
  cancelDeferredHydration(): void
  disconnectStreamObserver(): void
}
declare const upstream: {
  createStreamChoreographyController(options: Record<string, unknown>): StreamChoreography
}
export = upstream
