/** React lifetime for the retained upstream physical water renderer. */
import { useEffect, useRef } from 'react'
import { mountContextBottle, type ContextBottleState } from '../runtime/context-bottle.ts'
import css from './ContextBottle.module.css'

export function ContextBottle(props: ContextBottleState) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef(props)
  latest.current = props
  const controller = useRef<ReturnType<typeof mountContextBottle>>()
  const still = props.motion === 'off'
  useEffect(() => {
    if (!canvas.current) return
    controller.current = mountContextBottle(canvas.current, () => latest.current)
    return () => { controller.current?.dispose(); controller.current = undefined }
  }, [still])
  useEffect(() => { controller.current?.wake() }, [props])
  return <div className={css.bottle} data-prism-context-bottle="" data-level={props.fraction ?? 'unknown'} data-motion={props.motion}>
    <canvas ref={canvas} width="96" height="220" aria-hidden="true" data-prism-upstream-water="" />
  </div>
}
