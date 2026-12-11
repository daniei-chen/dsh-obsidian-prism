/** Obsidian Prism beta.10 dom-bus.js task and slice scheduling, scoped to a native Document.
 * Pinned upstream 6a8919dd41ee5db907692d79cbf7094f18787456. GPL-3.0-only.
 */
import { readPrismPerformanceCaps } from './performance-caps.ts'

export type PrismTaskPriority = 'user-blocking' | 'user-visible' | 'background'

export interface PrismScheduledTask {
  cancel: () => void
  promote: (priority: PrismTaskPriority, maxDelay?: number) => void
}

export interface PrismDomTasks {
  schedule: (key: string | symbol, run: () => void, options: { priority: PrismTaskPriority; delay?: number }) => PrismScheduledTask
  runChunked: <Item>(items: readonly Item[], consume: (item: Item) => void, options: { signal: AbortSignal; budgetMs?: number }) => Promise<void>
  dispose: () => void
}

interface NativeScheduler {
  postTask: (run: () => void, options: { signal: AbortSignal; priority?: PrismTaskPriority; delay: number }) => Promise<unknown>
  yield?: () => Promise<unknown>
}

interface TaskController extends AbortController {
  setPriority: (priority: PrismTaskPriority) => void
}

export function createPrismDomTasks(window: Window | null): PrismDomTasks {
  const host = window as (Window & {
    scheduler?: NativeScheduler
    TaskController?: new (options: { priority: PrismTaskPriority }) => TaskController
    MessageChannel?: typeof MessageChannel
  }) | null
  const now = () => window?.performance.now() ?? performance.now()
  const pending = new Map<string | symbol, PrismScheduledTask>()
  const messages = new Map<number, () => void>()
  let channel: MessageChannel | undefined
  let nextMessage = 0
  let disposed = false
  const report = (error: unknown) => console.error('[Prism] DOM task failed.', error)
  const noTask = { cancel() {}, promote() {} }

  function postMessageTask(run: () => void): (() => void) | undefined {
    if (!host?.MessageChannel) return undefined
    try {
      if (!channel) {
        channel = new host.MessageChannel()
        channel.port1.onmessage = ({ data }: MessageEvent<number>) => {
          const callback = messages.get(data)
          messages.delete(data)
          callback?.()
        }
      }
      const id = ++nextMessage
      messages.set(id, run)
      try { channel.port2.postMessage(id) } catch (error) { messages.delete(id); throw error }
      return () => { messages.delete(id) }
    } catch { return undefined }
  }

  function fallback(run: () => void, priority: PrismTaskPriority, delay: number): () => void {
    if (delay > 0) {
      let cancelReady: (() => void) | undefined
      const timer = setTimeout(() => { cancelReady = fallback(run, priority, 0) }, delay)
      return () => { clearTimeout(timer); cancelReady?.() }
    }
    if (priority === 'background' && typeof window?.requestIdleCallback === 'function'
      && typeof window.cancelIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 250 })
      return () => window.cancelIdleCallback(id)
    }
    if (priority === 'user-blocking') {
      const cancel = postMessageTask(run)
      if (cancel) return cancel
    }
    const timer = setTimeout(run, priority === 'background' ? 16 : 0)
    return () => clearTimeout(timer)
  }

  function schedule(key: string | symbol, run: () => void, options: { priority: PrismTaskPriority; delay?: number }): PrismScheduledTask {
    if (disposed) return noTask
    pending.get(key)?.cancel()
    let priority = options.priority
    let due = now() + Math.max(0, options.delay ?? 0)
    let cancelQueued: (() => void) | undefined
    let taskController: TaskController | undefined
    let generation = 0
    const task: PrismScheduledTask = {
      cancel() {
        if (pending.get(key) !== task) return
        pending.delete(key)
        cancelQueued?.()
      },
      promote(next, maxDelay) {
        if (pending.get(key) !== task) return
        const nextDue = maxDelay === undefined ? due : Math.min(due, now() + Math.max(0, maxDelay))
        if (next === priority && nextDue === due) return
        const canRetain = due === nextDue && taskController
        due = nextDue
        priority = next
        if (canRetain) {
          try { canRetain.setPriority(next); return } catch { /* Requeue with the same deadline. */ }
        }
        arm()
      },
    }
    const arm = () => {
      const id = ++generation
      cancelQueued?.()
      taskController = undefined
      const execute = () => {
        if (pending.get(key) !== task || id !== generation) return
        pending.delete(key)
        try { run() } catch (error) { report(error) }
      }
      const delay = Math.max(0, due - now())
      const scheduler = host?.scheduler
      if (scheduler?.postTask) {
        try {
          taskController = host?.TaskController ? new host.TaskController({ priority }) : undefined
          const controller = taskController ?? new AbortController()
          const taskOptions = taskController ? { signal: controller.signal, delay } : { signal: controller.signal, priority, delay }
          void scheduler.postTask(execute, taskOptions).catch(error => {
            if (pending.get(key) !== task || id !== generation) return
            report(error)
            taskController = undefined
            cancelQueued = fallback(execute, priority, Math.max(0, due - now()))
          })
          cancelQueued = () => controller.abort()
          return
        } catch { taskController = undefined }
      }
      cancelQueued = fallback(execute, priority, delay)
    }
    pending.set(key, task)
    arm()
    return task
  }

  const yields = new Set<() => void>()
  const yieldSlice = (signal: AbortSignal): Promise<void> => new Promise(resolve => {
    let cancel: (() => void) | undefined
    const finish = () => {
      if (!yields.delete(finish)) return
      cancel?.()
      signal.removeEventListener('abort', finish)
      resolve()
    }
    if (disposed || signal.aborted) { resolve(); return }
    yields.add(finish)
    signal.addEventListener('abort', finish, { once: true })
    const scheduler = host?.scheduler
    if (scheduler?.yield) {
      try { void scheduler.yield().then(finish, finish); return } catch { /* Fall back to a browser task. */ }
    }
    cancel = postMessageTask(finish) ?? fallback(finish, 'user-visible', 0)
  })

  return {
    schedule,
    async runChunked(items, consume, { signal, budgetMs = readPrismPerformanceCaps(window?.document).chunkBudgetMs }) {
      let started = now()
      for (let index = 0; index < items.length; index++) {
        if (disposed || signal.aborted) return
        consume(items[index]!)
        if (index < items.length - 1 && now() - started >= budgetMs) {
          await yieldSlice(signal)
          started = now()
        }
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const task of pending.values()) task.cancel()
      for (const finish of yields) finish()
      messages.clear()
      if (channel) {
        channel.port1.onmessage = null
        channel.port1.close()
        channel.port2.close()
      }
    },
  }
}
