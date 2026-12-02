import * as f3 from 'family-chart'
import { toChartData, type Model } from '../data/model'
import { applyGenerationDepth, LEVEL_SEP, NODE_SEP, patchTreeBeforeRender } from './familyLayout'

/**
 * Everyone drawn on the Family chart for a centred person.
 *
 * This runs the chart's own tree calculation (same depth setting, same layout
 * patch, headless) so the Map can show exactly the people on the tree, and
 * recentring or flipping "All generations" changes both together.
 */
export function visibleTreeIds(model: Model, focusId: string, allGenerations: boolean): Set<string> {
  const store = f3.createStore({
    data: JSON.parse(JSON.stringify(toChartData(model))),
    main_id: focusId,
    node_separation: NODE_SEP,
    level_separation: LEVEL_SEP,
    single_parent_empty_card: false,
    is_horizontal: false,
  }) as unknown as f3.Chart['store'] & { state: Record<string, unknown> }
  store.state.show_siblings_of_main = true
  const chart = { store } as unknown as f3.Chart
  applyGenerationDepth(chart, allGenerations)
  store.setOnUpdate(() => patchTreeBeforeRender(chart))
  store.updateTree({})
  const tree = (store.getTree() as unknown as { data: { data: { id: string; to_add?: boolean } }[] }).data
  const ids = new Set<string>()
  for (const d of tree) if (!d.data.to_add) ids.add(d.data.id)
  return ids
}