import { useMemo, useState } from 'react'
import type { ViewProps } from '../App'
import type { Person } from '../data/model'
import { generationLabel, lifeSpan } from '../data/format'
import { firstName, relatorFor, relationshipText, type Side } from '../data/relationship'
import { Badge, Monogram } from '../components/bits'

type Sort = 'generation' | 'name' | 'birth'
/** 'all', 'possible', 'marriage', or 'side:<parent id>' for one of the centred person's parents. */
type Filter = string

export function ListView({ model, focusId, onOpen }: ViewProps) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('generation')
  const [chosen, setChosen] = useState<Filter>('all')

  const focus = model.people.get(focusId)!
  const focusName = firstName(focus)
  const relator = relatorFor(model)

  // Everything below is relative to the centred person, not a fixed home person.
  const rel = useMemo(() => {
    const out = new Map<string, { text: string; side: Side }>()
    for (const p of model.list) {
      const r = relator.describe(focusId, p.id)
      out.set(p.id, { text: relationshipText(r), side: r.side })
    }
    return out
  }, [model, relator, focusId])

  const sideOptions = useMemo(
    () =>
      focus.parents
        .map((l) => model.people.get(l.personId))
        .filter((p): p is Person => !!p)
        .map((p) => ({ value: `side:${p.id}`, label: `${firstName(p)}'s side` })),
    [model, focus],
  )
  // A side filter from a previous centre falls back to everyone.
  const filter = chosen.startsWith('side:') && !sideOptions.some((o) => o.value === chosen) ? 'all' : chosen

  const sideLabel = (s: Side): string => {
    if (s.kind === 'parent') {
      const p = model.people.get(s.parentId)
      return p ? `${firstName(p)}'s side` : ''
    }
    if (s.kind === 'both') return 'Both sides'
    if (s.kind === 'line') return 'Descendant'
    if (s.kind === 'marriage') return 'By marriage'
    return ''
  }

  const people = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    let list = model.list.filter((p) => words.every((w) => p.searchText.includes(w)))
    if (filter.startsWith('side:')) {
      const pid = filter.slice(5)
      list = list.filter((p) => {
        const s = rel.get(p.id)!.side
        return (s.kind === 'parent' && s.parentId === pid) || s.kind === 'both'
      })
    }
    if (filter === 'marriage') list = list.filter((p) => rel.get(p.id)!.side.kind === 'marriage')
    if (filter === 'possible')
      list = list.filter((p) => [...p.parents, ...p.partners].some((l) => l.confidence === 'possible' || l.confidence === 'disputed'))
    const byName = (a: Person, b: Person) =>
      a.surname.localeCompare(b.surname, 'en-GB') || a.given.localeCompare(b.given, 'en-GB')
    // Living people without a published birth year sort after everyone dated.
    const byBirth = (a: Person, b: Person) => (a.birthYear ?? 99999) - (b.birthYear ?? 99999) || byName(a, b)
    return [...list].sort(sort === 'name' ? byName : sort === 'birth' ? byBirth : (a, b) => a.generation - b.generation || byBirth(a, b))
  }, [model, q, sort, filter, rel])

  const groups = useMemo(() => {
    if (sort !== 'generation') return [{ key: 'all', title: '', people }]
    const map = new Map<number, Person[]>()
    for (const p of people) {
      const g = p.generation - focus.generation
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push(p)
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([g, ps]) => ({ key: String(g), title: generationLabel(g, focusName), people: ps }))
  }, [people, sort, focus, focusName])

  return (
    <section className="list-view" aria-labelledby="list-title">
      <div className="list-view__inner">
        <h2 id="list-title" className="view-title">
          Everyone in the tree
        </h2>
        <p className="muted">Relationships and generations are shown from {focus.name}.</p>
        <div className="toolbar">
          <label className="field">
            <span>Filter by name</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="For example, Eitel" />
          </label>
          <label className="field">
            <span>Order</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="generation">By generation</option>
              <option value="name">By surname</option>
              <option value="birth">By birth year</option>
            </select>
          </label>
          <label className="field">
            <span>Show</span>
            <select value={filter} onChange={(e) => setChosen(e.target.value)}>
              <option value="all">Everyone</option>
              {sideOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
              <option value="marriage">Related by marriage</option>
              <option value="possible">Only people with a possible link</option>
            </select>
          </label>
        </div>
        <p className="muted" role="status">
          {people.length === model.list.length ? `${people.length} people` : `${people.length} of ${model.list.length} people`}
        </p>

        {people.length === 0 && <p className="empty">No one matches. Clear the filter to see everyone.</p>}

        {groups.map((g) => (
          <section key={g.key} className="gen-group" aria-label={g.title || undefined}>
            {g.title && <h3 className="gen-group__title">{g.title}</h3>}
            <ul className="people-rows">
              {g.people.map((p) => {
                const parentLevel = p.parents.length ? p.parents.map((l) => l.confidence) : []
                const weakestParent = parentLevel.includes('disputed')
                  ? 'disputed'
                  : parentLevel.includes('possible')
                    ? 'possible'
                    : parentLevel.includes('index_match')
                      ? 'index_match'
                      : parentLevel.length
                        ? 'proven_certificate'
                        : null
                const r = rel.get(p.id)!
                return (
                  <li key={p.id} className={p.id === focusId ? 'is-focus' : undefined}>
                    <button type="button" className="row-btn" onClick={() => onOpen(p.id)}>
                      <Monogram person={p} size="sm" />
                      <span className="row-btn__name">{p.name}</span>
                      <span className="row-btn__years">{lifeSpan(p)}</span>
                      <span className="row-btn__rel">{p.id === focusId ? 'Centred' : r.text}</span>
                      <span className="row-btn__line">{sideLabel(r.side)}</span>
                    </button>
                    <span className="row-badges">
                      {weakestParent && <Badge level={weakestParent} prefix="Parents:" />}
                      {!p.living && p.citations.length > 0 && (
                        <span className="pip" title={`${p.citations.length} source citations`}>
                          {p.citations.length}
                        </span>
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </section>
  )
}
