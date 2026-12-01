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
}

type FamilyBlock = {
  cores: TreeNode[]
  leftSibs: TreeNode[]
  rightSibs: TreeNode[]
}

function parentIdsOf(node: TreeNode): string[] {
  return (node.data.rels?.parents ?? []).map(String).filter(Boolean)
}

function sharedParentCount(a: TreeNode, b: TreeNode): number {
  const other = new Set(parentIdsOf(b))
  return parentIdsOf(a).filter((id) => other.has(id)).length
}

function partnerOnRow(node: TreeNode, row: TreeNode[]): TreeNode | undefined {
  const hinted = [node.coparent, node.spouse, ...(node.spouses ?? [])].filter((n): n is TreeNode => !!n)
  for (const cand of hinted) {
    if (cand !== node && row.includes(cand)) return cand
  }
  const ids = new Set((node.data.rels?.spouses ?? []).map(String))
  if (ids.size === 0) return undefined
  return row.find((n) => n !== node && ids.has(n.data.id))
}

function coreCenter(block: FamilyBlock): number {
  return block.cores.reduce((s, n) => s + n.x, 0) / block.cores.length
}

function bloodChildren(cores: TreeNode[], childRow: TreeNode[]): TreeNode[] {
  const ids = new Set(cores.map((c) => c.data.id))
  return childRow.filter((n) => parentIdsOf(n).some((id) => ids.has(id)))
}

/**
 * Group a generation into family blocks: a couple (or single person) with
 * that person's siblings packed on their outer side, never between the couple
 * and never between unrelated families.
 */
function buildBlocks(row: TreeNode[]): FamilyBlock[] {
  const used = new Set<TreeNode>()
  const blocks: FamilyBlock[] = []

  const cores = [...row].filter((n) => !n.sibling && !isStub(n.data)).sort((a, b) => a.x - b.x)
  for (const node of cores) {
    if (used.has(node)) continue
    const partner = partnerOnRow(node, row)
    const pair =
      partner && !partner.sibling && !used.has(partner)
        ? [node, partner].sort((a, b) => a.x - b.x)
        : [node]
    for (const n of pair) used.add(n)
    blocks.push({ cores: pair, leftSibs: [], rightSibs: [] })
  }

  const leftovers = row.filter((n) => !used.has(n) && !isStub(n.data))
  for (const sib of leftovers) {
    let best: FamilyBlock | undefined
    let bestScore = 0
    let bestCore: TreeNode | undefined
    for (const block of blocks) {
      for (const core of block.cores) {
        const score = sharedParentCount(sib, core)
        if (score > bestScore) {
          bestScore = score
          best = block
          bestCore = core
        }
      }
    }
    if (!best || !bestCore || bestScore === 0) {
      blocks.push({ cores: [sib], leftSibs: [], rightSibs: [] })
      used.add(sib)
      continue
    }
    const left = best.cores[0]
    const right = best.cores[best.cores.length - 1]
    if (best.cores.length === 2 && bestCore === right && left !== right) best.rightSibs.push(sib)
    else if (best.cores.length === 2 && bestCore === left && left !== right) best.leftSibs.push(sib)
    else if (sib.x <= bestCore.x) best.leftSibs.push(sib)
    else best.rightSibs.push(sib)
    used.add(sib)
  }

  return blocks
}

function coreExtent(block: FamilyBlock, coreCentre: number, nodeSep: number) {
  const coreWidth = (block.cores.length - 1) * nodeSep
  return { left: coreCentre - coreWidth / 2, right: coreCentre + coreWidth / 2 }
}

function slotsBetween(leftCoreRight: number, rightCoreLeft: number, nodeSep: number) {
  return Math.max(0, Math.round((rightCoreLeft - leftCoreRight) / nodeSep) - 1)
}

/**
 * Pack couples above their children first (cores only). A large sibling wing
 * must not shove another parent couple across the row. Siblings then fill the
 * gaps beside their own couple, overflowing to the couple's other side if the
 * near-side gap is too tight.
 */
function packBlocks(blocks: FamilyBlock[], desired: number[], nodeSep: number) {
  if (blocks.length === 0) return
  const order = blocks.map((_, i) => i).sort((a, b) => desired[a] - desired[b] || coreCenter(blocks[a]) - coreCenter(blocks[b]))
  const ordered = order.map((i) => blocks[i])
  const want = order.map((i) => desired[i])
  let centres = want.slice()

  // 1. Separate overlapping cores only, so a wide sibling group cannot evict a neighbour.
  for (let iter = 0; iter < 48; iter++) {
    let moved = false
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = coreExtent(ordered[i], centres[i], nodeSep)
      const b = coreExtent(ordered[i + 1], centres[i + 1], nodeSep)
      const need = nodeSep - (b.left - a.right)
      if (need > 0.5) {
        centres[i] -= need / 2
        centres[i + 1] += need / 2
        moved = true
      }
    }
    if (!moved) break
  }

  // 2. Pull each core back toward its children as far as neighbours allow.
  for (let iter = 0; iter < 24; iter++) {
    let moved = false
    for (let i = 0; i < ordered.length; i++) {
      const delta = want[i] - centres[i]
      if (Math.abs(delta) < 0.5) continue
      let next = want[i]
      if (i > 0) {
        const left = coreExtent(ordered[i - 1], centres[i - 1], nodeSep)
        const minCentre = left.right + nodeSep + ((ordered[i].cores.length - 1) * nodeSep) / 2
        if (next < minCentre) next = minCentre
      }
      if (i < ordered.length - 1) {
        const right = coreExtent(ordered[i + 1], centres[i + 1], nodeSep)
        const maxCentre = right.left - nodeSep - ((ordered[i].cores.length - 1) * nodeSep) / 2
        if (next > maxCentre) next = maxCentre
      }
      if (Math.abs(next - centres[i]) > 0.5) {
        centres[i] = next
        moved = true
      }
    }
    if (!moved) break
  }

  // 3. Place cores, then seat siblings in the leftover gaps without moving cores.
  ordered.forEach((block, i) => {
    const coreWidth = (block.cores.length - 1) * nodeSep
    const coreLeft = centres[i] - coreWidth / 2
    block.cores.forEach((n, k) => {
      n.x = coreLeft + k * nodeSep
    })
  })

  const leftOf: TreeNode[][] = ordered.map((block) => [...block.leftSibs].sort((a, b) => a.x - b.x || a.data.id.localeCompare(b.data.id)))
  const rightOf: TreeNode[][] = ordered.map((block) => [...block.rightSibs].sort((a, b) => a.x - b.x || a.data.id.localeCompare(b.data.id)))

  for (let i = 0; i < ordered.length; i++) {
    const coreLeft = ordered[i].cores[0].x
    const coreRight = ordered[i].cores[ordered[i].cores.length - 1].x
    const prevRight = i > 0 ? ordered[i - 1].cores[ordered[i - 1].cores.length - 1].x : coreLeft - nodeSep * (leftOf[i].length + 2)
    const nextLeft = i < ordered.length - 1 ? ordered[i + 1].cores[0].x : coreRight + nodeSep * (rightOf[i].length + 2)
    let leftFit = slotsBetween(prevRight, coreLeft, nodeSep)
    let rightFit = slotsBetween(coreRight, nextLeft, nodeSep)

    // Prefer keeping overflow siblings on their own couple rather than jumping a neighbour.
    let lefts = leftOf[i]
    let rights = rightOf[i]
    if (lefts.length > leftFit) {
      const overflow = lefts.slice(0, lefts.length - leftFit)
      lefts = lefts.slice(lefts.length - leftFit)
      rights = [...rights, ...overflow]
    }
    if (rights.length > rightFit) {
      const overflow = rights.slice(rightFit)
      rights = rights.slice(0, rightFit)
      // Room on the left after the first overflow trim?
      const extraLeft = leftFit - lefts.length
      if (extraLeft > 0) {
        const toLeft = overflow.slice(0, extraLeft)
        const rest = overflow.slice(extraLeft)
        lefts = [...toLeft, ...lefts]
        // Rest has no adjacent gap: park them just outside the neighbour, still on this family's side of the row if possible.
        if (rest.length) rights = [...rights, ...rest]
      } else if (overflow.length) {
        rights = [...rights, ...overflow]
      }
    }

    // If a side is still over-full, place extras beyond the neighbouring core
    // (further out), never through it.
    if (lefts.length > leftFit) {
      const extra = lefts.length - leftFit
      const adjacent = lefts.slice(lefts.length - leftFit)
      const beyond = lefts.slice(0, extra)
      // Positions: adjacent just left of core; beyond left of previous core.
      beyond.forEach((n, k) => {
        n.x = prevRight - nodeSep * (beyond.length - k)
      })
      adjacent.forEach((n, k) => {
        n.x = coreLeft - nodeSep * (adjacent.length - k)
      })
      lefts = [...beyond, ...adjacent]
    } else {
      lefts.forEach((n, k) => {
        n.x = coreLeft - nodeSep * (lefts.length - k)
      })
    }
    if (rights.length > rightFit) {
      const adjacent = rights.slice(0, rightFit)
      const beyond = rights.slice(rightFit)
      adjacent.forEach((n, k) => {
        n.x = coreRight + nodeSep * (k + 1)
      })
      beyond.forEach((n, k) => {
        n.x = nextLeft + nodeSep * (k + 1)
      })
      rights = [...adjacent, ...beyond]
    } else {
      rights.forEach((n, k) => {
        n.x = coreRight + nodeSep * (k + 1)
      })
    }

    ordered[i].leftSibs = lefts
    ordered[i].rightSibs = rights
  }
}

/**
 * Re-pack every generation so each couple sits together, their siblings sit
 * beside them, children stay in a contiguous group, and parents centre above
 * their own children. This stops ancestor siblings being pushed through
 * unrelated families, which had stretched connector lines across the row.
 */
function parentsOnRow(node: TreeNode, parentRow: TreeNode[]): TreeNode[] {
  const ids = new Set(parentIdsOf(node))
  return parentRow.filter((n) => ids.has(n.data.id))
}

function arrangeFamilies(tree: ChartTree, nodeSep: number) {
  const rows = new Map<number, TreeNode[]>()
  for (const node of tree.data) {
    if (isStub(node.data)) continue
    const key = Math.round(node.y)
    const row = rows.get(key) ?? []
    row.push(node)
    rows.set(key, row)
  }
  const ys = [...rows.keys()].sort((a, b) => a - b)
  if (ys.length === 0) return

  const main = tree.data.find((d) => d.data.id === tree.main_id && !d.added && !d.sibling)
  const mainY = main ? Math.round(main.y) : 0

  const blocksOf = new Map<number, FamilyBlock[]>()
  for (const y of ys) blocksOf.set(y, buildBlocks(rows.get(y)!))

  const packKeeping = (y: number) => {
    const blocks = blocksOf.get(y)
    if (!blocks || blocks.length === 0) return
    packBlocks(
      blocks,
      blocks.map((b) => coreCenter(b)),
      nodeSep,
    )
  }

  const packCentredOnChildren = (y: number, childY: number) => {
    const blocks = blocksOf.get(y)
    const childRow = rows.get(childY) ?? []
    if (!blocks || blocks.length === 0) return
    const desired = blocks.map((b) => {
      const kids = bloodChildren(b.cores, childRow)
      if (kids.length === 0) return coreCenter(b)
      return kids.reduce((s, n) => s + n.x, 0) / kids.length
    })
    packBlocks(blocks, desired, nodeSep)
  }

  const packUnderParents = (y: number, parentY: number) => {
    const blocks = blocksOf.get(y)
    const parentRow = rows.get(parentY) ?? []
    if (!blocks || blocks.length === 0) return
    const desired = blocks.map((b) => {
      const xs: number[] = []
      for (const core of b.cores) {
        const pars = parentsOnRow(core, parentRow)
        if (pars.length === 0) continue
        xs.push(pars.reduce((s, n) => s + n.x, 0) / pars.length)
      }
      if (xs.length === 0) return coreCenter(b)
      return xs.reduce((s, x) => s + x, 0) / xs.length
    })
    packBlocks(blocks, desired, nodeSep)
  }

  // Glue families on the focus row, then walk up and down so parents sit
  // above their own children and descendants stay under their own parents.
  // Ancestor rows must not be pulled under more distant ancestors — that
  // was leaving a long bar from grandparents sitting far off to one side.
  // A few passes settle overlaps that a single walk would push into a neighbour.
  packKeeping(mainY)
  for (let pass = 0; pass < 8; pass++) {
    for (const y of ys.filter((y) => y < mainY).reverse()) {
      const below = ys.find((other) => other > y)
      if (below != null) packCentredOnChildren(y, below)
      else packKeeping(y)
    }
    for (const y of ys.filter((y) => y >= mainY)) {
      const above = [...ys].reverse().find((other) => other < y)
      if (above != null) packUnderParents(y, above)
    }
    for (const y of ys) resolveRowOverlaps(rows.get(y) ?? [], nodeSep)
  }
  for (const y of ys) resolveRowOverlaps(rows.get(y) ?? [], nodeSep)
}

/**
 * Last safety net: no two cards on the same row may sit closer than a card
 * width, so a sibling wing cannot overlap a neighbouring couple.
 */
function resolveRowOverlaps(nodes: TreeNode[], nodeSep: number) {
  const minGap = Math.max(nodeSep, CARD_W)
  const seen = new Set<string>()
  const list: TreeNode[] = []
  for (const n of [...nodes].sort((a, b) => a.x - b.x || a.data.id.localeCompare(b.data.id))) {
    if (isStub(n.data) || seen.has(n.data.id)) continue
    seen.add(n.data.id)
    list.push(n)
  }
  for (let iter = 0; iter < 80; iter++) {
    list.sort((a, b) => a.x - b.x || a.data.id.localeCompare(b.data.id))
    let moved = false
    for (let i = 0; i < list.length - 1; i++) {
      const need = minGap - (list[i + 1].x - list[i].x)
      if (need > 0.5) {
        list[i].x -= need / 2
        list[i + 1].x += need / 2
        moved = true
      }
    }
    if (!moved) break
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
  arrangeFamilies(tree, nodeSep)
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

/** Card size must match FamilyView setCardDim. */
export const CARD_W = 228
export const CARD_H = 90

type LinkNode = {
  data: { id: string }
  x: number
  y: number
  tid?: string
}

type LinkDatum = {
  source: LinkNode | LinkNode[]
  target: LinkNode | LinkNode[]
  spouse?: boolean
  is_ancestry?: boolean
}

const asNodes = (x: LinkNode | LinkNode[]): LinkNode[] => (Array.isArray(x) ? x : [x]).filter(Boolean)

function coupleKey(link: LinkDatum): string {
  if (link.spouse) {
    const ids = [...asNodes(link.source), ...asNodes(link.target)].map((n) => n.data.id).sort()
    return `sp:${ids.join(',')}`
  }
  const ancestry = Array.isArray(link.target)
  const parents = ancestry ? asNodes(link.target) : asNodes(link.source)
  const ids = [...new Set(parents.map((n) => n.data.id))].sort()
  return `pc:${ids.join(',')}`
}

function uniqueParents(link: LinkDatum): LinkNode[] {
  const ancestry = Array.isArray(link.target)
  const parents = ancestry ? asNodes(link.target) : asNodes(link.source)
  const seen = new Set<string>()
  const out: LinkNode[] = []
  for (const node of parents) {
    const id = node?.data?.id
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(node)
  }
  return out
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

/**
 * Redraw family-chart links so each couple has its own connector, bars on
 * the same generation do not merge into one line, and d3.curveBasis cannot
 * hook under a neighbouring card.
 */
export function rerouteFamilyLinks(svg: SVGElement | null) {
  if (!svg) return
  const sel = d3.select(svg).selectAll<SVGPathElement, LinkDatum>('path.link')
  sel.interrupt('path')
  sel.interrupt()
  // The library fades links in on the same transition we interrupt, so they
  // would otherwise stay at opacity 0.
  sel.style('opacity', '1')

  const groups = new Map<string, CoupleGroup>()
  const spouseLinks: { link: LinkDatum; a: LinkNode; b: LinkNode }[] = []

  sel.each(function (link) {
    if (!link) return
    if (link.spouse) {
      const [a, b] = [...asNodes(link.source), ...asNodes(link.target)]
      if (a && b) spouseLinks.push({ link, a, b })
      return
    }
    const parents = uniqueParents(link)
    const child = childNode(link)
    if (!child || parents.length === 0) return
    const key = coupleKey(link)
    let group = groups.get(key)
    if (!group) {
      const parentY = parents.reduce((s, p) => s + p.y, 0) / parents.length
      const midX =
        parents.length === 1 ? parents[0].x : parents.reduce((s, p) => s + p.x, 0) / parents.length
      const toward = Math.sign(child.y - parentY) || 1
      group = {
        key,
        parents,
        parentY,
        childY: child.y,
        midX,
        x0: midX,
        x1: midX,
        toward,
        links: [],
      }
      groups.set(key, group)
    }
    group.links.push({ link, child })
    group.childY = child.y
    group.x0 = Math.min(group.x0, child.x, group.midX)
    group.x1 = Math.max(group.x1, child.x, group.midX)
  })

  // Bottom edge of the parent cards: the sibling bar lives in the gap below this,
  // while the drop stem itself meets a couple's marriage line at mid-height.
  const parentEdge = (parentY: number, toward: number) => parentY + toward * (CARD_H / 2)

  // Assign a mid-line lane to each couple so overlapping bars do not share a y.
  const laneOf = new Map<string, number>()
  const LANE = 11
  const packed = [...groups.values()].sort((a, b) => a.x0 - b.x0 || a.midX - b.midX)
  const buckets = new Map<string, CoupleGroup[]>()
  for (const group of packed) {
    const gap = `${Math.round(group.parentY)}:${Math.round(group.childY)}`
    const list = buckets.get(gap) ?? []
    list.push(group)
    buckets.set(gap, list)
  }
  for (const list of buckets.values()) {
    const lanes: { x1: number }[] = []
    for (const group of list) {
      let lane = 0
      while (lanes[lane] && group.x0 < lanes[lane].x1 + 16) lane += 1
      lanes[lane] = { x1: group.x1 }
      laneOf.set(group.key, lane)
    }
  }

  const midYOf = (group: CoupleGroup) => {
    const top = parentEdge(group.parentY, group.toward)
    const bottom = group.childY - group.toward * (CARD_H / 2)
    const gap = bottom - top
    // Place the first lane near the middle of the gap, then step toward the children.
    const base = top + gap * 0.45
    const lane = laneOf.get(group.key) ?? 0
    const midY = base + group.toward * lane * LANE
    // Keep the bar inside the gap so it does not run through a card.
    if (group.toward > 0) return Math.max(top + 10, Math.min(bottom - 8, midY))
    return Math.min(top - 10, Math.max(bottom + 8, midY))
  }

  const pathFor = new Map<LinkDatum, string>()

  for (const group of groups.values()) {
    const midY = midYOf(group)
    // Meet a couple's marriage bar at its midpoint, forming a continuous T.
    // A single parent has no marriage bar; the stem is tucked under the card
    // and emerges flush with the lower (or upper) edge.
    const joinY = group.parents.length >= 2 ? group.parentY : parentEdge(group.parentY, group.toward)
    for (const { link, child } of group.links) {
      pathFor.set(link, elbowPath(child.x, child.y, midY, group.midX, joinY))
    }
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
    if (x2 > x1) pathFor.set(link, `M${x1},${y}L${x2},${y}`)
  }

  sel.attr('d', function (link) {
    const drawn = pathFor.get(link)
    if (drawn) return drawn
    // Leave any unrecognised link as the library drew it.
    return d3.select(this).attr('d') ?? ''
  })
}
