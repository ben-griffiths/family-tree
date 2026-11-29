import { useId, useMemo, useRef, useState } from 'react'
import type { Model } from '../data/model'
import { lifeSpan } from '../data/format'
import { VIEWS, hrefFor, type ViewName } from '../App'
import { Monogram } from './bits'

interface Props {
  model: Model
  view: ViewName
  focusId: string
  onPick: (id: string) => void
  onViewChange: () => void
  onLock?: () => void
}

export function Header({ model, view, focusId, onPick, onViewChange, onLock }: Props) {
  return (
    <header className="masthead">
      <a className="skip" href="#main">
        Skip to the tree
      </a>
      <div className="masthead__title">
        <h1>{model.title}</h1>
        <p className="masthead__sub">{model.list.length} people recorded</p>
      </div>
      <nav className="views" aria-label="Views">
        {VIEWS.map((v) => (
          <a
            key={v.id}
            href={hrefFor(v.id, focusId)}
            aria-current={v.id === view ? 'page' : undefined}
            onClick={() => v.id !== view && onViewChange()}
          >
            {v.label}
          </a>
        ))}
      </nav>
      <div className="masthead__tools">
        <Search model={model} onPick={onPick} />
        {onLock ? (
          <button type="button" className="masthead__lock" onClick={onLock}>
            Lock
          </button>
        ) : null}
      </div>
    </header>
  )
}

function Search({ model, onPick }: { model: Model; onPick: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  const results = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term) return []
    const words = term.split(/\s+/)
    return model.list.filter((p) => words.every((w) => p.searchText.includes(w))).slice(0, 12)
  }, [q, model])

  const choose = (id: string) => {
    onPick(id)
    setQ('')
    setOpen(false)
    inputRef.current?.blur()
  }

  const showList = open && q.trim().length > 0

  return (
    <div className="search" role="search">
      <label htmlFor={`${listId}-input`} className="visually-hidden">
        Find a person
      </label>
      <input
        ref={inputRef}
        id={`${listId}-input`}
        type="search"
        placeholder="Find a person"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && results[active] ? `${listId}-${results[active].id}` : undefined}
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(a + 1, results.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter' && !e.nativeEvent.isComposing && results[active]) {
            e.preventDefault()
            choose(results[active].id)
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      <ul id={listId} role="listbox" className="search__results" hidden={!showList} aria-label="Matching people">
        {results.length === 0 && showList && (
          <li className="search__empty" role="presentation">
            No one matches “{q.trim()}”. Try a first name or surname.
          </li>
        )}
        {results.map((p, i) => (
          <li
            key={p.id}
            id={`${listId}-${p.id}`}
            role="option"
            aria-selected={i === active}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(p.id)}
            onMouseEnter={() => setActive(i)}
          >
            <Monogram person={p} size="sm" />
            <span className="search__name">{p.name}</span>
            <span className="search__years">{lifeSpan(p)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

