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
