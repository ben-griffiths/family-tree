# Family tree map: design brief

29 November 2026. Research for a Map view on the existing static, password-protected GitHub Pages site (Vite + React 19, warm survey-atlas look, Alegreya).

## What the best examples do

Commercial ancestor maps (Ancestry Tree Mapper, MyHeritage PedigreeMap) and tools such as TreeLab set a clear pattern: pins at birthplaces, colour by family line or generation, filters for event type and date, clusters when zoomed out, and a playable timeline of movement. TreeLab also draws curved origin-to-settlement routes and can overlay historic borders. The most beautiful migration maps on the web (deck.gl county-flow studies, Flowmap.gl, FlowmapBlue) use a quiet dark or muted basemap, 3D great-circle arcs that fade from origin to destination, and motion that reveals a story rather than a spreadsheet.

Felt and Flourish look polished but are hosted SaaS tools. They cannot keep coordinates inside our encrypted bundle or ship on GitHub Pages.

## Stack (chosen)

- **MapLibre GL JS** as the map engine. Open source, works entirely in the browser, no account.
- **OpenFreeMap** vector tiles and styles (`https://tiles.openfreemap.org/styles/liberty` as the starting style; also `dark` and `fiord`). No registration, no API key, no cookie, no view limits. Data is OpenStreetMap; OSM and OpenFreeMap must be attributed. Recolour the style in the client toward the site's cream paper, ink, and survey-gold palette so the map feels like a continuation of the atlas, not a default street map.
- **deck.gl** (`ArcLayer`, and a simple trips or timed-dash treatment) on top of MapLibre for animated migration arcs. Proven pairing; WebGL stays smooth with a few hundred points.
- **MapLibre clustered GeoJSON** (or Supercluster) for pins, with HTML markers for monograms and the rare photograph.
- **Build-time Nominatim geocoding only**, with a local cache, a identifying User-Agent, and at most one request per second. Coordinates are stored in private data and copied into the encrypted tree for deceased people only. The public site never calls a geocoder.

Rejected for the default basemap: Mapbox and Stadia (keys; production terms), MapTiler (key even on a free tier), Carto raster tiles (legacy), and self-hosted Protomaps planet extracts (too large for this repo). Protomaps remains a good fallback if we later cut a small UK-and-near-Europe PMTiles file.

## Historic map overlay

The National Library of Scotland six-inch OS maps (1888-1913) are the right historic layer for this family, but since March 2022 the official Historic Maps API is served by MapTiler Cloud and needs an API key. The non-commercial free tier allows 100,000 tiles a month and requires the credit "Reproduced with the permission of the National Library of Scotland" plus a link to the NLS Map Images site. We will not put a key in the repo.

Implement an "Old OS map" toggle in the UI, wired so it only loads the NLS/MapTiler six-inch layer if a key is later supplied by a private config (never committed). Until then, keep the control visible but disabled, with a short explanation, rather than using an unofficial tile URL.

## Geocoding rules

- Town or parish level only. No street addresses.
- Registration districts and historic units (Flegg, Hoxne, Hartismere, Thingoe, Essex South Western, Hungerford district) are placed at a sensible district centre and flagged `approximate`.
- Ambiguous names must stay distinct: Denham near Eye in Suffolk is not Denham in Buckinghamshire; Yarmouth means Great Yarmouth unless the record says otherwise.
- "Germany (town unknown)" may appear as a clearly approximate country-level point so the Germany to Islington arc can be drawn, never as a precise hometown.
- Query strings and coordinates live only in private data and in the encrypted bundle.
- Living people, and anyone shown as name-only on the public tree, are excluded from the map entirely: no pin, no arc, no coordinate.

## Design goals

- Elegant, warm vintage atlas: cream land, muted water, sparse labels, ink typography. Not a neon dashboard and not a default OSM streets map.
- Clustered pins with monograms (and Samuel's photograph where it already exists). Distinct marks for birth, marriage and death, kept small.
- Animated arcs by family line, coloured by surname line (Griffiths / Gigg / Jackman, Eitel, Scoulding / Matthews, Fruin, Williamson). Examples to tell: Wiltshire to Uxbridge; York; Germany to Islington; Suffolk to Brentford; Norfolk and Yarmouth.
- A time slider that can play from 1750 to 2000, revealing pins and arcs as years pass.
- Filter chips for family line. Clicking a pin opens the existing person drawer.
- Optional historic overlay as above.
- Smooth, minimal, mobile friendly: bottom sheet for the slider and filters on small screens; pinch zoom; large enough hit targets.
- British English. No em dashes in user-facing copy.

## Privacy and build

Map records are built by the existing public-tree filter from private geocoded data. The privacy check must fail the build if any living or minimal person has coordinates, or if any plaintext place gazetteer or tree with coordinates is committed under `public/` or `dist/`. Location data ships only inside `public/data/tree.enc.json`.

## Attribution (on the map)

"Map data © OpenStreetMap contributors, style © OpenFreeMap." If the NLS overlay is ever enabled: "Historic maps reproduced with the permission of the National Library of Scotland."
