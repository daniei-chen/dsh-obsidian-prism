/** Native lifecycle/content adapter for RMvdesi's GPL physical context vial. */
import vialCore from './upstream-context-vial.cjs'
import { DEEPY_WHALE_ART_URL } from '../assets/deepy-whale.ts'

export interface ContextBottleState {
  fraction: number | null
  maxTokens: number
  motion: string
  critical?: boolean
  isDark: boolean
  accentTone: string
  palette: string
  lightPreset: string
  targetFps: string
  running: boolean
  /** Native system / message / tool token fractions, not estimates of text length. */
  ratios?: readonly [number, number, number] | null
  hoveredSlice?: number
}

/** Preserve the upstream solver/shader; add only the existing Deepy artwork and its spout. */
export function mountContextBottle(canvas: HTMLCanvasElement, getState: () => ContextBottleState) {
  const win = canvas.ownerDocument.defaultView!
  const doc = canvas.ownerDocument
  const image = new win.Image()
  let disposed = false
  let frame = 0
  let lastFrame = 0
  let lastSpout = -1
  let controller: ReturnType<typeof vialCore.mountPhysicalWaterVial> | undefined
  const reducedMedia = win.matchMedia?.('(prefers-reduced-motion:reduce)')
  const reduced = () => getState().motion === 'off' || Boolean(
    doc.documentElement.getAttribute('data-ag-cs-ignore-rm') !== '1' && reducedMedia?.matches,
  )
  const visible = () => doc.visibilityState !== 'hidden'
  // Keep Deepy's drifting/spout cycle while occupied; finish draining before sleeping.
  const animated = () => !reduced() && Boolean(controller && controller.getDebugState().rendererAvailable
    && ((getState().fraction ?? 0) > 0 || !controller.isSettled()))
  const wake = () => {
    if (disposed || !visible() || frame) return
    frame = win.requestAnimationFrame(tick)
  }
  function tick(now: number) {
    frame = 0
    if (disposed || !visible()) { lastFrame = 0; return }
    const fps = getState().targetFps === 'native' ? Infinity : Math.max(1, Number(getState().targetFps) || 60)
    if (lastFrame === 0 || now - lastFrame >= 1000 / fps - .5) {
      controller?.step(lastFrame ? Math.min(.05, (now - lastFrame) / 1000) : .016)
      lastFrame = now
      if (controller) canvas.dataset.renderer = controller.getDebugState().rendererMode
    }
    if (animated()) wake()
  }
  const drawContents = (ctx: CanvasRenderingContext2D, state: { surfaceY: number; time: number; available: boolean; accentTone: string; snapshot: { fill: number } }) => {
    if (!state.available || !image.complete || image.naturalWidth === 0 || state.snapshot.fill <= .01) return
    const time = reduced() ? 0 : state.time
    const drift = Math.sin(time * .9) * 2.4
    const waterDepth = 195 - state.surfaceY
    const width = Math.min(35, Math.max(12, waterDepth * 1.4))
    const height = width / 2
    const whaleY = Math.min(193 - height, Math.max(66, state.surfaceY + 3 + Math.sin(time * 1.2) * 1.2))
    const whaleX = 34 - width / 2 + drift
    ctx.save()
    if (state.accentTone === 'mono') ctx.filter = 'grayscale(1)'
    ctx.imageSmoothingEnabled = false
    ctx.shadowColor = 'rgba(226,246,255,.65)'
    ctx.shadowBlur = 1.6
    ctx.drawImage(image, whaleX, whaleY, width, height)
    ctx.restore()
    if (!reduced() && getState().motion !== 'subtle' && state.snapshot.fill > .08) {
      const phase = time % 7.2
      const amount = Math.max(0, Math.sin(Math.PI * (phase - 4.8) / 1.6))
      if (phase >= 4.8 && phase <= 6.4 && amount > .02) {
        const cycle = Math.floor(time / 7.2)
        if (cycle !== lastSpout) { lastSpout = cycle; controller?.agitate(.34) }
        const x = whaleX + width * .6, y = whaleY + height * .15
        ctx.save(); ctx.globalAlpha = amount * .9
        ctx.strokeStyle = state.accentTone === 'mono' ? '#a1a1aa' : '#8ac9ef'
        ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.beginPath()
        ctx.moveTo(x, y); ctx.quadraticCurveTo(x, y - 11 * amount, x - 4, y - 12 * amount)
        ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 1, y - 9 * amount, x + 4, y - 10 * amount)
        ctx.stroke(); ctx.restore()
      }
    }
  }
  controller = vialCore.mountPhysicalWaterVial(canvas, {
    fill: getState().fraction ?? 0,
    getState: () => {
      const state = getState()
      const available = state.fraction !== null && Number.isFinite(state.fraction)
      return { ...state, available, fill: available ? state.fraction : 0,
        streaming: available && state.running && !reduced(),
        ratios: state.ratios ?? null, hoveredSlice: state.hoveredSlice ?? -1 }
    },
    drawContents, onWake: wake,
  })
  image.onload = () => { if (!disposed) { controller?.wake(); wake() } }
  image.src = DEEPY_WHALE_ART_URL
  if (!reduced() && getState().fraction !== null) controller.agitate(.22)
  const onVisibility = () => {
    if (!visible()) { if (frame) win.cancelAnimationFrame(frame); frame = 0; lastFrame = 0 }
    else { lastFrame = 0; wake() }
  }
  doc.addEventListener('visibilitychange', onVisibility)
  const onMotion = () => { controller?.wake(); lastFrame = 0; wake() }
  reducedMedia?.addEventListener('change', onMotion)
  wake()
  return {
    wake() { if (disposed) return; controller?.wake(); lastFrame = 0; wake() },
    dispose() {
      if (disposed) return
      disposed = true
      if (frame) win.cancelAnimationFrame(frame)
      doc.removeEventListener('visibilitychange', onVisibility)
      reducedMedia?.removeEventListener('change', onMotion)
      image.onload = null
      controller?.dispose(); controller = undefined
      canvas.width = canvas.height = 0
    },
  }
}
