import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { basename, join } from 'node:path'
import { coveredWindowRatio, type WindowRect, type WindowVisibility } from '../shared/window-visibility.ts'
import { WINDOW_VISIBILITY_CSHARP } from './window-visibility-probe.ts'

/** Lazy, leased helper: one hidden PowerShell process, only while a Desktop client requests samples. */
export class NativeWindowVisibility {
  private child: ChildProcessWithoutNullStreams | undefined
  private pending: Promise<WindowVisibility> | undefined
  private receive: ((sample: WindowVisibility) => void) | undefined
  private buffer = ''
  private lease: ReturnType<typeof setTimeout> | undefined
  private disposed = false
  private failed = false

  snapshot(): Promise<WindowVisibility> {
    if (this.disposed || this.failed || process.platform !== 'win32') return Promise.resolve({ available: false })
    clearTimeout(this.lease)
    this.lease = setTimeout(() => this.stop(), 15000)
    this.lease.unref?.()
    if (this.pending) return this.pending
    try {
      if (!this.child) {
        const script = `$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n${WINDOW_VISIBILITY_CSHARP}\n'@\nwhile ($null -ne [Console]::ReadLine()) { [Console]::WriteLine([PrismWindowVisibility]::Sample(${process.pid}, '${basename(process.execPath).replaceAll("'", "''")}')) }`
        this.child = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
          ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
          { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        this.child.stdout.setEncoding('utf8')
        this.child.stdout.on('data', (text: string) => {
          this.buffer += text
          if (this.buffer.length > 131072) { this.failed = true; this.stop(); return }
          const end = this.buffer.indexOf('\n')
          if (end < 0) return
          const line = this.buffer.slice(0, end); this.buffer = this.buffer.slice(end + 1)
          try {
            const data = JSON.parse(line) as { available?: boolean; minimized?: boolean; target?: WindowRect; covers?: WindowRect[] }
            this.receive?.(data.available && (data.minimized || data.target && Array.isArray(data.covers))
              ? { available: true, minimized: data.minimized === true, coveredRatio: data.minimized ? 1 : coveredWindowRatio(data.target!, data.covers!) }
              : { available: false })
          } catch { this.receive?.({ available: false }) }
        })
        this.child.stderr.resume()
        this.child.stdin.on('error', () => { this.failed = true; this.stop() })
        this.child.once('error', () => { this.failed = true; this.stop() })
        const owner = this.child
        this.child.once('exit', () => { if (this.child === owner) { this.failed = true; this.stop() } })
      }
      const task = new Promise<WindowVisibility>(resolve => {
        const deadline = setTimeout(() => { this.failed = true; this.stop() }, 8000)
        this.receive = sample => { clearTimeout(deadline); this.receive = undefined; resolve(sample) }
        this.child!.stdin.write('sample\n')
      })
      this.pending = task
      void task.finally(() => { if (this.pending === task) this.pending = undefined })
      return task
    } catch { this.failed = true; this.stop(); return Promise.resolve({ available: false }) }
  }

  private stop(): void {
    clearTimeout(this.lease); this.lease = undefined
    const child = this.child; this.child = undefined
    child?.stdin.end(); child?.kill()
    this.receive?.({ available: false }); this.buffer = ''
  }

  dispose(): void { this.disposed = true; this.stop() }
}
