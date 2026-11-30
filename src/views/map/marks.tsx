// Line colours and small event marks for the map. Inks chosen to sit on the
// cream survey paper: muted, printable, distinct from one another.

export const LINE_COLOURS: Record<string, string> = {
  griffiths: '#2e5a78',
  gigg: '#a87a12',
  jackman: '#5f7230',
  eitel: '#a3392b',
  scoulding: '#6b4a7a',
  fruin: '#2a7a70',
  williamson: '#b0673a',
}
const FALLBACK = '#4a5860'

export function lineColour(line: string): string {
  return LINE_COLOURS[line] ?? FALLBACK
}

export function lineRgb(line: string): [number, number, number] {
  const hex = lineColour(line).slice(1)
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
}

export type MarkKind = 'birth' | 'marriage' | 'death' | 'other'

export function markKind(type: string): MarkKind {
  if (type === 'birth') return 'birth'
  if (type === 'marriage') return 'marriage'
  if (type === 'death') return 'death'
  return 'other'
}

export const MARK_LABEL: Record<MarkKind, string> = {
  birth: 'Born',
  marriage: 'Married',
  death: 'Died',
  other: 'Other record',
}

/** Genealogical marks: asterisk for birth, linked rings for marriage, cross for death. */
export function EventMark({ kind, size = 10 }: { kind: MarkKind; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 10 10',
    'aria-hidden': true as const,
    className: `emark emark--${kind}`,
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
  }
  switch (kind) {
    case 'birth':
      return (
        <svg {...common} strokeWidth={1.3}>
          <path d="M5 1.3v7.4M1.8 3.15l6.4 3.7M8.2 3.15l-6.4 3.7" />
        </svg>
      )
    case 'marriage':
      return (
        <svg {...common} strokeWidth={1.1}>
          <circle cx="3.6" cy="5" r="2.4" />
          <circle cx="6.4" cy="5" r="2.4" />
        </svg>
      )
    case 'death':
      return (
        <svg {...common} strokeWidth={1.3}>
          <path d="M5 1v8M2.7 3.5h4.6" />
        </svg>
      )
    default:
      return (
        <svg {...common} strokeWidth={0}>
          <circle cx="5" cy="5" r="1.6" fill="currentColor" />
        </svg>
      )
  }
}
