/** Density-independent pixel whale artwork shared by the composer and Settings preview. */
import { DEEPY_WHALE_ART_URL } from '../assets/deepy-whale.ts'
import type { DeepyPose } from './deepy-mascot.ts'

/** Presentation state for one complete whale frame in logical canvas pixels. */
export interface DeepyWhaleFrame {
  width: number
  height: number
  pose: DeepyPose
  phase: number
  animated: boolean
  scale?: number
}

/** Own the decoded illustration and discard late load feedback after disposal. */
export class DeepyWhaleArtwork {
  private readonly image: HTMLImageElement
  private disposed = false

  /**
   * @param doc - Canvas owner's document.
   * @param onReady - Invalidate the current frame once decoding finishes.
   */
  constructor(doc: Document, onReady: () => void) {
    this.image = doc.createElement('img')
    this.image.decoding = 'async'
    this.image.onload = () => { if (!this.disposed) onReady() }
    this.image.src = DEEPY_WHALE_ART_URL
  }

  /**
   * Paint a compact pixel whale with restrained pose feedback; sleep has no floating text or symbols.
   * @param context - Density-scaled 2D context, in logical pixels.
   * @param frame - Current native pose and bounded animation phase.
   * @returns Whether decoded artwork was painted.
   */
  paint(context: CanvasRenderingContext2D, frame: DeepyWhaleFrame): boolean {
    if (this.disposed) return false
    context.clearRect(0, 0, frame.width, frame.height)
    if (!this.image.complete || this.image.naturalWidth === 0) return false

    const { pose, animated } = frame
    const phase = animated ? frame.phase * Math.PI / 12 : 0
    const active = pose === 'streaming' || pose === 'thinking' || pose === 'whaleSpout' || pose === 'pet'
    const asleep = pose === 'sleep' || pose === 'loaf'
    const width = Math.min(frame.width - 8, frame.height * 1.45, 80 * (frame.scale ?? 1))
    const height = width / 2
    const bob = animated && active ? Math.sin(phase) * 1.4 : 0
    const lean = pose === 'leanL' || pose === 'thinking' ? -0.055
      : pose === 'leanR' ? 0.055 : asleep ? -0.065 : 0
    const squashed = pose === 'squash' || pose === 'flat'

    context.save()
    context.imageSmoothingEnabled = false
    context.translate(frame.width / 2, frame.height - height / 2 - 4 + bob + (asleep ? 2 : 0))
    context.rotate(lean + (animated && pose === 'pet' ? Math.sin(phase) * 0.045 : 0))
    context.scale(pose === 'turnR' ? -1 : 1, squashed ? 0.88 : pose === 'stretch' ? 1.04 : 1)
    context.globalAlpha = pose === 'peek' ? 0.78 : asleep ? 0.85 : 1
    context.drawImage(this.image, -width / 2, -height / 2, width, height)
    context.restore()

    if (animated && (pose === 'streaming' || pose === 'whaleSpout')) {
      const progress = (frame.phase % 12) / 12
      context.save()
      context.fillStyle = '#72b9ee'
      context.globalAlpha = (1 - progress) * 0.65
      context.beginPath()
      context.ellipse(frame.width / 2 - width * 0.24, frame.height - height * 0.66 - 6 - progress * 10,
        1.15, 1.6, -0.2, 0, Math.PI * 2)
      context.fill()
      context.restore()
    }
    return true
  }

  /** Retire image callbacks and release this painter's decoded-image reference. */
  dispose(): void {
    this.disposed = true
    this.image.onload = null
    this.image.onerror = null
    this.image.removeAttribute('src')
  }
}
