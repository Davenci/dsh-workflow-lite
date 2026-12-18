/** Local drag preview: only the active edge redraws; release commits one undo step. */
import { useReactFlow } from '@xyflow/react'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { EdgeGeometry, Point } from '../../../../shared/types.ts'
import { anchorPoint, manualCurve, nearestAnchor } from '../../../model/edgeGeometry.ts'
import type { EdgeEditing } from '../types.ts'
import css from './edgeGeometryEditor.module.css'
import { OnLabels } from './LabelLayer.tsx'

export const EdgeGeometryCommit = createContext<
  (id: string, geometry: EdgeGeometry | undefined) => void
>(() => {})
type Grip = 'source' | 'target' | 'sourceControl' | 'targetControl' | 'curve'

export function useEdgeGeometry(
  id: string,
  editing: EdgeEditing | undefined,
  source: Point,
  target: Point,
  automaticMid: Point,
) {
  const flow = useReactFlow()
  const commit = useContext(EdgeGeometryCommit)
  const [draft, setDraft] = useState<EdgeGeometry | null>(null)
  const cleanup = useRef<(() => void) | null>(null)
  const current = useRef({ editing, source, target, automaticMid })
  current.current = { editing, source, target, automaticMid }
  useEffect(() => {
    setDraft(null)
    cleanup.current?.()
  }, [
    commit,
    editing?.geometry,
    editing?.sourceRect.x,
    editing?.sourceRect.y,
    editing?.sourceRect.w,
    editing?.sourceRect.h,
    editing?.targetRect.x,
    editing?.targetRect.y,
    editing?.targetRect.w,
    editing?.targetRect.h,
  ])
  useEffect(() => () => cleanup.current?.(), [])
  const geometry = draft ?? editing?.geometry
  const from =
    geometry !== undefined && editing !== undefined
      ? anchorPoint(editing.sourceRect, geometry.source ?? editing.sourceAnchor)
      : source
  const to =
    geometry !== undefined && editing !== undefined
      ? anchorPoint(editing.targetRect, geometry.target ?? editing.targetAnchor)
      : target
  const curve = manualCurve(
    from,
    to,
    geometry ?? {},
    editing?.sourceAnchor.side,
    editing?.targetAnchor.side,
  )
  const start = useCallback(
    (event: React.PointerEvent, grip: Grip) => {
      if (event.button !== 0 || current.current.editing === undefined) return
      event.preventDefault()
      event.stopPropagation()
      cleanup.current?.()
      const info = current.current.editing
      const initial: EdgeGeometry = {
        ...info.geometry,
        source: info.geometry?.source ?? info.sourceAnchor,
        target: info.geometry?.target ?? info.targetAnchor,
      }
      const a = anchorPoint(info.sourceRect, initial.source ?? info.sourceAnchor)
      const b = anchorPoint(info.targetRect, initial.target ?? info.targetAnchor)
      const initialCurve = manualCurve(a, b, initial)
      const shift =
        info.geometry === undefined
          ? {
              x: (current.current.automaticMid.x - initialCurve.label.x) / 0.75,
              y: (current.current.automaticMid.y - initialCurve.label.y) / 0.75,
            }
          : { x: 0, y: 0 }
      const controls = initial.controls ?? {
        source: {
          x: initialCurve.sourceControl.x - a.x + shift.x,
          y: initialCurve.sourceControl.y - a.y + shift.y,
        },
        target: {
          x: initialCurve.targetControl.x - b.x + shift.x,
          y: initialCurve.targetControl.y - b.y + shift.y,
        },
      }
      const origin = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
      const pointer = event.pointerId
      const element = event.currentTarget
      element.setPointerCapture(pointer)
      let next: EdgeGeometry = initial
      let moved = false
      let frame = 0
      const move = (e: PointerEvent) => {
        if (e.pointerId !== pointer) return
        const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
        const dx = at.x - origin.x,
          dy = at.y - origin.y
        if (!moved && Math.hypot(dx, dy) < 2) return
        moved = true
        if (grip === 'source' || grip === 'target') {
          next = {
            ...initial,
            [grip]: nearestAnchor(grip === 'source' ? info.sourceRect : info.targetRect, at),
          }
        } else {
          const nextControls = { source: { ...controls.source }, target: { ...controls.target } }
          if (grip === 'curve') {
            nextControls.source = {
              x: controls.source.x + dx / 0.75,
              y: controls.source.y + dy / 0.75,
            }
            nextControls.target = {
              x: controls.target.x + dx / 0.75,
              y: controls.target.y + dy / 0.75,
            }
          } else {
            const end = grip === 'sourceControl' ? 'source' : 'target'
            nextControls[end] = { x: controls[end].x + dx, y: controls[end].y + dy }
          }
          next = { ...initial, controls: nextControls }
        }
        if (!frame)
          frame = requestAnimationFrame(() => {
            frame = 0
            setDraft(next)
          })
      }
      const clear = () => {
        cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        window.removeEventListener('keydown', key, true)
        window.removeEventListener('blur', cancel)
        element.removeEventListener('lostpointercapture', cancel)
        if (element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer)
        cleanup.current = null
      }
      const up = (e: PointerEvent) => {
        if (e.pointerId !== pointer) return
        move(e)
        clear()
        if (moved) commit(id, next)
        setDraft(null)
      }
      const cancel = () => {
        clear()
        setDraft(null)
      }
      const key = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
      }
      cleanup.current = clear
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
      window.addEventListener('keydown', key, true)
      window.addEventListener('blur', cancel)
      element.addEventListener('lostpointercapture', cancel)
    },
    [flow, id, commit],
  )
  return {
    from,
    to,
    curve,
    midpoint: geometry === undefined ? automaticMid : curve.label,
    manual: geometry !== undefined,
    start,
    reset: () => commit(id, undefined),
  }
}

export function EdgeGeometryEditor({
  id,
  editing,
  selected,
  model,
  label,
}: {
  id: string
  editing: EdgeEditing | undefined
  selected: boolean
  model: ReturnType<typeof useEdgeGeometry>
  label: Point
}): React.JSX.Element | null {
  if (editing === undefined) return null
  const { curve, from, to, start } = model
  const grips: { id: Grip; point: Point; label: string }[] = [
    { id: 'source', point: from, label: editing.t('edge.moveSource') },
    { id: 'target', point: to, label: editing.t('edge.moveTarget') },
    { id: 'sourceControl', point: curve.sourceControl, label: editing.t('edge.moveControl') },
    { id: 'targetControl', point: curve.targetControl, label: editing.t('edge.moveControl') },
    { id: 'curve', point: model.midpoint, label: editing.t('edge.moveCurve') },
  ]
  return (
    <OnLabels>
      <svg
        className={`${css.overlay} nodrag nopan`}
        width="1"
        height="1"
        aria-hidden={!selected}
        style={{ visibility: selected ? 'visible' : 'hidden' }}
      >
        <title>{editing.t('edge.editHint')}</title>
        <line
          x1={from.x}
          y1={from.y}
          x2={curve.sourceControl.x}
          y2={curve.sourceControl.y}
          className={css.guide}
          visibility={model.manual ? 'visible' : 'hidden'}
        />
        <line
          x1={to.x}
          y1={to.y}
          x2={curve.targetControl.x}
          y2={curve.targetControl.y}
          className={css.guide}
          visibility={model.manual ? 'visible' : 'hidden'}
        />
        {grips.map((grip) => (
          <circle
            key={grip.id}
            cx={grip.point.x}
            cy={grip.point.y}
            r={grip.id === 'curve' ? 7 : 6}
            className={css.grip}
            data-testid={`wl-edge-${grip.id}`}
            visibility={
              !model.manual && (grip.id === 'sourceControl' || grip.id === 'targetControl')
                ? 'hidden'
                : 'visible'
            }
            data-grip={grip.id}
            data-edge={id}
            aria-label={grip.label}
            onPointerDown={(event) => start(event, grip.id)}
          >
            <title>{grip.label}</title>
          </circle>
        ))}
      </svg>
      <div
        className={`${css.toolbar} nodrag nopan`}
        style={{
          visibility: selected ? 'visible' : 'hidden',
          transform: `translate(-50%, 0) translate(${label.x}px, ${label.y + 36}px)`,
        }}
      >
        <span>{editing.t('edge.editHint')}</span>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            model.reset()
          }}
          data-testid="wl-edge-reset"
        >
          {editing.t('edge.auto')}
        </button>
      </div>
    </OnLabels>
  )
}
