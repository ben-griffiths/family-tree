# Progress

## Status (29 November 2026)

Working: family view, person record (drawer / bottom sheet), search, list / generation view, timeline, fan chart.
`npm run privacy-check` and `npm run build` both pass. Checked with Playwright screenshots at 1280 px and 390 px wide
against `vite preview` (so the `/family-tree/` base is exercised). No console or page errors.

Regression sweep: recentring on all 126 people in the family, fan and timeline views throws no errors, and the focus
card always matches. `npm run dev` (StrictMode) renders a single chart with no errors.

## Design plan: "survey atlas"

- **Idea:** the tree is drawn like a plate in a county survey atlas. Oatmeal survey paper with a faint graticule,
  iron-gall ink, one survey-blue accent. Evidence lives in the line work, not in card colours.
- **Colour:** paper `#e6e1d1`, card stock `#f5f2e8`, ink `#22303a`, survey blue `#2e5a78`,
  possible amber `#9a6408`, disputed madder `#a3392b`.
- **Type:** Alegreya (names, headings, old-style figures for years) and Alegreya Sans (controls, small labels).
  Self-hosted via `@fontsource`, so no third-party requests.
- **Signature element:** the map-style **Key** panel (double keyline frame) and the double-ringed monogram roundels,
  like symbols on a survey sheet. Everything else is quiet.
- **Motion:** only on pan, zoom, recentring, and opening the record (no first-paint cascade, no hover lift).
  All of it is off under `prefers-reduced-motion`.
- **Portraits:** shown only on canvas cards (with a visible "Illustration" mark) and in the record panel (with the
  caption "Illustrated portrait, not a photograph."). Small lists use monograms. Never shown for living people.

## Architecture

- `src/data/model.ts`: builds an indexed model from `public/data/tree.json` (fetched at runtime, never imported, so the
  bundle holds no copy) and the family-chart adapter. Enforces display-side privacy: living people get no events,
  citations, notes, occupations, alternative names or portraits, even if data were to point at them.
- `src/views/FamilyView.tsx`: family-chart 0.9.0 (pinned) with HTML cards. Link paths are classed after each update
  from the link datum's source/target ids: parent links take the weaker of the two parent records; partner links take the
  partnership record. Each path has a `<title>` tooltip ("Possible link: ...").
- `FanView` (custom d3 arcs), `TimelineView` (custom SVG), `ListView`, `PersonDrawer` (non-modal `<dialog>`; bottom sheet
  under 760 px).
- Routing is in the hash: `#/<view>/<person-id>`.
- `scripts/run-privacy-check.mjs` runs `privacy-check.py` with `python3`, `python` or `py -3`.
  `prebuild` and `postbuild` both run it (the second pass checks `dist/data/tree.json`). `npm test` runs it plus `tsc`.
- `scripts/build-portrait-manifest.mjs` lists `public/portraits/<id>.webp` files for deceased people only
  (a static site cannot test whether a file exists). Every portrait is labelled "Illustrated portrait, not a photograph."
- `.github/workflows/pages.yml`: builds (privacy check included) and deploys `dist` to GitHub Pages on push to `main`.
- `licences/family-chart-LICENSE.txt`: MIT text shipped in the package (npm metadata says ISC).

## Decisions worth knowing

- **Layout gender is guessed** from words in `relationshipToFocus` (father, aunt, ...) and spread across couples. It is used
  only to place partners left or right and is never shown. Adding a `sex` field to the filter output would remove the guess.
- **Co-parents with no partnership record** are drawn joined (family-chart needs that to lay out shared children) using a
  thin grey "Co-parents, no record" line, not a confidence style.
- **Step links** (`preferredDisplay: false`) stay out of the chart and appear under "Other family links" in the record.
- **Card badge** is the weakest of that person's recorded links, with a tooltip saying so. The card itself is never coloured.
- **Timeline** never positions living people; they are listed separately. Bars with a missing end fade out.
  Flags: child born more than a year after a parent's death, life over 105 years, death before birth.
- **`conflicts`** in tree.json are not shown yet: they are free text the privacy check does not inspect.
- `relationshipToFocus` is labelled "Relationship to Ben" because it is relative to Ben, not to the current focus.

## For Ben to tidy in the filter (data, not code)

- Some public notes read as research to-dos (for example "Order the 2011 grant to test it.").
- Some source titles are file or chat names: "Family Tree.md", "Ian Griffiths.md", "daily notes", "WhatsApp ...".
- One relationship label includes "(People.md)".
- No relationship has a `confidenceReason`, so tooltips use generic wording. No record is `proven_certificate` yet.

## Next

- Show `conflicts` once they have been reviewed for living-person content.
- Parent-set switcher for people with more than one parent set; historical places map.
- `npx serve dist` does not apply the `/family-tree/` base; use `npm run preview` locally.

## 29 November 2026 (evening): password gate

The published data is now only `public/data/tree.enc.json`, an AES-GCM bundle with a PBKDF2-derived key (600,000 iterations, random salt). The site opens on a password screen and decrypts in the browser with WebCrypto. A 'Remember on this device' option stores the derived key in localStorage, not the password. Plaintext `tree.json` and `people.json` live outside the repository in the sibling `family-tree-private` folder and are refused by `npm run privacy-check` if they appear under `public/` or `dist/`.

## 30 November 2026: Map view

Added a fifth view, **Map** (`#/map/:focusId`), lazy-loaded so MapLibre and deck.gl stay out of the main bundle.

- **Data:** `RawTree.map` is typed in `src/data/types.ts`. `buildModel` exposes `model.map` after a second privacy pass that drops any point or arc naming a living, name-only, or unknown person, or an unknown place. Coordinates exist only in the unlocked tree. There are no coordinate tables or GeoJSON in `src/` or `public/`. If a bundle has no `map`, the view shows "The map will appear once the family data includes places."
- **Base map:** the OpenFreeMap Liberty style, fetched at runtime and restyled in `src/views/map/basemap.ts`: cream paper, muted water, woodland tint, faint boundaries and motorways, and only country, city, town and late-zoom village labels. Buildings, POIs, land use and road labels are dropped. If the style cannot be reached, the pins sit on plain paper with a quiet note. A CSS grain and vignette sit over the canvas. There is no rotation or pitch.
- **Pins:** HTML markers clustered with Supercluster, keyed by their contents so playback doesn't churn the DOM. A place pin shows a monogram, or a photograph for photographs only (illustrated portraits stay as monograms because they need a caption). The ring is coloured by family line and carries small marks: asterisk for birth, linked rings for marriage, cross for death, a dot for anything else. Approximate places get a dashed ring and soften. Pins for the focus person get an ink halo. A single-person pin opens the existing PersonDrawer. Places and clusters with several people open a small list, which becomes a bottom sheet on phones; each row opens the drawer.
- **Arcs:** a deck.gl `ArcLayer` via `MapboxOverlay`. Arcs are tilted so the curves read at pitch 0, fade from origin to destination, take the line's colour, and are softer when either end is approximate. Each arc draws itself over the eight years before its move (by moving its end point) and stays slightly heavier for fourteen years afterwards. Life moves are heavier than generational moves.
- **Time:** a scrubbable slider from 1750 to 2000 with play and pause. It defaults to 2000, so everything shows, and play runs once, at about ten years a second. With reduced motion, play steps a decade at a time and arcs appear without drawing.
- **Lines:** filter chips in the arc colours. All are on by default.
- **Old OS map:** a visible, disabled toggle with a note that a private NLS key is needed. If `.env.local` sets `VITE_NLS_TILE_URL` (a full `https://.../{z}/{x}/{y}...` template including the key), the layer is added below the labels for Great Britain only, and the NLS credit appears when it is switched on. Caution: any `VITE_*` value is baked into the public JavaScript. MapTiler's usual protection is a referrer restriction, but `index.html` sets `<meta name="referrer" content="no-referrer">`. A referrer-restricted key would therefore be refused unless that policy is relaxed, for example with `referrerpolicy` on tile requests or `strict-origin` site-wide. Decide this before enabling the overlay on the public site.
- **Attribution** is always visible in the bar: "Map data © OpenStreetMap contributors, style © OpenFreeMap."
- **Packages added:** `maplibre-gl`, `@deck.gl/core`, `@deck.gl/layers`, `@deck.gl/mapbox`, `supercluster`, and dev `@types/supercluster`.

**Not yet verified.** This session could not run commands, network installs, or a browser. The packages are written into `package.json` with caret ranges but are not installed, and `package-lock.json` is not updated, so CI's `npm ci` would fail until you run the install below. To finish:

1. `npm install --save-exact maplibre-gl @deck.gl/core @deck.gl/layers @deck.gl/mapbox supercluster @types/supercluster` (pins exact current versions and updates the lockfile).
2. `npm run build`. The privacy check scans `dist/**/*.js` for `"lat":` together with `"lon":`. If a library bundle trips it, report it; do not loosen the check.
3. Look at the map in `npm run preview`. In particular, check the arc tilt and height (`MapView.tsx`, `getTilt` / `getHeight`), the pin sizes, and the mobile bottom bar.

Follow-ups:

- Check whether the `ArcLayer` tilt reads well top-down. If not, the documented fallback is a `PathLayer` over sampled bezier curves.
- Consider adding "© OpenMapTiles" to the credit (OpenFreeMap's TileJSON lists it). For now the sentence from the tree is shown as specified.
- The drawer's "The chart is centred on this person" wording also appears on the map.
- NLS overlay: obtain a non-commercial MapTiler key for the NLS six-inch (1888-1913) tileset, restrict it by referrer, and put the template in `.env.local` only.

## Family chart line audit (2026-12-01)

- **Finding:** no relationship line was missing. family-chart already links ancestor siblings (they carry `parents`), and the stale-link removal only drops exit links. Both the Node check and the real DOM show every parent-child and marriage line among visible cards. The "missing" look came from geometry: parent couples sat up to 1,650px to the side of their children, so sibling bars ran off-screen while the parents' own siblings sat directly above the children with no line down.
- **Fix:** colliding upper families now move apart on the chart's outer side only (`split: 'lean'`), instead of half each way, which used to push the inner family into the other half of the chart and compound one generation down. The layout runs both ways and keeps the one with less parent drift, then the narrower one. `fitReadable` frames the focus person, parents and grandparents when the whole tree is too wide.
- **Remaining drift is structural:** with couples kept adjacent and siblings on the outer side, the inner partner's siblings (for example the focus person's paternal grandmother's five siblings and maternal grandfather's five) fill the space above the focus generation. Going lower would need a product decision, such as collapsing ancestor siblings.
- **Checks:** `npm run check-layout` builds the expected links from the data (rels of each visible card, keyed per card so pedigree-collapse copies are checked separately), uses the library's own `createLinks`, and fails on missing parent or marriage lines, floating cards, and lines hidden under other cards. It also reports crossings, drift and width.

## Duplicate ancestors with no lines (2026-12-02)

- **Bug:** a husband wrongly listed his wife's parents, so the chart drew that parent couple twice ("x2"). `planFamilyLinks` grouped parent-child lines by parent *person id*, so both copies' lines merged onto the first copy and the second copy had none. The old check missed this because it trusted each link's own ends, not where the router actually drew the line.
- **Fix:** lines are now grouped per drawn card (`cardKey`), so each copy of a person drawn twice (any pedigree collapse) connects to the child it was placed for. `parentNodesFor` picks the nearest copy when attaching an ancestor's sibling. `planFamilyLinks` returns `routedParents`.
- **Checks:** `check-layout` builds connectivity from the routed lines and fails on `misrouted`, `orphanAncestors`, `orphanDuplicates` and `wrongChild`. It runs a synthetic husband-and-wife-share-parents fixture and lists anyone drawn more than once. `scripts/tree_integrity.py` checks the private `people.json` for links recorded on one side only, unknown ids, more than two parents, partners who share a parent, and ancestry loops. The filter prints these loudly (use `--strict` to refuse to write), and `npm run privacy-check` fails on them when `people.json` is present locally (it is skipped in CI).
