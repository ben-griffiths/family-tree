# Family tree website

Static Vite + React + TypeScript site for Ben Griffiths' family tree. British English. Do not use em dashes (the punctuation mark) in any user-facing copy; use commas, colons, or hyphens instead.

## Data and privacy (non-negotiable)

- The git repository is PUBLIC (GitHub Pages).
- The private research file is `C:\Users\Ben\Dev\family-tree-private\people.json`. It must NEVER be copied into this repository, committed, or imported by client code.
- The only data file that may be committed is `public/data/tree.json`, already privacy-filtered.
- Living people (and living-status unknown, born on or after 1925, with no death) appear as name plus relationship only. No birth dates, no places, no notes, no sources, no partner dates or places.
- Deceased people may show dates, town-level places, sources, and confidence.
- Never include addresses, emails, phone numbers, or current residences.
- Generated portraits (later) must be labelled "Illustrated portrait, not a photograph." For now use initials or a silhouette. Support `portraits/<person-id>.webp` if the file exists.
- `npm run privacy-check` must run during `npm test` / `npm run build` and fail the build on leaks.
- Do not invent people, dates, or facts. Use only `public/data/tree.json`.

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