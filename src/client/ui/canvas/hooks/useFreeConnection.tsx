/** 自由端点拖线：按整份文档命中卡片，预览局部更新，松手只提交一次编辑。 */
import { type ReactFlowInstance, ViewportPortal } from '@xyflow/react'
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  idKey,
  isInput,
  isResource,
  isStep,
  isTrigger,
  makeEdgeId,
} from '../../../../shared/model.ts'
import type { EdgeAnchor, Point, WorkflowDocument, WorkflowNode } from '../../../../shared/types.ts'
import { cardRect, type SizeTable } from '../../../model/canvasGeometry.ts'
import { anchorPoint, manualCurve, nearestAnchor } from '../../../model/edgeGeometry.ts'
import { alreadyWritten, type Edit, findEdge, type Selection } from '../../../model/editor.ts'
import { ACCESS_COLOR, WHEN_COLOR } from '../../kit/lineColors.ts'

export interface FreeConnectionActions {
  start(event: React.PointerEvent, nodeId: string): void
}

export const FreeConnectionContext = createContext<FreeConnectionActions | null>(null)

export interface FreeConnectionInput {
  doc: WorkflowDocument
  flow: Pick<ReactFlowInstance, 'screenToFlowPosition'>
  sizes: SizeTable
  onEdit(edit: Edit): void
  onSelect(selection: Selection): void
}

interface Preview {
  from: Point
  to: Point
  geometry: { source: EdgeAnchor; target: EdgeAnchor }
  connected: boolean
  color: string
}

/** 只有预览订阅每帧的位置，画布和所有卡片只在起拖 / 收尾时更新。 */
function previewStore() {
  let value: Preview | null = null
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(next: Preview | null) {
      if (next === value) return
      value = next
      for (const listener of listeners) listener()
    },
  }
}

type PreviewStore = ReturnType<typeof previewStore>

function FreeConnectionPreview({ store }: { store: PreviewStore }): React.JSX.Element {
  const preview = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const path = preview === null ? '' : manualCurve(preview.from, preview.to, preview.geometry).path
  // 整段手势复用这些元素；只改属性，不在 pointermove 上插拔 DOM。
  return (
    <ViewportPortal>
      <svg
        className="nodrag nopan"
        width="1"
        height="1"
        aria-hidden="true"
        data-testid="wl-free-connection-preview"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          overflow: 'visible',
          pointerEvents: 'none',
          zIndex: 1000,
        }}
      >
        <g visibility={preview === null ? 'hidden' : 'visible'} stroke={preview?.color} fill="none">
          <path d={path} strokeWidth={2} strokeDasharray={preview?.connected ? undefined : '6 4'} />
          <circle cx={preview?.from.x ?? 0} cy={preview?.from.y ?? 0} r={5} strokeWidth={2} />
          <circle cx={preview?.to.x ?? 0} cy={preview?.to.y ?? 0} r={5} strokeWidth={2} />
        </g>
      </svg>
    </ViewportPortal>
  )
}

function allowed(source: WorkflowNode, target: WorkflowNode): boolean {
  if (idKey(source.id) === idKey(target.id) || isTrigger(source) || isTrigger(target)) return false
  if (isInput(target)) return false
  return isStep(source) ? isStep(target) || isResource(target) : isStep(target)
}

function lineColor(doc: WorkflowDocument, source: WorkflowNode, target?: WorkflowNode): string {
  if (isInput(source)) return ACCESS_COLOR.ask
  if (isResource(source)) return ACCESS_COLOR.read
  if (target !== undefined && isResource(target)) {
    return alreadyWritten(doc, target.id, source.id) ? ACCESS_COLOR.update : ACCESS_COLOR.produce
  }
  return WHEN_COLOR.always
}

export function useFreeConnection(input: FreeConnectionInput): {
  context: FreeConnectionActions
  preview: React.ReactNode
  dragFrom: string | null
} {
  const latest = useRef(input)
  latest.current = input
  const [store] = useState(previewStore)
  const [dragFrom, setDragFrom] = useState<string | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  // 换图或外部编辑不能把旧手势提交到新文档。
  useEffect(() => {
    stop.current?.()
  }, [input.doc])

  const start = useCallback(
    (event: React.PointerEvent, nodeId: string): void => {
      if (event.button !== 0 || !event.isPrimary) return
      const initial = latest.current
      const source = initial.doc.nodes.find((node) => idKey(node.id) === idKey(nodeId))
      if (source === undefined || isTrigger(source)) return
      event.preventDefault()
      event.stopPropagation()
      stop.current?.()
      const element = event.currentTarget
      const owner = element.ownerDocument.defaultView
      if (owner === null) return
      const pointer = event.pointerId
      const origin = { x: event.clientX, y: event.clientY }
      const sourceAnchor = nearestAnchor(
        cardRect(source, initial.sizes),
        initial.flow.screenToFlowPosition(origin, { snapToGrid: false }),
      )
      let moved = false
      let frame: number | null = null
      let pending: Point | null = null
      let candidate: { target: WorkflowNode; anchor: EdgeAnchor } | null = null
      const update = (point: Point): void => {
        const current = latest.current
        if (current.doc !== initial.doc) return
        const at = current.flow.screenToFlowPosition(point, { snapToGrid: false })
        candidate = null
        // 按整份文档和尺寸表命中；不依赖 React Flow 当前裁剪后挂着的节点。
        for (let i = current.doc.nodes.length - 1; i >= 0; i -= 1) {
          const target = current.doc.nodes[i]
          if (target === undefined) continue
          const box = cardRect(target, current.sizes)
          if (at.x < box.x || at.x > box.x + box.w || at.y < box.y || at.y > box.y + box.h) continue
          if (allowed(source, target)) candidate = { target, anchor: nearestAnchor(box, at) }
          break
        }
        const targetAnchor: EdgeAnchor = candidate?.anchor ?? {
          side:
            sourceAnchor.side === 'left'
              ? 'right'
              : sourceAnchor.side === 'right'
                ? 'left'
                : sourceAnchor.side === 'top'
                  ? 'bottom'
                  : 'top',
          offset: 0.5,
        }
        store.set({
          from: anchorPoint(cardRect(source, current.sizes), sourceAnchor),
          to:
            candidate === null
              ? at
              : anchorPoint(cardRect(candidate.target, current.sizes), candidate.anchor),
          geometry: { source: sourceAnchor, target: targetAnchor },
          connected: candidate !== null,
          color: lineColor(current.doc, source, candidate?.target),
        })
      }
      const cleanup = (): void => {
        owner.removeEventListener('pointermove', move, true)
        owner.removeEventListener('pointerup', finish, true)
        owner.removeEventListener('pointercancel', cancelPointer, true)
        owner.removeEventListener('keydown', key, true)
        owner.removeEventListener('blur', cancel)
        element.removeEventListener('lostpointercapture', cancel)
        if (frame !== null) owner.cancelAnimationFrame(frame)
        frame = null
        if (element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer)
        stop.current = null
        store.set(null)
        setDragFrom(null)
      }
      const cancel = (): void => cleanup()
      const cancelPointer = (next: PointerEvent): void => {
        if (next.pointerId === pointer) cancel()
      }
      const move = (next: PointerEvent): void => {
        if (next.pointerId !== pointer) return
        next.preventDefault()
        next.stopPropagation()
        moved ||= Math.hypot(next.clientX - origin.x, next.clientY - origin.y) >= 4
        if (!moved) return
        pending = { x: next.clientX, y: next.clientY }
        if (frame === null)
          frame = owner.requestAnimationFrame(() => {
            frame = null
            if (pending !== null) update(pending)
          })
      }
      const finish = (next: PointerEvent): void => {
        if (next.pointerId !== pointer) return
        next.preventDefault()
        next.stopPropagation()
        // 快速拖放可能还没来得及画第一帧，仍按松手位置算一次。
        moved ||= Math.hypot(next.clientX - origin.x, next.clientY - origin.y) >= 4
        if (moved) update({ x: next.clientX, y: next.clientY })
        const chosen = candidate
        cleanup()
        if (!moved || chosen === null || latest.current.doc !== initial.doc) return
        const edgeId = makeEdgeId(source.id, chosen.target.id)
        if (findEdge(initial.doc, edgeId) === undefined) {
          latest.current.onEdit({
            type: 'connect',
            source: source.id,
            target: chosen.target.id,
            geometry: { source: sourceAnchor, target: chosen.anchor },
          })
        }
        latest.current.onSelect({ kind: 'edge', id: edgeId })
      }
      const key = (next: KeyboardEvent): void => {
        if (next.key !== 'Escape') return
        next.preventDefault()
        next.stopPropagation()
        cancel()
      }
      stop.current = cancel
      owner.addEventListener('pointermove', move, { capture: true, passive: false })
      owner.addEventListener('pointerup', finish, true)
      owner.addEventListener('pointercancel', cancelPointer, true)
      owner.addEventListener('keydown', key, true)
      owner.addEventListener('blur', cancel)
      element.addEventListener('lostpointercapture', cancel)
      try {
        element.setPointerCapture(pointer)
      } catch {
        // 合成事件或指针已结束时没有可捕获的 pointer；窗口监听仍能完成 / 取消手势。
      }
      setDragFrom(source.id)
    },
    [store],
  )
  const context = useMemo(() => ({ start }), [start])
  const preview = useMemo(() => <FreeConnectionPreview store={store} />, [store])
  return { context, preview, dragFrom }
}
