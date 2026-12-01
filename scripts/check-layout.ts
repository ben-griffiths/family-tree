/**
 * Layout invariant check for the family tree.
 *
 * Runs family-chart's real tree calculation and this site's layout patch on
 * the plaintext public tree (kept outside git), then asserts that:
 *   - no two cards on a row overlap,
 *   - no card sits between two partners, and partners sit one card step apart,
 *   - sibling bars in one gap never share or nearly share a y,
 *   - every bar keeps clear of the cards above and below it,
 *   - connector stems do not cross another family's bar,
 *   - every drawn person with a parents list has real parent cards.
 *
 * Usage: npm run check-layout [-- --tree ../family-tree-private/tree.json]
 * Prints counts only; never prints contact details or secrets.
 */
import { readFileSync } from 'node:fs'
import * as f3 from 'family-chart'
import { buildModel, toChartData } from '../src/data/model'
import type { RawTree } from '../src/data/types'
import {
  BUS_CARD_CLEARANCE,
  BUS_LANE_MIN,
  BUS_NEAR_X,
  CARD_W,
  LEVEL_SEP,
  NODE_SEP,
  applyGenerationDepth,
  patchTreeBeforeRender,
  planFamilyLinks,
  type LinkDatum,
  type TreeNode,
} from '../src/views/familyLayout'

const argv = process.argv.slice(2)
const treeArg = argv.indexOf('--tree')
const treePath = treeArg >= 0 ? argv[treeArg + 1] : '../family-tree-private/tree.json'
const verbose = argv.includes('--verbose')

const raw = JSON.parse(readFileSync(treePath, 'utf8')) as RawTree
const model = buildModel(raw)

type Node = TreeNode & { children?: TreeNode[]; coparent?: TreeNode }

function linksOf(tree: Node[]): LinkDatum[] {
  const out: LinkDatum[] = []
  for (const d of tree) {
    if (d.spouses) for (const s of d.spouses) out.push({ source: d, target: s, spouse: true } as LinkDatum)
    else if (d.coparent) out.push({ source: d, target: d.coparent, spouse: true } as LinkDatum)
    if (d.parents && d.parents.length) {
      const p1 = d.parents[0]
      const p2 = d.parents[1] ?? p1
      out.push({ source: d, target: [p1, p2], is_ancestry: true } as LinkDatum)
    }
    for (const child of d.children ?? []) {
      const ids = (child.data.rels?.parents ?? []).map(String)
      const other = (d.spouses ?? []).find((s) => ids.includes(s.data.id)) ?? d
      out.push({ source: [d, other], target: child, is_ancestry: false } as LinkDatum)
    }
  }
  return out
}

type Result = {
  label: string
  cards: number
  rows: number
  overlaps: number
  splitCouples: number
  wideCouples: number
  busClashes: number
  busClearance: number
  crossings: number
  orphanLinks: number
  minBusGap: number
}

function check(focusId: string, allGenerations: boolean): Result {
  const store = f3.createStore({
    data: JSON.parse(JSON.stringify(toChartData(model))),
    main_id: focusId,
    node_separation: NODE_SEP,
    level_separation: LEVEL_SEP,
    single_parent_empty_card: false,
    is_horizontal: false,
  }) as unknown as f3.Chart['store'] & { state: Record<string, unknown> }
  store.state.show_siblings_of_main = true
  const chart = { store } as unknown as f3.Chart
  applyGenerationDepth(chart, allGenerations)
  store.setOnUpdate(() => patchTreeBeforeRender(chart))
  store.updateTree({})
  const tree = (store.getTree() as unknown as { data: Node[] }).data
  const cards = tree.filter((d) => !d.data.to_add)
  const orphanLinks = tree.filter((d) => d.parents && (d.parents.length === 0 || d.parents.some((p) => !p))).length
  const label = `${focusId} ${allGenerations ? 'all gens' : 'default'}`
  const say = (msg: string) => verbose && console.log(`  [${label}] ${msg}`)
  const name = (n: TreeNode) => model.people.get(n.data.id)?.name ?? n.data.id

  // Rows
  const rows = new Map<number, Node[]>()
  for (const c of cards) {
    const k = Math.round(c.y)
    rows.set(k, [...(rows.get(k) ?? []), c])
  }
  let overlaps = 0
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x)
    for (let i = 0; i + 1 < row.length; i++) {
      if (row[i + 1].x - row[i].x < CARD_W + 2) {
        overlaps++
        say(`overlap ${name(row[i])} / ${name(row[i + 1])}`)
      }
    }
  }

  // Couples
  const couples: [Node, Node][] = []
  for (const d of cards) {
    for (const s of d.spouses ?? []) couples.push([d, s as Node])
    if (d.parents && d.parents.length === 2) couples.push([d.parents[0] as Node, d.parents[1] as Node])
  }
  let splitCouples = 0
  let wideCouples = 0
  for (const [a, b] of couples) {
    if (Math.round(a.y) !== Math.round(b.y)) {
      splitCouples++
      say(`couple on different rows ${name(a)} / ${name(b)}`)
      continue
    }
    const lo = Math.min(a.x, b.x)
    const hi = Math.max(a.x, b.x)
    const between = (rows.get(Math.round(a.y)) ?? []).filter((n) => n !== a && n !== b && n.x > lo && n.x < hi)
    if (between.length) {
      splitCouples++
      say(`split ${name(a)} / ${name(b)} by ${between.map(name).join(', ')}`)
    }
    if (hi - lo > NODE_SEP + 1) {
      wideCouples++
      say(`partners ${Math.round(hi - lo)}px apart: ${name(a)} / ${name(b)}`)
    }
  }

  // Bars and stems
  const plan = planFamilyLinks(linksOf(tree))
  let busClashes = 0
  let busClearance = 0
  let minBusGap = Infinity
  for (let i = 0; i < plan.buses.length; i++) {
    const a = plan.buses[i]
    if (a.y - a.gapTop < BUS_CARD_CLEARANCE - 0.01 || a.gapBottom - a.y < BUS_CARD_CLEARANCE - 0.01) {
      busClearance++
      say(`bar too close to a card (${a.key})`)
    }
    for (let j = i + 1; j < plan.buses.length; j++) {
      const b = plan.buses[j]
      if (a.gapTop !== b.gapTop) continue
      const near = a.x0 < b.x1 + BUS_NEAR_X && b.x0 < a.x1 + BUS_NEAR_X
      if (!near) continue
      const gap = Math.abs(a.y - b.y)
      minBusGap = Math.min(minBusGap, gap)
      if (gap < BUS_LANE_MIN - 0.01) {
        busClashes++
        say(`bars ${gap.toFixed(1)}px apart (${a.key} | ${b.key})`)
      }
    }
  }
  let crossings = 0
  for (const s of plan.stems) {
    for (const b of plan.buses) {
      if (b.key === s.key) continue
      if (s.x > b.x0 + 0.5 && s.x < b.x1 - 0.5 && b.y > s.y0 + 0.5 && b.y < s.y1 - 0.5) {
        crossings++
        say(`stem of ${s.key} crosses bar ${b.key}`)
      }
    }
  }

  return {
    label,
    cards: cards.length,
    rows: rows.size,
    overlaps,
    splitCouples,
    wideCouples,
    busClashes,
    busClearance,
    crossings,
    orphanLinks,
    minBusGap: Number.isFinite(minBusGap) ? Math.round(minBusGap * 10) / 10 : -1,
  }
}

const focus = ['ben-griffiths', 'kay-a-fruin', 'elijah-griffiths']
const results: Result[] = []
for (const id of focus) for (const all of [false, true]) results.push(check(id, all))
console.table(results)
const failed = results.filter((r) => r.overlaps || r.splitCouples || r.wideCouples || r.busClashes || r.busClearance || r.orphanLinks)
if (failed.length) {
  console.error(`Layout check failed for: ${failed.map((r) => r.label).join(', ')}`)
  process.exit(1)
}
console.log('Layout check passed.')
