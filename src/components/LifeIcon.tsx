/** Small monochrome line-icons for trades and life events. */

export const OCCUPATION_ICONS = [
  'rail',
  'soldier',
  'craft',
  'domestic',
  'farm',
  'sea',
  'trade',
  'factory',
  'infant',
  'unknown',
] as const

export type OccupationIconName = (typeof OCCUPATION_ICONS)[number]

export const EVENT_ICONS = [
  'birth',
  'baptism',
  'marriage',
  'census',
  'military',
  'naturalisation',
  'death',
  'burial',
  'other',
] as const

export type EventIconName = (typeof EVENT_ICONS)[number]

const PATHS: Record<string, string> = {
  // Occupations
  rail:
    'M2 11.5h12M4 11.5V8l2-3h4l2 3v3.5M6 11.5v1.5M10 11.5v1.5M6.5 8.5h3',
  soldier:
    'M8 3.5 4.5 5.5v2C4.5 10 8 12.5 8 12.5s3.5-2.5 3.5-5v-2L8 3.5zM6.5 8h3',
  craft:
    'M3.5 12.5 8 8M8 8l2-2 2.5.5-.5 2.5-2 2M10 6 6 10M4.5 11.5 3.5 12.5',
  domestic:
    'M3 8.5 8 3.5l5 5M5 8.5V13h6V8.5',
  farm:
    'M8 13V4.5M8 4.5C8 4.5 5.5 3 4 5c0 2 2.5 3 4 3M8 7.5c0 0 2.5-1.5 4 .5 0 2-2.5 3-4 3',
  sea:
    'M2.5 11c1.2 0 1.2-1.5 2.4-1.5S6.1 11 7.3 11s1.2-1.5 2.4-1.5 1.2 1.5 2.4 1.5 1.2-1.5 2.4-1.5M4 8.5 8 3.5 12 8.5',
  trade:
    'M3 6.5h10v7H3zM3 6.5 5 3.5h6l2 3M6.5 9.5h3',
  factory:
    'M2.5 13V8h4V6l2 1.5V8h5v5M9.5 5V3.5M11.5 6V3.5M13.5 5.5V3.5',
  infant:
    'M8 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5 11c0-1.8 1.3-3 3-3s3 1.2 3 3',
  unknown:
    'M5.5 6.2A2.5 2.5 0 0 1 8 4.5c1.3 0 2.5 1 2.5 2.3 0 1.2-1 1.7-2 2.2V10M8 12v.5',
  // Events
  birth:
    'M8 3v10M3 8h10M5 5l6 6M11 5 5 11',
  baptism:
    'M8 3.5C8 3.5 5 7 5 9a3 3 0 0 0 6 0C11 7 8 3.5 8 3.5z',
  marriage:
    'M6 8a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5zM10 8a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z',
  census:
    'M4 3.5h8v10H4zM6 6h4M6 8.5h4M6 11h2.5',
  military:
    'M8 3.5 4.5 5.5v2C4.5 10 8 12.5 8 12.5s3.5-2.5 3.5-5v-2L8 3.5zM6.5 8h3',
  naturalisation:
    'M4 3.5h6l3 3V13H4zM10 3.5V6.5h3M6.5 9.5h3M6.5 11.5h3',
  death:
    'M3 8h10',
  burial:
    'M4 12h8M8 12V6M5.5 6h5',
  other:
    'M8 4.5v7M8 13v.5',
}

function svgMarkup(name: string, size: number): string {
  const d = PATHS[name] ?? PATHS.unknown
  return `<svg class="life-icon" viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}" /></svg>`
}

export function iconSvg(name: string | undefined | null, size = 14): string {
  if (!name || name === 'unknown') return ''
  return svgMarkup(name, size)
}

export function eventIconName(type: string): EventIconName {
  return (EVENT_ICONS as readonly string[]).includes(type) ? (type as EventIconName) : 'other'
}

export function LifeIcon({
  name,
  size = 14,
  title,
}: {
  name: string | undefined | null
  size?: number
  title?: string
}) {
  if (!name || name === 'unknown') return null
  const svg = svgMarkup(name, size)
  if (title) {
    return <span className="life-icon-wrap" title={title} dangerouslySetInnerHTML={{ __html: svg }} />
  }
  return <span className="life-icon-wrap" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
}
