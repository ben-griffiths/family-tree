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
 *   - no line runs underneath a card that is not one of its own ends,
 *   - every parent-child path is drawn up to its own parent cards (by card,
 *     not by person id, so a person drawn twice cannot borrow the other copy's line),
 *   - every ancestor card, including each copy of a person drawn twice
 *     (pedigree collapse), has a drawn line down to a child, and only to its own children.
 * A synthetic fixture (a husband and wife who both list the same parents) is
 * checked as well as the real tree.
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
import { buildModel, toChartData, type Model } from '../src/data/model'
import type { RawPerson, RawRelationship, RawTree } from '../src/data/types'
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
const realModel = buildModel(raw)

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
  misrouted: number
  orphanAncestors: number
  orphanDuplicates: number
  wrongChild: number
  minBusGap: number
  maxDrift: number
  sumDrift: number
  width: number
}

/** Per-card detail kept for targeted assertions after the table. */
type Detail = {
  /** Every visible card, by person id. */
  cardsById: Map<string, Node[]>
  /** For each card, the child cards its drawn lines run down to. */
  childEdges: Map<Node, Node[]>
  /** People drawn more than once, with their copy counts. */
  duplicates: Map<string, number>
}

const keyOf = (n: Node) => n.tid ?? n.data.id

/** A link's own parent cards, by card (the library repeats a lone parent as both ends). */
function ownParents(l: LinkDatum): Node[] {
  const ancestry = Array.isArray(l.target)
  return [...new Set(ancestry ? asNodes(l.target) : asNodes(l.source))]
}

function check(model: Model, focusId: string, allGenerations: boolean, prefix = ''): Result & { detail: Detail } {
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
  const label = `${prefix}${focusId} ${allGenerations ? 'all gens' : 'default'}`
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
  const childEdges = new Map<Node, Node[]>()
  let misrouted = 0
  let wrongChild = 0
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
    if (!child) continue
    // Use the cards the router really drew this path to, not the link's own
    // ends: a path drawn to the wrong copy of a duplicated person must not
    // count as joining the right one.
    const routed = [...new Set((plan.routedParents.get(l) ?? []) as Node[])]
    const own = ownParents(l)
    const sameCards = routed.length === own.length && own.every((p) => routed.includes(p))
    // Independently of the router's bookkeeping, the path must end above the
    // middle of its own parent cards.
    const pts = [...(plan.paths.get(l) ?? '').matchAll(/[ML]([-\d.e]+),([-\d.e]+)/g)]
    const endX = pts.length ? +pts[pts.length - 1][1] : NaN
    const ownMid = own.reduce((s, p) => s + p.x, 0) / Math.max(1, own.length)
    if (!sameCards || !(Math.abs(endX - ownMid) <= 0.5)) {
      misrouted++
      say(`line from ${name(child)} is drawn to ${routed.map((p) => keyOf(p)).join(' + ')} instead of ${own.map((p) => keyOf(p)).join(' + ')}`)
    }
    const recordedParents = new Set((model.people.get(child.data.id)?.parents ?? []).map((x) => x.personId))
    for (const p of routed) {
      addTo(linkedParents, child, p.data.id)
      join(child, p)
      childEdges.set(p, [...(childEdges.get(p) ?? []), child])
      if (!recordedParents.has(p.data.id)) {
        wrongChild++
        say(`line from ${name(p)} runs down to ${name(child)}, who is not their child`)
      }
    }
  }

  // Every ancestor card was placed for a child, so it must have a line to one.
  // Siblings of ancestors are children here, not parents, and are covered by missingParent.
  const focusCard = cards.find((d) => d.data.id === focusId && !d.sibling && !d.added)
  const ancestorCards = cards.filter((c) => c.is_ancestry && !c.sibling && !c.added && c !== focusCard)
  const orphanAncestorCards = ancestorCards.filter((c) => !(childEdges.get(c)?.length))
  for (const c of orphanAncestorCards) say(`ancestor card ${keyOf(c)} has no line to any child`)
  // Every copy of a person drawn more than once must have a parent-child line
  // of its own (a marriage bar to the other orphaned copy does not count).
  const duplicates = new Map<string, number>()
  for (const [id, copies] of visibleById) if (copies.length > 1) duplicates.set(id, copies.length)
  const orphanDuplicateCards = cards.filter(
    (c) =>
      duplicates.has(c.data.id) &&
      !(childEdges.get(c)?.length) &&
      !(linkedParents.get(c)?.size) &&
      // A partner drawn beside a descendant (added card) is joined by their marriage bar.
      !(c.added && marriagesOf.get(c)?.size),
  )
  for (const c of orphanDuplicateCards) say(`copy ${keyOf(c)} of ${name(c)} has no parent or child line`)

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
    misrouted,
    orphanAncestors: orphanAncestorCards.length,
    orphanDuplicates: orphanDuplicateCards.length,
    wrongChild,
    minBusGap: Number.isFinite(minBusGap) ? Math.round(minBusGap * 10) / 10 : -1,
    maxDrift,
    sumDrift,
    width: Math.round(Math.max(...xs) - Math.min(...xs) + CARD_W),
    detail: { cardsById: visibleById, childEdges, duplicates },
  }
}

/* ------------------------------------------------------------------------ */
/* Synthetic fixture: a husband and wife who both list the same parents.    */
/* ------------------------------------------------------------------------ */

/**
 * A made-up family, not real people. The husband and wife both list the same
 * parent couple, which family-chart draws twice (pedigree collapse). Each copy
 * must be wired to the child it sits over, and to nobody else. One more
 * generation above and an aunt on the shared parents cover the cascade and
 * the ancestor-sibling placement.
 */
function sharedParentsFixture(): RawTree {
  const person = (id: string, given: string, rel: string): RawPerson => ({
    id,
    living: false,
    privacy: 'public',
    names: [{ type: 'preferred', given, surname: 'Fixture', display: `${given} Fixture` }],
    relationshipToFocus: rel,
  })
  const people = [
    person('fx-child', 'Child', 'self'),
    person('fx-husband', 'Husband', 'father'),
    person('fx-wife', 'Wife', 'mother'),
    person('fx-gf', 'Grandfather', 'grandfather'),
    person('fx-gm', 'Grandmother', 'grandmother'),
    person('fx-aunt', 'Aunt', 'aunt'),
    person('fx-ggf', 'Greatgrandfather', 'great-grandfather'),
    person('fx-ggm', 'Greatgrandmother', 'great-grandmother'),
  ]
  const partner = (a: string, b: string): RawRelationship => ({
    id: `r-ps-${a}-${b}`,
    type: 'partnership',
    kind: 'marriage',
    confidence: 'proven_certificate',
    participants: [
      { personId: a, role: 'partner' },
      { personId: b, role: 'partner' },
    ],
  })
  const parent = (p: string, c: string): RawRelationship => ({
    id: `r-pc-${p}-${c}`,
    type: 'parent_child',
    kind: 'biological',
    preferredDisplay: true,
    confidence: 'possible',
    participants: [
      { personId: p, role: 'parent' },
      { personId: c, role: 'child' },
    ],
  })
  return {
    schemaVersion: 1,
    generatedAt: '2026-01-01T00:00:00Z',
    title: 'Fixture',
    focusPersonId: 'fx-child',
    people,
    relationships: [
      partner('fx-husband', 'fx-wife'),
      partner('fx-gf', 'fx-gm'),
      partner('fx-ggf', 'fx-ggm'),
      parent('fx-husband', 'fx-child'),
      parent('fx-wife', 'fx-child'),
      // Both partners list the same parents.
      parent('fx-gf', 'fx-husband'),
      parent('fx-gm', 'fx-husband'),
      parent('fx-gf', 'fx-wife'),
      parent('fx-gm', 'fx-wife'),
      parent('fx-gf', 'fx-aunt'),
      parent('fx-gm', 'fx-aunt'),
      parent('fx-ggf', 'fx-gf'),
      parent('fx-ggm', 'fx-gf'),
    ],
    events: [],
    sources: [],
    citations: [],
  }
}

const extraFailures: string[] = []
const results: (Result & { detail: Detail })[] = []

const fixtureModel = buildModel(sharedParentsFixture())
for (const all of [false, true]) {
  const r = check(fixtureModel, 'fx-child', all, 'fixture: ')
  results.push(r)
  // The fixture must actually exercise pedigree collapse, or it proves nothing.
  if (!r.detail.duplicates.has('fx-gf') || !r.detail.duplicates.has('fx-gm')) {
    extraFailures.push(`${r.label}: expected the shared parents to be drawn twice, got ${JSON.stringify([...r.detail.duplicates])}`)
  }
  // Each copy of the shared parents runs down to exactly one of the couple, and the two copies to different ones.
  for (const id of ['fx-gf', 'fx-gm']) {
    const reached = (r.detail.cardsById.get(id) ?? []).map((c) =>
      (r.detail.childEdges.get(c) ?? []).map((k) => k.data.id).filter((k) => k !== 'fx-aunt').sort().join(','),
    )
    if (reached.sort().join('|') !== 'fx-husband|fx-wife') {
      extraFailures.push(`${r.label}: copies of ${id} run down to [${reached.join(' | ')}], expected one to the husband and one to the wife`)
    }
  }
}

/* ------------------------------------------------------------------------ */
/* Real tree                                                                */
/* ------------------------------------------------------------------------ */

const focus = ['ben-griffiths', 'kay-a-fruin', 'elijah-griffiths', 'alina-senen']
for (const id of focus) for (const all of [false, true]) results.push(check(realModel, id, all))

/**
 * Regression for a data error that made a husband and wife look like
 * siblings (William Chandler wrongly listed Mary Ann Hillyard's parents).
 * Once the data is right, her parents must be drawn once each, joined only
 * to her. Skipped, with a note, for a tree that does not contain them.
 */
const collapse = { parents: ['joshua-hillyard', 'elizabeth-carter'], child: 'mary-ann-hillyard' }
if (collapse.parents.every((id) => realModel.people.has(id)) && realModel.people.has(collapse.child)) {
  let seen = 0
  for (const r of results.filter((x) => !x.label.startsWith('fixture'))) {
    for (const id of collapse.parents) {
      const copies = r.detail.cardsById.get(id) ?? []
      if (copies.length === 0) continue
      seen++
      if (copies.length !== 1) extraFailures.push(`${r.label}: ${id} is drawn ${copies.length} times, expected once`)
      for (const c of copies) {
        const kids = [...new Set((r.detail.childEdges.get(c) ?? []).map((k) => k.data.id))]
        if (kids.join(',') !== collapse.child) {
          extraFailures.push(`${r.label}: ${id} runs down to [${kids.join(', ')}], expected only ${collapse.child}`)
        }
      }
    }
  }
  if (seen === 0) extraFailures.push(`${collapse.parents.join(' / ')} are not visible in any checked view, so the regression proves nothing`)
} else {
  console.log(`Note: ${collapse.parents.join(' / ')} not in this tree; skipping that regression.`)
}

console.table(results.map(({ detail: _detail, ...r }) => r))

// Any person drawn more than once in the real tree, for information.
const dupNames = new Map<string, number>()
for (const r of results.filter((x) => !x.label.startsWith('fixture'))) {
  for (const [id, n] of r.detail.duplicates) dupNames.set(id, Math.max(n, dupNames.get(id) ?? 0))
}
if (dupNames.size) {
  console.log(
    `People drawn more than once (pedigree collapse) in the real tree: ${[...dupNames]
      .map(([id, n]) => `${realModel.people.get(id)?.name ?? id} x${n}`)
      .join(', ')}`,
  )
} else {
  console.log('No one is drawn more than once in the real tree.')
}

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
    r.hiddenLines ||
    r.misrouted ||
    r.orphanAncestors ||
    r.orphanDuplicates ||
    r.wrongChild,
)
for (const msg of extraFailures) console.error(`  - ${msg}`)
if (failed.length || extraFailures.length) {
  console.error(`Layout check failed for: ${[...failed.map((r) => r.label), ...(extraFailures.length ? ['targeted assertions'] : [])].join(', ')}`)
  process.exit(1)
}
console.log('Layout check passed.')
