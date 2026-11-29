Read CLAUDE.md and design-brief.md, then build the interactive family tree website they describe.

The privacy-filtered dataset is already at public/data/tree.json. Do not load or copy the private people.json into the repo. Keep the existing scripts/filter-public-tree.py and scripts/privacy-check.py; wire `npm run privacy-check` into `npm run build`.

Start with a distinctive design plan, the Vite + React + TypeScript scaffold, and a working family view using family-chart with zoom and pan, HTML person cards (initials or silhouette; load public/portraits/<id>.webp when present; label illustrated portraits as illustrations), focus-person recentring, confidence-styled edges and badges, and a person detail drawer (bottom sheet on a narrow viewport). Then add search, a list/generation view, and a timeline view. Add a fan chart if feasible.

Set Vite `base` to `/family-tree/` for GitHub Pages. British English. No em dashes in user-facing copy. Add noindex robots meta and robots.txt.

Stop when `npm run privacy-check` and `npm run build` both succeed and the main views are usable on desktop and a narrow mobile viewport. Write PROGRESS.md. Consult the advisor before choosing architecture and before declaring the work complete. Use the frontend-design skill for visual design and modern-web-guidance for motion, accessibility, and mobile.
