import { describe, expect, it } from 'vitest'
import { readEdgeGeometry, sameEdgeGeometry } from '../../src/shared/edgeGeometry.ts'
import {
  cloneDocument,
  normalizeDocument,
  readDocument,
  sameEdgeContent,
  sameEdgeData,
  writeDocument,
} from '../../src/shared/model.ts'
import type { EdgeGeometry, WorkflowDocument } from '../../src/shared/types.ts'

function document(geometry?: EdgeGeometry): WorkflowDocument {
  return {
    nodes: [],
    edges: [
      {
        id: 'a->b',
        source: 'a',
        target: 'b',
        sourceHandle: null,
        targetHandle: null,
        ...(geometry === undefined ? {} : { data: { geometry } }),
      },
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
  }
}

const geometry: EdgeGeometry = {
  source: { side: 'right', offset: 0.23456789 },
  target: { side: 'top', offset: 0.75 },
  controls: { source: { x: 42.123, y: -10.456 }, target: { x: -12.345, y: 55.555 } },
}

const canonical: EdgeGeometry = {
  source: { side: 'right', offset: 0.23456789 },
  target: { side: 'top', offset: 0.75 },
  controls: { source: { x: 42.12, y: -10.46 }, target: { x: -12.34, y: 55.56 } },
}

describe('readEdgeGeometry', () => {
  it.each([undefined, null, false, 1, 'geometry', [], {}])('忽略非对象或空几何：%j', (raw) => {
    expect(readEdgeGeometry(raw)).toBeUndefined()
  })

  it('只保留已知字段，坐标两位，offset 保留精度', () => {
    expect(
      readEdgeGeometry({
        ...geometry,
        selected: true,
        source: { ...geometry.source, extra: 1 },
        controls: { ...geometry.controls, bend: 2 },
      }),
    ).toEqual(canonical)
  })

  it('允许四条边和单端几何，offset 夹在 0 到 1', () => {
    for (const side of ['left', 'right', 'top', 'bottom']) {
      expect(readEdgeGeometry({ source: { side, offset: -2 } })).toEqual({
        source: { side, offset: 0 },
      })
      expect(readEdgeGeometry({ target: { side, offset: 2 } })).toEqual({
        target: { side, offset: 1 },
      })
    }
  })

  it.each([NaN, Infinity, -Infinity, '0.5', null, undefined])(
    '非法 offset 不丢掉另一端：%j',
    (offset) => {
      expect(
        readEdgeGeometry({ source: { side: 'right', offset }, target: canonical.target }),
      ).toEqual({ target: canonical.target })
    },
  )

  it('未知 side、数组和缺项不算锚点', () => {
    for (const source of [{ side: 'center', offset: 0.5 }, { side: 'left' }, []]) {
      expect(readEdgeGeometry({ source })).toBeUndefined()
    }
  })

  it('controls 必须两点均有有限坐标；无效时仍保留锚点', () => {
    for (const controls of [
      {},
      [],
      { source: { x: 1, y: 2 } },
      { source: { x: 1, y: Infinity }, target: { x: 2, y: 3 } },
      { source: { x: '1', y: 2 }, target: { x: 2, y: 3 } },
      { source: { x: 1, y: 2 }, target: { x: NaN, y: 3 } },
    ]) {
      expect(readEdgeGeometry({ source: canonical.source, controls })).toEqual({
        source: canonical.source,
      })
    }
  })

  it('控制点可单独存在，负零规范为零，极大有限坐标不溢出', () => {
    expect(
      readEdgeGeometry({
        controls: {
          source: { x: -0.001, y: -0 },
          target: { x: Number.MAX_VALUE, y: -Number.MAX_VALUE },
        },
      }),
    ).toEqual({
      controls: {
        source: { x: 0, y: 0 },
        target: { x: Number.MAX_VALUE, y: -Number.MAX_VALUE },
      },
    })
  })

  it('返回新对象且规范化幂等', () => {
    const parsed = readEdgeGeometry(geometry)
    expect(parsed).not.toBe(geometry)
    expect(parsed?.source).not.toBe(geometry.source)
    expect(parsed?.target).not.toBe(geometry.target)
    expect(parsed?.controls).not.toBe(geometry.controls)
    expect(parsed?.controls?.source).not.toBe(geometry.controls?.source)
    expect(parsed?.controls?.target).not.toBe(geometry.controls?.target)
    expect(readEdgeGeometry(parsed)).toEqual(parsed)
  })
})

describe('sameEdgeGeometry', () => {
  it('按规范形比较，空几何等同缺省，不依赖键序', () => {
    expect(sameEdgeGeometry({}, undefined)).toBe(true)
    expect(sameEdgeGeometry(geometry, canonical)).toBe(true)
    expect(
      sameEdgeGeometry(canonical, {
        controls: canonical.controls,
        target: canonical.target,
        source: canonical.source,
      }),
    ).toBe(true)
  })

  it('端点 side、offset 与两个控制点的坐标都参与比较', () => {
    for (const changed of [
      { ...canonical, source: { side: 'left' as const, offset: 0.23456789 } },
      { ...canonical, target: { side: 'top' as const, offset: 0.76 } },
      { ...canonical, controls: { source: { x: 0, y: 1 }, target: { x: 2, y: 3 } } },
      { source: canonical.source },
      undefined,
    ]) {
      expect(sameEdgeGeometry(canonical, changed)).toBe(false)
    }
  })
})

describe('图模型的几何持久化', () => {
  it('读入和写出都走白名单，并保留其他边数据', () => {
    const doc = document()
    const raw = {
      ...doc,
      edges: doc.edges.map((edge) => ({
        ...edge,
        data: {
          when: 'pass',
          label: 'yes',
          handoff: { note: 'result' },
          update: true as const,
          geometry: { ...geometry, runtime: true },
          runtime: true,
        },
      })),
    }
    const normalized = normalizeDocument(raw).document
    const expected = {
      when: 'pass',
      label: 'yes',
      handoff: { note: 'result' },
      update: true,
      geometry: canonical,
    }
    expect(normalized?.edges[0]?.data).toEqual(expected)
    const written = writeDocument(raw)
    expect(JSON.parse(written).edges[0].data).toEqual(expected)
    expect(writeDocument(readDocument(written).document as WorkflowDocument)).toBe(written)
  })

  it('非法和空几何不写出，不影响老文件', () => {
    expect(writeDocument(document({}))).toBe(writeDocument(document()))
    expect(
      normalizeDocument(document({ source: { side: 'right', offset: NaN } })).document,
    ).toEqual(document())
  })

  it('深拷贝不改变原数值，各层引用独立', () => {
    const original = document(geometry)
    const cloned = cloneDocument(original)
    expect(cloned).toEqual(original)
    const copied = cloned.edges[0]?.data?.geometry
    expect(copied).not.toBe(geometry)
    expect(copied?.source).not.toBe(geometry.source)
    expect(copied?.target).not.toBe(geometry.target)
    expect(copied?.controls).not.toBe(geometry.controls)
    expect(copied?.controls?.source).not.toBe(geometry.controls?.source)
    expect(copied?.controls?.target).not.toBe(geometry.controls?.target)
    if (copied?.source !== undefined) copied.source.offset = 1
    if (copied?.controls !== undefined) copied.controls.target.x = 100
    expect(original.edges[0]?.data?.geometry).toEqual(geometry)
  })

  it('sameEdgeData 和 sameEdgeContent 纳入几何比较', () => {
    expect(sameEdgeData({ geometry }, { geometry: canonical })).toBe(true)
    expect(sameEdgeData({ geometry }, undefined)).toBe(false)
    expect(sameEdgeData({ geometry: {} }, undefined)).toBe(true)
    const a = document(geometry).edges[0]
    const b = document().edges[0]
    if (a === undefined || b === undefined) throw new Error('missing fixture')
    expect(sameEdgeContent(a, b)).toBe(false)
  })
})
