// Builds an indexed, read-only model from the published tree, and enforces
// the display-side privacy rules that the build-time check cannot see
// (for example: never attach citations, notes, or places to a living person).
// Living people may show a birth year and an approved portrait on the
// password-protected site.

import type {
  Confidence,
  RawCitation,
  RawEvent,
  RawMap,
  RawMapArc,
  RawMapLine,
  RawMapPlace,
  RawMapPoint,
  RawRelationship,
  RawSource,
  RawTree,
} from './types'

export const CONFIDENCE_ORDER: Confidence[] = ['proven_certificate', 'index_match', 'possible', 'disputed']

export function normaliseConfidence(c: string | undefined | null): Confidence {
  return (CONFIDENCE_ORDER as string[]).includes(c ?? '') ? (c as Confidence) : 'possible'
}

/** The weaker (less certain) of a set of confidence levels. */
export function weakest(levels: (Confidence | undefined)[]): Confidence {
  let worst = 0
  let any = false
  for (const l of levels) {
    if (!l) continue
    any = true
    worst = Math.max(worst, CONFIDENCE_ORDER.indexOf(normaliseConfidence(l)))
  }
  return any ? CONFIDENCE_ORDER[worst] : 'possible'
}

export interface Link {
  personId: string
  rel: RawRelationship
  confidence: Confidence
}

export interface LifeEvent extends RawEvent {
  year: number | null
  confidence: Confidence
}

export interface CitationView {
  citation: RawCitation
  source: RawSource | undefined
}

export interface PortraitRecord {
  url: string
  kind: 'photograph' | 'illustration'
  credit?: string
  alt?: string
}

export interface Person {
  id: string
  name: string
  given: string
  surname: string
  initials: string
  altNames: string[]
  searchText: string
  living: boolean
  generation: number
  line: string
  relationshipToBen: string
  notes?: string
  occupation?: string
  tagline?: string
  icon?: string
  story?: string
  /** Layout-only guess used to place partners left or right. Never displayed. */
  layoutGender: 'M' | 'F'
  /** Best guess for relationship wording ("aunt" or "uncle"). Null when unknown, never defaulted. */
  gender: 'M' | 'F' | null
  events: LifeEvent[]
  birthYear: number | null
  deathYear: number | null
  parents: Link[]
  children: Link[]
  partners: Link[]
  /** Links kept out of the main pedigree, such as step-parents. */
  otherParents: Link[]
  otherChildren: Link[]
  citations: CitationView[]
  portrait: string | null
  portraitKind?: 'photograph' | 'illustration'
  portraitCredit?: string
  portraitAlt?: string
  /** Weakest confidence across this person's recorded relationships, for the small badge only. */
  weakestLink: Confidence | null
}

export interface Model {
  title: string
  focusPersonId: string
  generatedAt: string
  people: Map<string, Person>
  list: Person[]
  /** Pairs drawn as partners only because they share a child; no partnership is recorded. */
  inferredPairs: Set<string>
  partnershipConfidence: Map<string, Confidence>
  parentConfidence: Map<string, Confidence>
  /** Places and movements for deceased, public people. Null for bundles without places. */
  map: MapModel | null
  /** Family Historian inbox, from the decrypted bundle. Empty if the tree has none. */
  feedbackEmail: string | null
}

export interface MapModel {
  places: Map<string, RawMapPlace>
  points: RawMapPoint[]
  arcs: RawMapArc[]
  lines: RawMapLine[]
  yearStart: number
  yearEnd: number
  attribution: string
}

const MAP_ATTRIBUTION = 'Map data © OpenStreetMap contributors, style © OpenFreeMap.'

/**
 * Second line of defence: the filter already drops living and name-only
 * people from the map. Drop anything here that still names one, or that
 * refers to a person or place we do not know.
 */
function buildMapModel(raw: RawMap | undefined, people: Map<string, Person>): MapModel | null {
  if (!raw || !Array.isArray(raw.places) || !Array.isArray(raw.points)) return null
  const isPublic = (id: string | undefined) => {
    if (!id) return false
    const p = people.get(id)
    return !!p && !p.living
  }
  const places = new Map<string, RawMapPlace>()
  for (const pl of raw.places) {
    if (pl && Number.isFinite(pl.lat) && Number.isFinite(pl.lon)) places.set(pl.id, pl)
  }
  const points = raw.points.filter((pt) => isPublic(pt.personId) && places.has(pt.placeId))
  const arcs = (raw.arcs ?? []).filter(
    (a) =>
      isPublic(a.personId) &&
      (!a.fromPersonId || isPublic(a.fromPersonId)) &&
      places.has(a.fromPlaceId) &&
      places.has(a.toPlaceId) &&
      a.fromPlaceId !== a.toPlaceId,
  )
  // Keep only places something still points at.
  const used = new Set<string>()
  for (const pt of points) used.add(pt.placeId)
  for (const a of arcs) {
    used.add(a.fromPlaceId)
    used.add(a.toPlaceId)
  }
  for (const id of [...places.keys()]) if (!used.has(id)) places.delete(id)
  if (places.size === 0) return null
  const yearStart = Number.isFinite(raw.yearStart) ? raw.yearStart : 1750
  const yearEnd = Number.isFinite(raw.yearEnd) && raw.yearEnd > yearStart ? raw.yearEnd : 2000
  return {
    places,
    points,
    arcs,
    lines: raw.lines ?? [],
    yearStart,
    yearEnd,
    attribution: raw.attribution || MAP_ATTRIBUTION,
  }
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
export const parentKey = (parent: string, child: string) => `${parent}>${child}`

const MALE = new Set(['father', 'brother', 'son', 'uncle', 'husband', 'nephew', 'self', 'boyfriend', 'grandson'])
const FEMALE = new Set(['mother', 'sister', 'daughter', 'aunt', 'wife', 'niece', 'girlfriend', 'granddaughter'])

function genderFromLabel(label: string): 'M' | 'F' | null {
  const read = (s: string) => {
    // Only words after the last possessive describe this person ("Lee's stepdaughter").
    const parts = s.split(/['’]s\b/)
    const tail = parts[parts.length - 1]
    const words = tail.toLowerCase().split(/[^a-z]+/).filter(Boolean)
    let found: 'M' | 'F' | null = null
    for (let w of words) {
      w = w.replace(/^(step|grand|half)+/, '')
      if (MALE.has(w)) found = 'M'
      else if (FEMALE.has(w)) found = 'F'
    }
    return found
  }
  const paren = label.indexOf('(')
  const main = paren >= 0 ? label.slice(0, paren) : label
  const inner = paren >= 0 ? label.slice(paren + 1).replace(/\)$/, '') : ''
  return read(main) ?? (inner ? read(inner) : null)
}

const SAY_M = new Set([...MALE, 'grandad', 'granddad', 'dad'])
const SAY_F = new Set([...FEMALE, 'auntie', 'aunty', 'nan', 'nanna', 'mum', 'grandma'])

/**
 * Gender for relationship wording, read from the describing noun only:
 * the text before "of", ";" or "(" and after the last possessive. Labels
 * naming both ("sister/brother") or none ("sibling of ...") give null.
 */
function wordingGender(label: string): 'M' | 'F' | null {
  const read = (s: string): 'M' | 'F' | null => {
    let t = s.split(';')[0].split(/\s+of\s+/)[0]
    const parts = t.split(/['’]s\b/)
    t = parts[parts.length - 1]
    let m = false
    let f = false
    for (const w of t.toLowerCase().split(/[^a-z]+/).filter(Boolean)) {
      const base = w.replace(/^(step|grand|half)+/, '')
      if (SAY_M.has(w) || SAY_M.has(base)) m = true
      else if (SAY_F.has(w) || SAY_F.has(base)) f = true
    }
    return m === f ? null : m ? 'M' : 'F'
  }
  const paren = label.indexOf('(')
  const main = paren >= 0 ? label.slice(0, paren) : label
  const inner = paren >= 0 ? label.slice(paren + 1).replace(/\).*$/, '') : ''
  return read(main) ?? (inner ? read(inner) : null)
}

function eventYear(e: RawEvent): number | null {
  if (typeof e.date?.year === 'number') return e.date.year
  const iso = e.date?.iso ?? e.date?.isoStart ?? null
  if (iso && /^\d{4}/.test(iso)) return Number(iso.slice(0, 4))
  return null
}

function initialsOf(given: string, surname: string, display: string): string {
  const g = given.trim().match(/[A-Za-zÀ-ɏ]/)?.[0] ?? ''
  const s = surname.trim().match(/[A-Za-zÀ-ɏ]/)?.[0] ?? ''
  const out = (g + s).toUpperCase()
  return out || display.trim().charAt(0).toUpperCase() || '?'
}

export function buildModel(raw: RawTree, portraits: Map<string, PortraitRecord> = new Map()): Model {
  const people = new Map<string, Person>()
  const sourcesById = new Map(raw.sources.map((s) => [s.id, s]))
  const citationsById = new Map(raw.citations.map((c) => [c.id, c]))

  for (const p of raw.people) {
    const preferred = p.names.find((n) => n.type === 'preferred') ?? p.names[0] ?? {}
    const given = preferred.given ?? ''
    const surname = preferred.surname ?? ''
    const name = preferred.display ?? [given, surname].filter(Boolean).join(' ') ?? 'Unnamed'
    const living = p.living || p.privacy === 'minimal'
    const altNames = p.names
      .filter((n) => n !== preferred)
      .map((n) => n.display ?? [n.given, n.surname].filter(Boolean).join(' '))
      .filter(Boolean)
    const picture = portraits.get(p.id)
    people.set(p.id, {
      id: p.id,
      name: name || 'Unnamed',
      given,
      surname,
      initials: initialsOf(given, surname, name),
      altNames,
      searchText: [name, ...altNames].join(' ').toLowerCase(),
      living,
      generation: p.generation ?? 0,
      line: p.line ?? '',
      relationshipToBen: p.relationshipToFocus ?? '',
      notes: living ? undefined : p.notesPublic,
      occupation: living ? undefined : p.occupation,
      tagline: living ? undefined : p.tagline,
      icon: living ? undefined : p.icon,
      story: living ? undefined : p.story,
      layoutGender: 'M',
      gender: null,
      events: [],
      birthYear: null,
      deathYear: null,
      parents: [],
      children: [],
      partners: [],
      otherParents: [],
      otherChildren: [],
      citations: [],
      portrait: picture?.url ?? null,
      portraitKind: picture?.kind,
      portraitCredit: picture?.credit,
      portraitAlt: picture?.alt,
      weakestLink: null,
    })
  }

  // Events: full histories for the deceased; year-only birth events for the living.
  for (const e of raw.events) {
    const year = eventYear(e)
    for (const pid of e.personIds) {
      const person = people.get(pid)
      if (!person) continue
      if (person.living && e.type !== 'birth') continue
      person.events.push({ ...e, year, confidence: normaliseConfidence(e.confidence) })
    }
  }
  for (const person of people.values()) {
    const typeOrder: Record<string, number> = {
      birth: 0,
      baptism: 1,
      census: 2,
      occupation: 3,
      marriage: 4,
      immigration: 5,
      naturalisation: 6,
      military: 7,
      other: 8,
      death: 9,
      burial: 10,
    }
    person.events.sort((a, b) => {
      const ya = a.year ?? 9999
      const yb = b.year ?? 9999
      if (ya !== yb) return ya - yb
      return (typeOrder[a.type] ?? 8) - (typeOrder[b.type] ?? 8)
    })
    person.birthYear =
      person.events.find((e) => e.type === 'birth')?.year ?? person.events.find((e) => e.type === 'baptism')?.year ?? null
    person.deathYear =
      person.events.find((e) => e.type === 'death')?.year ?? person.events.find((e) => e.type === 'burial')?.year ?? null
  }

  // Relationships.
  const partnershipConfidence = new Map<string, Confidence>()
  const parentConfidence = new Map<string, Confidence>()
  for (const r of raw.relationships) {
    const confidence = normaliseConfidence(r.confidence)
    if (r.type === 'partnership') {
      const [a, b] = r.participants.map((x) => x.personId)
      const pa = people.get(a)
      const pb = people.get(b)
      if (!pa || !pb) continue
      pa.partners.push({ personId: b, rel: r, confidence })
      pb.partners.push({ personId: a, rel: r, confidence })
      partnershipConfidence.set(pairKey(a, b), confidence)
    } else if (r.type === 'parent_child') {
      const parents = r.participants.filter((x) => x.role !== 'child').map((x) => x.personId)
      const kids = r.participants.filter((x) => x.role === 'child').map((x) => x.personId)
      const displayed = r.preferredDisplay !== false && (r.kind === 'biological' || r.kind === 'adoptive' || r.kind === 'unknown')
      for (const parentId of parents) {
        for (const childId of kids) {
          const parent = people.get(parentId)
          const child = people.get(childId)
          if (!parent || !child) continue
          if (displayed && child.parents.length < 2) {
            child.parents.push({ personId: parentId, rel: r, confidence })
            parent.children.push({ personId: childId, rel: r, confidence })
            parentConfidence.set(parentKey(parentId, childId), confidence)
          } else {
            child.otherParents.push({ personId: parentId, rel: r, confidence })
            parent.otherChildren.push({ personId: childId, rel: r, confidence })
          }
        }
      }
    }
  }

  // Citations: event citations plus person-level citations (id "c-<personId>-person-...").
  // Never attached to living people.
  const personCitationPrefix = new Map<string, string>()
  for (const id of people.keys()) personCitationPrefix.set(`c-${id}-person-`, id)
  for (const person of people.values()) {
    if (person.living) continue
    const ids = new Set<string>()
    for (const e of person.events) for (const c of e.citationIds ?? []) ids.add(c)
    for (const link of [...person.parents, ...person.partners]) for (const c of link.rel.citationIds ?? []) ids.add(c)
    for (const c of raw.citations) if (c.id.startsWith(`c-${person.id}-person-`)) ids.add(c.id)
    person.citations = [...ids]
      .map((id) => citationsById.get(id))
      .filter((c): c is RawCitation => !!c)
      .map((citation) => ({ citation, source: sourcesById.get(citation.sourceId) }))
  }

  // Layout gender: keywords, then propagate across couples, then default.
  const known = new Map<string, 'M' | 'F'>()
  for (const p of people.values()) {
    const g = genderFromLabel(p.relationshipToBen)
    if (g) known.set(p.id, g)
  }
  const couples: [string, string][] = []
  for (const p of people.values()) for (const l of p.partners) couples.push([p.id, l.personId])
  for (const p of people.values()) {
    if (p.parents.length === 2) couples.push([p.parents[0].personId, p.parents[1].personId])
  }
  for (let pass = 0; pass < 4; pass++) {
    for (const [a, b] of couples) {
      if (known.has(a) && !known.has(b)) known.set(b, known.get(a) === 'M' ? 'F' : 'M')
      else if (known.has(b) && !known.has(a)) known.set(a, known.get(b) === 'M' ? 'F' : 'M')
    }
  }
  for (const p of people.values()) p.layoutGender = known.get(p.id) ?? 'M'

  // Wording gender: only from unambiguous labels, then across couples. Never defaulted.
  const said = new Map<string, 'M' | 'F'>()
  for (const p of people.values()) {
    const g = wordingGender(p.relationshipToBen)
    if (g) said.set(p.id, g)
  }
  for (let pass = 0; pass < 4; pass++) {
    for (const [a, b] of couples) {
      if (said.has(a) && !said.has(b)) said.set(b, said.get(a) === 'M' ? 'F' : 'M')
      else if (said.has(b) && !said.has(a)) said.set(a, said.get(b) === 'M' ? 'F' : 'M')
    }
  }
  for (const p of people.values()) p.gender = said.get(p.id) ?? null

  // Co-parents with no recorded partnership are drawn as partners so the
  // pedigree can lay out; the line is styled as "no record", not a confidence level.
  const inferredPairs = new Set<string>()
  for (const p of people.values()) {
    if (p.parents.length !== 2) continue
    const [a, b] = p.parents.map((l) => l.personId)
    const key = pairKey(a, b)
    if (!partnershipConfidence.has(key)) inferredPairs.add(key)
  }

  for (const p of people.values()) {
    const all = [...p.parents, ...p.partners, ...p.children].map((l) => l.confidence)
    p.weakestLink = all.length ? weakest(all) : null
  }

  const list = [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))

  return {
    title: raw.title,
    focusPersonId: people.has(raw.focusPersonId) ? raw.focusPersonId : list[0]?.id,
    generatedAt: raw.generatedAt,
    people,
    list,
    inferredPairs,
    partnershipConfidence,
    parentConfidence,
    map: buildMapModel(raw.map, people),
    feedbackEmail: readFeedbackEmail(raw.feedbackEmail),
  }
}

function readFeedbackEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  return email
}

export interface ChartDatum {
  id: string
  data: { gender: 'M' | 'F'; 'first name': string; 'last name': string; [k: string]: unknown }
  rels: { parents: string[]; spouses: string[]; children: string[] }
}

/** Adapter: our model to family-chart's { id, data, rels } format, with reciprocal links. */
export function toChartData(model: Model): ChartDatum[] {
  const spouses = new Map<string, Set<string>>()
  const addSpouse = (a: string, b: string) => {
    if (!spouses.has(a)) spouses.set(a, new Set())
    spouses.get(a)!.add(b)
  }
  for (const p of model.people.values()) for (const l of p.partners) addSpouse(p.id, l.personId)
  for (const key of model.inferredPairs) {
    const [a, b] = key.split('|')
    addSpouse(a, b)
    addSpouse(b, a)
  }
  return [...model.people.values()].map((p) => ({
    id: p.id,
    data: { gender: p.layoutGender, 'first name': p.given, 'last name': p.surname },
    rels: {
      parents: p.parents.map((l) => l.personId),
      spouses: [...(spouses.get(p.id) ?? [])],
      children: p.children.map((l) => l.personId),
    },
  }))
}

export interface SiblingLink {
  person: Person
  /** Parent ids shared with the subject. */
  sharedParentIds: string[]
  half: boolean
}

/** People who share at least one displayed parent. Half-siblings are flagged. */
export function siblingsOf(model: Model, person: Person): SiblingLink[] {
  const own = new Set(person.parents.map((l) => l.personId))
  const shared = new Map<string, Set<string>>()
  for (const parent of person.parents) {
    const pp = model.people.get(parent.personId)
    pp?.children.forEach((c) => {
      if (c.personId === person.id) return
      if (!shared.has(c.personId)) shared.set(c.personId, new Set())
      shared.get(c.personId)!.add(parent.personId)
    })
  }
  return [...shared.entries()]
    .map(([id, have]) => {
      const sib = model.people.get(id)
      if (!sib) return null
      return {
        person: sib,
        sharedParentIds: [...have],
        half: have.size !== own.size || [...own].some((p) => !have.has(p)),
      }
    })
    .filter((x): x is SiblingLink => !!x)
}
