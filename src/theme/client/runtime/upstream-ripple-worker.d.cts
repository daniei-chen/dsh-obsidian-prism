type ProbeResult = { ok: boolean; reason: string; retryable: boolean }

interface RippleWorker {
  probeWorkerWebGL2(options?: { force?: boolean; timeoutMs?: number }): Promise<ProbeResult>
  getActiveWorkerCount(): number
  disposeAll(): void
}

declare function createRippleWorker(win: Window): RippleWorker
export = createRippleWorker
