import type { Confidence } from './types'
import type { LifeEvent, Person } from './model'

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  proven_certificate: 'Certificate',
  index_match: 'Index',
  possible: 'Possible',
  disputed: 'Disputed',
}

export const CONFIDENCE_HELP: Record<Confidence, string> = {
  proven_certificate: 'A certificate or primary record has been seen.',
  index_match: 'Named in an index or transcript; the original record has not been seen.',
  possible: 'Possible link: a working hypothesis with incomplete evidence.',
  disputed: 'Disputed: sources disagree or the link has been challenged.',
}

export const EVENT_LABEL: Record<string, string> = {
  birth: 'Born',
  baptism: 'Baptised',
  marriage: 'Married',
  death: 'Died',
  burial: 'Buried',
  census: 'Census',
  occupation: 'Occupation',
  immigration: 'Moved',
  military: 'Military service',
  naturalisation: 'Naturalised',
  other: 'Event',
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Years only. Living people may show a birth year, never a full date. */
export function lifeSpan(p: Person): string {
  const b = p.birthYear
  const d = p.deathYear
  if (p.living) return b ? `${b}–Living` : 'Living'
  if (b && d) return `${b}–${d}`
  if (b) return `${b}–?`
  if (d) return `?–${d}`
  return 'Dates unknown'
}

export function formatEventDate(e: LifeEvent): string {
  const d = e.date
  if (!d || d.qualifier === 'unknown' || (!d.iso && !d.isoStart && e.year == null)) return 'Date unknown'
  let text: string
  const iso = d.iso ?? d.isoStart ?? ''
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(iso)
  if (m && d.qualifier === 'exact') {
    const [, y, mo, da] = m
    text = [da ? String(Number(da)) : '', mo ? MONTHS[Number(mo) - 1] : '', y].filter(Boolean).join(' ')
  } else {
    text = String(e.year ?? m?.[1] ?? '')
  }
  if (d.qualifier === 'about') return `about ${text}`
  if (d.qualifier === 'before') return `before ${text}`
  if (d.qualifier === 'after') return `after ${text}`
  if (d.qualifier === 'between' && d.isoStart && d.isoEnd) return `between ${d.isoStart.slice(0, 4)} and ${d.isoEnd.slice(0, 4)}`
  return text
}

/** Generation heading relative to the centred person, named by `who`. */
export function generationLabel(g: number, who: string): string {
  if (g === 0) return `${who}'s generation`
  if (g === 1) return "Children's generation"
  if (g === 2) return "Grandchildren's generation"
  if (g === -1) return "Parents' generation"
  if (g === -2) return "Grandparents' generation"
  if (g === -3) return "Great-grandparents' generation"
  if (g < -3) return `${-g - 2}× great-grandparents' generation`
  return `Generation ${g}`
}

/** Strip any em dash that might arrive in data so it never reaches the page. */
export function clean(s: string | undefined | null): string {
  return (s ?? '').replace(/\s*—\s*/g, ': ')
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
