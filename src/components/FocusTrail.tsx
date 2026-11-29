import type { Model } from '../data/model'
import { hrefFor, type ViewName } from '../App'

export function FocusTrail({ model, trail, focusId, view }: { model: Model; trail: string[]; focusId: string; view: ViewName }) {
  const home = model.focusPersonId
  return (
    <nav className="trail" aria-label="Recently focused people">
      <span className="trail__label">Centred on</span>
      <ol>
        {trail.map((id) => {
          const p = model.people.get(id)
          if (!p) return null
          return (
            <li key={id}>
              {id === focusId ? (
                <span aria-current="location">{p.name}</span>
              ) : (
                <a href={hrefFor(view, id)}>{p.name}</a>
              )}
            </li>
          )
        })}
      </ol>
      {focusId !== home && (
        <a className="trail__home" href={hrefFor(view, home)}>
          Back to {model.people.get(home)?.given || 'start'}
        </a>
      )}
    </nav>
  )
}
