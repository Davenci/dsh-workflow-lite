import { describe, expect, it } from 'vitest'
import { workflowBounds } from '../../src/client/model/canvasGeometry.ts'
import { mountedIn } from '../../src/client/model/cull.ts'
import { sameRouting } from '../../src/client/model/docShape.ts'
import { buildRoutes } from '../../src/client/ui/canvas/flow/buildRoutes.ts'
import { affectsPlan, graphChanges } from '../../src/shared/graphDiff.ts'
import type { EdgeGeometry, WorkflowDocument } from '../../src/shared/types.ts'

function fixture(geometry?: EdgeGeometry): WorkflowDocument {
  return {
    nodes: [
      { id: 'a', type: 'wfNode', position: { x: 0, y: 1000 }, data: { prompt: 'a' } },
      { id: 'b', type: 'wfNode', position: { x: 600, y: 1000 }, data: { prompt: 'b' } },
    ],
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
  source: { side: 'top', offset: 0.25 },
  target: { side: 'bottom', offset: 0.75 },
  controls: { source: { x: 100, y: -1400 }, target: { x: -100, y: -1400 } },
}
function routes(doc: WorkflowDocument, dragging = {}) {
  return buildRoutes({ doc, dragging, sized: 0, sizes: new Map(), routeBase: { current: null } })
}

describe('manual routing integration', () => {
  it('manual route invalidates routing cache and keeps requested endpoints out of automatic corridors', () => {
    const base = fixture(),
      changed = fixture(geometry)
    expect(sameRouting(base, changed)).toBe(false)
    expect(sameRouting(changed, fixture(structuredClone(geometry)))).toBe(true)
    const found = routes(changed)
    expect(found.lanes.has('a->b')).toBe(false)
    expect(found.handles.has('a->b')).toBe(false)
    const points = found.bends.get('a->b') ?? []
    expect(points).toHaveLength(4)
    expect(points[0]?.[1]).toBe(1000)
    expect(points[1]?.[1]).toBe(-400)
  })
  it('moving a card moves its endpoint and control while keeping relative vectors', () => {
    const doc = fixture(geometry)
    const before = routes(doc).bends.get('a->b') ?? []
    const after = routes(doc, { a: { x: 80, y: 1040 } }).bends.get('a->b') ?? []
    expect(after[0]?.[0]).toBe((before[0]?.[0] ?? 0) + 80)
    expect(after[1]?.[1]).toBe((before[1]?.[1] ?? 0) + 40)
    expect(after[2]).toEqual(before[2])
    expect(after[3]).toEqual(before[3])
  })
  it('culling includes control hull so manually raised curve remains visible when both cards are offscreen', () => {
    const doc = fixture(geometry),
      found = routes(doc)
    const mounted = mountedIn({
      doc,
      sizes: new Map(),
      region: { x: 100, y: -100, w: 500, h: 300 },
      pinnedNodes: new Set(),
      pinnedEdges: new Set(),
      pathOf: (id) => ({ bend: found.bends.get(id) }),
    })
    expect(mounted.edges.has('a->b')).toBe(true)
    expect([...mounted.nodes]).toEqual(['a', 'b'])
    const auto = mountedIn({
      doc: fixture(),
      sizes: new Map(),
      region: { x: 100, y: -100, w: 500, h: 300 },
      pinnedNodes: new Set(),
      pinnedEdges: new Set(),
      pathOf: () => undefined,
    })
    expect(auto.edges.size).toBe(0)
  })
  it('fit-to-view includes manual control hull', () => {
    const doc = fixture(geometry)
    const bounds = workflowBounds(doc, new Map())
    expect(bounds?.y).toBe(-400)
    expect((bounds?.y ?? 0) + (bounds?.h ?? 0)).toBeGreaterThanOrEqual(1000)
    expect(workflowBounds({ ...doc, nodes: [] }, new Map())).toBeNull()
  })
  it('partial write geometry preserves automatic source handle and its culling anchor', () => {
    const doc = fixture({ target: { side: 'top', offset: 0.3 } })
    doc.nodes[1] = {
      id: 'b',
      type: 'wfResource',
      position: { x: 600, y: 1300 },
      data: { items: [{ kind: 'file', value: 'result.md' }] },
    }
    const found = routes(doc)
    const source = found.anchors.get('a->b')?.source
    expect(source?.side).toBe('bottom')
    expect(source?.offset).toBe(0.17)
    expect(found.handles.get('a->b')?.source).toBe('file')
    const points = found.bends.get('a->b')
    expect(points?.[0]?.[0]).toBeCloseTo(216 * 0.17)
  })

  it('geometry-only changes are tracked but do not affect execution meaning', () => {
    const changes = graphChanges(fixture(), fixture(geometry))
    expect(changes).toEqual([{ object: 'edge', kind: 'changed', id: 'a->b', fields: ['geometry'] }])
    expect(changes.some(affectsPlan)).toBe(false)
  })
})
