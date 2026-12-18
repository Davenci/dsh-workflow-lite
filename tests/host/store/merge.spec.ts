import { describe, expect, it } from 'vitest'

import { mergeDocuments } from '../../../src/host/store/merge.ts'
import {
  type EdgeData,
  type EdgeGeometry,
  NODE_TYPE,
  type NodeData,
  type Point,
  type Viewport,
  type WorkflowDocument,
  type WorkflowEdge,
  type WorkflowNode,
} from '../../../src/shared/types.ts'

function node(id: string, data: NodeData = {}, position: Point = { x: 0, y: 0 }): WorkflowNode {
  return { id, type: NODE_TYPE, position, data }
}

function edge(
  id: string,
  source: string,
  target: string,
  when?: string,
  label?: string,
): WorkflowEdge {
  const data: EdgeData = {}
  if (when !== undefined) data.when = when
  if (label !== undefined) data.label = label
  return {
    id,
    source,
    target,
    sourceHandle: null,
    targetHandle: null,
    ...(Object.keys(data).length > 0 ? { data } : {}),
  }
}

function doc(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[] = [],
  viewport: Viewport = { x: 0, y: 0, zoom: 1 },
): WorkflowDocument {
  return { nodes, edges, viewport }
}

function nodeIds(document: WorkflowDocument): string[] {
  return document.nodes.map((item) => item.id).sort()
}

function promptOf(document: WorkflowDocument, id: string): string | undefined {
  const found = findNode(document, id)
  return found !== undefined && found.type === 'wfNode' ? found.data.prompt : undefined
}

function findNode(document: WorkflowDocument, id: string): WorkflowNode | undefined {
  return document.nodes.find((item) => item.id === id)
}

describe('mergeDocuments —— 不同 id 各自被改 ⇒ 自动合并、不报冲突', () => {
  it('两个节点各改一个：两边都在', () => {
    const base = doc([node('a', { prompt: 'A' }), node('b', { prompt: 'B' })])
    const mine = doc([node('a', { prompt: 'A2' }), node('b', { prompt: 'B' })])
    const theirs = doc([node('a', { prompt: 'A' }), node('b', { prompt: 'B2' })])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual([])
    expect(promptOf(result.document, 'a')).toBe('A2')
    expect(promptOf(result.document, 'b')).toBe('B2')
  })

  it('只有对方改了 ⇒ 采纳对方的', () => {
    const base = doc([node('a', { prompt: 'A' })])
    const mine = doc([node('a', { prompt: 'A' })])
    const theirs = doc([node('a', { prompt: 'A2' })])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual([])
    expect(promptOf(result.document, 'a')).toBe('A2')
  })

  it('两边各自新增不同节点 ⇒ 都留下', () => {
    const base = doc([node('root')])
    const mine = doc([node('root'), node('mine')])
    const theirs = doc([node('root'), node('theirs')])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual([])
    expect(nodeIds(result.document)).toEqual(['mine', 'root', 'theirs'])
  })

  it('对方新增的节点被采纳', () => {
    const base = doc([])
    const mine = doc([node('a')])
    const theirs = doc([node('b')])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual([])
    expect(nodeIds(result.document)).toEqual(['a', 'b'])
  })

  it('不同边各自被改 ⇒ 自动合并', () => {
    const base = doc([node('a'), node('b')], [edge('a->b', 'a', 'b'), edge('b->a', 'b', 'a')])
    const mine = doc(
      [node('a'), node('b')],
      [edge('a->b', 'a', 'b', 'pass'), edge('b->a', 'b', 'a')],
    )
    const theirs = doc(
      [node('a'), node('b')],
      [edge('a->b', 'a', 'b'), edge('b->a', 'b', 'a', 'fail')],
    )

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual([])
    const byId = new Map(result.document.edges.map((item) => [item.id, item]))
    expect(byId.get('a->b')?.data?.when).toBe('pass')
    expect(byId.get('b->a')?.data?.when).toBe('fail')
  })
})

describe('mergeDocuments —— 冲突的两种情形', () => {
  it('同一个 node 的 data 双方都改过（各改成不一样）⇒ 冲突，输出保留本地', () => {
    const base = doc([node('a', { prompt: 'A' })])
    const mine = doc([node('a', { prompt: 'mine' })])
    const theirs = doc([node('a', { prompt: 'theirs' })])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual(['a'])
    expect(promptOf(result.document, 'a')).toBe('mine')
  })

  it('同一个 id 一方删、一方改 ⇒ 冲突', () => {
    const base = doc([node('a', { prompt: 'A' }), node('b')])
    const mine = doc([node('b')])
    const theirs = doc([node('a', { prompt: 'theirs' }), node('b')])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual(['a'])
  })

  it('一方删、另一方没动 ⇒ 采纳删除，不报冲突', () => {
    const base = doc([node('a', { prompt: 'A' }), node('b')])
    const mine = doc([node('a', { prompt: 'A' }), node('b')])
    const theirs = doc([node('b')])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual([])
    expect(nodeIds(result.document)).toEqual(['b'])
  })

  it('双方各自新增同一个 id 且内容不同 ⇒ 冲突', () => {
    const base = doc([])
    const mine = doc([node('a', { prompt: 'mine' })])
    const theirs = doc([node('a', { prompt: 'theirs' })])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual(['a'])
  })

  it('同一条边双方都改过 ⇒ 冲突', () => {
    const base = doc([node('a'), node('b')], [edge('a->b', 'a', 'b', 'pass')])
    const mine = doc([node('a'), node('b')], [edge('a->b', 'a', 'b', 'fail')])
    const theirs = doc([node('a'), node('b')], [edge('a->b', 'a', 'b', 'other')])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual(['a->b'])
  })
})

describe('mergeDocuments —— 视图态与坐标永不冲突', () => {
  it('viewport 本地优先', () => {
    const base = doc([], [], { x: 0, y: 0, zoom: 1 })
    const mine = doc([], [], { x: 10, y: 10, zoom: 1.5 })
    const theirs = doc([], [], { x: -5, y: -5, zoom: 2 })

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual([])
    expect(result.document.viewport).toEqual({ x: 10, y: 10, zoom: 1.5 })
  })

  it('坐标：本地没动就用对方的，两边都动则本地优先且不报冲突', () => {
    const base = doc([node('a', { prompt: 'A' }, { x: 0, y: 0 })])

    const onlyTheirs = mergeDocuments(
      base,
      doc([node('a', { prompt: 'A' }, { x: 0, y: 0 })]),
      doc([node('a', { prompt: 'A' }, { x: 100, y: 40 })]),
    )
    expect(onlyTheirs.conflictIds).toEqual([])
    expect(findNode(onlyTheirs.document, 'a')?.position).toEqual({ x: 100, y: 40 })

    const both = mergeDocuments(
      base,
      doc([node('a', { prompt: 'A' }, { x: 5, y: 5 })]),
      doc([node('a', { prompt: 'A' }, { x: 100, y: 40 })]),
    )
    expect(both.conflictIds).toEqual([])
    expect(findNode(both.document, 'a')?.position).toEqual({ x: 5, y: 5 })
  })

  it('data 与坐标各改一边 ⇒ 两者都保住（字段级合并）', () => {
    const base = doc([node('a', { prompt: 'A' }, { x: 0, y: 0 })])
    const mine = doc([node('a', { prompt: 'A2' }, { x: 0, y: 0 })])
    const theirs = doc([node('a', { prompt: 'A' }, { x: 8, y: 9 })])

    const result = mergeDocuments(base, mine, theirs)
    expect(result.conflictIds).toEqual([])
    expect(promptOf(result.document, 'a')).toBe('A2')
    expect(findNode(result.document, 'a')?.position).toEqual({ x: 8, y: 9 })
  })
})

describe('mergeDocuments —— 边几何独立于语义合并', () => {
  const plain = edge('a->b', 'a', 'b')
  const originalGeometry: EdgeGeometry = { source: { side: 'right', offset: 0.5 } }
  const localGeometry: EdgeGeometry = {
    source: { side: 'bottom', offset: 0.25 },
    controls: { source: { x: 30, y: 40 }, target: { x: -30, y: -40 } },
  }
  const otherGeometry: EdgeGeometry = { target: { side: 'top', offset: 0.75 } }
  const withEdge = (item: WorkflowEdge): WorkflowDocument => doc([], [item])
  const withGeometry = (geometry: EdgeGeometry): WorkflowEdge => ({ ...plain, data: { geometry } })

  it.each([
    ['条件', { data: { when: 'pass' } }],
    ['标签', { data: { label: '说明' } }],
    ['交接', { data: { handoff: { note: '交给下一步' } } }],
    ['写入方式', { data: { update: true } }],
    ['端点', { source: 'c', target: 'd' }],
  ] satisfies [string, Partial<WorkflowEdge>][])(
    '%s 与几何各改一边：两个方向都保留两份改动',
    (_name, change: Partial<WorkflowEdge>) => {
      const base = withEdge(plain)
      const semantic = withEdge({ ...plain, ...change })
      const geometric = withEdge(withGeometry(otherGeometry))
      const expected = { ...plain, ...change, data: { ...change.data, geometry: otherGeometry } }
      const snapshots = structuredClone([base, semantic, geometric])

      for (const [mine, theirs] of [
        [semantic, geometric],
        [geometric, semantic],
      ]) {
        const result = mergeDocuments(base, mine, theirs)
        expect(result.conflictIds).toEqual([])
        expect(result.document.edges).toEqual([expected])
      }
      expect([base, semantic, geometric]).toStrictEqual(snapshots)
    },
  )

  it.each([
    ['新增', plain, withGeometry(localGeometry)],
    ['修改', withGeometry(originalGeometry), withGeometry(localGeometry)],
    ['清除', withGeometry(originalGeometry), plain],
  ])('只有一方%s几何：两个方向都采纳该方', (_name, origin, changed) => {
    const base = withEdge(origin)
    for (const [mine, theirs] of [
      [withEdge(changed), base],
      [base, withEdge(changed)],
    ]) {
      const result = mergeDocuments(base, mine, theirs)
      expect(result.conflictIds).toEqual([])
      expect(result.document.edges).toStrictEqual([changed])
    }
  })

  it('两边几何不同：本地优先，不报冲突', () => {
    const result = mergeDocuments(
      withEdge(withGeometry(originalGeometry)),
      withEdge(withGeometry(localGeometry)),
      withEdge(withGeometry(otherGeometry)),
    )
    expect(result.conflictIds).toEqual([])
    expect(result.document.edges).toEqual([withGeometry(localGeometry)])
  })

  it('本地清除几何、对方修改几何：保留本地清除且清掉空 data', () => {
    const result = mergeDocuments(
      withEdge(withGeometry(originalGeometry)),
      withEdge(plain),
      withEdge(withGeometry(otherGeometry)),
    )
    expect(result.conflictIds).toEqual([])
    expect(result.document.edges).toStrictEqual([plain])
  })

  it('几何清除与语义修改分别保留，false 与其他 data 字段不被清理', () => {
    const semantic: EdgeData = { when: 'pass', label: '说明', handoff: false, update: true }
    const base = withEdge(withGeometry(originalGeometry))
    const edited = withEdge({ ...plain, data: { ...semantic, geometry: originalGeometry } })
    for (const [mine, theirs] of [
      [withEdge(plain), edited],
      [edited, withEdge(plain)],
    ]) {
      const result = mergeDocuments(base, mine, theirs)
      expect(result.conflictIds).toEqual([])
      expect(result.document.edges).toStrictEqual([{ ...plain, data: semantic }])
    }
  })

  it('语义清除与几何修改分别保留，data 原先缺省时仍能加入几何', () => {
    const base = withEdge({ ...plain, data: { handoff: false, geometry: originalGeometry } })
    const cleared = withEdge(withGeometry(originalGeometry))
    const geometric = withEdge({ ...plain, data: { handoff: false, geometry: otherGeometry } })
    for (const [mine, theirs] of [
      [cleared, geometric],
      [geometric, cleared],
    ]) {
      const result = mergeDocuments(base, mine, theirs)
      expect(result.conflictIds).toEqual([])
      expect(result.document.edges).toStrictEqual([withGeometry(otherGeometry)])
    }
  })

  it('一方清除全部语义、另一方清除几何：清掉最终为空的 data 整键', () => {
    const base = withEdge({ ...plain, data: { when: 'pass', geometry: originalGeometry } })
    const semantic = withEdge(withGeometry(originalGeometry))
    const geometric = withEdge({ ...plain, data: { when: 'pass' } })
    for (const [mine, theirs] of [
      [semantic, geometric],
      [geometric, semantic],
    ]) {
      const result = mergeDocuments(base, mine, theirs)
      expect(result.conflictIds).toEqual([])
      expect(result.document.edges).toStrictEqual([plain])
    }
  })

  it('语义胜出方的 data 缺省：仍能采纳另一方新增的几何', () => {
    const base = withEdge({ ...plain, data: { when: 'pass' } })
    const semantic = withEdge(plain)
    const geometric = withEdge({ ...plain, data: { when: 'pass', geometry: otherGeometry } })
    for (const [mine, theirs] of [
      [semantic, geometric],
      [geometric, semantic],
    ]) {
      const result = mergeDocuments(base, mine, theirs)
      expect(result.conflictIds).toEqual([])
      expect(result.document.edges).toStrictEqual([withGeometry(otherGeometry)])
    }
  })

  it('未改几何时保留原来的空 data 和显式 undefined 字段', () => {
    for (const data of [{}, { geometry: undefined }, { handoff: undefined }]) {
      const base = withEdge({ ...plain, data })
      const result = mergeDocuments(base, base, withEdge(plain))
      expect(result.conflictIds).toEqual([])
      expect(result.document.edges).toStrictEqual(base.edges)
    }
  })

  it('双方语义冲突仍报冲突，几何采用唯一修改方', () => {
    const result = mergeDocuments(
      withEdge(withGeometry(originalGeometry)),
      withEdge({ ...plain, data: { when: 'mine', geometry: originalGeometry } }),
      withEdge({ ...plain, data: { when: 'theirs', geometry: otherGeometry } }),
    )
    expect(result.conflictIds).toEqual(['a->b'])
    expect(result.document.edges).toEqual([
      { ...plain, data: { when: 'mine', geometry: otherGeometry } },
    ])
  })

  it.each([
    ['新增', plain, withGeometry(localGeometry)],
    ['修改', withGeometry(originalGeometry), withGeometry(localGeometry)],
    ['清除', withGeometry(originalGeometry), plain],
  ])('只%s几何与另一方删除：两个方向都采纳删除且不冲突', (_name, origin, changed) => {
    const base = withEdge(origin)
    for (const [mine, theirs] of [
      [withEdge(changed), doc([])],
      [doc([]), withEdge(changed)],
    ]) {
      const result = mergeDocuments(base, mine, theirs)
      expect(result.conflictIds).toEqual([])
      expect(result.document.edges).toEqual([])
    }
  })

  it('语义修改与另一方删除仍冲突，保持本地优先', () => {
    const base = withEdge(withGeometry(originalGeometry))
    const edited = withEdge({ ...plain, data: { handoff: false, geometry: otherGeometry } })
    const localEdited = mergeDocuments(base, edited, doc([]))
    expect(localEdited.conflictIds).toEqual(['a->b'])
    expect(localEdited.document.edges).toEqual(edited.edges)
    const localDeleted = mergeDocuments(base, doc([]), edited)
    expect(localDeleted.conflictIds).toEqual(['a->b'])
    expect(localDeleted.document.edges).toEqual([])
  })

  it('双方新增同一条边，仅几何不同：本地优先且不冲突', () => {
    const result = mergeDocuments(
      doc([]),
      withEdge(withGeometry(localGeometry)),
      withEdge(withGeometry(otherGeometry)),
    )
    expect(result.conflictIds).toEqual([])
    expect(result.document.edges).toEqual([withGeometry(localGeometry)])
  })
})

describe('mergeDocuments —— 工作流设置按字段合并', () => {
  const base = { ...doc([node('a')]), settings: { outputRoot: 'out' } }

  it('一边改根目录、一边改执行方式：两边都留下，不报冲突', () => {
    const mine = { ...base, settings: { outputRoot: 'build/out' } }
    const theirs = { ...base, settings: { outputRoot: 'out', mode: 'team' as const } }
    const merged = mergeDocuments(base, mine, theirs)
    expect(merged.document.settings).toEqual({ outputRoot: 'build/out', mode: 'team' })
    expect(merged.conflictIds).toEqual([])
  })

  it('同一字段两边改成不一样：报 settings 冲突，本地优先', () => {
    const mine = { ...base, settings: { outputRoot: 'mine' } }
    const theirs = { ...base, settings: { outputRoot: 'theirs' } }
    const merged = mergeDocuments(base, mine, theirs)
    expect(merged.document.settings).toEqual({ outputRoot: 'mine' })
    expect(merged.conflictIds).toEqual(['settings'])
  })

  it('复用执行者、设定目标、记录运行状态也按字段合并（以前只合根目录与执行方式）', () => {
    const mine = { ...base, settings: { outputRoot: 'out', reuse: 'fresh' as const } }
    const theirs = {
      ...base,
      settings: { outputRoot: 'out', setGoal: false as const, runState: true as const },
    }
    const merged = mergeDocuments(base, mine, theirs)
    expect(merged.document.settings).toEqual({
      outputRoot: 'out',
      reuse: 'fresh',
      setGoal: false,
      runState: true,
    })
    expect(merged.conflictIds).toEqual([])
  })

  it('对方清掉了设置、本地没动：采纳清除', () => {
    const merged = mergeDocuments(base, base, doc([node('a')]))
    expect(merged.document.settings).toBeUndefined()
  })
})

describe('mergeDocuments —— 交接与写入方式算边的内容，文件节点按内容合并', () => {
  const plain = edge('a->b', 'a', 'b')
  const base = doc([node('a'), node('b')], [plain])
  const withData = (data: EdgeData): WorkflowDocument =>
    doc([node('a'), node('b')], [{ ...plain, data }])

  it('只有对方改了交接：采纳对方的', () => {
    const merged = mergeDocuments(base, base, withData({ handoff: { note: 'n' } }))
    expect(merged.document.edges[0]?.data?.handoff).toEqual({ note: 'n' })
    expect(merged.conflictIds).toEqual([])
  })

  it('两边改成不一样（交接 / 写入方式）：报这条边冲突，本地优先', () => {
    const merged = mergeDocuments(base, withData({ handoff: false }), withData({ update: true }))
    expect(merged.conflictIds).toEqual(['a->b'])
    expect(merged.document.edges[0]?.data?.handoff).toBe(false)
  })

  it('资源节点：一边改内容、一边没动 ⇒ 采纳改动；两边都改成不一样 ⇒ 冲突', () => {
    const fileNode = (path: string): WorkflowNode => ({
      id: 'f',
      type: 'wfResource',
      position: { x: 0, y: 0 },
      data: { items: [{ kind: 'file', value: path }] },
    })
    const origin = doc([fileNode('a.md')])
    expect(mergeDocuments(origin, origin, doc([fileNode('b.md')])).document.nodes[0]?.data).toEqual(
      { items: [{ kind: 'file', value: 'b.md' }] },
    )
    const clash = mergeDocuments(origin, doc([fileNode('c.md')]), doc([fileNode('b.md')]))
    expect(clash.conflictIds).toEqual(['f'])
  })
})
