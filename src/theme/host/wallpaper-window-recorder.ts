// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi (https://github.com/RMvdesi/obsidian-prism).
// Adapted from src/daemon/wallpaper-we-recorder.mjs at
// 6a8919dd41ee5db907692d79cbf7094f18787456. The Host owns the preview title,
// the temporary file, and the settings transaction that publishes the result.
import { spawn } from 'node:child_process'
import path from 'node:path'

export function captureSceneWindow(ffmpeg: string, title: string, output: string, seconds: number,
  signal: AbortSignal, onProgress: (progress: number) => void,
): Promise<boolean> {
  if (signal.aborted || !/^PrismScene_[a-f0-9]{32}$/.test(title)) return Promise.resolve(false)
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout((seconds + 15) * 1000)])
  return new Promise<boolean>(resolve => {
    const child = spawn(ffmpeg, [
      '-n', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:2',
      '-f', 'gdigrab', '-framerate', '60', '-draw_mouse', '0', '-i', 'title=' + title,
      '-t', String(seconds), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', output,
    ], { cwd: path.dirname(ffmpeg), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal: lifetime })
    let pending = ''
    let reported = 0
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      if (lifetime.aborted) return
      const rows = (pending + chunk).split(/\r?\n/)
      pending = (rows.pop() ?? '').slice(-1024)
      for (const row of rows) {
        const timestamp = /^out_time_us=(\d+)$/.exec(row)
        if (!timestamp) continue
        const progress = Math.min(99, Math.floor(Number(timestamp[1]) / (seconds * 10_000)))
        if (progress > reported) { reported = progress; onProgress(progress) }
      }
    })
    child.once('error', () => { /* Wait for close before the Host removes the output. */ })
    child.once('close', code => resolve(code === 0 && !lifetime.aborted))
  }).catch(() => false)
}
