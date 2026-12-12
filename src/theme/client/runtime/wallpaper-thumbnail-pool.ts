type DecodeCompletion = { finish?: (failed?: boolean) => void }

// Pending browser decodes cannot be aborted directly. Their continuations retain
// only this revocable completion, not the image or pool after ownership ends.
function trackDecode(promise: Promise<void>, completion: DecodeCompletion): void {
  void promise.then(() => completion.finish?.(), () => completion.finish?.(true))
}

/** beta.10's 4-slot/8s queue, with native decode and offscreen lifetime ownership. */
export function createWallpaperThumbnailPool() {
  type Attempt = {
    timer?: ReturnType<typeof setTimeout>
    detach?: () => void
    completion: DecodeCompletion
    decoding: boolean
  }
  type Task = { image: HTMLImageElement; url: string; state: 'idle' | 'loaded' | 'failed'; attempt?: Attempt }
  const tasks = new Map<HTMLImageElement, Task>()
  const queued = new Set<Task>()
  const active = new Set<Task>()
  let observer: IntersectionObserver | undefined

  function stop(task: Task): void {
    queued.delete(task)
    const attempt = task.attempt
    if (!attempt) return
    task.attempt = undefined
    clearTimeout(attempt.timer)
    attempt.timer = undefined
    attempt.completion.finish = undefined
    attempt.detach?.()
    attempt.detach = undefined
    active.delete(task)
  }

  function finish(task: Task, attempt: Attempt, failed = false): void {
    if (task.attempt !== attempt) return
    stop(task)
    task.state = failed ? 'failed' : 'loaded'
    if (failed) {
      task.image.removeAttribute('src')
      task.image.dataset.prismThumbnailFailed = 'true'
    }
    pump()
  }

  function pump(): void {
    for (const task of queued) {
      if (active.size >= 4) break
      queued.delete(task)
      if (task.state !== 'idle' || task.attempt) continue
      const completion: DecodeCompletion = {}
      const loaded = () => {
        if (task.attempt !== attempt || attempt.decoding) return
        attempt.decoding = true
        if (typeof task.image.decode !== 'function') return finish(task, attempt)
        try { trackDecode(task.image.decode(), completion) }
        catch { finish(task, attempt, true) }
      }
      const failed = () => finish(task, attempt, true)
      const attempt: Attempt = {
        completion,
        decoding: false,
        detach: () => {
          task.image.removeEventListener('load', loaded)
          task.image.removeEventListener('error', failed)
        },
      }
      completion.finish = failure => finish(task, attempt, failure)
      task.attempt = attempt
      active.add(task)
      task.image.addEventListener('load', loaded)
      task.image.addEventListener('error', failed)
      attempt.timer = setTimeout(failed, 8_000)
      task.image.src = task.url
    }
  }

  function remove(task: Task): void {
    // React can replace a URL on the same element before an older disposer runs.
    if (tasks.get(task.image) !== task) return
    tasks.delete(task.image)
    observer?.unobserve(task.image)
    stop(task)
    task.image.removeAttribute('src')
    if (tasks.size === 0) { observer?.disconnect(); observer = undefined }
    pump()
  }

  return {
    add(image: HTMLImageElement, url: string): () => void {
      const previous = tasks.get(image)
      if (previous) remove(previous)
      const task: Task = { image, url, state: 'idle' }
      tasks.set(image, task)
      delete image.dataset.prismThumbnailFailed
      if (typeof IntersectionObserver === 'function') {
        if (!observer) {
          const current = new IntersectionObserver(entries => {
            if (observer !== current) return
            for (const entry of entries) {
              const pending = tasks.get(entry.target as HTMLImageElement)
              if (!pending) continue
              if (entry.isIntersecting) {
                if (pending.state === 'idle' && !pending.attempt) queued.add(pending)
              } else {
                stop(pending)
                pending.image.removeAttribute('src')
                if (pending.state === 'loaded') pending.state = 'idle'
              }
            }
            // Apply all exits before admitting work from this observer batch.
            pump()
          }, { rootMargin: '120px 0px', threshold: 0.01 })
          observer = current
        }
        observer.observe(image)
      } else {
        queued.add(task)
        pump()
      }
      return () => remove(task)
    },
  }
}
