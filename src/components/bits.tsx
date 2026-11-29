import type { Confidence } from '../data/types'
import type { Person } from '../data/model'
import { CONFIDENCE_HELP, CONFIDENCE_LABEL } from '../data/format'

export function Badge({ level, prefix }: { level: Confidence; prefix?: string }) {
  return (
    <span className={`badge badge--${level}`} title={CONFIDENCE_HELP[level]}>
      {prefix ? `${prefix} ` : ''}
      {CONFIDENCE_LABEL[level]}
    </span>
  )
}

export function Monogram({ person, size = 'md' }: { person: Person; size?: 'sm' | 'md' | 'lg' }) {
  // Portraits appear only where they can carry a visible caption (the record panel and canvas cards).
  if (person.portrait && !person.living && size === 'lg') {
    const isPhoto = person.portraitKind === 'photograph'
    const alt =
      person.portraitAlt ||
      (isPhoto ? `Photograph of ${person.name}` : `Illustrated portrait of ${person.name}`)
    const caption = isPhoto
      ? person.portraitCredit
        ? `Photograph. ${person.portraitCredit}.`
        : 'Photograph.'
      : 'Illustrated portrait, not a photograph.'
    return (
      <figure className={`portrait portrait--${size}`}>
        <img src={person.portrait} alt={alt} loading="lazy" />
        <figcaption>{caption}</figcaption>
      </figure>
    )
  }
  return (
    <span className={`monogram monogram--${size}`} aria-hidden="true">
      {person.initials}
    </span>
  )
}

/** Small line swatch matching the edge style for a confidence level. */
export function LineSwatch({ level }: { level: Confidence | 'inferred' }) {
  return (
    <svg className="swatch" width="40" height="10" viewBox="0 0 40 10" aria-hidden="true">
      <line x1="1" y1="5" x2="39" y2="5" className={`edge edge--${level}`} />
    </svg>
  )
}
