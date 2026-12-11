/** Native lifetime adapter for beta.10 dock-wp-gallery-filter.js's 4-slot/8s thumbnail queue. */
export function createWallpaperThumbnailPool() {
  type Task = { image: HTMLImageElement; url: string; started: boolean; done: boolean; timer?: ReturnType<typeof setTimeout> }
  const tasks = new Map<HTMLImageElement, Task>()
  const queued = new Set<Task>()
  const active = new Set<Task>()
  let observer: IntersectionObserver | undefined

  function finish(task: Task, failed = false): void {
    if (task.done) return
    task.done = true
    clearTimeout(task.timer)
    queued.delete(task)
    active.delete(task)
    observer?.unobserve(task.image)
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
      if (task.done || task.started) continue
      task.started = true
      active.add(task)
      task.timer = setTimeout(() => finish(task, true), 8_000)
      task.image.src = task.url
    }
  }

  return {
    add(image: HTMLImageElement, url: string): () => void {
      const task: Task = { image, url, started: false, done: false }
      tasks.set(image, task)
      const loaded = () => finish(task)
      const failed = () => finish(task, true)
      image.addEventListener('load', loaded)
      image.addEventListener('error', failed)
      if (typeof IntersectionObserver === 'function') {
        observer ??= new IntersectionObserver(entries => {
          for (const entry of entries) {
            const pending = tasks.get(entry.target as HTMLImageElement)
            if (!pending || pending.done || pending.started) continue
            if (entry.isIntersecting) queued.add(pending)
            else queued.delete(pending)
          }
          pump()
        }, { rootMargin: '120px 0px', threshold: 0.01 })
        observer.observe(image)
      } else {
        queued.add(task)
        pump()
      }
      return () => {
        tasks.delete(image)
        image.removeEventListener('load', loaded)
        image.removeEventListener('error', failed)
        finish(task)
        image.removeAttribute('src')
        if (tasks.size === 0) { observer?.disconnect(); observer = undefined }
      }
    },
  }
}
