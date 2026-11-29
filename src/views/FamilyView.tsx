import { useEffect, useRef } from 'react'
import * as d3 from 'd3'
import * as f3 from 'family-chart'
import 'family-chart/styles/family-chart.css'
import type { ViewProps } from '../App'
import { pairKey, parentKey, toChartData, weakest, type Model } from '../data/model'
import { CONFIDENCE_HELP, CONFIDENCE_LABEL, escapeHtml, lifeSpan } from '../data/format'
import type { Confidence } from '../data/types'
import { Legend } from '../components/Legend'
import { iconSvg } from '../components/LifeIcon'

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const transition = () => (reducedMotion() ? 0 : 650)

type TD = { data: { id: string }; tid?: string; duplicate?: number }
type LinkDatum = { source: TD | TD[]; target: TD | TD[]; spouse?: boolean }

type TreeNode = {
  data: { id: string; rels?: { parents?: string[] } }
  sibling?: boolean
  added?: boolean
  spouse?: unknown
  spouses?: { x: number }[]
  x: number
  y: number
}

/**
 * family-chart's "siblings of main" includes anyone who shares either parent,
 * so half-siblings of Ben (Lee and Emma, via Ian only) were drawn in the same
 * row as Sue's children. Keep only full siblings, who share both of the focus
 * person's parents. Half-siblings still appear when a shared parent is the
 * focus, under the correct co-parent.
 */
function keepFullSiblingsOfMain(chart: f3.Chart) {
  const store = chart.store as f3.Chart['store'] & {
    updateTree: (props?: unknown) => void
    state?: { node_separation?: number }
  }
  const original = store.updateTree.bind(store)
  store.updateTree = (props?: unknown) => {
    original(props)
    const tree = store.getTree() as { data: TreeNode[] } | undefined
    if (!tree?.data) return
    const mainId = store.getMainId()
    const main = tree.data.find((d) => d.data.id === mainId && !d.added && !d.sibling && !d.spouse)
    if (!main) return
    const mainParents = [...(main.data.rels?.parents ?? [])].map(String).sort()
    const sameBothParents = (d: TreeNode) => {
      const parents = [...(d.data.rels?.parents ?? [])].map(String).sort()
      return parents.length === mainParents.length && parents.every((p, i) => p === mainParents[i])
    }
    const before = tree.data.length
    tree.data = tree.data.filter((d) => !(d.sibling && !sameBothParents(d)))
    if (tree.data.length === before) return
    const nodeSep = store.state?.node_separation ?? 250
    const remaining = tree.data.filter((d) => d.sibling)
    const sorted = [main, ...remaining]
    const xs = [main.x, ...(main.spouses ?? []).map((s) => s.x)]
    const x0 = Math.min(...xs)
    const x1 = Math.max(...xs)
    const mainIdx = sorted.findIndex((d) => d.data.id === main.data.id)
    for (let i = 0; i < sorted.length; i++) {
      if (i === mainIdx) continue
      const sib = sorted[i]
      sib.x = i < mainIdx ? x0 - nodeSep * (mainIdx - i) : x1 + nodeSep * (i - mainIdx)
    }
  }
}

function cardHtml(model: Model, d: TD): string {
  const p = model.people.get(d.data.id)
  if (!p) return ''
  const name = escapeHtml(p.name)
  const about =
    !p.living && (p.tagline || (p.icon && p.icon !== 'unknown'))
      ? `<span class="pcard__about">${iconSvg(p.icon, 12)}${p.tagline ? `<span class="pcard__tag">${escapeHtml(p.tagline)}</span>` : ''}</span>`
      : ''
  const isPhoto = p.portraitKind === 'photograph'
  const alt = escapeHtml(
    p.portraitAlt ||
      (isPhoto
        ? `Photograph of ${p.name}`
        : p.portrait
          ? `Illustrated portrait of ${p.name}, not a photograph.`
          : ''),
  )
  const mono = p.portrait
    ? `<img src="${escapeHtml(p.portrait)}" alt="${alt}" />`
    : `<span aria-hidden="true">${escapeHtml(p.initials)}</span>`
  const badge = p.weakestLink
    ? `<span class="badge badge--${p.weakestLink}" title="Weakest recorded family link: ${escapeHtml(
        CONFIDENCE_LABEL[p.weakestLink].toLowerCase(),
      )}. ${escapeHtml(CONFIDENCE_HELP[p.weakestLink])}">${CONFIDENCE_LABEL[p.weakestLink]}</span>`
    : ''
  const pip =
    !p.living && p.citations.length > 0
      ? `<span class="pcard__pip" title="${p.citations.length} source citation${p.citations.length === 1 ? '' : 's'}">${p.citations.length}</span>`
      : ''
  const illus = p.portrait
    ? `<span class="pcard__illus">${isPhoto ? 'Photograph' : 'Illustration'}</span>`
    : ''
  const dup = d.duplicate ? `<span class="pcard__dup" title="Appears ${d.duplicate} times in this chart">×${d.duplicate}</span>` : ''
  return `
    <div class="pcard${p.living ? ' pcard--living' : ''}" data-person="${escapeHtml(p.id)}">
      <span class="pcard__mono${p.portrait ? ' pcard__mono--img' : ''}">${mono}</span>
      <span class="pcard__text">
        <span class="pcard__name">${name}</span>
        <span class="pcard__meta">${escapeHtml(lifeSpan(p))}</span>
        ${about}
      </span>
      <span class="pcard__marks">${badge}${pip}${dup}${illus}</span>
    </div>`
}

function linkLevel(model: Model, l: LinkDatum): Confidence | 'inferred' {
  const ids = (x: TD | TD[]) => (Array.isArray(x) ? x : [x]).map((t) => t.data.id)
  if (l.spouse) {
    const [a] = ids(l.source)
    const [b] = ids(l.target)
    const key = pairKey(a, b)
    return model.partnershipConfidence.get(key) ?? (model.inferredPairs.has(key) ? 'inferred' : 'possible')
  }
  // Ancestry: source = child, target = [p1, p2]. Progeny: source = [parent, other], target = child.
  const isAncestry = Array.isArray(l.target)
  const child = isAncestry ? ids(l.source)[0] : ids(l.target)[0]
  const parents = [...new Set(isAncestry ? ids(l.target) : ids(l.source))]
  return weakest(parents.map((p) => model.parentConfidence.get(parentKey(p, child))))
}

const LINK_TITLE: Record<Confidence | 'inferred', string> = {
  proven_certificate: 'Certificate: a primary record has been seen.',
  index_match: 'Index: named in an index or transcript.',
  possible: 'Possible link: a working hypothesis with incomplete evidence.',
  disputed: 'Disputed link: sources disagree.',
  inferred: 'Co-parents: drawn because they share a child; no partnership is recorded.',
}

type ZoomCanvas = HTMLElement & { __zoomObj?: d3.ZoomBehavior<Element, unknown> }

const defaultScale = () => (innerWidth < 760 ? 0.62 : 0.85)

/** Centre the focus card at a given scale (family-chart's own helper mis-scales y). */
function centreOnMain(chart: f3.Chart, scale: number | null, duration: number, panelOpen = false) {
  const canvas = chart.cont.querySelector('#f3Canvas') as ZoomCanvas | null
  const zoom = canvas?.__zoomObj
  const main = chart.store.getTreeMainDatum()
  if (!canvas || !zoom || !main) return
  const rect = canvas.getBoundingClientRect()
  let width = rect.width
  const height = rect.height
  // On wide screens the record panel sits over the right of the canvas: centre in what is visible.
  if (panelOpen && innerWidth >= 760) width = Math.max(320, width - Math.min(444, innerWidth - 24))
  const k = scale ?? Math.max(d3.zoomTransform(canvas).k, 0.5)
  const t = d3.zoomIdentity.translate(width / 2 - main.x * k, height / 2 - main.y * k).scale(k)
  d3.select(canvas as Element)
    .transition()
    .duration(duration)
    .call(zoom.transform, t)
}

export function FamilyView({ model, focusId, selectedId, onOpen }: ViewProps) {
  const contRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<f3.Chart | null>(null)
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const selectedRef = useRef(selectedId)
  selectedRef.current = selectedId

  // Create the chart once per model.
  useEffect(() => {
    const cont = contRef.current
    if (!cont) return
    cont.innerHTML = ''
    const chart = f3
      .createChart(cont, toChartData(model) as unknown as f3.Data)
      .setTransitionTime(transition())
      .setCardXSpacing(250)
      .setCardYSpacing(170)
      .setShowSiblingsOfMain(true)
      .setSingleParentEmptyCard(false)

    keepFullSiblingsOfMain(chart)

    chart
      .setCardHtml()
      .setCardDim({ w: 228, h: 90 })
      .setCardInnerHtmlCreator((d) => cardHtml(model, d as unknown as TD))
      .setOnCardClick((_e: MouseEvent, d: TD) => onOpenRef.current(d.data.id))
      .setOnCardUpdate(function (this: HTMLElement, d: TD) {
        const card = this.querySelector<HTMLElement>('.card')
        const p = model.people.get(d.data.id)
        if (!card || !p) return
        card.tabIndex = 0
        card.setAttribute('role', 'button')
        card.setAttribute('aria-label', `${p.name}, ${lifeSpan(p)}. Open record`)
        card.classList.toggle('is-selected', selectedRef.current === p.id)
        card.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpenRef.current(p.id)
          }
        }
      })

    chart.setAfterUpdate(() => {
      d3.select(chart.svg)
        .selectAll<SVGPathElement, LinkDatum>('path.link')
        .each(function (l) {
          const level = linkLevel(model, l)
          const el = d3.select(this)
          el.attr('class', `link edge edge--${level}`)
          let title = el.select<SVGTitleElement>('title')
          if (title.empty()) title = el.append<SVGTitleElement>('title')
          title.text(LINK_TITLE[level])
        })
    })

    // Keep zoom within a readable range.
    const canvas = cont.querySelector('#f3Canvas') as ZoomCanvas | null
    canvas?.__zoomObj?.scaleExtent([0.12, 2.5])

    chart.updateMainId(focusId)
    // No cascade on first paint: motion is reserved for pan, zoom and recentring.
    chart.updateTree({ initial: true, transition_time: 0 })
    centreOnMain(chart, defaultScale(), 0)
    chartRef.current = chart
    return () => {
      chartRef.current = null
      cont.innerHTML = ''
    }
    // focusId is handled by the next effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model])

  // Recentre on focus changes.
  useEffect(() => {
    const chart = chartRef.current
    if (!chart || chart.store.getMainId() === focusId) return
    chart.setTransitionTime(transition())
    chart.updateMainId(focusId)
    chart.updateTree({ tree_position: 'inherit' })
    centreOnMain(chart, null, transition(), selectedRef.current !== null)
  }, [focusId])

  // Reflect the open record on the canvas.
  useEffect(() => {
    contRef.current?.querySelectorAll<HTMLElement>('.card').forEach((card) => {
      const id = card.querySelector<HTMLElement>('.pcard')?.dataset.person
      card.classList.toggle('is-selected', !!id && id === selectedId)
    })
  }, [selectedId])

  const zoom = (amount: number) => {
    const chart = chartRef.current
    if (chart) f3.handlers.manualZoom({ amount, svg: chart.svg, transition_time: reducedMotion() ? 0 : 250 })
  }

  return (
    <section className="family" aria-label="Family chart">
      <div ref={contRef} className="f3 family__canvas" />
      <p className="visually-hidden">
        Use the List view for a text version of the tree. Cards can be reached with the Tab key.
      </p>
      <Legend showInferred={model.inferredPairs.size > 0} />
      <div className="zoom" role="group" aria-label="Chart position">
        <button type="button" className="icon-btn" onClick={() => zoom(1.25)} aria-label="Zoom in" title="Zoom in">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        <button type="button" className="icon-btn" onClick={() => zoom(0.8)} aria-label="Zoom out" title="Zoom out">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => chartRef.current?.updateTree({ tree_position: 'fit', transition_time: transition() })}
          aria-label="Fit the whole chart"
          title="Fit the whole chart"
        >
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" strokeLinecap="round" />
          </svg>
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => chartRef.current && centreOnMain(chartRef.current, defaultScale(), transition(), selectedId !== null)}
          aria-label="Return to the focus person"
          title="Return to the focus person"
        >
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="10" cy="10" r="6" />
            <circle cx="10" cy="10" r="1.6" fill="currentColor" />
            <path d="M10 1v3M10 16v3M1 10h3M16 10h3" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </section>
  )
}
