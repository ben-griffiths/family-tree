import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { buildModel, type Model, type PortraitRecord } from './data/model'
import type { RawTree } from './data/types'
import { Header } from './components/Header'
import { PersonDrawer } from './components/PersonDrawer'
import { FeedbackModal } from './components/FeedbackModal'
import { NoteInvite } from './components/NoteInvite'
import { FocusTrail } from './components/FocusTrail'
import { PasswordGate } from './components/PasswordGate'
import { FamilyView } from './views/FamilyView'
import { SITE_TITLE } from './site'
import { ListView } from './views/ListView'
import { TimelineView } from './views/TimelineView'
import { FanView } from './views/FanView'
import {
  forgetRemembered,
  tryRemembered,
  unlockWithPassword,
  type EncryptedBundle,
  type UnlockedData,
} from './crypto/unlock'

// MapLibre and deck.gl load only when the map is opened.
const MapView = lazy(() => import('./views/MapView'))

function portraitRecords(data: UnlockedData): Map<string, PortraitRecord> {
  const out = new Map<string, PortraitRecord>()
  const items = data.portraits?.items ?? {}
  const ids = new Set([...(data.portraits?.ids ?? []), ...Object.keys(items)])
  for (const id of ids) {
    const item = items[id]
    if (!item?.data) continue
    const mime = item.mime || 'image/webp'
    out.set(id, {
      url: `data:${mime};base64,${item.data}`,
      kind: item.kind === 'photograph' ? 'photograph' : 'illustration',
      credit: item.credit || undefined,
      alt: item.alt || undefined,
    })
  }
  return out
}


export type ViewName = 'family' | 'fan' | 'timeline' | 'list' | 'map'
export const VIEWS: { id: ViewName; label: string }[] = [
  { id: 'family', label: 'Family' },
  { id: 'fan', label: 'Fan chart' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'list', label: 'List' },
  { id: 'map', label: 'Map' },
]

const BASE = import.meta.env.BASE_URL

function parseHash(): { view: ViewName; id: string | null } {
  const [, v, id] = location.hash.split('/')
  const view = (VIEWS.some((x) => x.id === v) ? v : 'family') as ViewName
  return { view, id: id ? decodeURIComponent(id) : null }
}

export function hrefFor(view: ViewName, id: string) {
  return `#/${view}/${encodeURIComponent(id)}`
}

type Phase = 'loading' | 'locked' | 'ready' | 'error'

export default function App() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [bundle, setBundle] = useState<EncryptedBundle | null>(null)
  const [model, setModel] = useState<Model | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [gateError, setGateError] = useState<string | null>(null)
  const [route, setRoute] = useState(parseHash)
  const [selected, setSelected] = useState<string | null>(null)
  const [feedbackAbout, setFeedbackAbout] = useState<string | null>(null)
  const [trail, setTrail] = useState<string[]>([])
  // Shared by the Family chart and the Map, so both always show the same people.
  const [allGenerations, setAllGenerations] = useState(true)

  const applyUnlocked = useCallback((data: UnlockedData) => {
    const model = buildModel(data.tree as RawTree, portraitRecords(data))
    setModel(model)
    setPhase('ready')
    setGateError(null)
  }, [])

  useEffect(() => {
    const load = async () => {
      const res = await fetch(`${BASE}data/tree.enc.json`)
      if (!res.ok) throw new Error(`The locked family data could not be loaded (HTTP ${res.status}).`)
      const enc = (await res.json()) as EncryptedBundle
      if (!enc?.ciphertext || !enc.salt || !enc.iv) {
        throw new Error('The locked family data is not in the expected form.')
      }
      setBundle(enc)
      const remembered = await tryRemembered(enc)
      if (remembered) {
        applyUnlocked(remembered)
        return
      }
      setPhase('locked')
    }
    load().catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e))
      setPhase('error')
    })
  }, [applyUnlocked])

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const focusId = model && route.id && model.people.has(route.id) ? route.id : (model?.focusPersonId ?? null)

  useEffect(() => {
    if (!focusId) return
    setTrail((t) => [...t.filter((x) => x !== focusId), focusId].slice(-6))
  }, [focusId])

  useEffect(() => {
    if (model) document.title = SITE_TITLE
  }, [model])

  const go = useCallback((view: ViewName, id: string) => {
    const next = hrefFor(view, id)
    if (location.hash !== next) location.hash = next
  }, [])

  const makeFocus = useCallback((id: string) => go(route.view, id), [go, route.view])
  const openPerson = useCallback((id: string) => setSelected(id), [])
  const closePerson = useCallback(() => setSelected(null), [])

  const handleUnlock = useCallback(
    async (password: string, remember: boolean) => {
      if (!bundle) return
      setGateError(null)
      try {
        const unlocked = await unlockWithPassword(bundle, password, remember)
        applyUnlocked(unlocked)
      } catch {
        setGateError('That password did not unlock the tree.')
      }
    },
    [bundle, applyUnlocked],
  )

  const handleLock = useCallback(() => {
    forgetRemembered()
    setModel(null)
    setSelected(null)
    setTrail([])
    setGateError(null)
    setPhase('locked')
    document.title = SITE_TITLE
  }, [])

  const view = useMemo(() => {
    if (!model || !focusId) return null
    const props = {
      model,
      focusId,
      onOpen: openPerson,
      onFocus: makeFocus,
      selectedId: selected,
      allGenerations,
      onAllGenerationsChange: setAllGenerations,
    }
    switch (route.view) {
      case 'fan':
        return <FanView {...props} />
      case 'timeline':
        return <TimelineView {...props} />
      case 'list':
        return <ListView {...props} />
      case 'map':
        return (
          <Suspense
            fallback={
              <div className="map-empty" aria-busy="true">
                <p>Unfolding the map</p>
              </div>
            }
          >
            <MapView {...props} />
          </Suspense>
        )
      default:
        return <FamilyView {...props} />
    }
  }, [model, focusId, route.view, openPerson, makeFocus, selected, allGenerations])

  if (phase === 'error') {
    return (
      <main className="state-message">
        <h1>The family tree did not load</h1>
        <p>{error} Reload the page, or check that the locked data file was published with the site.</p>
      </main>
    )
  }

  if (phase === 'loading') {
    return (
      <main className="state-message" aria-busy="true">
        <p>Opening the family atlas</p>
      </main>
    )
  }

  if (phase === 'locked') {
    return <PasswordGate error={gateError} onUnlock={handleUnlock} />
  }

  if (!model || !focusId) {
    return (
      <main className="state-message" aria-busy="true">
        <p>Opening the family atlas</p>
      </main>
    )
  }

  return (
    <div className="app" data-view={route.view}>
      <div className="app__top">
        <Header
          model={model}
          view={route.view}
          focusId={focusId}
          onViewChange={closePerson}
          onLock={handleLock}
          onFeedback={model.feedbackEmail ? () => setFeedbackAbout('') : undefined}
          onPick={(id) => {
            go(route.view === 'list' ? 'family' : route.view, id)
            setSelected(id)
          }}
        />
        {model.feedbackEmail ? <NoteInvite onSend={() => setFeedbackAbout('')} /> : null}
      </div>
      <FocusTrail model={model} trail={trail} focusId={focusId} view={route.view} />
      <main className="stage" id="main">
        {view}
      </main>
      <PersonDrawer
        model={model}
        personId={selected}
        focusId={focusId}
        view={route.view}
        onClose={closePerson}
        onOpen={openPerson}
        onFocus={(id) => {
          makeFocus(id)
        }}
        onFeedback={model.feedbackEmail ? (about) => setFeedbackAbout(about) : undefined}
      />
      {model.feedbackEmail && feedbackAbout !== null ? (
        <FeedbackModal
          email={model.feedbackEmail}
          initialAbout={feedbackAbout}
          onClose={() => setFeedbackAbout(null)}
        />
      ) : null}
    </div>
  )
}

export interface ViewProps {
  model: Model
  focusId: string
  selectedId: string | null
  onOpen: (id: string) => void
  onFocus: (id: string) => void
  /** Whether the tree shows every generation (true) or the closer view. Shared with the Map. */
  allGenerations: boolean
  onAllGenerationsChange: (all: boolean) => void
}
