import { useMemo, useState } from 'react'
import type { ViewProps } from '../App'
import type { Person } from '../data/model'
import { generationLabel, lifeSpan } from '../data/format'
import { Badge, Monogram } from '../components/bits'

type Sort = 'generation' | 'name' | 'birth'
type Filter = 'all' | 'paternal' | 'maternal' | 'possible'

const LINE_LABEL: Record<string, string> = {
  self: "Ben's household",
  paternal: 'Paternal side',
  maternal: 'Maternal side',
  spouse: 'Partners of relatives',
}

export function ListView({ model, focusId, onOpen }: ViewProps) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('generation')
  const [filter, setFilter] = useState<Filter>('all')

  const people = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    let list = model.list.filter((p) => words.every((w) => p.searchText.includes(w)))
    if (filter === 'paternal' || filter === 'maternal') list = list.filter((p) => p.line === filter)
    if (filter === 'possible')
      list = list.filter((p) => [...p.parents, ...p.partners].some((l) => l.confidence === 'possible' || l.confidence === 'disputed'))
    const byName = (a: Person, b: Person) =>
      a.surname.localeCompare(b.surname, 'en-GB') || a.given.localeCompare(b.given, 'en-GB')
    // Living people have no birth year on the page, so they sort after everyone dated.
    const byBirth = (a: Person, b: Person) => (a.birthYear ?? 99999) - (b.birthYear ?? 99999) || byName(a, b)
    return [...list].sort(sort === 'name' ? byName : sort === 'birth' ? byBirth : (a, b) => a.generation - b.generation || byBirth(a, b))
  }, [model, q, sort, filter])

  const groups = useMemo(() => {
    if (sort !== 'generation') return [{ key: 'all', title: '', people }]
    const map = new Map<number, Person[]>()
    for (const p of people) {
      if (!map.has(p.generation)) map.set(p.generation, [])
      map.get(p.generation)!.push(p)
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([g, ps]) => ({ key: String(g), title: generationLabel(g), people: ps }))
  }, [people, sort])

  return (
    <section className="list-view" aria-labelledby="list-title">
      <div className="list-view__inner">
        <h2 id="list-title" className="view-title">
          Everyone in the tree
        </h2>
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
            <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
              <option value="all">Everyone</option>
              <option value="paternal">Paternal side</option>
              <option value="maternal">Maternal side</option>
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
                return (
                  <li key={p.id} className={p.id === focusId ? 'is-focus' : undefined}>
                    <button type="button" className="row-btn" onClick={() => onOpen(p.id)}>
                      <Monogram person={p} size="sm" />
                      <span className="row-btn__name">{p.name}</span>
                      <span className="row-btn__years">{lifeSpan(p)}</span>
                      <span className="row-btn__rel">{p.relationshipToBen}</span>
                      <span className="row-btn__line">{LINE_LABEL[p.line] ?? ''}</span>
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
