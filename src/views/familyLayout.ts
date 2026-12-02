import * as d3 from 'd3'
import type * as f3 from 'family-chart'

export const CLOSE_ANCESTRY_DEPTH = 4
export const CLOSE_PROGENY_DEPTH = 3
export const COMPACT_ZOOM = 0.62
export const TINY_ZOOM = 0.4
/** Vertical distance between generations; leaves room for separate bar lanes. */
export const LEVEL_SEP = 214
export const NODE_SEP = 250
/** Card size must match FamilyView setCardDim. */
export const CARD_W = 228
export const CARD_H = 96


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
  children?: TreeNode[]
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

/**
 * Parent cards for a set of parent ids. A person can be drawn more than once
 * (pedigree collapse), so take the copy nearest the card we are attaching to
 * rather than whichever copy comes first.
 */
function parentNodesFor(tree: ChartTree, parentIds: string[], near: TreeNode): TreeNode[] {
  const found: TreeNode[] = []
  for (const id of parentIds) {
    const copies = tree.data.filter((d) => d.data.id === id && !d.sibling && (d.is_ancestry || !d.added))
    const node = copies.sort((a, b) => Math.abs(a.x - near.x) - Math.abs(b.x - near.x))[0]
    if (node && !found.includes(node)) found.push(node)
  }
  return found
}

/**
 * Add uncles, aunts, and half-siblings of people on the ancestry. Returns
 * each ancestor's added siblings so the subtree layout can seat them on the
 * outer side of that ancestor.
 */
function addAncestorSiblings(tree: ChartTree): Map<TreeNode, TreeNode[]> {
  const out = new Map<TreeNode, TreeNode[]>()
  const stash: StashPerson[] = tree.data_stash ?? []
  const present = new Set(tree.data.map((d) => d.data.id))
  const anchors = tree.data
    .filter((d) => d.is_ancestry && !d.sibling && !d.added && !isStub(d.data))
    // Nearest generations first, so a sibling attaches to the closest anchor.
    .sort((a, b) => b.y - a.y || a.x - b.x)

  for (const anchor of anchors) {
    const parentIds = parentIdsOf(anchor)
    if (parentIds.length === 0) continue
    for (const cand of stash) {
      if (isStub(cand) || cand.id === anchor.data.id || present.has(cand.id)) continue
      const candParents = (cand.rels?.parents ?? []).map(String)
      if (!sharesAParent(parentIds, candParents)) continue
      const fromAnchor = (anchor.parents ?? []).filter((p) => candParents.includes(p.data.id))
      const parents = fromAnchor.length ? fromAnchor : parentNodesFor(tree, candParents, anchor)
      // Beyond the depth limit the shared parent is not drawn, so a sibling
      // would float with no connector. Leave them for the deeper view.
      if (parents.length === 0) continue
      present.add(cand.id)
      const node: TreeNode = {
        data: cand,
        sibling: true,
        is_ancestry: true,
        x: anchor.x,
        y: anchor.y,
        depth: anchor.depth,
        tid: `${cand.id}--ancsib`,
        parents,
        parent: parents[0] ?? anchor,
      }
      tree.data.push(node)
      const list = out.get(anchor) ?? []
      list.push(node)
      out.set(anchor, list)
    }
  }
  return out
}

function parentIdsOf(node: TreeNode): string[] {
  return (node.data.rels?.parents ?? []).map(String).filter(Boolean)
}

/* ------------------------------------------------------------------------ */
/* Subtree block layout                                                     */
/* ------------------------------------------------------------------------ */

/** Extra space between neighbouring families, on top of the card spacing. */
export const FAMILY_GAP = 56

type Placement = { node: TreeNode; x: number }
type Shape = {
  items: Placement[]
  /** Row key (rounded y) to [leftmost, rightmost] card centre. */
  contour: Map<number, [number, number]>
}

const rowKey = (n: TreeNode) => Math.round(n.y)

function emptyShape(): Shape {
  return { items: [], contour: new Map() }
}

function addItem(shape: Shape, node: TreeNode, x: number) {
  shape.items.push({ node, x })
  const key = rowKey(node)
  const c = shape.contour.get(key)
  if (!c) shape.contour.set(key, [x, x])
  else shape.contour.set(key, [Math.min(c[0], x), Math.max(c[1], x)])
}

function mergeInto(target: Shape, source: Shape, dx: number) {
  for (const it of source.items) addItem(target, it.node, it.x + dx)
}

/**
 * Smallest offset for `right` so that, on every shared row, it sits clear of
 * `left`. `gapFor` gives the required centre-to-centre distance per row.
 */
function offsetToClear(left: Shape, right: Shape, gapFor: (row: number) => number): number {
  let dx = -Infinity
  for (const [row, [rl]] of right.contour) {
    const lc = left.contour.get(row)
    if (!lc) continue
    dx = Math.max(dx, lc[1] - rl + gapFor(row))
  }
  return dx
}

/** Split a shape into the cards on one row and everything else. */
function splitRow(shape: Shape, row: number): [Shape, Shape] {
  const on = emptyShape()
  const off = emptyShape()
  for (const it of shape.items) addItem(rowKey(it.node) === row ? on : off, it.node, it.x)
  return [on, off]
}

const byX = (a: TreeNode, b: TreeNode) => a.x - b.x || a.data.id.localeCompare(b.data.id)

function sameBothParentNodes(a: TreeNode, b: TreeNode) {
  return sameBothParents(parentIdsOf(a), parentIdsOf(b))
}

/** An ancestor family: the parents and the children they sit over. Used to score a layout. */
type UpUnit = { parents: TreeNode[]; kids: TreeNode[] }

type LayoutCtx = {
  nodeSep: number
  ancestorSibs: Map<TreeNode, TreeNode[]>
  placed: Set<TreeNode>
  units: UpUnit[]
  /**
   * How two colliding families above a couple move apart. `lean`: below the
   * focus couple only the block on the outer side of the chart moves, into
   * free space. `even`: both blocks move half the distance.
   */
  split: 'lean' | 'even'
}

/** Total horizontal distance between each set of parents and the centre of their children. */
function driftOf(units: UpUnit[]): number {
  let sum = 0
  for (const u of units) {
    const px = u.parents.reduce((s, p) => s + p.x, 0) / u.parents.length
    const kx = u.kids.map((k) => k.x)
    sum += Math.abs(px - (Math.min(...kx) + Math.max(...kx)) / 2)
  }
  return sum
}

/**
 * Lay out a person and everything above them as one rigid block: the person
 * and their siblings on one row (siblings on `sibSide`), the father's
 * subtree to the left and the mother's to the right, with the parent couple
 * centred over their children. Spouses are always adjacent: the father is the
 * rightmost card of his subtree's row and the mother the leftmost of hers, one
 * card step apart. Wider families further up shift outward as whole blocks.
 */
function upShape(
  person: TreeNode,
  sibs: TreeNode[],
  sibSide: number,
  ctx: LayoutCtx,
  reserve = 0,
  lean = 0,
): Shape {
  const { nodeSep } = ctx
  const shape = emptyShape()
  addItem(shape, person, 0)
  ctx.placed.add(person)

  // Full siblings sit nearest, half-siblings further out.
  const full = sibs.filter((s) => sameBothParentNodes(s, person)).sort(byX)
  const half = sibs.filter((s) => !sameBothParentNodes(s, person)).sort(byX)
  const outward = sibSide < 0 ? [...full].reverse().concat([...half].reverse()) : [...full, ...half]
  outward.forEach((s, i) => {
    addItem(shape, s, sibSide * (reserve + nodeSep * (i + 1)))
    ctx.placed.add(s)
  })

  const parents = (person.parents ?? []).filter((p) => !isStub(p.data) && !ctx.placed.has(p)).sort(byX)
  if (parents.length === 0) return shape

  // Centre the parents over the children they share with this person.
  const kidXs = shape.items
    .filter((it) => it.node === person || full.includes(it.node))
    .map((it) => it.x)
  const kidsCentre = (Math.min(...kidXs) + Math.max(...kidXs)) / 2

  if (parents.length >= 2) {
    const [father, mother] = parents
    // Below the focus couple every family leans one way: the father's side of
    // the chart grows left and the mother's side grows right.
    const left = upShape(father, ctx.ancestorSibs.get(father) ?? [], -1, ctx, 0, lean || -1)
    const right = upShape(mother, ctx.ancestorSibs.get(mother) ?? [], 1, ctx, 0, lean || 1)
    // The couple is rigid: mother exactly one card step right of father.
    // If the two families above would collide, those upper blocks move apart
    // as whole units instead of prising the couple apart. With the `lean`
    // split only the block on the outer side of the chart moves, into free
    // space; moving the inner block pushes it toward the other half of the
    // chart, which can force a bigger shift one generation down.
    const coupleRow = rowKey(father)
    const [leftRow, leftUp] = splitRow(left, coupleRow)
    const [rightRow, rightUp] = splitRow(right, coupleRow)
    const need = offsetToClear(leftUp, rightUp, () => nodeSep + FAMILY_GAP)
    const extra = Number.isFinite(need) ? Math.max(0, need - nodeSep) : 0
    const share = ctx.split === 'even' || lean === 0 ? 0.5 : lean < 0 ? 1 : 0
    const couple = emptyShape()
    mergeInto(couple, leftRow, 0)
    mergeInto(couple, rightRow, nodeSep)
    mergeInto(couple, leftUp, -extra * share)
    mergeInto(couple, rightUp, nodeSep + extra * (1 - share))
    ctx.units.push({ parents: [father, mother], kids: [person, ...full] })
    mergeInto(shape, couple, kidsCentre - nodeSep / 2)
  } else {
    const only = parents[0]
    const above = upShape(only, ctx.ancestorSibs.get(only) ?? [], sibSide, ctx, 0, lean || sibSide)
    mergeInto(shape, above, kidsCentre)
    ctx.units.push({ parents: [only], kids: [person, ...full] })
  }
  return shape
}

function spouseSideOf(node: TreeNode): number {
  const first = node.spouses?.[0]
  if (first && first.x !== node.x) return Math.sign(first.x - node.x)
  return node.data.data?.gender === 'F' ? -1 : 1
}

/**
 * Lay out a person, their partners, and every descendant below as one rigid
 * block. Children of each couple form a contiguous run, and the whole run is
 * centred under the couple.
 */
function downShape(person: TreeNode, ctx: LayoutCtx): Shape {
  const { nodeSep } = ctx
  const shape = emptyShape()
  addItem(shape, person, 0)
  ctx.placed.add(person)
  const side = spouseSideOf(person)
  const spouses = (person.spouses ?? []).filter((s) => !isStub(s.data))
  const spouseX = new Map<string, number>()
  // Alternate partners either side so each one is next to this person.
  spouses.forEach((s, i) => {
    const x = (i % 2 === 0 ? side : -side) * nodeSep * (Math.floor(i / 2) + 1)
    addItem(shape, s, x)
    spouseX.set(s.data.id, x)
    ctx.placed.add(s)
  })

  const kids = (person.children ?? []).filter((c) => !isStub(c.data) && !ctx.placed.has(c))
  if (kids.length === 0) return shape

  // Group children by their other parent, in the order partners sit on the row.
  const groups = new Map<string, TreeNode[]>()
  for (const kid of [...kids].sort(byX)) {
    const other = parentIdsOf(kid).find((id) => id !== person.data.id && spouseX.has(id)) ?? ''
    const list = groups.get(other) ?? []
    list.push(kid)
    groups.set(other, list)
  }
  const groupMid = (other: string) => (spouseX.has(other) ? spouseX.get(other)! / 2 : 0)
  const ordered = [...groups.entries()].sort((a, b) => groupMid(a[0]) - groupMid(b[0]))

  const block = emptyShape()
  const kidX = new Map<TreeNode, number>()
  let prev: { shape: Shape; group: string; hasSpouse: boolean } | null = null
  for (const [other, list] of ordered) {
    for (const kid of list) {
      const sub = downShape(kid, ctx)
      const hasSpouse = (kid.spouses ?? []).length > 0
      let dx = 0
      if (prev) {
        const kidRow = rowKey(kid)
        const tight = prev.group === other && !prev.hasSpouse && !hasSpouse
        dx = offsetToClear(block, sub, (row) => (row === kidRow && tight ? nodeSep : nodeSep + FAMILY_GAP))
        if (!Number.isFinite(dx)) dx = 0
      }
      mergeInto(block, sub, dx)
      kidX.set(kid, dx)
      prev = { shape: sub, group: other, hasSpouse }
    }
  }

  // Centre the children's run under the couple(s) they belong to.
  const wantMids: number[] = []
  const haveMids: number[] = []
  for (const [other, list] of ordered) {
    const xs = list.map((k) => kidX.get(k) ?? 0)
    haveMids.push((Math.min(...xs) + Math.max(...xs)) / 2)
    wantMids.push(groupMid(other))
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
  mergeInto(shape, block, mean(wantMids) - mean(haveMids))
  return shape
}

function placeBlocks(tree: ChartTree, main: TreeNode, ctx: LayoutCtx) {
  const { nodeSep } = ctx
  const down = downShape(main, ctx)
  const mainSibs = tree.data.filter((d) => d.sibling && !d.is_ancestry && rowKey(d) === rowKey(main))
  const sibSide = (main.spouses ?? []).length ? -spouseSideOf(main) : -1
  // Partners on the siblings' side (a second marriage) keep their place by the focus person.
  const partnersOnSibSide = Math.floor((main.spouses ?? []).length / 2)
  const reserve = partnersOnSibSide ? partnersOnSibSide * nodeSep + FAMILY_GAP : 0
  ctx.placed.delete(main)
  const up = upShape(main, mainSibs, sibSide, ctx, reserve)

  const all = emptyShape()
  mergeInto(all, down, 0)
  for (const it of up.items) if (it.node !== main) addItem(all, it.node, it.x)

  for (const it of all.items) it.node.x = it.x

  // Anything the walk did not reach goes to the far right of its row, clear of
  // every block, rather than being pushed through a family.
  const rest = tree.data.filter((d) => !isStub(d.data) && !ctx.placed.has(d))
  for (const node of rest.sort(byX)) {
    const c = all.contour.get(rowKey(node))
    const x = c ? c[1] + nodeSep + FAMILY_GAP : node.x
    addItem(all, node, x)
    node.x = x
  }
}

/**
 * Place every generation as nested family blocks so couples are never split,
 * children stay together under their parents, and each generation keeps the
 * left-to-right order of the one below.
 */
function layoutSubtrees(tree: ChartTree, nodeSep: number, ancestorSibs: Map<TreeNode, TreeNode[]>) {
  const main = tree.data.find((d) => d.data.id === tree.main_id && !d.added && !d.sibling && !d.is_ancestry)
  if (!main) return
  const start = new Map(tree.data.map((d) => [d, d.x]))

  // Lay the chart out both ways and keep the one whose parents sit closest
  // over their children, then the narrower one.
  let best: { x: Map<TreeNode, number>; drift: number; width: number } | null = null
  for (const split of ['lean', 'even'] as const) {
    for (const [d, x] of start) d.x = x
    const ctx: LayoutCtx = { nodeSep, ancestorSibs, placed: new Set(), units: [], split }
    placeBlocks(tree, main, ctx)
    const xs = tree.data.map((d) => d.x)
    const result = { x: new Map(tree.data.map((d) => [d, d.x])), drift: driftOf(ctx.units), width: Math.max(...xs) - Math.min(...xs) }
    const better =
      !best || result.drift < best.drift - 1 || (Math.abs(result.drift - best.drift) <= 1 && result.width < best.width - 1)
    if (better) best = result
  }
  if (best) for (const [d, x] of best.x) d.x = x

  // Keep the library's link anchors in step with the new positions.
  for (const d of tree.data) {
    const n = d as TreeNode & { sx?: number; sy?: number; psx?: number; psy?: number }
    if (n.added && n.spouse) {
      n.sx = (n.x + n.spouse.x) / 2
      n.sy = n.y
    } else if (n.sx !== undefined) {
      n.sx = n.x
      n.sy = n.y
    }
  }
  for (const d of tree.data) {
    const n = d as TreeNode & { psx?: number; psy?: number; children?: TreeNode[] }
    for (const child of n.children ?? []) {
      const c = child as TreeNode & { psx?: number; psy?: number }
      const other = (n.spouses ?? []).find((s) => parentIdsOf(child).includes(s.data.id)) as
        | (TreeNode & { sx?: number })
        | undefined
      c.psx = other?.sx ?? n.x
      c.psy = n.y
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
  const levelSep = store.state?.level_separation ?? LEVEL_SEP
  keepFullSiblingsOfMain(tree, nodeSep)
  const ancestorSibs = addAncestorSiblings(tree)
  layoutSubtrees(tree, nodeSep, ancestorSibs)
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
  const treeH = Math.max(y1 - y0 + CARD_H, 1)
  const kWidth = (width - padX) / treeW
  const kHeight = (height - padY) / treeH
  const minK = innerWidth < 760 ? 0.42 : 0.52
  let k = Math.min(kWidth, kHeight, 1)
  // If a true fit would shrink cards below a readable size, keep a floor
  // and centre on the focus person so every generation still fits vertically.
  if (k < minK) k = Math.min(Math.max(minK, Math.min(kHeight, 1)), 1)

  // When the whole tree is too wide, frame the focus person with their
  // parents and grandparents, so the nearest lines up are on screen, and
  // shrink a little (never below the readable floor) to fit them.
  const core: TreeNode[] = main ? [main] : []
  for (const p of main?.parents ?? []) {
    core.push(p)
    for (const gp of p.parents ?? []) core.push(gp)
  }
  const cxs = core.map((d) => d.x)
  const coreX0 = cxs.length ? Math.min(...cxs) : x0
  const coreX1 = cxs.length ? Math.max(...cxs) : x1

  let fitsX = treeW * k <= width - padX / 2
  if (!fitsX) {
    const coreW = coreX1 - coreX0 + 228
    k = Math.min(k, Math.max(minK, (width - padX) / coreW))
    fitsX = treeW * k <= width - padX / 2
  }
  const fitsY = treeH * k <= height - padY / 2
  const cx = fitsX ? (x0 + x1) / 2 : (coreX0 + coreX1) / 2
  // Vertically, frame the same nearby generations plus any children, so a
  // focus person with no descendants does not leave the lower half empty.
  const cys = [...core, ...((main as { children?: TreeNode[] } | undefined)?.children ?? [])].map((d) => d.y)
  const cy = fitsY || !cys.length ? (y0 + y1) / 2 : (Math.min(...cys) + Math.max(...cys)) / 2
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

export type LinkNode = {
  data: { id: string }
  x: number
  y: number
  tid?: string
}

export type LinkDatum = {
  source: LinkNode | LinkNode[]
  target: LinkNode | LinkNode[]
  spouse?: boolean
  is_ancestry?: boolean
}

const asNodes = (x: LinkNode | LinkNode[]): LinkNode[] => (Array.isArray(x) ? x : [x]).filter(Boolean)

/**
 * A key for one drawn card, not for the person on it. When the same ancestors
 * are reached by two routes (pedigree collapse, or a data error that makes a
 * husband and wife look like siblings) family-chart draws them twice, as
 * separate cards. Keying lines by person id would merge both copies' lines
 * onto the first copy and leave the second with none.
 */
const cardKeys = new WeakMap<object, string>()
let cardSeq = 0
function cardKey(node: LinkNode): string {
  let key = cardKeys.get(node)
  if (!key) {
    key = `${node.tid ?? node.data.id}#${++cardSeq}`
    cardKeys.set(node, key)
  }
  return key
}

/** The distinct parent cards of a parent-child link (a lone parent is listed twice by the library). */
function uniqueParents(link: LinkDatum): LinkNode[] {
  const ancestry = Array.isArray(link.target)
  const parents = ancestry ? asNodes(link.target) : asNodes(link.source)
  return [...new Set(parents.filter((node) => node?.data?.id))]
}

/** One sibling bar per parent couple as drawn: per pair of parent cards, not per pair of people. */
function coupleKey(parents: LinkNode[]): string {
  return `pc:${parents.map(cardKey).sort().join(',')}`
}

function childNode(link: LinkDatum): LinkNode | null {
  const ancestry = Array.isArray(link.target)
  const child = ancestry ? asNodes(link.source)[0] : asNodes(link.target)[0]
  return child ?? null
}

/** Vertical-then-horizontal-then-vertical elbow with small rounded corners and no overshoot. */
function elbowPath(x1: number, y1: number, midY: number, x2: number, y2: number, radius = 8): string {
  const dirY1 = Math.sign(midY - y1) || 1
  const dirX = Math.sign(x2 - x1)
  const dirY2 = Math.sign(y2 - midY) || 1
  if (dirX === 0) {
    return `M${x1},${y1}L${x2},${y2}`
  }
  const r1 = Math.min(radius, Math.abs(midY - y1) / 2, Math.abs(x2 - x1) / 2)
  const r2 = Math.min(radius, Math.abs(y2 - midY) / 2, Math.abs(x2 - x1) / 2)
  return [
    `M${x1},${y1}`,
    `L${x1},${midY - dirY1 * r1}`,
    `Q${x1},${midY} ${x1 + dirX * r1},${midY}`,
    `L${x2 - dirX * r2},${midY}`,
    `Q${x2},${midY} ${x2},${midY + dirY2 * r2}`,
    `L${x2},${y2}`,
  ].join('')
}

type CoupleGroup = {
  key: string
  parents: LinkNode[]
  parentY: number
  childY: number
  midX: number
  x0: number
  x1: number
  toward: number
  links: { link: LinkDatum; child: LinkNode }[]
}

/** Clearance between a sibling bar and the card edges above and below it. */
export const BUS_CARD_CLEARANCE = 14
/** Preferred and minimum spacing between parallel sibling bars in one gap. */
export const BUS_LANE_STEP = 18
export const BUS_LANE_MIN = 12
/** Bars closer than this horizontally are treated as touching, so they get separate lanes. */
export const BUS_NEAR_X = 40


function permutations(n: number): number[][] {
  const out: number[][] = []
  const walk = (prefix: number[], rest: number[]) => {
    if (rest.length === 0) out.push(prefix)
    rest.forEach((v, i) => walk([...prefix, v], [...rest.slice(0, i), ...rest.slice(i + 1)]))
  }
  walk([], [...Array(n).keys()])
  return out
}

/** Count stems of one family that would cross another family's bar in the same gap. */
function crossingsAmong(list: CoupleGroup[], busY: Map<string, number>): number {
  let count = 0
  for (const a of list) {
    const ay = busY.get(a.key)!
    const childEdge = a.childY - a.toward * (CARD_H / 2)
    const parentEnd = a.parents.length >= 2 ? a.parentY : a.parentY + a.toward * (CARD_H / 2)
    const stems = [
      ...a.links.map(({ child }) => ({ x: child.x, y0: Math.min(ay, childEdge), y1: Math.max(ay, childEdge) })),
      { x: a.midX, y0: Math.min(ay, parentEnd), y1: Math.max(ay, parentEnd) },
    ]
    for (const b of list) {
      if (b === a) continue
      const by = busY.get(b.key)!
      for (const st of stems) {
        if (st.x > b.x0 + 0.5 && st.x < b.x1 - 0.5 && by > st.y0 + 0.5 && by < st.y1 - 0.5) count++
      }
    }
  }
  return count
}

export type BusSegment = { key: string; y: number; x0: number; x1: number; gapTop: number; gapBottom: number }
export type StemSegment = { key: string; x: number; y0: number; y1: number }
export type LinkPlan = {
  paths: Map<LinkDatum, string>
  buses: BusSegment[]
  stems: StemSegment[]
  /** The parent cards each parent-child path is actually drawn up to. */
  routedParents: Map<LinkDatum, LinkNode[]>
}

/**
 * Work out every connector: one sibling bar per couple, each in its own lane
 * when bars in the same gap would otherwise sit on or near one another, a
 * stem from the bar's midpoint up to the middle of the marriage line, and a
 * flat marriage line at card mid-height.
 */
export function planFamilyLinks(all: LinkDatum[]): LinkPlan {
  const groups = new Map<string, CoupleGroup>()
  const spouseLinks: { link: LinkDatum; a: LinkNode; b: LinkNode }[] = []

  for (const link of all) {
    if (!link) continue
    if (link.spouse) {
      const [a, b] = [...asNodes(link.source), ...asNodes(link.target)]
      if (a && b) spouseLinks.push({ link, a, b })
      continue
    }
    const parents = uniqueParents(link)
    const child = childNode(link)
    if (!child || parents.length === 0) continue
    const key = coupleKey(parents)
    let group = groups.get(key)
    if (!group) {
      const parentY = parents.reduce((s, p) => s + p.y, 0) / parents.length
      const midX = parents.reduce((s, p) => s + p.x, 0) / parents.length
      const toward = Math.sign(child.y - parentY) || 1
      group = { key, parents, parentY, childY: child.y, midX, x0: midX, x1: midX, toward, links: [] }
      groups.set(key, group)
    }
    group.links.push({ link, child })
    group.childY = child.y
    group.x0 = Math.min(group.x0, child.x, group.midX)
    group.x1 = Math.max(group.x1, child.x, group.midX)
  }

  // Edge of the parent cards facing the children.
  const parentEdge = (parentY: number, toward: number) => parentY + toward * (CARD_H / 2)

  // Interval-colour the bars in each gap so overlapping or nearby bars never share a y.
  const laneOf = new Map<string, number>()
  const lanesIn = new Map<string, number>()
  const gapKey = (g: CoupleGroup) => `${Math.round(Math.min(g.parentY, g.childY))}:${Math.round(Math.max(g.parentY, g.childY))}`
  const buckets = new Map<string, CoupleGroup[]>()
  for (const group of groups.values()) {
    const k = gapKey(group)
    const list = buckets.get(k) ?? []
    list.push(group)
    buckets.set(k, list)
  }
  const gapBounds = (group: CoupleGroup) => {
    const top = parentEdge(group.parentY, group.toward)
    const bottom = group.childY - group.toward * (CARD_H / 2)
    return { lo: Math.min(top, bottom) + BUS_CARD_CLEARANCE, hi: Math.max(top, bottom) - BUS_CARD_CLEARANCE }
  }
  const laneY = (group: CoupleGroup, slot: number, n: number) => {
    const { lo, hi } = gapBounds(group)
    const step = n > 1 ? Math.min(BUS_LANE_STEP, (hi - lo) / (n - 1)) : 0
    // Centre the lane set in the gap; slot 0 is nearest the parents.
    const offset = (slot - (n - 1) / 2) * step
    const y = (lo + hi) / 2 + (group.toward > 0 ? offset : -offset)
    return Math.max(lo, Math.min(hi, y))
  }
  const slotOf = new Map<string, number>()

  for (const [k, list] of buckets) {
    list.sort((a, b) => a.x0 - b.x0 || a.x1 - b.x1)
    const laneEnds: number[] = []
    for (const group of list) {
      let lane = 0
      while (laneEnds[lane] !== undefined && group.x0 < laneEnds[lane] + BUS_NEAR_X) lane += 1
      laneEnds[lane] = group.x1
      laneOf.set(group.key, lane)
    }
    const n = Math.max(1, laneEnds.length)
    lanesIn.set(k, n)
    // Order the lanes top to bottom so the fewest stems cross another bar.
    let best = [...Array(n).keys()]
    if (n > 1 && n <= 6) {
      let bestScore = Infinity
      for (const perm of permutations(n)) {
        const ys = new Map(list.map((g) => [g.key, laneY(g, perm[laneOf.get(g.key) ?? 0], n)]))
        const score = crossingsAmong(list, ys)
        if (score < bestScore) {
          bestScore = score
          best = perm
        }
      }
    }
    for (const group of list) slotOf.set(group.key, best[laneOf.get(group.key) ?? 0])
  }

  const busYOf = (group: CoupleGroup) =>
    laneY(group, slotOf.get(group.key) ?? 0, lanesIn.get(gapKey(group)) ?? 1)

  const paths = new Map<LinkDatum, string>()
  const buses: BusSegment[] = []
  const stems: StemSegment[] = []
  const routedParents = new Map<LinkDatum, LinkNode[]>()

  for (const group of groups.values()) {
    const busY = busYOf(group)
    // A couple's stem meets the marriage line at its midpoint, forming a
    // continuous T. A single parent's stem tucks under the card edge.
    const joinY = group.parents.length >= 2 ? group.parentY : parentEdge(group.parentY, group.toward)
    for (const { link, child } of group.links) {
      paths.set(link, elbowPath(child.x, child.y, busY, group.midX, joinY))
      routedParents.set(link, group.parents)
      const childEdge = child.y - group.toward * (CARD_H / 2)
      stems.push({ key: group.key, x: child.x, y0: Math.min(childEdge, busY), y1: Math.max(childEdge, busY) })
    }
    const parentStemEnd = group.parents.length >= 2 ? group.parentY : parentEdge(group.parentY, group.toward)
    stems.push({ key: group.key, x: group.midX, y0: Math.min(busY, parentStemEnd), y1: Math.max(busY, parentStemEnd) })
    const top = parentEdge(group.parentY, group.toward)
    const bottom = group.childY - group.toward * (CARD_H / 2)
    buses.push({
      key: group.key,
      y: busY,
      x0: group.x0,
      x1: group.x1,
      gapTop: Math.min(top, bottom),
      gapBottom: Math.max(top, bottom),
    })
  }

  for (const { link, a, b } of spouseLinks) {
    // Marriage line sits at the vertical centre of both cards. Ends tuck a
    // couple of pixels under each card so the join is flush, with no gap.
    const y = (a.y + b.y) / 2
    const left = Math.min(a.x, b.x)
    const right = Math.max(a.x, b.x)
    const overlap = 3
    const x1 = left + CARD_W / 2 - overlap
    const x2 = right - CARD_W / 2 + overlap
    if (x2 > x1) paths.set(link, `M${x1},${y}L${x2},${y}`)
  }

  return { paths, buses, stems, routedParents }
}

/**
 * Redraw family-chart links so each couple has its own connector, bars on
 * the same generation do not merge into one line, and d3.curveBasis cannot
 * hook under a neighbouring card.
 */
export function rerouteFamilyLinks(svg: SVGElement | null, tree?: { data: unknown[] } | null) {
  if (!svg) return
  let sel = d3.select(svg).selectAll<SVGPathElement, LinkDatum>('path.link')
  // Links leaving the chart (from the previous focus person) would normally
  // be removed when their exit transition ends. We interrupt transitions
  // below, so remove them now, or stale lines pile up over the new tree.
  if (tree?.data) {
    const live = new Set<unknown>(tree.data)
    sel
      .filter((link) => !link || ![...asNodes(link.source), ...asNodes(link.target)].every((n) => live.has(n)))
      .interrupt('op')
      .interrupt('path')
      .remove()
    sel = d3.select(svg).selectAll<SVGPathElement, LinkDatum>('path.link')
  }
  sel.interrupt('path')
  sel.interrupt()
  // The library fades links in on the same transition we interrupt, so they
  // would otherwise stay at opacity 0.
  sel.style('opacity', '1')
  const plan = planFamilyLinks(sel.data())
  sel.attr('d', function (link) {
    const drawn = plan.paths.get(link)
    if (drawn) return drawn
    // Leave any unrecognised link as the library drew it.
    return d3.select(this).attr('d') ?? ''
  })
}
