import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Map as MapLibreMap, Marker, type IControl, type LngLatBoundsLike, type StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MapboxOverlay } from '@deck.gl/mapbox'
import { ArcLayer } from '@deck.gl/layers'
import Supercluster from 'supercluster'
import type { ViewProps } from '../App'
import type { MapModel, Model, Person } from '../data/model'
import type { RawMapPlace, RawMapPoint } from '../data/types'
import { EVENT_LABEL } from '../data/format'
import { OPENFREEMAP_STYLE, atlasStyle, paperStyle } from './map/basemap'
import { EventMark, MARK_LABEL, lineColour, lineRgb, markKind, type MarkKind } from './map/marks'
import { visibleTreeIds } from './treeScope'

// The British Isles with a margin of north-west Europe (Cambrai, the Rhineland).
const INITIAL_BOUNDS: LngLatBoundsLike = [
  [-10.8, 49.3],
  [14.2, 59.3],
]
const YEARS_PER_SECOND = 10
/** Years over which an arc draws itself, ending at the year of the move. */
const GROW_YEARS = 8
/** Years after a move during which its arc stays slightly heavier. */
const FRESH_YEARS = 14
const MARK_ORDER: MarkKind[] = ['birth', 'marriage', 'death', 'other']

/** "tree": only the people drawn on the Family chart. "everyone": every mapped person. */
type Scope = 'tree' | 'everyone'

type LngLat = [number, number]

// A type alias (not an interface) so it satisfies GeoJSON's index-signature properties.
type PinProps = { placeId: string }

interface PinItem {
  key: string
  lngLat: LngLat
  placeIds: string[]
}

interface PinSummary {
  people: Person[]
  lead: Person | null
  marks: MarkKind[]
  lineShares: { line: string; n: number }[]
  approximate: boolean
  hasFocus: boolean
  label: string
}

interface ArcDatum {
  id: string
  from: LngLat
  to: LngLat
  rgb: [number, number, number]
  alpha: number
  width: number
  height: number
  tilt: number
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)

/** Gentle bow height for a move, kept low so long hops do not loop off the map. */
function arcHeight(from: LngLat, to: LngLat, life: boolean): number {
  const midLat = ((from[1] + to[1]) / 2) * (Math.PI / 180)
  const dlon = (from[0] - to[0]) * Math.cos(midLat)
  const deg = Math.hypot(dlon, from[1] - to[1])
  const base = life ? 0.24 : 0.18
  if (deg < 0.4) return 0.08
  if (deg < 1.2) return base * 0.7
  return base
}

function pinCaption(label: string, approximate: boolean): string | null {
  if (!label) return null
  if (/unknown/i.test(label)) return label
  if (approximate && /^(Germany|France|Belgium|Netherlands|Ireland|Scotland|Wales|England|Poland|Italy|Spain|Austria|Switzerland)$/i.test(label)) {
    return `${label} (town unknown)`
  }
  return null
}

function buildArcData(
  map: MapModel,
  lineOn: (line: string) => boolean,
  year: number,
  atEnd: boolean,
  reduced: boolean,
  focusId: string | undefined,
  visible: Set<string> | null,
): ArcDatum[] {
  const out: ArcDatum[] = []
  for (const a of map.arcs) {
    if (!lineOn(a.line)) continue
    if (visible && !(visible.has(a.personId) && (!a.fromPersonId || visible.has(a.fromPersonId)))) continue
    const from = map.places.get(a.fromPlaceId)
    const to = map.places.get(a.toPlaceId)
    if (!from || !to) continue
    let p: number
    if (a.year == null) p = atEnd ? 1 : 0
    else if (reduced) p = year >= a.year ? 1 : 0
    else {
      const start =
        a.fromYear != null && a.fromYear < a.year ? Math.max(a.fromYear, a.year - GROW_YEARS) : a.year - GROW_YEARS
      p = clamp01((year - start) / (a.year - start))
    }
    if (p <= 0) continue
    const ease = 1 - Math.pow(1 - p, 3)
    const src: LngLat = [from.lon, from.lat]
    const dst: LngLat = [to.lon, to.lat]
    const tip: LngLat = ease < 1 ? [src[0] + (dst[0] - src[0]) * ease, src[1] + (dst[1] - src[1]) * ease] : dst
    const age = a.year == null ? Infinity : year - a.year
    const fresh = reduced || age < 0 ? 0 : Math.max(0, 1 - age / FRESH_YEARS)
    const focus = a.personId === focusId || a.fromPersonId === focusId
    const life = a.kind === 'life'
    const soft = from.approximate || to.approximate ? 0.7 : 1
    out.push({
      id: a.id,
      from: src,
      to: tip,
      rgb: lineRgb(a.line),
      alpha: (life ? 0.85 : 0.62) * soft,
      width: (life ? 2 : 1.3) + fresh * 1.1 + (focus ? 1.2 : 0),
      height: arcHeight(src, dst, life),
      tilt: life ? 18 : 12,
    })
  }
  return out
}

function arcLayer(data: ArcDatum[]) {
  return new ArcLayer<ArcDatum>({
    id: 'family-moves',
    data,
    getSourcePosition: (d) => d.from,
    getTargetPosition: (d) => d.to,
    // Faint at the origin, full ink at the destination: direction without arrowheads.
    getSourceColor: (d) => [d.rgb[0], d.rgb[1], d.rgb[2], Math.round(d.alpha * 255 * 0.28)],
    getTargetColor: (d) => [d.rgb[0], d.rgb[1], d.rgb[2], Math.round(d.alpha * 255)],
    getWidth: (d) => d.width,
    widthUnits: 'pixels',
    getHeight: (d) => d.height,
    getTilt: (d) => d.tilt,
    greatCircle: false,
    numSegments: 64,
    pickable: false,
  })
}


function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)'
  const [reduced, setReduced] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const mq = matchMedia(query)
    const on = () => setReduced(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduced
}

function boundsOf(places: RawMapPlace[]): LngLatBoundsLike | null {
  if (places.length === 0) return null
  let w = Infinity
  let s = Infinity
  let e = -Infinity
  let n = -Infinity
  for (const p of places) {
    w = Math.min(w, p.lon)
    e = Math.max(e, p.lon)
    s = Math.min(s, p.lat)
    n = Math.max(n, p.lat)
  }
  return [
    [w, s],
    [e, n],
  ]
}

export default function MapView({ model, focusId, onOpen, allGenerations }: ViewProps) {
  if (!model.map) {
    return (
      <div className="map-empty">
        <p>The map will appear once the family data includes places.</p>
      </div>
    )
  }
  return <AtlasMap model={model} map={model.map} focusId={focusId} onOpen={onOpen} allGenerations={allGenerations} />
}

function AtlasMap({
  model,
  map,
  focusId,
  onOpen,
  allGenerations,
}: {
  model: Model
  map: MapModel
  focusId: string
  onOpen: (id: string) => void
  allGenerations: boolean
}) {
  const reduced = useReducedMotion()

  // ---------- Scope: the people on the tree (default) or everyone ----------
  const [scope, setScope] = useState<Scope>('tree')
  const treeIds = useMemo(() => visibleTreeIds(model, focusId, allGenerations), [model, focusId, allGenerations])
  const visible = scope === 'tree' ? treeIds : null
  const scoped = useMemo(
    () => (visible ? map.points.filter((p) => visible.has(p.personId)) : map.points),
    [map, visible],
  )
  const mappedPeople = useMemo(() => new Set(scoped.map((p) => p.personId)).size, [scoped])
  const focusName = model.people.get(focusId)?.name ?? 'This person'

  const containerRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const overlayRef = useRef<MapboxOverlay | null>(null)
  const arcInputRef = useRef<{
    map: MapModel
    lineOn: (line: string) => boolean
    reduced: boolean
    focusId: string
    visible: Set<string> | null
  }>({ map, lineOn: () => true, reduced, focusId, visible: null })
  const markersRef = useRef(new Map<string, { marker: Marker; el: HTMLDivElement }>())

  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [baseFailed, setBaseFailed] = useState(false)
  const [zoomLevel, setZoomLevel] = useState(5)
  const [slots, setSlots] = useState<Map<string, HTMLDivElement>>(() => new Map())
  const [pop, setPop] = useState<string | null>(null)
  const [popXY, setPopXY] = useState<{ x: number; y: number } | null>(null)
  // ---------- Time ----------
  const [year, setYearState] = useState(map.yearEnd)
  const yearRef = useRef(map.yearEnd)
  const yearLabelRef = useRef<HTMLOutputElement>(null)
  const sliderRef = useRef<HTMLInputElement>(null)
  const paintYear = useCallback((y: number) => {
    yearRef.current = y
    if (yearLabelRef.current) yearLabelRef.current.textContent = String(Math.floor(y))
    if (sliderRef.current) sliderRef.current.value = String(Math.round(y))
  }, [])
  const setYear = useCallback((y: number) => {
    paintYear(y)
    setYearState(y)
  }, [paintYear])
  const [playing, setPlaying] = useState(false)
  const yInt = Math.floor(year)
  const atEnd = year >= map.yearEnd

  useEffect(() => {
    if (!playing) return
    const end = map.yearEnd
    if (reduced) {
      // Step a decade at a time, with no drawing animation.
      const t = setInterval(() => {
        const next = Math.min(end, Math.floor(yearRef.current / 10) * 10 + 10)
        setYear(next)
        if (next >= end) setPlaying(false)
      }, 700)
      return () => clearInterval(t)
    }
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const prevInt = Math.floor(yearRef.current)
      const next = Math.min(end, yearRef.current + ((now - last) / 1000) * YEARS_PER_SECOND)
      last = now
      paintYear(next)
      const input = arcInputRef.current
      overlayRef.current?.setProps({
        layers: [
          arcLayer(buildArcData(input.map, input.lineOn, next, next >= end, input.reduced, input.focusId, input.visible)),
        ],
      })
      if (Math.floor(next) !== prevInt || next >= end) setYearState(next)
      if (next >= end) {
        setPlaying(false)
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, reduced, map.yearEnd, paintYear])

  const togglePlay = () => {
    if (playing) {
      setPlaying(false)
      return
    }
    if (yearRef.current >= map.yearEnd - 0.5) setYear(map.yearStart)
    setPop(null)
    setPlaying(true)
  }

  // ---------- Lines ----------
  const knownLines = useMemo(() => new Set(map.lines.map((l) => l.id)), [map])
  const linesWithData = useMemo(
    () =>
      map.lines.filter(
        (l) =>
          scoped.some((p) => p.line === l.id) ||
          map.arcs.some(
            (a) =>
              a.line === l.id &&
              (!visible || (visible.has(a.personId) && (!a.fromPersonId || visible.has(a.fromPersonId)))),
          ),
      ),
    [map, scoped, visible],
  )
  const [active, setActive] = useState<Set<string>>(() => new Set(map.lines.map((l) => l.id)))
  const lineOn = useCallback((line: string) => !knownLines.has(line) || active.has(line), [knownLines, active])
  arcInputRef.current = { map, lineOn, reduced, focusId, visible }
  const toggleLine = (id: string) =>
    setActive((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // ---------- Visible records ----------
  const byPlace = useMemo(() => {
    const out = new Map<string, RawMapPoint[]>()
    for (const p of scoped) {
      if (!lineOn(p.line)) continue
      if (p.year == null ? !atEnd : p.year > yInt) continue
      if (!model.people.has(p.personId)) continue
      const list = out.get(p.placeId)
      if (list) list.push(p)
      else out.set(p.placeId, [p])
    }
    return out
  }, [scoped, model, lineOn, yInt, atEnd])

  const index = useMemo(() => {
    const sc = new Supercluster<PinProps>({ radius: 46, maxZoom: 11, minPoints: 2 })
    const features: Supercluster.PointFeature<PinProps>[] = []
    for (const id of byPlace.keys()) {
      const pl = map.places.get(id)
      if (!pl) continue
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [pl.lon, pl.lat] },
        properties: { placeId: id },
      })
    }
    sc.load(features)
    return sc
  }, [byPlace, map])

  const pins = useMemo<PinItem[]>(() => {
    if (!ready) return []
    return index.getClusters([-180, -85, 180, 85], zoomLevel).map((f) => {
      const coords = f.geometry.coordinates
      const lngLat: LngLat = [coords[0], coords[1]]
      const props = f.properties as Partial<Supercluster.ClusterProperties> & Partial<PinProps>
      if (props.cluster && typeof props.cluster_id === 'number') {
        const leaves = index.getLeaves(props.cluster_id, Infinity) as Supercluster.PointFeature<PinProps>[]
        const placeIds = leaves.map((l) => l.properties.placeId).sort()
        // Keyed by contents, so pins stay put while the slider plays.
        return { key: `c:${placeIds.join('|')}`, lngLat, placeIds }
      }
      const placeId = props.placeId ?? ''
      return { key: `p:${placeId}`, lngLat, placeIds: [placeId] }
    })
  }, [index, zoomLevel, ready])

  const summarise = useCallback(
    (placeIds: string[]): PinSummary => {
      const pts = placeIds.flatMap((id) => byPlace.get(id) ?? [])
      const first = new Map<string, RawMapPoint>()
      for (const pt of [...pts].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999))) {
        if (!first.has(pt.personId)) first.set(pt.personId, pt)
      }
      const people = [...first.keys()].map((id) => model.people.get(id)!).filter(Boolean)
      const kinds = new Set(pts.map((p) => markKind(p.type)))
      const shares = new Map<string, number>()
      for (const pt of first.values()) shares.set(pt.line, (shares.get(pt.line) ?? 0) + 1)
      const lead =
        people.find((p) => p.id === focusId) ??
        people.find((p) => p.portrait && p.portraitKind === 'photograph') ??
        people[0] ??
        null
      const places = placeIds.map((id) => map.places.get(id)).filter((p): p is RawMapPlace => !!p)
      const busiest = [...places].sort(
        (a, b) => (byPlace.get(b.id)?.length ?? 0) - (byPlace.get(a.id)?.length ?? 0),
      )[0]
      return {
        people,
        lead,
        marks: MARK_ORDER.filter((k) => kinds.has(k)),
        lineShares: [...shares.entries()].map(([line, n]) => ({ line, n })),
        approximate: places.length > 0 && places.every((p) => p.approximate),
        hasFocus: first.has(focusId),
        label: busiest?.label ?? '',
      }
    },
    [byPlace, model, map, focusId],
  )

  // ---------- Map lifecycle ----------
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    let cancelled = false
    let instance: MapLibreMap | null = null
    const markers = markersRef.current
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 9000)

    const create = (style: StyleSpecification) => {
      if (cancelled) return
      try {
        const m = new MapLibreMap({
          container: el,
          style,
          bounds: INITIAL_BOUNDS,
          fitBoundsOptions: { padding: 24 },
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          maxPitch: 0,
          renderWorldCopies: false,
          minZoom: 3,
          maxZoom: 12.5,
        })
        m.touchZoomRotate.disableRotation()
        m.keyboard.disableRotation()
        const overlay = new MapboxOverlay({ interleaved: false, layers: [] })
        m.addControl(overlay as unknown as IControl, 'top-left')
        instance = m
        mapRef.current = m
        overlayRef.current = overlay
        const syncZoom = () => setZoomLevel(Math.floor(m.getZoom()))
        m.on('zoomend', syncZoom)
        m.on('click', (e) => {
          const target = e.originalEvent?.target as Element | null
          if (target?.closest?.('.mappin')) return
          setPop(null)
        })
        m.on('load', () => {
          if (cancelled) return
          syncZoom()
          setReady(true)
        })
      } catch {
        setFailed(true)
      }
    }

    fetch(OPENFREEMAP_STYLE, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<StyleSpecification>
      })
      .then((style) => create(atlasStyle(style)))
      .catch(() => {
        if (cancelled) return
        setBaseFailed(true)
        create(paperStyle())
      })
      .finally(() => clearTimeout(timer))

    return () => {
      cancelled = true
      ctrl.abort()
      clearTimeout(timer)
      for (const { marker } of markers.values()) marker.remove()
      markers.clear()
      instance?.remove()
      mapRef.current = null
      overlayRef.current = null
      setReady(false)
      setSlots(new Map())
    }
  }, [])

  const framePadding = useCallback(() => {
    const bar = barRef.current?.offsetHeight ?? 120
    const narrow = (containerRef.current?.clientWidth ?? 1000) < 600
    const side = narrow ? 28 : 64
    return { top: narrow ? 64 : 56, right: side, bottom: bar + 28, left: side }
  }, [])

  // Frame the places on show: when the map first opens, and whenever the centred
  // person, the tree depth or the scope changes. With "Everyone", recentring still
  // zooms to that person's own places, as before.
  const lastFit = useRef<{ scope: Scope; focusId: string; allGenerations: boolean } | null>(null)
  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready) return
    const prev = lastFit.current
    if (prev && prev.scope === scope && prev.focusId === focusId && prev.allGenerations === allGenerations) return
    lastFit.current = { scope, focusId, allGenerations }
    let ids: Set<string>
    if (scope === 'tree') {
      ids = new Set(scoped.map((p) => p.placeId))
    } else if (prev && prev.scope === 'everyone' && prev.focusId !== focusId) {
      ids = new Set(map.points.filter((p) => p.personId === focusId).map((p) => p.placeId))
    } else {
      ids = new Set(map.places.keys())
    }
    const b = boundsOf([...ids].map((id) => map.places.get(id)).filter((p): p is RawMapPlace => !!p))
    if (!b) return
    m.fitBounds(b, {
      padding: framePadding(),
      maxZoom: prev ? 8 : 6.8,
      duration: reduced ? 0 : prev ? 1100 : 1400,
    })
  }, [ready, scope, focusId, allGenerations, scoped, map, framePadding, reduced])

  // ---------- Markers ----------
  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready) return
    const store = markersRef.current
    const want = new Set(pins.map((p) => p.key))
    for (const [k, v] of store) {
      if (!want.has(k)) {
        v.marker.remove()
        store.delete(k)
      }
    }
    for (const p of pins) {
      const have = store.get(p.key)
      if (have) {
        have.marker.setLngLat(p.lngLat)
        continue
      }
      const el = document.createElement('div')
      el.className = 'mappin-slot'
      const marker = new Marker({ element: el, anchor: 'center' }).setLngLat(p.lngLat).addTo(m)
      store.set(p.key, { marker, el })
    }
    setSlots(new Map([...store].map(([k, v]) => [k, v.el])))
  }, [pins, ready])

  // ---------- Popover ----------
  const popPin = pop ? pins.find((p) => p.key === pop) : undefined
  useEffect(() => {
    const m = mapRef.current
    if (!m || !popPin) {
      setPopXY(null)
      return
    }
    const update = () => {
      const pt = m.project(popPin.lngLat)
      setPopXY({ x: pt.x, y: pt.y })
    }
    update()
    m.on('move', update)
    return () => {
      m.off('move', update)
    }
  }, [popPin])

  useEffect(() => {
    if (!pop) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPop(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [pop])

  // ---------- Arcs ----------
  const arcData = useMemo(
    () => buildArcData(map, lineOn, year, atEnd, reduced, focusId, visible),
    [map, lineOn, year, atEnd, reduced, focusId, visible],
  )

  useEffect(() => {
    const overlay = overlayRef.current
    if (!overlay || !ready) return
    overlay.setProps({
      layers: [
        arcLayer(arcData),
      ],
    })
  }, [arcData, ready])

  // ---------- Camera helpers ----------
  const zoomBy = (d: number) => mapRef.current?.easeTo({ zoom: (mapRef.current?.getZoom() ?? 5) + d, duration: reduced ? 0 : 300 })
  const fitAll = () => {
    const b = boundsOf([...byPlace.keys()].map((id) => map.places.get(id)).filter((p): p is RawMapPlace => !!p))
    if (b) mapRef.current?.fitBounds(b, { padding: framePadding(), maxZoom: 8, duration: reduced ? 0 : 900 })
  }
  const zoomToPlaces = (placeIds: string[]) => {
    const b = boundsOf(placeIds.map((id) => map.places.get(id)).filter((p): p is RawMapPlace => !!p))
    if (b) mapRef.current?.fitBounds(b, { padding: framePadding(), maxZoom: 11, duration: reduced ? 0 : 900 })
    setPop(null)
  }

  const activatePin = (item: PinItem, s: PinSummary) => {
    if (item.placeIds.length === 1 && s.people.length === 1) {
      setPop(null)
      onOpen(s.people[0].id)
      return
    }
    setPop((k) => (k === item.key ? null : item.key))
  }

  if (failed) {
    return (
      <div className="map-empty">
        <p>This browser could not draw the map. The other views still show every place in each person's record.</p>
      </div>
    )
  }

  const decades = [] as number[]
  for (let y = Math.ceil(map.yearStart / 50) * 50; y <= map.yearEnd; y += 50) decades.push(y)

  return (
    <div className="mapview">
      <div ref={containerRef} className="mapview__canvas" aria-label="Map of family places" role="region" />
      <div className="mapview__paper" aria-hidden="true" />

      {pins.map((item) => {
        const slot = slots.get(item.key)
        if (!slot) return null
        const s = summarise(item.placeIds)
        if (s.people.length === 0) return null
        return createPortal(
          <Pin item={item} summary={s} open={pop === item.key} onActivate={() => activatePin(item, s)} />,
          slot,
          item.key,
        )
      })}

      {popPin && (
        <Popover
          item={popPin}
          xy={popXY}
          model={model}
          map={map}
          byPlace={byPlace}
          summary={summarise(popPin.placeIds)}
          onOpen={onOpen}
          onClose={() => setPop(null)}
          onZoom={() => zoomToPlaces(popPin.placeIds)}
        />
      )}

      <div className="mapscope" role="group" aria-label="Which people the map shows">
        <p className="mapscope__text" aria-live="polite">
          <strong>{scope === 'tree' ? `${focusName}'s tree` : 'Everyone'}</strong>
          <span className="mapscope__count"> · {mappedPeople} on the map</span>
        </p>
        <button
          type="button"
          className="mapscope__switch"
          onClick={() => setScope((s) => (s === 'tree' ? 'everyone' : 'tree'))}
          title={scope === 'tree' ? 'Show every mapped person, not only this tree' : 'Show only the people on the current tree'}
        >
          {scope === 'tree' ? 'Show everyone' : 'Current tree'}
        </button>
      </div>

      {scope === 'tree' && scoped.length === 0 ? (
        <div className="mapnote" role="status">
          <p>No one on {focusName}'s tree has a mapped place yet.</p>
          <button type="button" className="mapscope__switch" onClick={() => setScope('everyone')}>
            Show everyone
          </button>
        </div>
      ) : null}

      <div className="map-zoom" role="group" aria-label="Zoom">
        <button type="button" className="icon-btn" onClick={() => zoomBy(1)} aria-label="Zoom in">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
        <button type="button" className="icon-btn" onClick={() => zoomBy(-1)} aria-label="Zoom out">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M4 10h12" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
        <button type="button" className="icon-btn" onClick={fitAll} aria-label="Fit the places shown" title="Fit the places shown">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </div>

      <div ref={barRef} className="mapbar">
        <div className="mapbar__time">
          <button
            type="button"
            className="mapbar__play"
            onClick={togglePlay}
            aria-label={playing ? 'Pause' : `Play from ${atEnd ? map.yearStart : yInt}`}
          >
            {playing ? (
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                <path d="M6.5 4.5v11M13.5 4.5v11" stroke="currentColor" strokeWidth="2.2" />
              </svg>
            ) : (
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                <path d="M6 4l10 6-10 6z" fill="currentColor" />
              </svg>
            )}
          </button>
          <output ref={yearLabelRef} className="mapbar__year" htmlFor="map-year" aria-hidden="true">
            {yInt}
          </output>
          <div className="mapbar__slider">
            <input
              ref={sliderRef}
              id="map-year"
              type="range"
              min={map.yearStart}
              max={map.yearEnd}
              step={1}
              defaultValue={Math.round(year)}
              aria-label="Year"
              aria-valuetext={atEnd ? `${map.yearEnd}, all records shown` : String(yInt)}
              onChange={(e) => {
                setPlaying(false)
                setYear(Number(e.target.value))
              }}
            />
            <div className="mapbar__ticks" aria-hidden="true">
              {decades.map((d) => (
                <span key={d} style={{ left: `${((d - map.yearStart) / (map.yearEnd - map.yearStart)) * 100}%` }}>
                  {d}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="mapbar__lines" role="group" aria-label="Family lines">
          {linesWithData.map((l) => (
            <button
              key={l.id}
              type="button"
              className="linechip"
              aria-pressed={active.has(l.id)}
              style={{ '--line': lineColour(l.id) } as CSSProperties}
              onClick={() => toggleLine(l.id)}
            >
              <span className="linechip__swatch" aria-hidden="true" />
              {l.label}
            </button>
          ))}
        </div>

        <div className="mapbar__foot">
          <ul className="mapbar__key" aria-label="Marks">
            {MARK_ORDER.map((k) => (
              <li key={k}>
                <EventMark kind={k} size={10} />
                {MARK_LABEL[k]}
              </li>
            ))}
          </ul>
          <p className="mapattr">
            {baseFailed ? <span className="mapattr__warn">The base map could not be reached; places are shown on plain paper. </span> : null}
            Map data ©{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap contributors
            </a>
            , style ©{' '}
            <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
              OpenFreeMap
            </a>
            .
          </p>
        </div>
      </div>
    </div>
  )
}

function Face({ person, size }: { person: Person; size: 'pin' | 'row' }) {
  if (person.portrait && person.portraitKind === 'photograph' && !person.living) {
    return (
      <span className={`mapface mapface--${size} mapface--photo`}>
        <img src={person.portrait} alt={person.portraitAlt || `Photograph of ${person.name}`} />
      </span>
    )
  }
  return (
    <span className={`mapface mapface--${size}`} aria-hidden="true">
      {person.initials}
    </span>
  )
}

function ringFor(shares: { line: string; n: number }[]): string {
  const total = shares.reduce((t, s) => t + s.n, 0)
  if (total === 0) return 'var(--ink)'
  if (shares.length === 1) return lineColour(shares[0].line)
  let at = 0
  const stops = shares.map((s) => {
    const from = (at / total) * 100
    at += s.n
    const to = (at / total) * 100
    return `${lineColour(s.line)} ${from.toFixed(1)}% ${to.toFixed(1)}%`
  })
  return `conic-gradient(${stops.join(', ')})`
}

function Pin({
  item,
  summary: s,
  open,
  onActivate,
}: {
  item: PinItem
  summary: PinSummary
  open: boolean
  onActivate: () => void
}) {
  const cluster = item.placeIds.length > 1
  const single = !cluster && s.people.length === 1
  const n = s.people.length
  const lead = s.lead
  const label = single
    ? `${lead?.name ?? 'Person'}, ${s.marks.map((k) => MARK_LABEL[k].toLowerCase()).join(', ')}, ${s.label}. Open record.`
    : cluster
      ? `${n} people at ${item.placeIds.length} places around ${s.label}. Show list.`
      : `${s.label}: ${n} people. Show list.`
  const caption = pinCaption(s.label, s.approximate)
  const cls = [
    'mappin',
    cluster ? 'mappin--cluster' : '',
    s.approximate ? 'mappin--approx' : '',
    s.hasFocus ? 'mappin--focus' : '',
    open ? 'mappin--open' : '',
    caption ? 'mappin--captioned' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <button
      type="button"
      className={cls}
      style={{ '--ring': ringFor(s.lineShares) } as CSSProperties}
      aria-label={label}
      aria-expanded={single ? undefined : open}
      title={s.approximate ? `${s.label} (approximate place)` : s.label}
      onClick={onActivate}
    >
      <span className="mappin__ring">
        {cluster ? (
          <span className="mapface mapface--pin mappin__count">{n}</span>
        ) : lead ? (
          <Face person={lead} size="pin" />
        ) : null}
      </span>
      {!cluster && n > 1 ? <span className="mappin__more">+{n - 1}</span> : null}
      {s.marks.length > 0 ? (
        <span className="mappin__marks">
          {s.marks.map((k) => (
            <EventMark key={k} kind={k} size={8} />
          ))}
        </span>
      ) : null}
      {caption ? <span className="mappin__caption">{caption}</span> : null}
    </button>
  )
}

function Popover({
  item,
  xy,
  model,
  map,
  byPlace,
  summary,
  onOpen,
  onClose,
  onZoom,
}: {
  item: PinItem
  xy: { x: number; y: number } | null
  model: Model
  map: MapModel
  byPlace: Map<string, RawMapPoint[]>
  summary: PinSummary
  onOpen: (id: string) => void
  onClose: () => void
  onZoom: () => void
}) {
  const cluster = item.placeIds.length > 1
  const groups = item.placeIds
    .map((id) => ({ place: map.places.get(id), pts: byPlace.get(id) ?? [] }))
    .filter((g): g is { place: RawMapPlace; pts: RawMapPoint[] } => !!g.place && g.pts.length > 0)
    .sort((a, b) => b.pts.length - a.pts.length)
  const title = cluster ? `Around ${summary.label}` : summary.label
  const style = xy ? ({ '--x': `${xy.x}px`, '--y': `${xy.y}px` } as CSSProperties) : undefined

  return (
    <div
      className={`mappop${xy && xy.y < 340 ? ' mappop--below' : ''}`}
      role="dialog"
      aria-label={`People recorded at ${title}`}
      style={style}
    >
      <header className="mappop__head">
        <h3>{title}</h3>
        <button type="button" className="icon-btn mappop__close" onClick={onClose} aria-label="Close list">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="mappop__body">
        {groups.map(({ place, pts }) => {
          const people = new Map<string, RawMapPoint[]>()
          for (const pt of [...pts].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999))) {
            const list = people.get(pt.personId)
            if (list) list.push(pt)
            else people.set(pt.personId, [pt])
          }
          return (
            <section key={place.id} className="mappop__place">
              {cluster || place.approximate ? (
                <h4>
                  {cluster ? place.label : null}
                  {place.approximate ? <span className="mappop__approx">{cluster ? ', ' : ''}approximate place</span> : null}
                </h4>
              ) : null}
              <ul>
                {[...people.entries()].map(([pid, list]) => {
                  const person = model.people.get(pid)
                  if (!person) return null
                  return (
                    <li key={pid}>
                      <button
                        type="button"
                        className="mappop__person"
                        style={{ '--line': lineColour(list[0].line) } as CSSProperties}
                        onClick={() => onOpen(pid)}
                      >
                        <Face person={person} size="row" />
                        <span className="mappop__name">{person.name}</span>
                        <span className="mappop__events">
                          {list.map((pt) => (
                            <span key={pt.id} className="mappop__event">
                              <EventMark kind={markKind(pt.type)} size={9} />
                              <span className="visually-hidden">{EVENT_LABEL[pt.type] ?? 'Recorded'} </span>
                              {pt.year ?? 'undated'}
                            </span>
                          ))}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
      {cluster ? (
        <button type="button" className="linkish mappop__zoom" onClick={onZoom}>
          Zoom in to these places
        </button>
      ) : null}
    </div>
  )
}
