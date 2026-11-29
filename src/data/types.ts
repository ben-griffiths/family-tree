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

export interface RawTree {
  schemaVersion: number
  generatedAt: string
  title: string
  focusPersonId: string
  people: RawPerson[]
  relationships: RawRelationship[]
  events: RawEvent[]
  sources: RawSource[]
  citations: RawCitation[]
}
