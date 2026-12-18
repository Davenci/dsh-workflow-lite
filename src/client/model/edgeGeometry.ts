/**
 * dsh-workflow-lite — 手动连线的纯几何：沿卡片边定位端点、投影拖拽点、生成三次贝塞尔。
 *
 * 坐标始终是画布坐标；控制点保存为相对各自端点的向量，挪卡片时无需改写。
 * 不读 React Flow、不选自动走法、不参与编辑状态，供画线、拖拽和裁剪共用。
 *
 * @module @xiaoso/dsh-workflow-lite/client/model/edgeGeometry
 */

import type { EdgeAnchor, EdgeGeometry, Point } from '../../shared/types.ts'

type Side = EdgeAnchor['side']
type Rect = { x: number; y: number; w: number; h: number }

/** 卡片外法向；终点控制点同样在卡片外，曲线最后一段朝卡片走。 */
const NORMAL: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}

const clamp = (value: number): number => Math.max(0, Math.min(1, value))

/** SVG 保留三位小数并去掉尾零、负零；计算点保留原精度，避免拖拽累积误差。 */
const coordinate = (value: number): string => String(Number(value.toFixed(3)))

/** 上下边从左到右、左右边从上到下；offset 在卡片缩放后仍定位同一比例。 */
export function anchorPoint(rect: Rect, anchor: EdgeAnchor): Point {
  const at = clamp(anchor.offset)
  switch (anchor.side) {
    case 'left':
      return { x: rect.x, y: rect.y + rect.h * at }
    case 'right':
      return { x: rect.x + rect.w, y: rect.y + rect.h * at }
    case 'top':
      return { x: rect.x + rect.w * at, y: rect.y }
    case 'bottom':
      return { x: rect.x + rect.w * at, y: rect.y + rect.h }
  }
}

/** 投影到最近边；角点等距时稳定地按左、右、上、下选，零尺寸卡片也不会产生 NaN。 */
export function nearestAnchor(rect: Rect, point: Point): EdgeAnchor {
  const vertical = rect.h > 0 ? clamp((point.y - rect.y) / rect.h) : 0
  const horizontal = rect.w > 0 ? clamp((point.x - rect.x) / rect.w) : 0
  const candidates: EdgeAnchor[] = [
    { side: 'left', offset: vertical },
    { side: 'right', offset: vertical },
    { side: 'top', offset: horizontal },
    { side: 'bottom', offset: horizontal },
  ]
  let nearest = candidates[0] as EdgeAnchor
  let distance = Infinity
  for (const candidate of candidates) {
    const at = anchorPoint(rect, candidate)
    const next = (at.x - point.x) ** 2 + (at.y - point.y) ** 2
    if (next < distance) {
      nearest = candidate
      distance = next
    }
  }
  return nearest
}

export interface ManualCurve {
  path: string
  label: Point
  sourceControl: Point
  targetControl: Point
}

/**
 * 端点已由调用方按卡片尺寸定位。给了 controls 就原样使用相对向量；否则沿指定边外法向伸出。
 * 自动控制臂限在 40–240，短线保持可编辑的弧度、长线不把控制柄伸到很远。
 */
export function manualCurve(
  source: Point,
  target: Point,
  geometry: EdgeGeometry,
  sourceSide: Side = 'right',
  targetSide: Side = 'left',
): ManualCurve {
  const reach = Math.max(
    40,
    Math.min(240, Math.hypot(target.x - source.x, target.y - source.y) * 0.4),
  )
  const sourceNormal = NORMAL[geometry.source?.side ?? sourceSide]
  const targetNormal = NORMAL[geometry.target?.side ?? targetSide]
  const from = geometry.controls?.source ?? { x: sourceNormal.x * reach, y: sourceNormal.y * reach }
  const to = geometry.controls?.target ?? { x: targetNormal.x * reach, y: targetNormal.y * reach }
  const sourceControl = { x: source.x + from.x, y: source.y + from.y }
  const targetControl = { x: target.x + to.x, y: target.y + to.y }
  return {
    path: `M ${coordinate(source.x)} ${coordinate(source.y)} C ${coordinate(sourceControl.x)} ${coordinate(sourceControl.y)} ${coordinate(targetControl.x)} ${coordinate(targetControl.y)} ${coordinate(target.x)} ${coordinate(target.y)}`,
    // 三次贝塞尔 B(1/2)，不是端点连线的中点：标签随用户拉出的弧线走。
    label: {
      x: (source.x + 3 * sourceControl.x + 3 * targetControl.x + target.x) / 8,
      y: (source.y + 3 * sourceControl.y + 3 * targetControl.y + target.y) / 8,
    },
    sourceControl,
    targetControl,
  }
}

/** 控制点凸包的保守外框，必定覆盖整段曲线；给裁剪用，不必逐帧求导数极值。 */
export function curveBounds(
  source: Point,
  target: Point,
  curve: Pick<ManualCurve, 'sourceControl' | 'targetControl'>,
): Rect {
  const points = [source, curve.sourceControl, curve.targetControl, target]
  const left = Math.min(...points.map((point) => point.x))
  const top = Math.min(...points.map((point) => point.y))
  return {
    x: left,
    y: top,
    w: Math.max(...points.map((point) => point.x)) - left,
    h: Math.max(...points.map((point) => point.y)) - top,
  }
}
