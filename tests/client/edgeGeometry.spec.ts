/** 手动曲线只算几何：端点投影、控制向量跟随、标签与裁剪边界。 */

import { describe, expect, it } from 'vitest'
import {
  anchorPoint,
  curveBounds,
  manualCurve,
  nearestAnchor,
} from '../../src/client/model/edgeGeometry.ts'
import type { EdgeAnchor, EdgeGeometry, Point } from '../../src/shared/types.ts'

const rect = { x: 10, y: 20, w: 200, h: 100 }

describe('anchorPoint', () => {
  it.each([
    [
      { side: 'left', offset: 0.25 },
      { x: 10, y: 45 },
    ],
    [
      { side: 'right', offset: 0.75 },
      { x: 210, y: 95 },
    ],
    [
      { side: 'top', offset: 0.25 },
      { x: 60, y: 20 },
    ],
    [
      { side: 'bottom', offset: 0.75 },
      { x: 160, y: 120 },
    ],
  ] satisfies [EdgeAnchor, Point][])('按边与比例定位 %j', (anchor, expected) => {
    expect(anchorPoint(rect, anchor)).toEqual(expected)
  })

  it('沿边比例随卡片尺寸变化，并把越界比例夹在边上', () => {
    expect(anchorPoint({ ...rect, w: 400 }, { side: 'top', offset: 0.25 })).toEqual({
      x: 110,
      y: 20,
    })
    expect(anchorPoint(rect, { side: 'bottom', offset: -1 })).toEqual({ x: 10, y: 120 })
    expect(anchorPoint(rect, { side: 'right', offset: 2 })).toEqual({ x: 210, y: 120 })
  })
})

describe('nearestAnchor', () => {
  it.each([
    [
      { x: -20, y: 45 },
      { side: 'left', offset: 0.25 },
    ],
    [
      { x: 240, y: 95 },
      { side: 'right', offset: 0.75 },
    ],
    [
      { x: 60, y: -30 },
      { side: 'top', offset: 0.25 },
    ],
    [
      { x: 160, y: 150 },
      { side: 'bottom', offset: 0.75 },
    ],
    [
      { x: 60, y: 22 },
      { side: 'top', offset: 0.25 },
    ],
  ] satisfies [Point, EdgeAnchor][])('把 %j 投影到最近边', (point, expected) => {
    expect(nearestAnchor(rect, point)).toEqual(expected)
  })

  it('角点投影钳位，等距选择稳定，零尺寸没有除零', () => {
    expect(nearestAnchor(rect, { x: -20, y: -30 })).toEqual({ side: 'left', offset: 0 })
    expect(nearestAnchor(rect, { x: 250, y: 140 })).toEqual({ side: 'right', offset: 1 })
    expect(nearestAnchor({ x: 0, y: 0, w: 100, h: 100 }, { x: 50, y: 50 })).toEqual({
      side: 'left',
      offset: 0.5,
    })
    expect(nearestAnchor({ x: 4, y: 5, w: 0, h: 0 }, { x: 10, y: 20 })).toEqual({
      side: 'left',
      offset: 0,
    })
  })
})

describe('manualCurve', () => {
  it('路径保留三位小数、去掉浮点尾数与负零，计算点保留精度', () => {
    const source = { x: 0.1 + 0.2, y: -0.00001 }
    const target = { x: 123.456789, y: 12.345678 }
    const curve = manualCurve(source, target, {
      controls: { source: { x: 1 / 3, y: -0 }, target: { x: -1 / 3, y: 1 / 7 } },
    })
    expect(curve.path).toBe('M 0.3 0 C 0.633 0 123.123 12.489 123.457 12.346')
    expect(curve.sourceControl.x).toBe(source.x + 1 / 3)
    expect(curve.label.x).toBe(
      (source.x + 3 * curve.sourceControl.x + 3 * curve.targetControl.x + target.x) / 8,
    )
  })

  it.each([
    ['left', { x: -80, y: 0 }],
    ['right', { x: 80, y: 0 }],
    ['top', { x: 0, y: -80 }],
    ['bottom', { x: 0, y: 80 }],
  ] satisfies [EdgeAnchor['side'], Point][])('两端控制点沿 %s 边外法向', (side, vector) => {
    const source = { x: 20, y: 30 }
    const target = { x: 220, y: 30 }
    const curve = manualCurve(source, target, {}, side, side)
    expect(curve.sourceControl).toEqual({ x: source.x + vector.x, y: source.y + vector.y })
    expect(curve.targetControl).toEqual({ x: target.x + vector.x, y: target.y + vector.y })
  })

  it('显式控制向量按各自端点换算，标签取曲线半程', () => {
    const source = { x: 10, y: 20 }
    const target = { x: 210, y: 120 }
    const geometry: EdgeGeometry = {
      controls: { source: { x: 40, y: -80 }, target: { x: -60, y: 20 } },
    }
    const before = structuredClone(geometry)
    const curve = manualCurve(source, target, geometry)
    expect(curve).toEqual({
      sourceControl: { x: 50, y: -60 },
      targetControl: { x: 150, y: 140 },
      path: 'M 10 20 C 50 -60 150 140 210 120',
      label: { x: 102.5, y: 47.5 },
    })
    expect(geometry).toEqual(before)
  })

  it('只移动一端只带走对应控制点，两端平移保持形状', () => {
    const geometry: EdgeGeometry = {
      controls: { source: { x: 20, y: -30 }, target: { x: -40, y: 50 } },
    }
    const before = manualCurve({ x: 0, y: 0 }, { x: 100, y: 100 }, geometry)
    const moved = manualCurve({ x: 30, y: 50 }, { x: 100, y: 100 }, geometry)
    expect(moved.sourceControl).toEqual({ x: 50, y: 20 })
    expect(moved.targetControl).toEqual(before.targetControl)
    const translated = manualCurve({ x: 30, y: 50 }, { x: 130, y: 150 }, geometry)
    expect(translated.label).toEqual({ x: before.label.x + 30, y: before.label.y + 50 })
    expect(translated.targetControl).toEqual({
      x: before.targetControl.x + 30,
      y: before.targetControl.y + 50,
    })
  })

  it('缺省控制点沿端点外法向，显式端点边优先于回退边', () => {
    const defaults = manualCurve({ x: 0, y: 0 }, { x: 200, y: 0 }, {})
    expect(defaults.sourceControl).toEqual({ x: 80, y: 0 })
    expect(defaults.targetControl).toEqual({ x: 120, y: 0 })
    const vertical = manualCurve(
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { source: { side: 'bottom', offset: 0.5 }, target: { side: 'top', offset: 0.5 } },
      'left',
      'right',
    )
    expect(vertical.sourceControl).toEqual({ x: 0, y: 80 })
    expect(vertical.targetControl).toEqual({ x: 200, y: -80 })
    const fallback = manualCurve({ x: 0, y: 0 }, { x: 200, y: 0 }, {}, 'top', 'bottom')
    expect(fallback.sourceControl).toEqual({ x: 0, y: -80 })
    expect(fallback.targetControl).toEqual({ x: 200, y: 80 })
  })

  it('零向量是有效控制点，重叠端点及很远的端点仍有有限控制臂', () => {
    const straight = manualCurve(
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { controls: { source: { x: 0, y: 0 }, target: { x: 0, y: 0 } } },
    )
    expect(straight.sourceControl).toEqual({ x: 0, y: 0 })
    expect(straight.targetControl).toEqual({ x: 200, y: 0 })
    const overlap = manualCurve({ x: 10, y: 20 }, { x: 10, y: 20 }, {})
    expect(overlap.sourceControl).toEqual({ x: 50, y: 20 })
    expect(overlap.targetControl).toEqual({ x: -30, y: 20 })
    expect(overlap.label).toEqual({ x: 10, y: 20 })
    const far = manualCurve({ x: 0, y: 0 }, { x: 10000, y: 0 }, {})
    expect(far.sourceControl.x).toBe(240)
    expect(far.targetControl.x).toBe(9760)
  })
})

describe('curveBounds', () => {
  it('包括超出端点框的控制点与每个采样点，允许裁剪保守多挂', () => {
    const source = { x: 0, y: 10 }
    const target = { x: 100, y: 50 }
    const curve = manualCurve(source, target, {
      controls: { source: { x: -100, y: -200 }, target: { x: 300, y: 400 } },
    })
    const bounds = curveBounds(source, target, curve)
    expect(bounds).toEqual({ x: -100, y: -190, w: 500, h: 640 })
    for (let i = 0; i <= 100; i += 1) {
      const t = i / 100
      const u = 1 - t
      for (const axis of ['x', 'y'] as const) {
        const value =
          u ** 3 * source[axis] +
          3 * u ** 2 * t * curve.sourceControl[axis] +
          3 * u * t ** 2 * curve.targetControl[axis] +
          t ** 3 * target[axis]
        const min = bounds[axis]
        const max = min + (axis === 'x' ? bounds.w : bounds.h)
        expect(value).toBeGreaterThanOrEqual(min - 1e-9)
        expect(value).toBeLessThanOrEqual(max + 1e-9)
      }
    }
  })
})
