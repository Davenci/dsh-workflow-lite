import { describe, expect, it } from 'vitest'
import { initialState, isDirty, reduce } from '../../src/client/model/editor.ts'
import { readEdgeGeometry } from '../../src/shared/edgeGeometry.ts'
import type {
  EdgeData,
  EdgeGeometry,
  WorkflowDocument,
  WorkflowEdge,
} from '../../src/shared/types.ts'

function edge(data?: EdgeData): WorkflowEdge {
  return {
    id: 'a->b',
    source: 'a',
    target: 'b',
    sourceHandle: null,
    targetHandle: null,
    ...(data === undefined ? {} : { data }),
  }
}

function loaded(edges: WorkflowEdge[] = []) {
  const doc: WorkflowDocument = {
    nodes: ['a', 'b'].map((id) => ({
      id,
      type: 'wfNode',
      position: { x: 100, y: 100 },
      data: { prompt: id },
    })),
    edges,
    viewport: { x: 0, y: 0, zoom: 1 },
  }
  return reduce(initialState, { type: 'loaded', name: 'g', doc, baseHash: 'h', problems: [] })
}

function geometry(): EdgeGeometry {
  return {
    source: { side: 'bottom', offset: 0.123456 },
    target: { side: 'left', offset: 0.7 },
    controls: { source: { x: 45.123, y: 60.789 }, target: { x: -20.123, y: 15.555 } },
  }
}

describe('connect geometry', () => {
  it('连接时保存规范化几何，沿用边身份并可撤销重做', () => {
    const before = loaded()
    const input = geometry()
    const connected = reduce(before, {
      type: 'connect',
      source: 'A',
      target: 'b',
      when: 'pass',
      geometry: input,
    })
    const connectedEdge = connected.doc?.edges[0]
    expect(connectedEdge?.id).toBe('a->b#pass')
    expect(connectedEdge?.data).toEqual({ when: 'pass', geometry: readEdgeGeometry(input) })
    expect(connected.selection).toEqual({ kind: 'edge', id: 'a->b#pass' })
    expect(isDirty(connected)).toBe(true)
    expect(connected.past).toHaveLength(1)
    const undo = reduce(connected, { type: 'undo' })
    expect(undo.doc).toBe(before.doc)
    expect(reduce(undo, { type: 'redo' }).doc).toBe(connected.doc)
    if (input.controls !== undefined) input.controls.source.x = 999
    expect(connectedEdge?.data?.geometry?.controls?.source.x).toBe(45.12)
  })

  it('缺省或空几何不制造空 data；重复连接即使几何不同也不改边', () => {
    const before = loaded()
    const plain = reduce(before, { type: 'connect', source: 'a', target: 'b', geometry: {} })
    expect(plain.doc?.edges).toEqual([edge()])
    expect(reduce(plain, { type: 'connect', source: 'a', target: 'b', geometry: geometry() })).toBe(
      plain,
    )
  })
})

describe('setEdgeGeometry', () => {
  it('完整替换，不丢失条件、标签、交接、更新方式，也不改变选中', () => {
    const kept: EdgeData = { when: 'pass', label: 'yes', handoff: { note: 'use it' }, update: true }
    const before = reduce(loaded([edge(kept)]), {
      type: 'select',
      selection: { kind: 'edge', id: 'a->b' },
    })
    const input = geometry()
    const after = reduce(before, { type: 'setEdgeGeometry', id: 'a->b', geometry: input })
    expect(after.doc?.edges[0]?.data).toEqual({ ...kept, geometry: readEdgeGeometry(input) })
    expect(after.doc?.nodes).toBe(before.doc?.nodes)
    expect(after.selection).toBe(before.selection)
    expect(after.past).toHaveLength(1)
    expect(after.rev).toBe(before.rev + 1)
    expect(before.doc?.edges[0]?.data).toEqual(kept)
    if (input.source !== undefined) input.source.offset = 1
    expect(after.doc?.edges[0]?.data?.geometry?.source?.offset).toBe(0.123456)
    const replaced = reduce(after, {
      type: 'setEdgeGeometry',
      id: 'a->b',
      geometry: { target: { side: 'top', offset: 0.5 } },
    })
    expect(replaced.doc?.edges[0]?.data?.geometry).toEqual({ target: { side: 'top', offset: 0.5 } })
    expect(replaced.past).toHaveLength(2)
    expect(reduce(replaced, { type: 'undo' }).doc).toBe(after.doc)
    expect(reduce(reduce(replaced, { type: 'undo' }), { type: 'redo' }).doc).toBe(replaced.doc)
  })

  it('规范化后等值和不存在的 id 不新增 revision、历史，也不丢重做', () => {
    const before = loaded([edge({ geometry: readEdgeGeometry(geometry()) })])
    const changed = reduce(before, { type: 'setEdgeGeometry', id: 'a->b', geometry: undefined })
    const undone = reduce(changed, { type: 'undo' })
    expect(undone.future).toHaveLength(1)
    expect(reduce(undone, { type: 'setEdgeGeometry', id: 'a->b', geometry: geometry() })).toBe(
      undone,
    )
    expect(reduce(undone, { type: 'setEdgeGeometry', id: 'missing', geometry: geometry() })).toBe(
      undone,
    )
  })

  it('清除最后一项时删除 data；保留其他 data；清空可撤销', () => {
    const before = loaded([edge({ geometry: geometry() })])
    const cleared = reduce(before, { type: 'setEdgeGeometry', id: 'a->b', geometry: undefined })
    expect(cleared.doc?.edges).toEqual([edge()])
    expect(cleared.doc?.edges[0]).not.toHaveProperty('data')
    expect(reduce(cleared, { type: 'undo' }).doc).toBe(before.doc)
    expect(reduce(cleared, { type: 'setEdgeGeometry', id: 'a->b', geometry: {} })).toBe(cleared)
    const withLabel = reduce(loaded([edge({ label: 'kept', geometry: geometry() })]), {
      type: 'setEdgeGeometry',
      id: 'a->b',
      geometry: {},
    })
    expect(withLabel.doc?.edges[0]?.data).toEqual({ label: 'kept' })
  })

  it('之后修改其他边字段保留几何，修改条件搬边也保留', () => {
    const before = loaded([edge({ geometry: readEdgeGeometry(geometry()) })])
    const withHandoff = reduce(before, { type: 'setHandoff', id: 'a->b', handoff: false })
    const withUpdate = reduce(withHandoff, { type: 'setUpdate', id: 'a->b', update: true })
    const withWhen = reduce(withUpdate, { type: 'setWhen', id: 'a->b', when: 'pass' })
    expect(withWhen.doc?.edges[0]?.id).toBe('a->b#pass')
    expect(withWhen.doc?.edges[0]?.data).toEqual({
      when: 'pass',
      geometry: readEdgeGeometry(geometry()),
      handoff: false,
      update: true,
    })
  })
})
