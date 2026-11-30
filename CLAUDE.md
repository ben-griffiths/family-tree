# Family tree website

Static Vite + React + TypeScript site for Ben Griffiths' family tree. British English. Do not use em dashes (the punctuation mark) in any user-facing copy; use commas, colons, or hyphens instead.

## Data and privacy (non-negotiable)

- The git repository is PUBLIC (GitHub Pages).
- The private research file is `C:\Users\Ben\Dev\family-tree-private\people.json`. It must NEVER be copied into this repository, committed, or imported by client code.
- The only data file that may be committed or deployed is `public/data/tree.enc.json`. Plaintext tree, survey, and gazetteer files must stay out of the repository.
- Living people (and living-status unknown, born on or after 1925, with no death) appear as name plus relationship only. No birth dates, no places, no notes, no sources, no partner dates or places.
- Deceased people may show dates, town-level places, sources, and confidence.
- Never include addresses, emails, phone numbers, or current residences.
- Generated portraits (later) must be labelled "Illustrated portrait, not a photograph." For now use initials or a silhouette. Support `portraits/<person-id>.webp` if the file exists.
- `npm run privacy-check` must run during `npm test` / `npm run build` and fail the build on leaks.
- Do not invent people, dates, or facts. Use only the unlocked tree (from the encrypted bundle).

## Stack

- Vite + React + TypeScript
- `family-chart` for the pedigree / family view (two parents, multiple spouses, zoom and pan, HTML cards)
- Custom React UI for search, person drawer (bottom sheet on mobile), confidence badges, timeline, list / generation view
- Fan chart if feasible (Topola or a small custom d3 fan)
- GitHub Pages: set `base` to `/family-tree/`
- No backend, no login, no cookies. Add `<meta name="robots" content="noindex, nofollow">` and a `robots.txt`.

## Confidence

Map `proven_certificate`, `index_match`, `possible`, and optional `disputed` to edge styles and badges:

- Certificate: solid full-opacity line, solid badge
- Index: solid slightly lighter line (or a long dash), outlined badge
- Possible: short dashed, reduced opacity, amber outlined badge
- Disputed: dotted warning colour

Show a visible legend. Tooltip on a dashed line should explain that the link is possible. Do not colour a whole person card by a single rolled-up score.

## Views to ship

1. Family view (default): hourglass around a focus person, family-chart, zoom, pan, zoom-to-fit, focus recentring
2. Timeline / lifespan view for the current focus and nearby generations
3. List / generation view with search
4. Fan chart if you can do it well; otherwise leave a clear placeholder and do the other views first

Person cards: monogram, preferred name, birth-death years for deceased only (or "Living"), confidence badge, source-count pip for deceased people. Click opens a drawer / mobile bottom sheet.

## Design

Use the frontend-design skill. This should feel like a carefully printed family atlas: warm paper-adjacent colour, distinctive typography, archival, not a generic purple SaaS dashboard. Motion only in response to pan, zoom, expand, and opening a card. Respect `prefers-reduced-motion`. British English throughout.

## Scripts

- `npm run dev`, `npm run build`, `npm run privacy-check`
- Wire privacy-check into the build so a leak fails CI

Consult the advisor before choosing architecture and again before declaring the work complete. Keep a short `PROGRESS.md`. Read `design-brief.md` for the full brief and schema.

## Importing new people

When a research expansion file is ready (`expansion-2026-11-29.json`), merge it into the private survey, then rebuild and encrypt:

```
python scripts/import-expansion.py --source expansion-2026-11-29.json --people ..\family-tree-private\people.json
python scripts/filter-public-tree.py --input ..\family-tree-private\people.json --output ..\family-tree-private\tree.json
npm run encrypt
```

Do not commit `people.json` or plaintext `tree.json`.

## Encrypted data (current)

The published site is password-protected. The only data file that may be committed or deployed is `public/data/tree.enc.json` (AES-GCM ciphertext). Plaintext `tree.json`, `people.json`, `places.json`, and `geocode-cache.json` must stay out of this repository (they live in `C:\Users\Ben\Dev\family-tree-private\`). Client code reads the unlocked tree after the password gate; it must not import the private survey.

Rebuild after private data changes:

```
python scripts/filter-public-tree.py --input ..\family-tree-private\people.json --output ..\family-tree-private\tree.json --places ..\family-tree-private\places.json
npm run encrypt
npm run privacy-check
```

Do not commit `people.json`, `places.json`, or plaintext `tree.json`. The privacy check must fail if coordinates or a gazetteer appear under `public/` or `dist/`, or if a living or name-only person appears on the map.

## Map view

`tree.map` is built by the filter for public-deceased people only (town or parish level). Shape:

- `places[]`: `{ id, label, lat, lon, precision, approximate }`
- `points[]`: `{ id, personId, eventId, type, year, placeId, line }`
- `arcs[]`: `{ id, kind: "life"|"generation", personId, fromPersonId?, fromPlaceId, toPlaceId, fromYear, year, line }`
- `lines[]`: `{ id, label }` for Griffiths, Gigg, Jackman, Eitel, Scoulding, Fruin, Williamson
- `yearStart` 1750, `yearEnd` 2000, plus `attribution`

Stack: MapLibre GL JS, OpenFreeMap vector styles (no API key), deck.gl arcs, client-side clustering. Optional NLS old OS overlay stays disabled unless a private, uncommitted key is supplied. Living and name-only people are excluded from the map entirely.
