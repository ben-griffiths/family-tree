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
  onFeedback?: () => void
}

export function Header({ model, view, focusId, onPick, onViewChange, onLock, onFeedback }: Props) {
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
      <Search model={model} onPick={onPick} />
      <div className="masthead__tools">
        {onFeedback ? (
          <button type="button" className="masthead__feedback" onClick={onFeedback}>
            <svg className="masthead__feedback-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path
                d="M4.5 4.5h11v8.2h-3.6L8.2 15.6v-2.9H4.5V4.5Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path d="M7 8h6M7 10.2h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <span className="masthead__feedback-label masthead__feedback-label--full">Add a note</span>
            <span className="masthead__feedback-label masthead__feedback-label--short">Add note</span>
          </button>
        ) : null}
        {onLock ? (
          <button type="button" className="masthead__lock" onClick={onLock}>
            <svg className="masthead__lock-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path
                d="M6 8.5V6.2a4 4 0 0 1 8 0v2.3M6.5 8.5h7A1.5 1.5 0 0 1 15 10v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 5 15v-5A1.5 1.5 0 0 1 6.5 8.5Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
            <span className="masthead__lock-label">Lock</span>
          </button>
        ) : null}
      </div>
    </header>
  )
}

function Search({ model, onPick }: { model: Model; onPick: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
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
    setExpanded(false)
    inputRef.current?.blur()
  }

  const expand = () => {
    setExpanded(true)
    setOpen(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const collapse = () => {
    setOpen(false)
    setExpanded(false)
    if (!q.trim()) setQ('')
  }

  const showList = open && q.trim().length > 0

  return (
    <div className={`search${expanded ? ' search--open' : ''}`} role="search">
      <button
        type="button"
        className="search__toggle"
        aria-expanded={expanded}
        aria-controls={`${listId}-input`}
        onClick={() => (expanded ? collapse() : expand())}
      >
        {expanded ? (
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <circle cx="8.5" cy="8.5" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M12.3 12.3 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        )}
        <span className="visually-hidden">{expanded ? 'Close search' : 'Find a person'}</span>
      </button>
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
          setExpanded(true)
        }}
        onFocus={() => {
          setOpen(true)
          setExpanded(true)
        }}
        onBlur={() =>
          setTimeout(() => {
            setOpen(false)
            if (!q.trim()) setExpanded(false)
          }, 150)
        }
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
            if (q) {
              setQ('')
              setOpen(false)
            } else {
              collapse()
              inputRef.current?.blur()
            }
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
