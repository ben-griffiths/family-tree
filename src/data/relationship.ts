/**
 * Relationship wording, worked out from the family graph rather than stored
 * labels, so it is always relative to whoever is centred.
 *
 * describeRelationship(model, fromId, toId) answers "who is `to` to `from`?",
 * for example "mother", "half great-granduncle", "first cousin once removed",
 * "partner's sister" or "aunt's husband".
 *
 * Method:
 *  1. Blood: walk up from both people through displayed parent links and take
 *     the closest common ancestor(s). The two climbs (up, down) name the tie:
 *     ancestor, descendant, sibling, aunt or uncle, niece or nephew, cousin
 *     with degree and removal. A tie through one shared ancestor where the
 *     two lines record different other parents (or only one records another
 *     parent) is "half", matching the drawer's sibling list.
 *  2. Partners: a recorded partnership (marriage, partner, separated).
 *  3. Step, foster and guardian links kept outside the main pedigree.
 *  4. One partnership in the chain: "aunt's husband", "partner's mother",
 *     and the usual in-law and step contractions for married couples.
 *  5. A parent of a blood relative with no partnership recorded:
 *     "mother of Lee (half-brother)".
 *  6. Two partnerships in the chain: "partner's sister's husband".
 *  7. Otherwise "linked through marriage" when any path exists, or
 *     "no family link recorded".
 * Any link on the chosen chain that is only possible or disputed adds
 * "(possible link)".
 */
import type { Confidence } from './types'
import { CONFIDENCE_ORDER, type Link, type Model, type Person } from './model'

export type Gender = 'M' | 'F' | null

export type Side =
  | { kind: 'self' }
  | { kind: 'line' }
  | { kind: 'both' }
  | { kind: 'parent'; parentId: string }
  | { kind: 'marriage' }
  | { kind: 'none' }

export interface Relationship {
  /** Lower-case wording, for example "half great-granduncle". Empty for the same person. */
  label: string
  /** True when a link on the chain is only possible or disputed. */
  possible: boolean
  /** Which of the centred person's parents the tie runs through, for list grouping. */
  side: Side
}

interface Climb {
  depth: number
  /** Next person on the way back down to the start. */
  next: string | null
  conf: Confidence
}

export interface Blood {
  /** Generations from the first person up to the common ancestor. */
  up: number
  /** Generations from the second person up to the common ancestor. */
  down: number
  half: boolean
  conf: Confidence
  /** The first person's parent on the chosen line, if any. */
  viaParentId: string | null
  /** Common ancestry runs through both of the first person's parents (full siblings). */
  bothParents: boolean
}

interface Edge {
  from: string
  to: string
  link: Link
}

const ORDINAL = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']

const worse = (a: Confidence, b: Confidence): Confidence =>
  CONFIDENCE_ORDER[Math.max(CONFIDENCE_ORDER.indexOf(a), CONFIDENCE_ORDER.indexOf(b))]
const shaky = (c: Confidence) => c === 'possible' || c === 'disputed'

interface Noun {
  m: string
  f: string
  n?: string
}
const PARENT: Noun = { m: 'father', f: 'mother', n: 'parent' }
const CHILD: Noun = { m: 'son', f: 'daughter', n: 'child' }
const SIBLING: Noun = { m: 'brother', f: 'sister', n: 'sibling' }
const PIBLING: Noun = { m: 'uncle', f: 'aunt' }
const NIBLING: Noun = { m: 'nephew', f: 'niece' }

function noun(prefix: string, w: Noun, g: Gender): string {
  if (g === 'M') return prefix + w.m
  if (g === 'F') return prefix + w.f
  return w.n ? prefix + w.n : `${prefix}${w.f} or ${w.m}`
}

const greats = (n: number) => (n <= 0 ? '' : n === 1 ? 'great-' : `${n}× great-`)

/** "grand", "great-grand", "2× great-grand" for n = 2, 3, 4 steps. */
const grandPrefix = (n: number) => (n <= 1 ? '' : greats(n - 2) + 'grand')

function removed(n: number): string {
  if (n === 0) return ''
  if (n === 1) return ' once removed'
  if (n === 2) return ' twice removed'
  return ` ${n} times removed`
}

/** Wording for a blood tie, from the first person's point of view. */
export function bloodTerm(b: Blood, g: Gender): string {
  const { up, down } = b
  let t: string
  if (up === 0 && down === 0) return 'self'
  if (down === 0) t = noun(grandPrefix(up), PARENT, g)
  else if (up === 0) t = noun(grandPrefix(down), CHILD, g)
  else if (up === 1 && down === 1) t = noun('', SIBLING, g)
  else if (down === 1) {
    const k = up - 1
    t = noun(k === 2 ? 'great-' : grandPrefix(k), PIBLING, g)
  } else if (up === 1) {
    const k = down - 1
    t = noun(k === 2 ? 'great-' : grandPrefix(k), NIBLING, g)
  } else {
    const degree = Math.min(up, down) - 1
    t = `${ORDINAL[degree] ?? `${degree}th`} cousin${removed(Math.abs(up - down))}`
  }
  if (!b.half) return t
  return /^[a-z]+$/.test(t) ? `half-${t}` : `half ${t}`
}

const isMarried = (l: Link) => l.rel.kind === 'marriage' || l.rel.kind === 'civil_partnership'

function partnerTerm(l: Link, g: Gender): string {
  if (l.rel.kind === 'separated') return 'former partner'
  if (isMarried(l)) return g === 'M' ? 'husband' : g === 'F' ? 'wife' : 'spouse'
  return 'partner'
}

const STEP_KIND: Record<string, string> = { step: 'step', foster: 'foster ', guardian: '', adoptive: 'adoptive ' }

export class Relator {
  private climbs = new Map<string, Map<string, Climb>>()
  private bloodCache = new Map<string, Blood | null>()
  private edges: Edge[] = []
  private cache = new Map<string, Relationship>()

  constructor(private model: Model) {
    for (const p of model.people.values()) for (const l of p.partners) this.edges.push({ from: p.id, to: l.personId, link: l })
  }

  gender(id: string): Gender {
    return this.model.people.get(id)?.gender ?? null
  }

  private climb(id: string): Map<string, Climb> {
    let m = this.climbs.get(id)
    if (m) return m
    m = new Map([[id, { depth: 0, next: null, conf: 'proven_certificate' as Confidence }]])
    let frontier = [id]
    while (frontier.length) {
      const nextFrontier: string[] = []
      for (const cur of frontier) {
        const here = m.get(cur)!
        for (const l of this.model.people.get(cur)?.parents ?? []) {
          if (m.has(l.personId)) continue
          m.set(l.personId, { depth: here.depth + 1, next: cur, conf: worse(here.conf, l.confidence) })
          nextFrontier.push(l.personId)
        }
      }
      frontier = nextFrontier
    }
    this.climbs.set(id, m)
    return m
  }

  /** Closest blood tie between two people, or null. */
  blood(a: string, b: string): Blood | null {
    const key = `${a}|${b}`
    if (this.bloodCache.has(key)) return this.bloodCache.get(key)!
    const ua = this.climb(a)
    const ub = this.climb(b)
    let best: { up: number; down: number } | null = null
    for (const [id, ca] of ua) {
      const cb = ub.get(id)
      if (!cb) continue
      const s = ca.depth + cb.depth
      const bs = best ? best.up + best.down : Infinity
      if (s < bs || (s === bs && Math.max(ca.depth, cb.depth) < Math.max(best!.up, best!.down)))
        best = { up: ca.depth, down: cb.depth }
    }
    let result: Blood | null = null
    if (best) {
      const common = [...ua.entries()]
        .filter(([id, ca]) => ca.depth === best!.up && ub.get(id)?.depth === best!.down)
        .map(([id]) => id)
      const lca = common[0]
      let half = false
      if (best.up >= 1 && best.down >= 1 && common.length === 1) {
        const otherParent = (child: string | null) =>
          (this.model.people.get(child ?? '')?.parents ?? []).map((l) => l.personId).find((p) => p !== lca) ?? null
        const oa = otherParent(ua.get(lca)!.next)
        const ob = otherParent(ub.get(lca)!.next)
        // Same rule as the drawer's sibling list: the two lines record different other parents
        // (including one line recording a parent the other lacks).
        half = (!!oa || !!ob) && oa !== ob
      }
      // The first person's parent on the line: walk down from the ancestor.
      let via: string | null = null
      if (best.up >= 1) {
        let cur = lca
        while (ua.get(cur)!.next && ua.get(cur)!.next !== a) cur = ua.get(cur)!.next!
        via = cur
      }
      const ownParents = new Set((this.model.people.get(a)?.parents ?? []).map((l) => l.personId))
      result = {
        up: best.up,
        down: best.down,
        half,
        conf: worse(ua.get(lca)!.conf, ub.get(lca)!.conf),
        viaParentId: via,
        bothParents: best.up === 1 && ownParents.size === 2 && common.length === 2 && common.every((c) => ownParents.has(c)),
      }
    }
    this.bloodCache.set(key, result)
    return result
  }

  describe(fromId: string, toId: string): Relationship {
    const key = `${fromId}>${toId}`
    let r = this.cache.get(key)
    if (!r) {
      r = this.compute(fromId, toId)
      this.cache.set(key, r)
    }
    return r
  }

  private compute(a: string, b: string): Relationship {
    const A = this.model.people.get(a)
    const B = this.model.people.get(b)
    if (!A || !B) return { label: 'no family link recorded', possible: false, side: { kind: 'none' } }
    if (a === b) return { label: '', possible: false, side: { kind: 'self' } }
    const gB = this.gender(b)

    // 1. Blood.
    const bl = this.blood(a, b)
    if (bl) {
      const side: Side =
        bl.up === 0 ? { kind: 'line' } : bl.bothParents ? { kind: 'both' } : { kind: 'parent', parentId: bl.viaParentId! }
      return { label: bloodTerm(bl, gB), possible: shaky(bl.conf), side }
    }

    // 2. Partner.
    const direct = A.partners.find((l) => l.personId === b)
    if (direct) return { label: partnerTerm(direct, gB), possible: shaky(direct.confidence), side: { kind: 'marriage' } }

    // 3. Step, foster, guardian.
    const op = A.otherParents.find((l) => l.personId === b)
    if (op) {
      const pre = STEP_KIND[op.rel.kind] ?? `${op.rel.kind.replace(/_/g, ' ')} `
      const word = op.rel.kind === 'guardian' ? 'guardian' : noun(pre, PARENT, gB)
      return { label: word, possible: shaky(op.confidence), side: { kind: 'marriage' } }
    }
    const oc = A.otherChildren.find((l) => l.personId === b)
    if (oc) {
      const pre = STEP_KIND[oc.rel.kind] ?? `${oc.rel.kind.replace(/_/g, ' ')} `
      const word = oc.rel.kind === 'guardian' ? 'ward' : noun(pre, CHILD, gB)
      return { label: word, possible: shaky(oc.confidence), side: { kind: 'marriage' } }
    }

    // 4. One partnership in the chain: a -blood- R = S -blood- b.
    let best1: { cost: number; label: string; conf: Confidence } | null = null
    for (const e of this.edges) {
      if (e.from === a && e.to === b) continue
      const br = this.blood(a, e.from)
      if (!br) continue
      const bs = this.blood(e.to, b)
      if (!bs) continue
      const cost = br.up + br.down + bs.up + bs.down
      if (best1 && cost >= best1.cost) continue
      best1 = { cost, label: this.oneEdge(br, e, bs, gB), conf: worse(worse(br.conf, e.link.confidence), bs.conf) }
    }
    if (best1) return { label: best1.label, possible: shaky(best1.conf), side: { kind: 'marriage' } }

    // 5. Parent of a blood relative, with no partnership recorded.
    let bestCo: { cost: number; label: string; conf: Confidence } | null = null
    for (const c of B.children) {
      const bc = this.blood(a, c.personId)
      if (!bc) continue
      const cost = bc.up + bc.down
      if (bestCo && cost >= bestCo.cost) continue
      const child = this.model.people.get(c.personId)!
      const term = bloodTerm(bc, this.gender(c.personId))
      bestCo = {
        cost,
        label: `${noun('', PARENT, gB)} of ${firstName(child)} (${term})`,
        conf: worse(bc.conf, c.confidence),
      }
    }
    if (bestCo) return { label: bestCo.label, possible: shaky(bestCo.conf), side: { kind: 'marriage' } }

    // 6. Two partnerships: a -blood- R1 = S1 -blood- R2 = S2 -blood- b.
    let best2: { cost: number; label: string; conf: Confidence } | null = null
    for (const e1 of this.edges) {
      const b1 = this.blood(a, e1.from)
      if (!b1) continue
      for (const e2 of this.edges) {
        if (e2.from === e1.to && e2.to === e1.from) continue
        const b2 = this.blood(e1.to, e2.from)
        if (!b2) continue
        const b3 = this.blood(e2.to, b)
        if (!b3) continue
        const cost = b1.up + b1.down + b2.up + b2.down + b3.up + b3.down + 1
        if (best2 && cost >= best2.cost) continue
        const parts: string[] = []
        if (!isSelf(b1)) parts.push(bloodTerm(b1, this.gender(e1.from)))
        parts.push(partnerTerm(e1.link, this.gender(e1.to)))
        if (!isSelf(b2)) parts.push(bloodTerm(b2, this.gender(e2.from)))
        parts.push(partnerTerm(e2.link, this.gender(e2.to)))
        if (!isSelf(b3)) parts.push(bloodTerm(b3, gB))
        best2 = {
          cost,
          label: parts.join("'s "),
          conf: [b1.conf, e1.link.confidence, b2.conf, e2.link.confidence, b3.conf].reduce(worse),
        }
      }
    }
    if (best2) return { label: best2.label, possible: shaky(best2.conf), side: { kind: 'marriage' } }

    // 7. Anything further.
    return this.connected(a, b)
      ? { label: 'linked through marriage', possible: false, side: { kind: 'marriage' } }
      : { label: 'no family link recorded', possible: false, side: { kind: 'none' } }
  }

  /** a -blood(br)- R = S -blood(bs)- b, worded from a. */
  private oneEdge(br: Blood, e: Edge, bs: Blood, gB: Gender): string {
    const married = isMarried(e.link)
    const gR = this.gender(e.from)
    const gS = this.gender(e.to)
    if (isSelf(bs)) {
      // b is the partner of a's relative R.
      if (married && !br.half) {
        if (br.up === 0 && br.down === 1) return noun('', CHILD, gB) + '-in-law'
        if (br.up === 1 && br.down === 1) return noun('', SIBLING, gB) + '-in-law'
      }
      if (married && br.up === 1 && br.down === 0) return noun('step', PARENT, gB)
      return `${bloodTerm(br, gR)}'s ${partnerTerm(e.link, gB)}`
    }
    // b is a blood relative of S, the partner of R (or of a).
    let tail: string | null = null
    if (married && !bs.half) {
      if (bs.up === 1 && bs.down === 0) tail = noun('', PARENT, gB) + '-in-law'
      else if (bs.up === 1 && bs.down === 1) tail = noun('', SIBLING, gB) + '-in-law'
      else if (bs.up === 0 && bs.down === 1) tail = noun('step', CHILD, gB)
    }
    if (!tail) tail = `${partnerTerm(e.link, gS)}'s ${bloodTerm(bs, gB)}`
    return isSelf(br) ? tail : `${bloodTerm(br, gR)}'s ${tail}`
  }

  private connected(a: string, b: string): boolean {
    const seen = new Set([a])
    const queue = [a]
    while (queue.length) {
      const cur = this.model.people.get(queue.shift()!)
      if (!cur) continue
      for (const l of [...cur.parents, ...cur.children, ...cur.partners, ...cur.otherParents, ...cur.otherChildren]) {
        if (l.personId === b) return true
        if (!seen.has(l.personId)) {
          seen.add(l.personId)
          queue.push(l.personId)
        }
      }
    }
    return false
  }
}

const isSelf = (b: Blood) => b.up === 0 && b.down === 0

export function firstName(p: Person): string {
  return (p.given || p.name).split(/\s+/)[0] || p.name
}

const relators = new WeakMap<Model, Relator>()

/** One shared, cached calculator per loaded tree. */
export function relatorFor(model: Model): Relator {
  let r = relators.get(model)
  if (!r) {
    r = new Relator(model)
    relators.set(model, r)
  }
  return r
}

export function describeRelationship(model: Model, fromId: string, toId: string): Relationship {
  return relatorFor(model).describe(fromId, toId)
}

/** The relationship as shown: wording plus "(possible link)" where the evidence is weak. */
export function relationshipText(r: Relationship): string {
  if (!r.label) return ''
  return r.possible ? `${r.label} (possible link)` : r.label
}
