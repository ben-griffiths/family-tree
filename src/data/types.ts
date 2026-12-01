// Types for the privacy-filtered published tree (public/data/tree.json).

export type Confidence = 'proven_certificate' | 'index_match' | 'possible' | 'disputed'

export interface NameRecord {
  type: 'preferred' | 'birth' | 'married' | 'also_known_as' | string
  given?: string
  surname?: string
  display?: string
}

export interface RawPerson {
  id: string
  living: boolean
  privacy: 'public' | 'minimal' | string
  names: NameRecord[]
  generation?: number
  line?: string
  relationshipToFocus?: string
  prefersEventIds?: string[]
  notesPublic?: string
  occupation?: string
  tagline?: string
  icon?: string
  story?: string
}

export interface Participant {
  personId: string
  role: 'parent' | 'child' | 'partner' | 'father' | 'mother' | string
}

export interface RawRelationship {
  id: string
  type: 'parent_child' | 'partnership'
  participants: Participant[]
  kind: string
  preferredDisplay?: boolean
  confidence?: Confidence
  confidenceReason?: string
  eventIds?: string[]
  citationIds?: string[]
}

export interface EventDate {
  original?: string | null
  iso?: string | null
  isoStart?: string | null
  isoEnd?: string | null
  qualifier?: 'exact' | 'about' | 'before' | 'after' | 'between' | 'unknown' | string
  year?: number
}

export interface RawEvent {
  id: string
  type: string
  personIds: string[]
  date: EventDate
  place?: { display?: string }
  confidence?: Confidence
  citationIds?: string[]
  privacy?: string
  summary?: string
}

export interface RawSource {
  id: string
  kind: string
  title: string
}

export interface RawCitation {
  id: string
  sourceId: string
  claim: string
  confidence?: Confidence
}

// Map payload. Built by the filter for public, deceased people only, and
// shipped solely inside the encrypted bundle. Town or parish precision.

export interface RawMapPlace {
  id: string
  label: string
  lat: number
  lon: number
  precision: 'town' | 'parish' | 'district' | 'county' | 'country' | string
  approximate: boolean
}

export interface RawMapPoint {
  id: string
  personId: string
  eventId: string
  type: string
  year: number | null
  placeId: string
  line: string
  approximate?: boolean
}

export interface RawMapArc {
  id: string
  kind: 'life' | 'generation'
  personId: string
  fromPersonId?: string
  fromPlaceId: string
  toPlaceId: string
  fromYear?: number | null
  year: number | null
  line: string
}

export interface RawMapLine {
  id: string
  label: string
}

export interface RawMap {
  places: RawMapPlace[]
  points: RawMapPoint[]
  arcs: RawMapArc[]
  lines: RawMapLine[]
  yearStart: number
  yearEnd: number
  attribution: string
}

export interface RawTree {
  schemaVersion: number
  generatedAt: string
  title: string
  focusPersonId: string
  /** Address for family feedback; only present after the bundle is decrypted. */
  feedbackEmail?: string
  people: RawPerson[]
  relationships: RawRelationship[]
  events: RawEvent[]
  sources: RawSource[]
  citations: RawCitation[]
  map?: RawMap
}
