import { useMemo, useState } from 'react'
import type { ViewProps } from '../App'
import type { Model, Person } from '../data/model'
import { CONFIDENCE_LABEL, EVENT_LABEL, formatEventDate, lifeSpan } from '../data/format'
import { Monogram } from '../components/bits'

// British monarchs, used only as a faint background band for orientation.
const REIGNS: [string, number, number][] = [
  ['George II', 1727, 1760],
  ['George III', 1760, 1820],
  ['George IV', 1820, 1830],
  ['William IV', 1830, 1837],
  ['Victoria', 1837, 1901],
  ['Edward VII', 1901, 1910],
  ['George V', 1910, 1936],
  ['George VI', 1936, 1952],
  ['Elizabeth II', 1952, 2022],
]

const ROW = 36
const PX_PER_YEAR = 6
const AXIS = 44
const OPEN_TAIL = 18 // years of fading bar where one end of a life is not recorded

function collect(model: Model, focusId: string, up: number, down: number): Person[] {
  const out = new Set<string>([focusId])
  const walk = (id: string, depth: number, dir: 'parents' | 'children', max: number) => {
    if (depth >= max) return
    for (const l of model.people.get(id)?.[dir] ?? []) {
      out.add(l.personId)
      walk(l.personId, depth + 1, dir, max)
    }
  }
  walk(focusId, 0, 'parents', up)
  walk(focusId, 0, 'children', down)
  const focus = model.people.get(focusId)!
  for (const l of focus.parents) model.people.get(l.personId)?.children.forEach((c) => out.add(c.personId))
  for (const id of [...out]) model.people.get(id)?.partners.forEach((l) => out.add(l.personId))
  return [...out].map((id) => model.people.get(id)!).filter(Boolean)
}

interface Row {
  person: Person
  start: number
  end: number
  openStart: boolean
  openEnd: boolean
  flags: string[]
}

export function TimelineView({ model, focusId, onOpen, selectedId }: ViewProps) {
  const [up, setUp] = useState(4)
  const people = useMemo(() => collect(model, focusId, up, 2), [model, focusId, up])

  const { rows, living, undated, minYear, maxYear } = useMemo(() => {
    const rows: Row[] = []
    const living: Person[] = []
    const undated: Person[] = []
    const nowYear = new Date().getFullYear()
    for (const p of people) {
      if (p.living && p.birthYear == null) {
        living.push(p)
        continue
      }
      const b = p.birthYear
      const d = p.living ? nowYear : p.deathYear
      if (b == null && d == null) {
        undated.push(p)
        continue
      }
      const flags: string[] = []
      for (const l of p.parents) {
        const parent = model.people.get(l.personId)
        if (b != null && parent && !parent.living && parent.deathYear != null && b > parent.deathYear + 1)
          flags.push(`Born ${b}, after ${parent.name} died (${parent.deathYear}). Check the dates or the link.`)
      }
      if (b != null && d != null && d - b > 105) flags.push(`A life of ${d - b} years. Check the dates.`)
      if (b != null && d != null && d < b) flags.push('Death is recorded before birth. Check the dates.')
      const years = p.events.map((e) => e.year).filter((y): y is number => y != null)
      rows.push({
        person: p,
        start: b ?? Math.min(d! - OPEN_TAIL, ...years.map((y) => y - 4)),
        end: d ?? Math.max(b! + OPEN_TAIL, ...years.map((y) => y + 4)),
        openStart: b == null,
        openEnd: p.living || (!p.living && p.deathYear == null),
        flags,
      })
    }
    rows.sort((a, b) => a.start - b.start || a.person.name.localeCompare(b.person.name))
    const minYear = rows.length ? Math.floor(Math.min(...rows.map((r) => r.start)) / 10) * 10 - 10 : 1900
    const maxYear = rows.length ? Math.ceil(Math.max(...rows.map((r) => r.end)) / 10) * 10 + 10 : 2000
    return { rows, living, undated, minYear, maxYear }
  }, [people, model])

  const x = (year: number) => (year - minYear) * PX_PER_YEAR
  const width = x(maxYear)
  const height = AXIS + rows.length * ROW + 12
  const decades: number[] = []
  for (let y = Math.ceil(minYear / 10) * 10; y <= maxYear; y += 10) decades.push(y)
  const focus = model.people.get(focusId)!

  return (
    <section className="timeline" aria-labelledby="tl-title">
      <div className="timeline__head">
        <h2 id="tl-title" className="view-title">
          Lifespans around {focus.name}
        </h2>
        <label className="field field--inline">
          <span>Generations back</span>
          <select value={up} onChange={(e) => setUp(Number(e.target.value))}>
            {[2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="timeline__legend muted">
        <span className="tl-key tl-key--birth" /> birth <span className="tl-key tl-key--bapt" /> baptism{' '}
        <span className="tl-key tl-key--marr" /> marriage <span className="tl-key tl-key--death" /> death. A fading end means that date is not recorded.
        Amber marks are possible, not proven.
      </p>

      {rows.length === 0 ? (
        <p className="empty">
          No one near {focus.name} has a recorded date that can be shown. Centre on an ancestor from the Family or List view.
        </p>
      ) : (
        <div className="timeline__grid" style={{ ['--rows' as string]: rows.length }}>
          <ol className="timeline__names" style={{ paddingTop: AXIS }}>
            {rows.map((r) => (
              <li key={r.person.id} style={{ height: ROW }}>
                <button
                  type="button"
                  className={`tl-name${r.person.id === focusId ? ' is-focus' : ''}${r.person.id === selectedId ? ' is-selected' : ''}`}
                  onClick={() => onOpen(r.person.id)}
                >
                  <span className="tl-name__text">{r.person.name}</span>
                  <span className="tl-name__years">{lifeSpan(r.person)}</span>
                  {r.flags.length > 0 && (
                    <span className="tl-flag" title={r.flags.join(' ')} aria-label={`Date check: ${r.flags.join(' ')}`}>
                      !
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
          <div className="timeline__scroll" tabIndex={0} aria-label="Lifespan chart, scrolls sideways">
            <svg width={width} height={height} role="img" aria-label={`Lifespan bars from ${minYear} to ${maxYear}`}>
              <defs>
                <linearGradient id="fade-out" x1="0" x2="1">
                  <stop offset="0" stopColor="currentColor" stopOpacity="1" />
                  <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="fade-in" x1="0" x2="1">
                  <stop offset="0" stopColor="currentColor" stopOpacity="0" />
                  <stop offset="1" stopColor="currentColor" stopOpacity="1" />
                </linearGradient>
              </defs>
              {REIGNS.filter(([, s, e]) => e > minYear && s < maxYear).map(([name, s, e], i) => (
                <g key={name} className="tl-reign">
                  <rect x={x(Math.max(s, minYear))} y={0} width={x(Math.min(e, maxYear)) - x(Math.max(s, minYear))} height={height} className={i % 2 ? 'odd' : 'even'} />
                  {x(Math.min(e, maxYear)) - x(Math.max(s, minYear)) > 70 && (
                    <text x={x(Math.max(s, minYear)) + 4} y={14}>
                      {name}
                    </text>
                  )}
                </g>
              ))}
              {decades.map((y) => (
                <g key={y} className={y % 50 === 0 ? 'tl-tick tl-tick--major' : 'tl-tick'}>
                  <line x1={x(y)} x2={x(y)} y1={AXIS - 10} y2={height} />
                  {y % 50 === 0 && (
                    <text x={x(y) + 3} y={AXIS - 14}>
                      {y}
                    </text>
                  )}
                </g>
              ))}
              {rows.map((r, i) => {
                const y = AXIS + i * ROW + ROW / 2
                const fill = r.openEnd ? 'url(#fade-out)' : r.openStart ? 'url(#fade-in)' : 'currentColor'
                return (
                  <g key={r.person.id} className={`tl-row${r.person.id === focusId ? ' is-focus' : ''}`} onClick={() => onOpen(r.person.id)}>
                    <rect className="tl-bar" x={x(r.start)} y={y - 5} width={Math.max(2, x(r.end) - x(r.start))} height={10} rx={5} fill={fill}>
                      <title>
                        {r.person.name}, {lifeSpan(r.person)}
                      </title>
                    </rect>
                    {r.person.events
                      .filter((e) => e.year != null)
                      .map((e) => (
                        <g key={e.id} className={`tl-mark tl-mark--${e.type} conf--${e.confidence}`} transform={`translate(${x(e.year!)},${y})`}>
                          {e.type === 'marriage' ? <rect x={-5} y={-5} width={10} height={10} transform="rotate(45)" /> : e.type === 'death' || e.type === 'burial' ? <rect x={-1.5} y={-9} width={3} height={18} /> : <circle r={5.5} />}
                          <title>
                            {EVENT_LABEL[e.type] ?? e.type} {formatEventDate(e)}
                            {e.place?.display ? `, ${e.place.display}` : ''} ({CONFIDENCE_LABEL[e.confidence]})
                          </title>
                        </g>
                      ))}
                  </g>
                )
              })}
            </svg>
          </div>
        </div>
      )}

      {(living.length > 0 || undated.length > 0) && (
        <div className="timeline__aside">
          {undated.length > 0 && (
            <div>
              <h3>No dates recorded</h3>
              <ul className="chips">
                {undated.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="person-chip" onClick={() => onOpen(p.id)}>
                      <Monogram person={p} size="sm" />
                      <span className="person-chip__name">{p.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {living.length > 0 && (
            <div>
              <h3>Living, not placed on the timeline</h3>
              <ul className="chips">
                {living.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="person-chip" onClick={() => onOpen(p.id)}>
                      <Monogram person={p} size="sm" />
                      <span className="person-chip__name">{p.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
