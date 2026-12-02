import { useEffect, useRef } from 'react'
import { siblingsOf, type Link, type Model, type Person, type LifeEvent } from '../data/model'
import { EVENT_LABEL, clean, formatEventDate, lifeSpan } from '../data/format'
import { hrefFor, type ViewName } from '../App'
import { Badge, Monogram } from './bits'
import { LifeIcon, eventIconName } from './LifeIcon'
import { firstName, relatorFor, relationshipText } from '../data/relationship'

interface Props {
  model: Model
  personId: string | null
  focusId: string
  view: ViewName
  onClose: () => void
  onOpen: (id: string) => void
  onFocus: (id: string) => void
  onFeedback?: (about: string) => void
}

const KIND_NOTE: Record<string, string> = {
  step: 'step',
  adoptive: 'adoptive',
  foster: 'foster',
  guardian: 'guardian',
  partner: 'partner',
  marriage: 'marriage',
  civil_partnership: 'civil partnership',
  separated: 'separated',
}

/**
 * Person record. A non-modal dialog: the tree stays usable beside it on wide
 * screens; on narrow screens it is styled as a bottom sheet.
 */
export function PersonDrawer({ model, personId, focusId, view, onClose, onOpen, onFocus, onFeedback }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const person = personId ? model.people.get(personId) : undefined
  // Worked out from the graph, relative to whoever is centred now.
  const focus = model.people.get(focusId)
  const relation =
    person && focus && person.id !== focusId ? relationshipText(relatorFor(model).describe(focusId, person.id)) : ''

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (person && !d.open) {
      d.show()
      closeRef.current?.focus({ preventScroll: true })
    } else if (!person && d.open) {
      d.close()
    }
    if (person) d.querySelector('.drawer__body')?.scrollTo({ top: 0 })
  }, [person])

  useEffect(() => {
    if (!person) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [person, onClose])

  return (
    <dialog ref={ref} className="drawer" aria-labelledby="drawer-name" onClose={onClose}>
      {person && (
        <>
          <div className="drawer__grip" aria-hidden="true" />
          <header className="drawer__head">
            <Monogram person={person} size="lg" />
            <div>
              <h2 id="drawer-name">{person.name}</h2>
              <p className="drawer__span">{lifeSpan(person)}</p>
              {!person.living && (person.tagline || person.icon) && (
                <p className="drawer__tag">
                  <LifeIcon name={person.icon} size={14} />
                  {person.tagline ? <span>{clean(person.tagline)}</span> : null}
                </p>
              )}
              {relation && focus && (
                <p className="drawer__rel">
                  <span className="muted">Relationship to {firstName(focus)}:</span> {clean(relation)}
                </p>
              )}
            </div>
            <button ref={closeRef} type="button" className="icon-btn drawer__close" onClick={onClose} aria-label="Close record">
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </header>

          <div className="drawer__body">
            <div className="drawer__actions">
              {person.id !== focusId ? (
                <button type="button" className="btn btn--primary" onClick={() => onFocus(person.id)}>
                  Centre on {person.given || person.name}
                </button>
              ) : (
                <p className="muted">The {view === 'list' ? 'list' : 'chart'} is centred on this person.</p>
              )}
              {view !== 'timeline' && !person.living && (
                <a className="btn" href={hrefFor('timeline', person.id)}>
                  See on the timeline
                </a>
              )}
            </div>

            {person.altNames.length > 0 && (
              <section>
                <h3>Also recorded as</h3>
                <ul className="plain">
                  {person.altNames.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </section>
            )}

            {person.living ? (
              <p className="drawer__living">
                {person.birthYear
                  ? `Living. Born in ${person.birthYear}. Other private details are not shown.`
                  : 'Living. Only the name and family links are shown for living people.'}
              </p>
            ) : person.story ? (
              <section className="drawer__story">
                <h3 className="visually-hidden">About</h3>
                <p>{clean(person.story)}</p>
              </section>
            ) : null}

            {onFeedback ? (
              <button type="button" className="drawer__invite" onClick={() => onFeedback(person.name)}>
                <svg className="drawer__invite-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                  <path
                    d="M4.5 4.5h11v8.2h-3.6L8.2 15.6v-2.9H4.5V4.5Z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <path d="M7 8h6M7 10.2h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
                <span>
                  Know a story, correction, or photo?
                  <strong className="drawer__invite-action">Send a note</strong>
                </span>
              </button>
            ) : null}

            {!person.living && <LifeTimeline person={person} />}

            <Family model={model} person={person} onOpen={onOpen} />

            {!person.living && <Sources person={person} />}

          </div>
        </>
      )}
    </dialog>
  )
}

function LifeTimeline({ person }: { person: Person }) {
  if (person.events.length === 0) return null
  return (
    <section>
      <h3>Life events</h3>
      <ol className="lifeline">
        {person.events.map((e) => (
          <TimelineRow key={e.id} event={e} />
        ))}
      </ol>
    </section>
  )
}

function TimelineRow({ event }: { event: LifeEvent }) {
  const label = EVENT_LABEL[event.type] ?? event.type
  const place = event.place?.display ? clean(event.place.display) : ''
  const summary = event.summary ? clean(event.summary) : ''
  const detail = [summary, place].filter(Boolean).join(', ')
  return (
    <li>
      <span className="lifeline__mark" aria-hidden="true">
        <LifeIcon name={eventIconName(event.type)} size={14} />
      </span>
      <span className="lifeline__type">{label}</span>
      <span className="lifeline__date">{formatEventDate(event)}</span>
      {detail ? <span className="lifeline__detail">{detail}</span> : null}
    </li>
  )
}

function Family({ model, person, onOpen }: { model: Model; person: Person; onOpen: (id: string) => void }) {
  const siblings = siblingsOf(model, person)
  const groups: { title: string; links: Link[] | null; people?: typeof siblings }[] = [
    { title: 'Parents', links: person.parents },
    { title: person.partners.length === 1 ? 'Partner' : 'Partners', links: person.partners },
    { title: 'Children', links: person.children },
    { title: 'Siblings', links: null, people: siblings },
    { title: 'Other family links', links: [...person.otherParents, ...person.otherChildren] },
  ]
  const coParents = new Set<string>()
  for (const c of person.children) {
    const child = model.people.get(c.personId)
    child?.parents.forEach((p) => p.personId !== person.id && coParents.add(p.personId))
  }
  person.partners.forEach((p) => coParents.delete(p.personId))

  return (
    <section>
      <h3>Family</h3>
      {groups.map((g) => {
        const rows = g.links ?? []
        const ppl = g.people ?? []
        if (rows.length === 0 && ppl.length === 0) return null
        return (
          <div key={g.title} className="family-group">
            <h4>{g.title}</h4>
            <ul className="family-list">
              {rows.map((l) => {
                const p = model.people.get(l.personId)
                if (!p) return null
                const kind = KIND_NOTE[l.rel.kind]
                const isOther = g.title === 'Other family links'
                return (
                  <li key={`${l.rel.id}-${p.id}`}>
                    <button type="button" className="person-chip" onClick={() => onOpen(p.id)}>
                      <Monogram person={p} size="sm" />
                      <span className="person-chip__name">{p.name}</span>
                      <span className="person-chip__years">
                        {lifeSpan(p)}
                        {kind && (isOther || g.title.startsWith('Partner')) ? `, ${kind}` : ''}
                        {isOther ? (person.otherParents.includes(l) ? ' parent' : ' child') : ''}
                      </span>
                    </button>
                    <Badge level={l.confidence} />
                  </li>
                )
              })}
              {ppl.map((sib) => {
                const p = sib.person
                const through = sib.sharedParentIds
                  .map((id) => model.people.get(id)?.name)
                  .filter(Boolean)
                  .join(', ')
                const note = sib.half ? `, half-sibling through ${through}` : ''
                return (
                  <li key={p.id}>
                    <button type="button" className="person-chip" onClick={() => onOpen(p.id)}>
                      <Monogram person={p} size="sm" />
                      <span className="person-chip__name">{p.name}</span>
                      <span className="person-chip__years">
                        {lifeSpan(p)}
                        {note}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
      {coParents.size > 0 && (
        <div className="family-group">
          <h4>Other parent of their children</h4>
          <ul className="family-list">
            {[...coParents].map((id) => {
              const p = model.people.get(id)!
              return (
                <li key={id}>
                  <button type="button" className="person-chip" onClick={() => onOpen(id)}>
                    <Monogram person={p} size="sm" />
                    <span className="person-chip__name">{p.name}</span>
                    <span className="person-chip__years">No partnership recorded</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

function Sources({ person }: { person: Person }) {
  return (
    <details className="sources-fold">
      <summary>Sources and confidence</summary>
      {person.citations.length === 0 ? (
        <p className="muted">No sources are cited yet.</p>
      ) : (
        <ul className="sources">
          {person.citations.map(({ citation, source }) => (
            <li key={citation.id}>
              <span className="sources__title">{clean(source?.title ?? citation.sourceId)}</span>
              <span className="sources__claim">
                {citation.claim === 'person'
                  ? 'Identity'
                  : clean(citation.claim).charAt(0).toUpperCase() + clean(citation.claim).slice(1)}
                {source?.kind ? `, ${source.kind.replace(/_/g, ' ')}` : ''}
              </span>
              {citation.confidence && <Badge level={citation.confidence} />}
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}
