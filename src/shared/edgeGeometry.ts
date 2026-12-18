/** 连线几何的规范化与比较；纯数据层，不依赖画布。 */
import { COORD_DECIMALS } from './limits.ts'
import type { EdgeAnchor, EdgeGeometry, Point } from './types.ts'

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function coordinate(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const factor = 10 ** COORD_DECIMALS
  const rounded =
    Math.abs(value) > Number.MAX_VALUE / factor ? value : Math.round(value * factor) / factor
  return rounded === 0 ? 0 : rounded
}

function anchor(value: unknown): EdgeAnchor | undefined {
  if (!object(value)) return undefined
  const side = value.side
  if (side !== 'left' && side !== 'right' && side !== 'top' && side !== 'bottom') return undefined
  if (typeof value.offset !== 'number' || !Number.isFinite(value.offset)) return undefined
  return { side, offset: Math.max(0, Math.min(1, value.offset)) }
}

function point(value: unknown): Point | undefined {
  if (!object(value)) return undefined
  const x = coordinate(value.x)
  const y = coordinate(value.y)
  return x === undefined || y === undefined ? undefined : { x, y }
}

/** 未知或不完整的子项略过；空几何回到自动走线。返回值不共享输入对象。 */
export function readEdgeGeometry(value: unknown): EdgeGeometry | undefined {
  if (!object(value)) return undefined
  const source = anchor(value.source)
  const target = anchor(value.target)
  const a = object(value.controls) ? point(value.controls.source) : undefined
  const b = object(value.controls) ? point(value.controls.target) : undefined
  const controls = a === undefined || b === undefined ? undefined : { source: a, target: b }
  if (source === undefined && target === undefined && controls === undefined) return undefined
  return {
    ...(source === undefined ? {} : { source }),
    ...(target === undefined ? {} : { target }),
    ...(controls === undefined ? {} : { controls }),
  }
}

/** 按写盘的规范形式比较，空对象与缺省相同。 */
export function sameEdgeGeometry(
  a: EdgeGeometry | undefined,
  b: EdgeGeometry | undefined,
): boolean {
  return JSON.stringify(readEdgeGeometry(a)) === JSON.stringify(readEdgeGeometry(b))
}
