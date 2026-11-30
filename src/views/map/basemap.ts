// Restyles the OpenFreeMap "Liberty" style so the base map reads as a quiet
// survey sheet: cream land, muted water, faint boundaries, sparse ink labels.
// No API key. Tiles and glyphs come from OpenFreeMap; nothing is geocoded here.

import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'

export const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty'

export const NLS_LAYER_ID = 'nls-os-six-inch'
export const NLS_ATTRIBUTION = 'Historic maps reproduced with the permission of the National Library of Scotland.'

const C = {
  paper: '#ebe5d3',
  wood: '#ddd6bd',
  water: '#c8d3d0',
  waterLine: '#b0c1be',
  waterText: '#5b767b',
  ink: '#22303a',
  inkSoft: '#4a5860',
  boundary: '#9a8f72',
  road: '#d3c7a8',
}

type Loose = {
  id: string
  type: string
  source?: string
  'source-layer'?: string
  minzoom?: number
  maxzoom?: number
  filter?: unknown
  layout?: Record<string, unknown>
  paint?: Record<string, unknown>
}

const DROP_SOURCE_LAYERS = new Set([
  'park',
  'landuse',
  'building',
  'aeroway',
  'poi',
  'housenumber',
  'aerodrome_label',
  'transportation_name',
  'mountain_peak',
  'globallandcover',
])

function restyle(input: LayerSpecification): LayerSpecification | null {
  const layer = { ...(input as unknown as Loose) }
  const sl = layer['source-layer']
  const id = layer.id

  if (layer.type === 'background') {
    layer.paint = { 'background-color': C.paper }
    return layer as unknown as LayerSpecification
  }
  if (layer.type === 'raster' || layer.type === 'hillshade' || layer.type === 'fill-extrusion' || layer.type === 'heatmap') {
    return null
  }
  if (!sl || DROP_SOURCE_LAYERS.has(sl)) return null

  const paint = { ...(layer.paint ?? {}) }
  const layout = { ...(layer.layout ?? {}) }

  switch (sl) {
    case 'water':
      if (layer.type !== 'fill') return null
      layer.paint = { 'fill-color': C.water, 'fill-antialias': true }
      break
    case 'waterway':
      if (layer.type !== 'line') return null
      layer.paint = {
        'line-color': C.waterLine,
        'line-width': paint['line-width'] ?? 1,
        'line-opacity': 0.75,
      }
      layer.minzoom = Math.max(layer.minzoom ?? 0, 7)
      break
    case 'landcover':
      // Woodland only, as a faint tint. Grass, sand and ice add noise at this scale.
      if (layer.type !== 'fill' || !/wood|forest/.test(id)) return null
      layer.paint = { 'fill-color': C.wood, 'fill-opacity': 0.45 }
      break
    case 'transportation':
      if (layer.type !== 'line') return null
      if (!/motorway|trunk/.test(id) || /casing|tunnel|bridge|link|ramp|rail/.test(id)) return null
      layer.paint = {
        'line-color': C.road,
        'line-width': paint['line-width'] ?? 1,
        'line-opacity': 0.55,
      }
      layer.minzoom = Math.max(layer.minzoom ?? 0, 7)
      break
    case 'boundary':
      if (layer.type !== 'line') return null
      layer.paint = {
        'line-color': C.boundary,
        'line-width': paint['line-width'] ?? 1,
        'line-opacity': 0.55,
        ...(paint['line-dasharray'] ? { 'line-dasharray': paint['line-dasharray'] } : {}),
      }
      break
    case 'place': {
      if (layer.type !== 'symbol' || !/country|state|city|town|village/.test(id)) return null
      delete layout['icon-image']
      const isCountry = /country/.test(id)
      layer.layout = layout
      layer.paint = {
        'text-color': isCountry ? C.ink : C.inkSoft,
        'text-opacity': isCountry ? 0.55 : 0.85,
        'text-halo-color': C.paper,
        'text-halo-width': 1.4,
        'text-halo-blur': 0.4,
      }
      if (/village/.test(id)) layer.minzoom = Math.max(layer.minzoom ?? 0, 10)
      break
    }
    case 'water_name':
      if (layer.type !== 'symbol') return null
      layer.paint = {
        'text-color': C.waterText,
        'text-opacity': 0.8,
        'text-halo-color': C.water,
        'text-halo-width': 1,
      }
      break
    default:
      return null
  }
  return layer as unknown as LayerSpecification
}

export function atlasStyle(src: StyleSpecification, nlsTileUrl?: string): StyleSpecification {
  const layers: LayerSpecification[] = []
  for (const l of src.layers) {
    const out = restyle(l)
    if (out) layers.push(out)
  }
  const sources = { ...src.sources }
  if (nlsTileUrl) {
    sources.nls = {
      type: 'raster',
      tiles: [nlsTileUrl],
      tileSize: 256,
      // Great Britain only; the six-inch series does not cover the Continent.
      bounds: [-8.8, 49.8, 2.0, 60.9],
      attribution: NLS_ATTRIBUTION,
    }
    const nls = {
      id: NLS_LAYER_ID,
      type: 'raster',
      source: 'nls',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.8, 'raster-saturation': -0.35 },
    } as unknown as LayerSpecification
    const firstSymbol = layers.findIndex((l) => l.type === 'symbol')
    layers.splice(firstSymbol < 0 ? layers.length : firstSymbol, 0, nls)
  }
  return { ...src, sources, layers }
}

/** Used when the base map cannot be reached: plain paper, pins still work. */
export function paperStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': C.paper } }],
  }
}

/**
 * The historic layer is off unless a private, uncommitted config supplies a
 * full tile URL template (including any key), for example in .env.local:
 * VITE_NLS_TILE_URL=https://api.maptiler.com/tiles/<nls-six-inch-tileset>/{z}/{x}/{y}.jpg?key=...
 * Note: anything set at build time is visible in the shipped JavaScript.
 */
export function nlsTileUrl(): string | undefined {
  const v = import.meta.env.VITE_NLS_TILE_URL as string | undefined
  return v && /^https:\/\/.+\{z\}.+\{x\}.+\{y\}/.test(v) ? v : undefined
}
