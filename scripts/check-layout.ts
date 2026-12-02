/**
 * Layout and link-completeness check for the family tree.
 *
 * Runs family-chart's real tree calculation and this site's layout patch on
 * the plaintext public tree (kept outside git), builds the links exactly as
 * the library does (its own createLinks, lifted from the installed bundle),
 * plans the connectors with the real planFamilyLinks, and then asserts that:
 *   - every visible card whose parent is also visible is joined to that parent by a drawn path,
 *   - every pair of visible partners has a drawn marriage bar,
 *   - every visible card is connected to the rest of the chart (no floating cards),
 *   - no two cards on a row overlap,
 *   - no card sits between two partners, and partners sit one card step apart,
 *   - sibling bars in one gap never share or nearly share a y,
 *   - every bar keeps clear of the cards above and below it,
 *   - every drawn person with a parents list has real parent cards,
 *   - no line runs underneath a card that is not one of its own ends.
 * Crossings (stems through another family's bar), parent drift (distance of
 * parents from the centre of their children) and chart width are reported.
 *
 * Expected links come from the DATA (rels.parents / rels.spouses of each
 * visible card), not from the library's node relations, so a relationship the
 * library never links is caught.
 *
 * Usage: npm run check-layout [-- --tree ../family-tree-private/tree.json] [--verbose]
 * Prints names and counts only; never prints contact details or secrets.
 */
import { readFileSync } from 'node:fs'
import * as f3 from 'family-chart'
import { buildModel, toChartData } from '../src/data/model'
import type { RawTree } from '../src/data/types'
import {
  BUS_CARD_CLEARANCE,
  BUS_LANE_MIN,
  BUS_NEAR_X,
  CARD_H,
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

type Node = TreeNode & { children?: TreeNode[]; coparent?: TreeNode; duplicate?: number }
type LibLink = LinkDatum & { id: string }

/**
 * family-chart does not export createLinks, so lift the real function out of
 * the installed bundle. This keeps the check honest: if the library does not
 * create a link, neither does the check.
 */
function loadLibraryCreateLinks(): (d: Node, horizontal: boolean) => LibLink[] {
  const src = readFileSync('node_modules/family-chart/dist/family-chart.esm.js', 'utf8')
  const start = src.indexOf('function createLinks(')
  const end = src.indexOf('function updateLinks(')
  if (start < 0 || end < 0) throw new Error('Could not find createLinks in family-chart')
  return new Function(`${src.slice(start, end)}; return createLinks;`)() as (d: Node, h: boolean) => LibLink[]
}
const createLinks = loadLibraryCreateLinks()

/** Same as the library's updateLinks: one link per id, later ones win. */
function libraryLinks(tree: Node[]): LibLink[] {
  const byId: Record<string, LibLink> = {}
  for (const d of tree) for (const l of createLinks(d, false)) byId[l.id] = l
  return Object.values(byId)
}

const asNodes = (x: unknown): Node[] => (Array.isArray(x) ? x : [x]).filter(Boolean) as Node[]

type Result = {
  label: string
  cards: number
  links: number
  missingParent: number
  missingMarriage: number
  floating: number
  overlaps: number
  splitCouples: number
  wideCouples: number
  busClashes: number
  busClearance: number
  orphanLinks: number
  crossings: number
  hiddenLines: number
  minBusGap: number
  maxDrift: number
  sumDrift: number
  width: number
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
  const nameOf = (id: string) => model.people.get(id)?.name ?? id
  const name = (n: TreeNode) => nameOf(n.data.id)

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

  // Couples, from the data: any two visible partners on one row.
  const visibleById = new Map<string, Node[]>()
  for (const c of cards) visibleById.set(c.data.id, [...(visibleById.get(c.data.id) ?? []), c])
  const couples: [Node, Node][] = []
  const seenPair = new Set<string>()
  for (const d of cards) {
    for (const sid of (d.data.rels?.spouses ?? []).map(String)) {
      // A person drawn twice (pedigree collapse) pairs with the nearest copy of their partner.
      const copies = (visibleById.get(sid) ?? []).filter((s) => Math.round(s.y) === Math.round(d.y))
      const nearest = copies.sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x))[0]
      for (const s of nearest ? [nearest] : []) {
        const key = [d.tid ?? d.data.id, s.tid ?? s.data.id].sort().join('|')
        if (seenPair.has(key)) continue
        seenPair.add(key)
        couples.push([d, s])
      }
    }
  }
  let splitCouples = 0
  let wideCouples = 0
  for (const [a, b] of couples) {
    if (Math.round(a.y) !== Math.round(b.y)) continue // different generations: not drawn as a couple
    const lo = Math.min(a.x, b.x)
    const hi = Math.max(a.x, b.x)
    const between = (rows.get(Math.round(a.y)) ?? []).filter((n) => n !== a && n !== b && n.x > lo && n.x < hi)
    // A person with two partners sits between them; that is expected.
    const ok = between.every((n) => {
      const sp = (n.data.rels?.spouses ?? []).map(String)
      return sp.includes(a.data.id) || sp.includes(b.data.id)
    })
    if (between.length && !ok) {
      splitCouples++
      say(`split ${name(a)} / ${name(b)} by ${between.map(name).join(', ')}`)
    }
    if (hi - lo > NODE_SEP * (between.length + 1) + 1) {
      wideCouples++
      say(`partners ${Math.round(hi - lo)}px apart: ${name(a)} / ${name(b)}`)
    }
  }

  // Links: exactly what the library creates, then planned by this site's router.
  const links: LinkDatum[] = libraryLinks(tree)
  const plan = planFamilyLinks(links)
  const drawn = links.filter((l) => {
    const d = plan.paths.get(l)
    if (!d) return false
    // A marriage must be a flat bar between the two cards.
    if (l.spouse) return /^M[-\d.e]+,([-\d.e]+)L[-\d.e]+,\1$/.test(d)
    return d.length > 0
  })

  // Keyed by card (not person id), so a person drawn twice cannot hide a
  // missing line on one copy behind the other copy's line.
  const linkedParents = new Map<Node, Set<string>>()
  const marriagesOf = new Map<Node, Set<string>>()
  const adj = new Map<Node, Set<Node>>()
  const join = (a: Node, b: Node) => {
    if (a === b) return
    adj.set(a, (adj.get(a) ?? new Set()).add(b))
    adj.set(b, (adj.get(b) ?? new Set()).add(a))
  }
  const addTo = (m: Map<Node, Set<string>>, n: Node, id: string) => m.set(n, (m.get(n) ?? new Set()).add(id))
  for (const l of drawn) {
    if (l.spouse) {
      const [a, b] = [...asNodes(l.source), ...asNodes(l.target)]
      if (!a || !b) continue
      addTo(marriagesOf, a, b.data.id)
      addTo(marriagesOf, b, a.data.id)
      join(a, b)
      continue
    }
    const ancestry = Array.isArray(l.target)
    const child = (ancestry ? asNodes(l.source) : asNodes(l.target))[0]
    const parents = [...new Set(ancestry ? asNodes(l.target) : asNodes(l.source))]
    if (!child) continue
    for (const p of parents) {
      addTo(linkedParents, child, p.data.id)
      join(child, p)
    }
  }

  let missingParent = 0
  for (const c of cards) {
    for (const pid of (c.data.rels?.parents ?? []).map(String)) {
      if (!visibleById.has(pid)) continue
      if (linkedParents.get(c)?.has(pid)) continue
      missingParent++
      say(`no line from ${name(c)} up to parent ${nameOf(pid)}`)
    }
  }
  let missingMarriage = 0
  for (const c of cards) {
    for (const sid of (c.data.rels?.spouses ?? []).map(String)) {
      if (!visibleById.has(sid)) continue
      if (marriagesOf.get(c)?.has(sid)) continue
      missingMarriage++
      say(`no marriage bar from ${name(c)} to ${nameOf(sid)}`)
    }
  }

  // Floating cards: everything not reachable from the focus person.
  const main = cards.find((d) => d.data.id === focusId && !d.sibling && !(d as Node).added) ?? cards[0]
  const reach = new Set<Node>([main])
  const queue = [main]
  while (queue.length) {
    const n = queue.pop()!
    for (const m of adj.get(n) ?? []) if (!reach.has(m)) (reach.add(m), queue.push(m))
  }
  const floatingCards = cards.length > 1 ? cards.filter((c) => !reach.has(c)) : []
  for (const c of floatingCards) say(`card not connected to the chart: ${name(c)}`)

  // Bars and stems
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

  // Lines hidden under a card that is not one of their own ends read as missing lines.
  let hiddenLines = 0
  const inset = 2
  for (const l of drawn) {
    const ends = new Set([...asNodes(l.source), ...asNodes(l.target)])
    const pts = [...(plan.paths.get(l) ?? '').matchAll(/([MLQ])([-\d.e]+),([-\d.e]+)(?: ([-\d.e]+),([-\d.e]+))?/g)].map(
      (m) => (m[1] === 'Q' ? [+m[4], +m[5]] : [+m[2], +m[3]]),
    )
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      const sx0 = Math.min(ax, bx), sx1 = Math.max(ax, bx), sy0 = Math.min(ay, by), sy1 = Math.max(ay, by)
      for (const c of cards) {
        if (ends.has(c)) continue
        const cx0 = c.x - CARD_W / 2 + inset, cx1 = c.x + CARD_W / 2 - inset
        const cy0 = c.y - CARD_H / 2 + inset, cy1 = c.y + CARD_H / 2 - inset
        if (sx1 > cx0 && sx0 < cx1 && sy1 > cy0 && sy0 < cy1) {
          hiddenLines++
          say(`line of ${[...ends].map(name).join(' / ')} runs under ${name(c)}`)
        }
      }
    }
  }

  // Drift: how far each set of parents sits from the centre of their visible children.
  const fam = new Map<string, { px: number; kids: number[]; who: string }>()
  for (const l of drawn) {
    if (l.spouse) continue
    const ancestry = Array.isArray(l.target)
    const child = (ancestry ? asNodes(l.source) : asNodes(l.target))[0]
    const parents = [...new Set(ancestry ? asNodes(l.target) : asNodes(l.source))]
    const key = parents.map((p) => p.tid ?? p.data.id).sort().join('|')
    const f = fam.get(key) ?? { px: parents.reduce((s, p) => s + p.x, 0) / parents.length, kids: [], who: parents.map(name).join(' + ') }
    f.kids.push(child.x)
    fam.set(key, f)
  }
  for (const f of fam.values()) {
    const dr = Math.round(f.px - (Math.min(...f.kids) + Math.max(...f.kids)) / 2)
    if (Math.abs(dr) > 200) say(`parents ${f.who} sit ${dr}px from the centre of their children`)
  }
  const drifts = [...fam.values()].map((f) => Math.abs(f.px - (Math.min(...f.kids) + Math.max(...f.kids)) / 2))
  const maxDrift = Math.round(Math.max(0, ...drifts))
  const sumDrift = Math.round(drifts.reduce((s, v) => s + v, 0))

  if (argv.includes('--dump') && argv.includes(`${focusId}:${allGenerations ? 'all' : 'default'}`)) {
    for (const [y, row] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
      console.log(`row ${y}: ${row.map((n) => `${name(n)}${n.sibling ? '*' : ''}${(n as Node).added ? '+' : ''}@${Math.round(n.x)}`).join(' | ')}`)
    }
  }
  const xs = cards.map((c) => c.x)
  return {
    label,
    cards: cards.length,
    links: drawn.length,
    missingParent,
    missingMarriage,
    floating: floatingCards.length,
    overlaps,
    splitCouples,
    wideCouples,
    busClashes,
    busClearance,
    orphanLinks,
    crossings,
    hiddenLines,
    minBusGap: Number.isFinite(minBusGap) ? Math.round(minBusGap * 10) / 10 : -1,
    maxDrift,
    sumDrift,
    width: Math.round(Math.max(...xs) - Math.min(...xs) + CARD_W),
  }
}

const focus = ['ben-griffiths', 'kay-a-fruin', 'elijah-griffiths', 'alina-senen']
const results: Result[] = []
for (const id of focus) for (const all of [false, true]) results.push(check(id, all))
console.table(results)
const failed = results.filter(
  (r) =>
    r.missingParent ||
    r.missingMarriage ||
    r.floating ||
    r.overlaps ||
    r.splitCouples ||
    r.wideCouples ||
    r.busClashes ||
    r.busClearance ||
    r.orphanLinks ||
    r.hiddenLines,
)
if (failed.length) {
  console.error(`Layout check failed for: ${failed.map((r) => r.label).join(', ')}`)
  process.exit(1)
}
console.log('Layout check passed.')
