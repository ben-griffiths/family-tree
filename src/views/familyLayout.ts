import * as d3 from 'd3'
import type * as f3 from 'family-chart'

export const CLOSE_ANCESTRY_DEPTH = 4
export const CLOSE_PROGENY_DEPTH = 3
export const COMPACT_ZOOM = 0.62
export const TINY_ZOOM = 0.4

type StashPerson = {
  id: string
  to_add?: boolean
  rels?: { parents?: string[]; spouses?: string[]; children?: string[] }
  data?: { gender?: string }
}

export type TreeNode = {
  data: StashPerson
  sibling?: boolean
  added?: boolean
  spouse?: TreeNode
  spouses?: TreeNode[]
  coparent?: TreeNode
  parents?: TreeNode[]
  parent?: TreeNode
  is_ancestry?: boolean
  x: number
  y: number
  depth: number
  tid?: string
}

type TreeDim = { width: number; height: number; x_off: number; y_off: number }

type ChartTree = {
  data: TreeNode[]
  data_stash?: StashPerson[]
  dim: TreeDim
  main_id?: string
  is_horizontal?: boolean
}

type ChartStore = f3.Chart['store'] & {
  state?: {
    node_separation?: number
    level_separation?: number
    ancestry_depth?: number
    progeny_depth?: number
  }
  getTree: () => ChartTree | undefined
  getMainId: () => string
  getTreeMainDatum?: () => TreeNode
  getData: () => StashPerson[]
}

const isStub = (d: StashPerson | undefined) => !d || !!d.to_add

function sameBothParents(a: string[], b: string[]) {
  const aa = [...a].map(String).sort()
  const bb = [...b].map(String).sort()
  return aa.length > 0 && aa.length === bb.length && aa.every((p, i) => p === bb[i])
}

function sharesAParent(a: string[], b: string[]) {
  return a.some((p) => p && b.includes(p))
}

/** Keep only full siblings of the focus person; half-siblings stay off this row. */
function keepFullSiblingsOfMain(tree: ChartTree, nodeSep: number) {
  const mainId = tree.main_id
  const main = tree.data.find((d) => d.data.id === mainId && !d.added && !d.sibling && !d.spouse)
  if (!main) return
  const mainParents = [...(main.data.rels?.parents ?? [])].map(String).sort()
  const before = tree.data.length
  tree.data = tree.data.filter((d) => {
    if (!d.sibling) return true
    // Only rewrite the focus person's sibling row (same y as main, not ancestry).
    if (d.is_ancestry || d.y !== main.y) return true
    return sameBothParents([...(d.data.rels?.parents ?? [])].map(String), mainParents)
  })
  if (tree.data.length === before) return
  const remaining = tree.data.filter((d) => d.sibling && d.y === main.y)
  const sorted = [main, ...remaining]
  const xs = [main.x, ...(main.spouses ?? []).map((s) => s.x)]
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const mainIdx = sorted.findIndex((d) => d.data.id === main.data.id)
  for (let i = 0; i < sorted.length; i++) {
    if (i === mainIdx) continue
    const sib = sorted[i]
    sib.x = i < mainIdx ? x0 - nodeSep * (mainIdx - i) : x1 + nodeSep * (i - mainIdx)
  }
}

function parentNodesFor(tree: ChartTree, parentIds: string[]): TreeNode[] {
  const found: TreeNode[] = []
  for (const id of parentIds) {
    const node = tree.data.find(
      (d) => d.data.id === id && !d.sibling && (d.is_ancestry || !d.added),
    )
    if (node && !found.includes(node)) found.push(node)
  }
  return found
}

function clearOf(placed: TreeNode[], x: number, nodeSep: number) {
  return placed.every((p) => Math.abs(p.x - x) >= nodeSep - 0.51)
}

/** Add uncles, aunts, and half-siblings of people on the ancestry, then pack each row. */
function addAncestorSiblings(tree: ChartTree, nodeSep: number) {
  const stash: StashPerson[] = tree.data_stash ?? []
  const present = new Set(tree.data.map((d) => d.data.id))
  const anchors = tree.data.filter((d) => d.is_ancestry && !d.sibling && !d.added && !isStub(d.data))

  type Pending = { person: StashPerson; anchor: TreeNode }
  const pending: Pending[] = []
  for (const anchor of anchors) {
    const parentIds = (anchor.data.rels?.parents ?? []).map(String).filter(Boolean)
    if (parentIds.length === 0) continue
    for (const cand of stash) {
      if (isStub(cand) || cand.id === anchor.data.id || present.has(cand.id)) continue
      const candParents = (cand.rels?.parents ?? []).map(String)
      if (!sharesAParent(parentIds, candParents)) continue
      pending.push({ person: cand, anchor })
      present.add(cand.id)
    }
  }
  if (pending.length === 0) return

  const byAnchor = new Map<TreeNode, StashPerson[]>()
  for (const item of pending) {
    const list = byAnchor.get(item.anchor) ?? []
    list.push(item.person)
    byAnchor.set(item.anchor, list)
  }

  for (const [anchor, sibs] of byAnchor) {
    const coparent = anchor.coparent
    const dir = coparent ? (anchor.x <= coparent.x ? -1 : 1) : anchor.x >= 0 ? 1 : -1
    const edge = coparent
      ? dir < 0
        ? Math.min(anchor.x, coparent.x)
        : Math.max(anchor.x, coparent.x)
      : anchor.x
    sibs.forEach((person, i) => {
      const parents = parentNodesFor(tree, (person.rels?.parents ?? []).map(String))
      const node: TreeNode = {
        data: person,
        sibling: true,
        is_ancestry: true,
        x: edge + dir * nodeSep * (i + 1),
        y: anchor.y,
        depth: anchor.depth,
        tid: `${person.id}--ancsib`,
        parents,
        parent: parents[0] ?? anchor,
      }
      tree.data.push(node)
    })
  }

  packRows(tree.data, nodeSep)
}

function packRows(nodes: TreeNode[], nodeSep: number) {
  const rows = new Map<number, TreeNode[]>()
  for (const node of nodes) {
    const key = Math.round(node.y)
    const row = rows.get(key) ?? []
    row.push(node)
    rows.set(key, row)
  }
  for (const row of rows.values()) {
    const frozen = row.filter((n) => !n.sibling).sort((a, b) => a.x - b.x)
    const movers = row.filter((n) => n.sibling)
    if (movers.length === 0) continue
    const placed = [...frozen]
    // Place each sibling on its current side, nudging outward until the slot is free.
    movers.sort((a, b) => a.x - b.x)
    for (const sib of movers) {
      const mid =
        placed.length > 0
          ? (Math.min(...placed.map((p) => p.x)) + Math.max(...placed.map((p) => p.x))) / 2
          : 0
      const dir = sib.x < mid || (sib.x === mid && sib.x < 0) ? -1 : 1
      let guard = 0
      while (!clearOf(placed, sib.x, nodeSep) && guard < 80) {
        sib.x += dir * nodeSep
        guard += 1
      }
      placed.push(sib)
    }
  }
}

function recomputeDim(tree: ChartTree, nodeSep: number, levelSep: number) {
  const xs = tree.data.map((d) => d.x)
  const ys = tree.data.map((d) => d.y)
  if (xs.length === 0 || ys.length === 0) return
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(...ys)
  const y1 = Math.max(...ys)
  // A little extra room so the zoom controls and edge cards are not tight to the frame.
  const pad = 72
  tree.dim = {
    width: x1 - x0 + nodeSep + pad,
    height: y1 - y0 + levelSep + pad,
    x_off: -x0 + nodeSep / 2 + pad / 2,
    y_off: -y0 + levelSep / 2 + pad / 2,
  }
}

/** Run after the library calculates the tree and before it is drawn. */
export function patchTreeBeforeRender(chart: f3.Chart) {
  const store = chart.store as ChartStore
  const tree = store.getTree()
  if (!tree?.data) return
  const nodeSep = store.state?.node_separation ?? 250
  const levelSep = store.state?.level_separation ?? 170
  keepFullSiblingsOfMain(tree, nodeSep)
  addAncestorSiblings(tree, nodeSep)
  recomputeDim(tree, nodeSep, levelSep)
}

export function applyGenerationDepth(chart: f3.Chart, allGenerations: boolean) {
  const state = (chart.store as ChartStore).state
  if (!state) return
  if (allGenerations) {
    delete state.ancestry_depth
    delete state.progeny_depth
  } else {
    state.ancestry_depth = CLOSE_ANCESTRY_DEPTH
    state.progeny_depth = CLOSE_PROGENY_DEPTH
  }
}


export function fitReadable(chart: f3.Chart, duration: number, panelOpen = false) {
  const canvas = chart.cont.querySelector('#f3Canvas') as ZoomCanvas | null
  const zoom = canvas?.__zoomObj
  const store = chart.store as ChartStore
  const tree = store.getTree()
  const main = store.getTreeMainDatum?.() as TreeNode | undefined
  if (!canvas || !zoom || !tree?.data?.length) return

  const rect = canvas.getBoundingClientRect()
  let width = rect.width
  const height = rect.height
  if (panelOpen && innerWidth >= 760) width = Math.max(320, width - Math.min(444, innerWidth - 24))

  const xs = tree.data.map((d) => d.x)
  const ys = tree.data.map((d) => d.y)
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(...ys)
  const y1 = Math.max(...ys)
  const padX = 56
  const padY = 56
  const treeW = Math.max(x1 - x0 + 228, 1)
  const treeH = Math.max(y1 - y0 + 90, 1)
  const kWidth = (width - padX) / treeW
  const kHeight = (height - padY) / treeH
  const minK = innerWidth < 760 ? 0.42 : 0.52
  let k = Math.min(kWidth, kHeight, 1)
  // If a true fit would shrink cards below a readable size, keep a floor
  // and centre on the focus person so every generation still fits vertically.
  if (k < minK) k = Math.min(Math.max(minK, Math.min(kHeight, 1)), 1)

  const fitsX = treeW * k <= width - padX / 2
  const fitsY = treeH * k <= height - padY / 2
  const cx = fitsX ? (x0 + x1) / 2 : (main?.x ?? (x0 + x1) / 2)
  const cy = fitsY ? (y0 + y1) / 2 : (main?.y ?? (y0 + y1) / 2)
  const t = d3.zoomIdentity.translate(width / 2 - cx * k, height / 2 - cy * k).scale(k)
  const sel = d3.select(canvas as Element)
  if (duration > 0) sel.transition().duration(duration).call(zoom.transform, t)
  else sel.call(zoom.transform, t)
}

type ZoomCanvas = HTMLElement & { __zoomObj?: d3.ZoomBehavior<Element, unknown> }

export function applyCompactClass(familyEl: HTMLElement | null, chart: f3.Chart | null) {
  if (!familyEl) return
  const canvas = (chart?.cont ?? familyEl).querySelector('#f3Canvas') as ZoomCanvas | null
  const k = canvas ? d3.zoomTransform(canvas).k : 1
  familyEl.style.setProperty('--zoom-k', String(k || 1))
  familyEl.classList.toggle('family--compact', k < COMPACT_ZOOM)
  familyEl.classList.toggle('family--tiny', k < TINY_ZOOM)
}

export function watchZoomForCompact(familyEl: HTMLElement, chart: f3.Chart) {
  const canvas = chart.cont.querySelector('#f3Canvas') as ZoomCanvas | null
  const zoom = canvas?.__zoomObj
  if (!canvas || !zoom) return
  zoom.on('zoom.compact', () => applyCompactClass(familyEl, chart))
  applyCompactClass(familyEl, chart)
}
