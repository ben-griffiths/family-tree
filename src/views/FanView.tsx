import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import * as d3 from 'd3'
import type { ViewProps } from '../App'
import type { Model, Person } from '../data/model'
import type { Confidence } from '../data/types'
import { CONFIDENCE_LABEL, lifeSpan } from '../data/format'
import { Legend } from '../components/Legend'
import { Badge } from '../components/bits'

interface Slot {
  gen: number
  index: number
  person: Person | null
  /** Confidence of the link from this ancestor down to the child in the ring below. */
  link: Confidence | null
  childName: string
}

const R0 = 74
const ringWidth = (g: number) => (g <= 3 ? 82 : 112)
const innerRadius = (g: number) => {
  let r = R0
  for (let i = 1; i < g; i++) r += ringWidth(i)
  return r
}

function orderedParents(model: Model, p: Person) {
  // Layout only: the earlier-listed father-side guess goes on the left.
  return [...p.parents].sort((a, b) => {
    const ga = model.people.get(a.personId)?.layoutGender === 'M' ? 0 : 1
    const gb = model.people.get(b.personId)?.layoutGender === 'M' ? 0 : 1
    return ga - gb
  })
}

function buildSlots(model: Model, focus: Person, gens: number): Slot[] {
  const slots: Slot[] = []
  let current: (Person | null)[] = [focus]
  for (let g = 1; g <= gens; g++) {
    const next: (Person | null)[] = []
    current.forEach((child, ci) => {
      const ps = child ? orderedParents(model, child) : []
      for (let k = 0; k < 2; k++) {
        const link = ps.length === 1 ? (k === 0 ? ps[0] : undefined) : ps[k]
        const person = link ? (model.people.get(link.personId) ?? null) : null
        next.push(person)
        slots.push({ gen: g, index: ci * 2 + k, person, link: link?.confidence ?? null, childName: child?.name ?? '' })
      }
    })
    current = next
  }
  return slots
}

export function FanView({ model, focusId, onOpen, onFocus, selectedId }: ViewProps) {
  const [gens, setGens] = useState(() => (innerWidth < 760 ? 4 : 5))
  const frameRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // On narrow screens the fan is wider than the frame: start centred.
    const f = frameRef.current
    if (f) f.scrollLeft = (f.scrollWidth - f.clientWidth) / 2
  }, [gens, focusId])
  const focus = model.people.get(focusId)!
  const slots = useMemo(() => buildSlots(model, focus, gens), [model, focus, gens])
  const R = innerRadius(gens + 1)

  const filled = slots.filter((s) => s.person).length
  const doubtful = slots.filter((s) => s.person && (s.link === 'possible' || s.link === 'disputed'))

  const arc = d3.arc<{ r0: number; r1: number; a0: number; a1: number }>()
    .innerRadius((d) => d.r0)
    .outerRadius((d) => d.r1)
    .startAngle((d) => d.a0)
    .endAngle((d) => d.a1)
    .padAngle(0.004)

  return (
    <section className="fan" aria-labelledby="fan-title">
      <div className="fan__head">
        <h2 id="fan-title" className="view-title">
          Ancestors of {focus.name}
        </h2>
        <label className="field field--inline">
          <span>Generations</span>
          <input type="range" min={3} max={7} value={gens} onChange={(e) => setGens(Number(e.target.value))} aria-valuetext={`${gens} generations`} />
          <output>{gens}</output>
        </label>
      </div>
      <p className="fan__summary muted">
        {filled} of {slots.length} ancestor places are named in {gens} generations. Empty places are research gaps.
      </p>
      <div className="fan__canvas" ref={frameRef} tabIndex={-1}>
        <svg viewBox={`${-R - 8} ${-R - 8} ${2 * R + 16} ${R + R0 + 24}`} role="group" aria-label={`Fan chart of ${gens} generations`}>
          {slots.map((s) => {
            const span = Math.PI / 2 ** s.gen
            const a0 = -Math.PI / 2 + s.index * span
            const a1 = a0 + span
            const r0 = innerRadius(s.gen)
            const r1 = r0 + ringWidth(s.gen)
            const mid = (a0 + a1) / 2
            const rm = (r0 + r1) / 2
            const px = Math.sin(mid) * rm
            const py = -Math.cos(mid) * rm
            const deg = (mid * 180) / Math.PI
            const radial = s.gen >= 3
            const rot = radial ? (deg < 0 ? deg + 90 : deg - 90) : deg
            const p = s.person
            const fontSize = s.gen <= 2 ? 13 : s.gen <= 4 ? 11.5 : s.gen === 5 ? 10.5 : s.gen === 6 ? 9 : 7.5
            const maxChars = radial ? Math.floor(ringWidth(s.gen) / (fontSize * 0.5)) : s.gen === 1 ? 24 : 16
            const fit = (t: string) => (t.length > maxChars ? `${t.slice(0, maxChars - 1)}…` : t)
            const lines = p ? (s.gen >= 7 ? [fit(p.given.split(' ')[0] || p.name)] : [fit(p.given || p.name), fit(p.surname)]) : []
            const label = p
              ? `${p.name}, ${lifeSpan(p)}. Parent of ${s.childName}. Link ${CONFIDENCE_LABEL[s.link ?? 'possible'].toLowerCase()}.`
              : undefined
            const innerEdge = d3.arc()({ innerRadius: r0, outerRadius: r0, startAngle: a0 + 0.01, endAngle: a1 - 0.01 }) ?? ''
            return (
              <g
                key={`${s.gen}-${s.index}`}
                className={`fan-seg${p ? '' : ' fan-seg--empty'}${p?.living ? ' fan-seg--living' : ''}${p && p.id === selectedId ? ' is-selected' : ''}`}
                {...(p
                  ? {
                      tabIndex: 0,
                      role: 'button',
                      'aria-label': label,
                      onClick: () => onOpen(p.id),
                      onDoubleClick: () => onFocus(p.id),
                      onKeyDown: (e: KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onOpen(p.id)
                        }
                      },
                    }
                  : { 'aria-hidden': true })}
              >
                <path d={arc({ r0, r1, a0, a1 }) ?? ''} className="fan-seg__shape">
                  <title>{p ? label : `Unknown parent of ${s.childName || 'an unknown person'}`}</title>
                </path>
                {p && <path d={innerEdge} className={`edge edge--${s.link ?? 'possible'} fan-seg__edge`} />}
                {p && (
                  <text transform={`translate(${px},${py}) rotate(${rot})`} fontSize={fontSize} textAnchor="middle">
                    {lines.map((t, i) => (
                      <tspan key={i} x={0} dy={i === 0 ? (s.gen >= 7 ? '0.35em' : `${-0.15}em`) : '1.1em'}>
                        {t}
                      </tspan>
                    ))}
                    {s.gen <= 4 && !p.living && (
                      <tspan x={0} dy="1.15em" className="fan-years">
                        {lifeSpan(p)}
                      </tspan>
                    )}
                  </text>
                )}
              </g>
            )
          })}
          <g className="fan-centre">
            <path d={d3.arc()({ innerRadius: 0, outerRadius: R0 - 4, startAngle: -Math.PI / 2, endAngle: Math.PI / 2 }) ?? ''} />
            <text y={-30} textAnchor="middle" fontSize={14}>
              {focus.given || focus.name}
            </text>
            <text y={-13} textAnchor="middle" fontSize={14}>
              {focus.surname}
            </text>
          </g>
        </svg>
      </div>
      <div className="fan__foot">
        <Legend showInferred={false} />
        {doubtful.length > 0 && (
          <div className="gaps">
            <h3>Links still to prove</h3>
            <ul>
              {doubtful.map((s) => (
                <li key={`${s.gen}-${s.index}`}>
                  <button type="button" className="linkish" onClick={() => onOpen(s.person!.id)}>
                    {s.person!.name}
                  </button>{' '}
                  <span className="muted">as parent of {s.childName}</span> <Badge level={s.link!} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <p className="muted fan__hint">Select a name to open the record. Double-click to centre the fan on that person.</p>
    </section>
  )
}
