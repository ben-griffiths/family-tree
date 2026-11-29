import { useState } from 'react'
import type { Confidence } from '../data/types'
import { CONFIDENCE_HELP, CONFIDENCE_LABEL } from '../data/format'
import { Badge, LineSwatch } from './bits'

const LEVELS: Confidence[] = ['proven_certificate', 'index_match', 'possible', 'disputed']

/** Map-style key. Shown in every tree view. */
export function Legend({ showInferred = true }: { showInferred?: boolean }) {
  // Start folded on narrow screens so the key does not cover the chart.
  const [open] = useState(() => !matchMedia('(max-width: 760px)').matches)
  return (
    <details className="key" open={open}>
      <summary>Key</summary>
      <ul>
        {LEVELS.map((l) => (
          <li key={l} title={CONFIDENCE_HELP[l]}>
            <LineSwatch level={l} />
            <Badge level={l} />
          </li>
        ))}
        {showInferred && (
          <li title="Drawn because the two share a child; no partnership is recorded.">
            <LineSwatch level="inferred" />
            <span className="key__text">Co-parents, no record</span>
          </li>
        )}
      </ul>
      <p className="key__note">Lines show how well each link is evidenced. {CONFIDENCE_LABEL.possible} links are dashed.</p>
    </details>
  )
}
