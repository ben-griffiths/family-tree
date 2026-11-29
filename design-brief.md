# Family Tree Website — Phase 1 Design Brief

**Project:** Interactive family tree website for Ben Griffiths  
**Phase:** 1 — research and design only (no implementation in this phase)  
**Researched:** Sunday 29 November 2026, Europe/London (UTC+0)  
**Scope of this document:** recommended stack, UX ideas to borrow, library comparison, JSON schema and privacy rules, and the exact Claude Code invocation for the later build.

This brief is the hand-off for Phase 2. Do not invent private details. Keep addresses and contact information out of the site. Show confidence levels for unproven links.

---

## 1. Recommended stack

### Recommendation

A **static Vite + React + TypeScript single-page app**, with **family-chart** (donatso) as the pedigree engine, a thin **adapter** from our own JSON schema into family-chart's `{ id, data, rels }` shape, and **custom React UI** around the canvas for search, person drawers, confidence badges, a timeline, a fan chart, and a generation/list view.

| Layer | Choice | Why |
| --- | --- | --- |
| App shell | Vite 7 + React 18/19 + TypeScript | Fast local dev, one `npm run build` to static files, no server required |
| Pedigree canvas | `family-chart` (npm `family-chart`, GitHub `donatso/family-chart`) | Purpose-built for two parents, multiple spouses, zoom/pan, HTML or SVG person cards, TypeScript types, MIT (see licence note below) |
| Chart complement | `topola` for fan, hourglass, and relatives views | Apache-2.0, actively released, GEDCOM-friendly, chart types family-chart does not give us for free |
| Timeline | Custom React/SVG lifespan + event timeline (not a second graph library) | MyHeritage/Leaves-style bars are simple enough to build; keeps the bundle small and the data model ours |
| Styling | CSS modules or plain CSS with a distinctive typographic system (via the frontend-design skill) | Avoid generic AI-dashboard look; motion only in response to pan, zoom, expand, and opening a card |
| Data | Static JSON at build time (`public/data/tree.json`) plus portrait assets (`public/portraits/{id}.webp`) | Host-free; opens from `npm run dev` or any static host |
| Hosting | Local first (`npm run dev` or `npx serve dist`); optional GitHub Pages, Cloudflare Pages, or Netlify later | No backend, no accounts, no database |
| Privacy | A build-time filter that strips private fields and minimises living people **before** JSON is copied into `public/` | The browser must never receive addresses, contact details, or full living-person records |

### Why this, not the alternatives

- **BALKAN FamilyTreeJS** is the most complete off-the-shelf genealogy UI (search, expand/collapse, lazy load, export, partner/father/mother fields, polished animation). It is commercial: 30-day trial only, then a paid perpetual licence. The official pricing page still listed Professional at **$599** for one production domain (one year of updates/support). A vendor blog announced a switch to euro pricing at **€495 / €1,895 / €4,995**. Either way it is the wrong fit for a personal, host-free, inspectable site. Do not start a trial inside the repo.
- **GoJS** has excellent family-tree and genogram samples and superb interaction, but a commercial licence starts around **$3,995** for an individual. Personal non-commercial use is allowed with a watermark if you set `go.Diagram.licenseKey = "non-commercial"` before the first diagram. A watermarked hobby build is not the site we want to give Ben.
- **@xyflow/react (React Flow)** has the best general zoom/pan, minimap, and custom-node ergonomics in the React world, and is MIT and very actively maintained. It has **no pedigree layout**. Multiple parents, spouses, and shared children have to be modelled and laid out by us (Entitree Flex, ELK, or a hand-rolled algorithm). Use it only as a fallback if family-chart's card/animation model proves too stiff.
- **Topola** is the best open-source *chart-types* library (ancestors, descendants, hourglass, relatives, a “fancy” chart, GEDCOM in the browser). Use it for fan/hourglass/relatives. Do not use it as the only UI shell — person cards, site chrome, and confidence styling will still be ours.
- **d3-hierarchy / d3.tree** cannot represent two parents. Fine as a primitive inside a fan chart we write ourselves; not a pedigree engine.
- **dTree** understands marriages and two parents, but it is effectively unmaintained (last feature release **2.4.1 on 24 April 2020**, still on D3 v4 and lodash). Do not start a new project on it.
- **Cytoscape.js** is a superb general graph library (MIT, v3.35.0 published 10 November 2026) and could power a “network of everyone” view later. It will not give a conventional pedigree layout or person cards.
- **family-chart Premium** adds a kinship engine, tree filtering, and advanced cards. It is free for personal/hobby use and needs a paid key for commercial use. Start on the open `family-chart` package. Revisit Premium only if kinship labels or filtering become painful.

### Licence note for family-chart

The GitHub `LICENSE.txt` is **MIT**. The npm registry metadata for `family-chart@0.9.0` currently lists **ISC**. Both are permissive OSI licences, but they disagree. Before the build, open the licence file inside the installed package and keep a copy in the repo. Prefer the MIT text from GitHub if that is what ships. Last npm publish observed: **0.9.0 on 21 October 2025**, dependency `d3@^7.9.0`, TypeScript types included, roughly 8k weekly downloads. The project is usable and purpose-built, but it is not as rapidly released as Topola or xyflow, so pin the version and vendor the docs we rely on.

### How the app should run

```bash
npm install
npm run dev          # local preview
npm run build        # writes static files to dist/
npx serve dist       # open the built site with no Vite dev server
```

No login, no API, no cookies. Optional later hosting is a drag-and-drop of `dist/`. Robots should be told not to index if the site is ever put on a public URL (`<meta name="robots" content="noindex, nofollow">` and a `robots.txt`).

---

## 2. Design brief — ten ideas to borrow

These come from Ancestry, MyHeritage, FamilySearch, Geni, WikiTree, and newer tools such as Leaves. The site is a beautiful private family atlas, not a clone of a records-subscription product.

### 1. Several views, one dataset

Borrow Ancestry's horizontal / vertical / fan / map switcher and MyHeritage's Family, Pedigree, List, and Fan views. FamilySearch adds Landscape, Portrait, Fan, and Descendancy. Ship these first:

1. **Family view** (default) — hourglass around a focus person: ancestors up, descendants down, spouses beside, siblings visible. family-chart's native layout.
2. **Fan chart** — 4–7 generations of direct ancestors, focus person at the bottom centre (FamilySearch, Geni). Gaps in the fan are as useful as filled segments.
3. **Timeline / lifespan view** — MyHeritage and Leaves (calendar, lifespan, Lexis). Horizontal life bars, events as dots, overlapping generations visible at a glance.
4. **List / generation view** — a searchable, sortable list and a generation-by-generation outline. This is the mobile and accessibility fallback, not an afterthought.

Optional later: a relatives/network view (Topola relatives chart or Cytoscape) and a map of historical event places only (never current addresses).

### 2. Focus-person navigation

Every consumer site re-roots the tree when you choose a person. Clicking a card opens a detail drawer; a clear “Make focus” control recentres the family and fan views on that person, with a short animated transition. Keep a breadcrumb of recent focus people so it is easy to go back. Geni highlights people who appear more than once (endogamy / cycles) with a small “×2” marker — do the same.

### 3. Smooth zoom, pan, and branch control

Pinch and wheel zoom, drag to pan, double-click or a control to zoom-to-fit and zoom-to-person (dTree and React Flow do this well; family-chart and FamilyTreeJS both support pan/zoom). Add:

- on-canvas zoom controls and a small minimap (React Flow idea) once the tree is larger than the viewport
- a generations slider (Geni fan chart: 4–7; Ancestry fan: up to 7)
- expand/collapse of a person's ancestor or descendant branches, with a short d3 transition rather than a jump

### 4. Portrait cards and a person drawer

MyHeritage Family View and Ancestry person cards are the model: a compact card on the canvas, a richer side panel (desktop) or bottom sheet (mobile) on click.

**Canvas card:** portrait or monogram, preferred name, birth–death years (or “Living”), a small confidence badge, a source-count pip (FamilySearch fan charts show photo / story / source counts).

**Drawer:** large portrait, full name and alternative names, vital events with sources, spouses and children, a short life timeline, and a “confidence and sources” section. Generated portraits must be labelled “Illustrated portrait, not a photograph.” Initials or a neutral monogram are the fallback when no portrait exists.

### 5. Confidence, shown in the diagram — not only in a footnote

WikiTree and Leaves treat certainty as a first-class property of a fact or a relationship, not of a person. We use three research levels, plus an optional disputed state:

| Level | Meaning | Line style | Badge |
| --- | --- | --- | --- |
| `proven_certificate` | Civil or parish certificate (or equivalent primary document) seen, cited | Solid, full-opacity stroke | “Certificate” badge, solid fill |
| `index_match` | Named in a reliable index or transcript (GRO, census index, parish register index) but the certificate itself has not been seen | Solid, slightly lighter stroke, or a long-dash with a short gap | “Index” badge, outlined |
| `possible` | A working hypothesis: right name and place, incomplete evidence, or a conflict not yet resolved | Short dashed stroke, reduced opacity | “Possible” badge, amber, outlined |
| `disputed` (optional) | Two sources disagree, or a link has been challenged | Dotted stroke in a warning colour | “Disputed” badge |

Apply styles to **relationship edges** (parent–child and partnership) and to **fact rows** in the drawer. Do not colour the whole person card by a single rolled-up score; a well-proved birth can sit beside a merely possible father. A legend must be visible in every tree view (a compact key, not a paragraph). Tooltip on a dashed line: “Possible link — [short reason].”

If a relationship has no assessed confidence, treat it as `possible` in the public UI rather than looking equally proven.

### 6. Timeline that checks the research

MyHeritage's ancestor timeline and Leaves' lifespan/Lexis views exist to compare lives and to surface date problems. Show:

- one horizontal bar per person in the current focus + N generations
- birth, marriage, death, and a few other events as markers
- a faint historical-period band (reigns or centuries) in the background, used sparingly
- visual flags when a child's birth falls after a parent's death, or a life bar is implausibly long

This view is also where confidence badges on individual events earn their keep.

### 7. Search, jump, and a no-canvas fallback

FamilyTreeJS and MyHeritage List View: a search box that matches preferred and alternative names, and jumps the camera to that card. Support keyboard focus and a results list, not only an in-canvas highlight. The list view should sort by name, birth year, or generation, and filter by branch or confidence (“show only possible links”).

### 8. Gaps as a feature

Fan charts on Ancestry, MyHeritage, FamilySearch, and Geni are used to see **missing** ancestors. Empty segments should be clearly empty (a quiet placeholder, not a fake person). A “Research gaps” strip can list focus-person ancestors with no name, or relationships still at `possible`.

### 9. Mobile-first interaction

Geni's fan chart is explicitly desktop, tablet, and phone. On a small screen:

- start from a focus person, not the entire tree
- large tap targets on cards
- pinch-zoom the canvas
- open the person record in a bottom sheet, not a narrow side panel
- offer the list and timeline views as the comfortable way to browse
- respect `prefers-reduced-motion`

### 10. Privacy and “this is a family atlas, not a public wiki”

WikiTree's living-people policy and Ancestry/Geni privacy defaults are the standard: living people are not fully public, and they are never a records-search target. Our site should feel like a carefully printed family book: warm typography, paper-adjacent colour, archival portraits, and no chrome that looks like a SaaS admin theme. Never show addresses, emails, phone numbers, or current residences. Mark illustrated portraits as illustrations. If the site is ever hosted, keep it unlisted and noindex.

---

## 3. JSON data schema

Canonical data lives in versioned JSON we control. family-chart and Topola see only an adapter output, so we can attach confidence, sources, and privacy flags that those libraries do not model.

Two trees of files:

```
data/private/tree.json      # research original — never copied to the site
public/data/tree.json       # privacy-filtered publish set, generated by a script
public/portraits/{id}.webp  # only portraits approved for the published set
```

The build must fail if `data/private` is referenced from client code, or if a published person contains a forbidden field.

### 3.1 Top-level document

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-11-29T20:55:00Z",
  "title": "The Griffiths family",
  "focusPersonId": "p-ben-griffiths",
  "privacy": {
    "livingPolicy": "minimal",
    "forbiddenFields": ["address", "email", "phone", "currentResidence"]
  },
  "people": [],
  "relationships": [],
  "events": [],
  "sources": [],
  "citations": []
}
```

Use stable string ids (`p-…`, `r-…`, `e-…`, `s-…`, `c-…`). Never key people by name.

### 3.2 Person

```json
{
  "id": "p-example",
  "living": false,
  "privacy": "public",
  "sex": "M",
  "names": [
    {
      "type": "preferred",
      "given": "Jane",
      "surname": "Davies",
      "display": "Jane Davies"
    },
    {
      "type": "birth",
      "given": "Jane",
      "surname": "Evans"
    }
  ],
  "portrait": {
    "src": "portraits/p-example.webp",
    "kind": "illustration",
    "alt": "Illustrated portrait of Jane Davies"
  },
  "prefersEventIds": ["e-birth-jane", "e-death-jane"],
  "notesPublic": "Optional short public biographical note.",
  "researchNotes": "Private. Strip from the published file."
}
```

| Field | Rules |
| --- | --- |
| `living` | Explicit. If omitted, infer living when there is no death event and birth is after 1926 (100-year rule, same idea as WikiTree). Prefer explicit. |
| `privacy` | `public` (deceased, publishable), `minimal` (living or sensitive), `hidden` (omit from the published tree entirely). |
| `sex` | `M`, `F`, `X`, or `U`. family-chart currently expects `M` or `F` for layout; map `X`/`U` in the adapter (pick a neutral card style). |
| `names` | One `preferred` name required. Support `birth`, `married`, `also_known_as`. |
| `portrait.kind` | `photograph` or `illustration`. Generated images are always `illustration`. |
| `researchNotes` | Research-only; must not appear in `public/data/tree.json`. |

Do not put birth/death dates on the person object itself. They are events, cited and confidence-rated independently.

### 3.3 Relationship

Relationships are first-class, so a marriage or a parent link can have its own dates, sources, and confidence.

```json
{
  "id": "r-jane-parents",
  "type": "parent_child",
  "participants": [
    { "personId": "p-father", "role": "father" },
    { "personId": "p-mother", "role": "mother" },
    { "personId": "p-jane", "role": "child" }
  ],
  "kind": "biological",
  "preferredDisplay": true,
  "confidence": "index_match",
  "confidenceReason": "Named as daughter in the 1891 census; birth certificate not yet seen.",
  "eventIds": ["e-birth-jane"],
  "citationIds": ["c-1891-census-jane"]
}
```

```json
{
  "id": "r-jane-marriage",
  "type": "partnership",
  "participants": [
    { "personId": "p-jane", "role": "partner" },
    { "personId": "p-spouse", "role": "partner" }
  ],
  "kind": "marriage",
  "confidence": "proven_certificate",
  "eventIds": ["e-marriage-jane"],
  "citationIds": ["c-marriage-cert-1902"]
}
```

| Field | Values |
| --- | --- |
| `type` | `parent_child` or `partnership` |
| `kind` (parent_child) | `biological`, `adoptive`, `step`, `foster`, `guardian`, `unknown` |
| `kind` (partnership) | `marriage`, `civil_partnership`, `partner`, `separated`, `unknown` |
| `preferredDisplay` | Which parent set to show in the main pedigree when there are two (Geni's radio button for multiple parent sets) |
| `confidence` | `proven_certificate` \| `index_match` \| `possible` \| `disputed` |

Partnerships must be reciprocal in the adapter output. Parent and child links must be written on both sides when mapping to family-chart (`rels.parents` / `rels.children` / `rels.spouses`).

### 3.4 Event

```json
{
  "id": "e-birth-jane",
  "type": "birth",
  "personIds": ["p-jane"],
  "date": {
    "original": "12 March 1874",
    "iso": "1874-03-12",
    "qualifier": "exact"
  },
  "place": {
    "display": "Swansea, Glamorgan, Wales",
    "historicCounty": "Glamorgan",
    "country": "Wales"
  },
  "confidence": "proven_certificate",
  "citationIds": ["c-birth-cert-1874"],
  "privacy": "public"
}
```

`type` includes at least `birth`, `baptism`, `marriage`, `death`, `burial`, `census`, `occupation`, `immigration`, `military`, `other`.

`date.qualifier`: `exact`, `about`, `before`, `after`, `between`, `unknown`. For `between`, use `isoStart` and `isoEnd` instead of `iso`.

`place` may include a historic place name and a rough region. It must **not** include a street address, postcode of a current home, or a map pin that identifies a living person's residence. Historical registration-district or parish names for deceased people are fine.

### 3.5 Source and citation

A source is the work (a certificate, a register, a book). A citation is the use of that source for a particular claim.

```json
{
  "id": "s-gro-birth-1874",
  "kind": "civil_certificate",
  "title": "Birth certificate of Jane Evans",
  "creator": "General Register Office",
  "place": "Swansea, Glamorgan",
  "date": "1874",
  "url": null,
  "notesPublic": null
}
```

```json
{
  "id": "c-birth-cert-1874",
  "sourceId": "s-gro-birth-1874",
  "claim": "Birth date and parents as registered.",
  "detail": "GRO reference …",
  "confidence": "proven_certificate",
  "accessed": "2026-11-01"
}
```

`source.kind` examples: `civil_certificate`, `parish_register`, `index`, `census`, `probate`, `newspaper`, `book`, `oral_history`, `dna`, `other`. An `index` source should not be used to justify `proven_certificate`.

### 3.6 Confidence enum (canonical)

```ts
type Confidence = "proven_certificate" | "index_match" | "possible" | "disputed";
```

Attach `confidence` (and optional `confidenceReason`) to relationships, events, and citations. Do not attach a single confidence to a person.

### 3.7 Adapter to family-chart

Published people map to:

```js
{
  id: person.id,
  data: {
    gender: adapterGender(person.sex), // family-chart requires "M" or "F"
    "first name": given,
    "last name": surname,
    birthday: living ? "" : year(birthEvent),
    avatar: person.portrait?.src ?? "",
    living: person.living,
    confidenceSummary: worstRelationshipConfidence(person) // for badge only
  },
  rels: {
    parents: [...],
    spouses: [...],
    children: [...]
  }
}
```

Edge stroke comes from the relationship's `confidence`, not from the person. The adapter is one-way: the site does not edit the research JSON in the browser.

### 3.8 Privacy rules (normative)

The published site and `public/data/tree.json` must follow all of these:

1. **Never publish** street addresses, postcodes of residences, email addresses, phone numbers, national identifiers, or any field named `address`, `email`, `phone`, `currentResidence`, or similar. These fields are forbidden even for deceased people.
2. **Living people are minimal.** Publish at most: id, preferred given name (or the label “Living”), sex if needed for layout, relationship links, and `living: true`. Do not publish exact birth dates, birth places, portraits, occupations, notes, or middle names unless Ben has explicitly approved that person for a fuller card. Surnames for living people may be omitted or reduced to a family branch label.
3. **Assume living** if `living` is absent and there is no death/burial event and the birth is less than 100 years before the publish date.
4. **Hidden people** (`privacy: "hidden"`) are dropped from the published file. Dangling relationships to them are dropped too.
5. **`researchNotes` and any `privacy: "private"` event** are stripped by the publish script.
6. **Portraits of living people** are off by default. Generated illustrations of living people are also off by default.
7. **Generated portraits of deceased people** are allowed when labelled as illustrations.
8. The client application must not contain a second, unfiltered copy of the tree. Unit-test the publish script for forbidden keys and for a living person with a birth date leaking through.
9. If the site is hosted, it stays unlisted and noindex until Ben says otherwise. This is a family site, not a public tree like WikiTree.

---

## 4. Library comparison (research notes)

Dates and versions were checked on 29 November 2026. Re-check licences and latest versions at build time.

### 4.1 Consumer sites (UX only — we are not embedding them)

| Site | Views and interaction worth stealing | Notes |
| --- | --- | --- |
| **Ancestry** | Horizontal (direct line), vertical (everyone), fan up to 7 generations, map of historical events; person cards; hint badges | Map and advanced fan filters are Pro Tools features; we can still offer a simple historical-place map later |
| **MyHeritage** | Family (cards + lines + zoom), Pedigree, List with filters, Fan for spotting gaps; ancestor lifespan timeline that surfaces date inconsistencies | Timeline and list are high-value and straightforward to build |
| **FamilySearch** | Landscape, Portrait, Fan (7 generations, source/photo/story counts), Descendancy, First Ancestor; summary card on click; icons for research issues | Portrait view cannot show multiple spouses — our family view must |
| **Geni** | Standard, pedigree, interactive fan (4–7 gens, generation slider, side panel, print PDF); cycle marker (×2); radio button for multiple parent sets; works on mobile | Multiple-parent-set switch and cycle highlight should be in v1 or v1.1 |
| **WikiTree** | Living-people rules (invite, else anonymous placeholder; 100-year assumption); sources and certainty on facts and relationships; DNA-confirmed as a distinct claim | Borrow the privacy ethic and per-fact certainty, not the collaborative wiki model |
| **Leaves** | Focus-person tree, ancestor fan, descendant sun, network view, calendar / lifespan / Lexis; assessments such as Supported / Disputed rather than a single person score | Strong model for “a tidy diagram can still be uncertain research” |

### 4.2 Libraries

#### family-chart (donatso) — **recommended pedigree engine**

- **Licence:** MIT on GitHub `LICENSE.txt`; npm metadata for 0.9.0 currently says ISC. Verify the installed package.
- **Maintenance:** npm `family-chart@0.9.0`, last publish **21 October 2025**. ~8k weekly downloads. GitHub: [donatso/family-chart](https://github.com/donatso/family-chart). Not as hot as xyflow, but purpose-built and documented.
- **Stack / bundle:** TypeScript, framework-agnostic (React, Vue, Angular, Svelte, vanilla), depends on **d3 v7**. Acceptable size for a static family site.
- **Pedigree model:** First-class `rels.parents` (one or two), `rels.spouses` (multiple; remarriage supported), `rels.children`. Bidirectional links required. Demos include “Son With 2 Spouses”, “Father With 2 Wives And Children”, step-siblings, uncles/aunts.
- **Animation:** Zoom, pan, `updateTree({ transition_cascade: true })`, HTML or SVG cards. Good enough to be the main canvas.
- **Demos:** [Documentation / examples](https://donatso.github.io/family-chart-doc/), [library homepage](https://donatso.github.io/family-chart/), [data format](https://github.com/donatso/family-chart/blob/master/docs/data-format.md), [premium playground demos](https://donatso.github.io/family-chart-premium/playground/demos/index.html) (useful as animation reference even if we stay on the free package).
- **Premium:** [donatso/family-chart-premium](https://github.com/donatso/family-chart-premium) — kinship engine, filtering, advanced cards. Free for personal/hobby; commercial use needs a licence from donatso.dev@gmail.com. Not required for v1.

#### Topola — **recommended fan / hourglass / relatives charts**

- **Licence:** Apache License 2.0.
- **Maintenance:** npm `topola@3.12.0`, published **19 November 2026** (about ten days before this brief). Actively maintained.
- **Stack:** TypeScript, D3 SVG. `npm i topola`.
- **Pedigree model:** Genealogy-native (GEDCOM in the browser). Chart types: ancestors, descendants, hourglass, relatives (ancestors plus their descendants), and a “fancy” chart.
- **Animation:** Official StackBlitz “Animations” example; fine for view switches.
- **Demos:** [Topola Genealogy Viewer](https://pewu.github.io/topola-viewer/), [upload a GEDCOM](https://pewu.github.io/topola/upload), GitHub [PeWu/topola](https://github.com/PeWu/topola). Also usable as a Webtrees add-on, which we do not need.

#### BALKAN FamilyTreeJS — **not recommended (licence)**

- **Licence:** Proprietary. 30-day trial (max 200 nodes, no production use). Professional: one production domain; Premium: unlimited domains + source; Enterprise: redistribution. Official pricing page still showed Professional **$599**; a BALKAN blog announced **€495 / €1,895 / €4,995**. One year of updates/support, perpetual use of the version you bought.
- **Maintenance:** Actively developed (npm `@balkangraph/familytree.js`; a version list around **1.9.51, August 2026** was reported by secondary sources — confirm on npm at build time).
- **Stack:** Vanilla JS + TypeScript declarations, SVG, no required runtime dependency. `npm i @balkangraph/familytree.js`.
- **Pedigree model:** Excellent. `mid`, `fid`, `pids` (partners). Search, edit forms, expand/collapse, lazy load, export, eight orientations.
- **Animation:** Among the smoothest in this survey (expand/collapse, pan/zoom with configurable smoothness).
- **Demos:** [Demos index](https://balkan.app/FamilyTreeJS/Demos), [Royal family](https://balkan.app/FamilyTreeJS/Demos/royal-family-tree), [EULA](https://balkan.app/FamilyTreeJS/Legal/EULA), [Pricing](https://balkan.app/FamilyTreeJS/Pricing).
- **Decision:** Steal interaction ideas; do not depend on this package for a personal static site.

#### dTree (ErikGartner) — **not recommended (unmaintained)**

- **Licence:** MIT.
- **Maintenance:** `d3-dtree@2.4.1`, released **24 April 2020**. npm “updated” date 14 June 2022 is not a feature release. Depends on **D3 v4** and lodash. ~155 weekly downloads.
- **Pedigree model:** Nested `marriages[].spouse` + `children`; genuinely multi-parent, not a single-parent hierarchy.
- **Animation:** Zoom helpers (`zoomToNode`, `zoomToFit`) with durations.
- **Demos:** [Treehouse demo](https://treehouse.gartner.io/ErikGartner/58e58be650453b6d49d7), GitHub [ErikGartner/dTree](https://github.com/ErikGartner/dTree).
- **Decision:** Historically important; do not build on it.

#### Topola's cousins / newer OSS

- **Ekmansoft/family-tree-framework** — MIT, GEDCOM-oriented React/TS work, multiple-marriage layout, collision detection. Does not appear as a mature npm library. Worth a read if family-chart layout struggles; not the foundation.
- **entitree-flex** — layout algorithm that accepts multiple parents; sometimes paired with React Flow. A fallback layout, not a product UI.
- Small examples such as `harrykhh/react-flow-family-tree` or memoirlabs/tree are references only.

#### @xyflow/react (React Flow) — **fallback canvas**

- **Licence:** MIT (Pro/sponsorship is optional for commercial organisations).
- **Maintenance:** `@xyflow/react@13.0.3`, published **23 November 2026**. Very active. Peer: React >= 18.
- **Stack:** React + TypeScript, zoom/pan via d3-zoom, MiniMap, Controls, custom nodes and edges.
- **Pedigree model:** None. We would implement nodes, partner groups, and a multi-parent layout ourselves.
- **Animation:** Best-in-class viewport interaction; layout animation is our problem.
- **Demos:** [https://reactflow.dev](https://reactflow.dev), Entitree Flex layout example in their “what's new” notes (June 2024).
- **Decision:** Fallback if family-chart cannot style confidence lines or HTML cards the way we need. Not the first engine.

#### GoJS — **not recommended (cost / watermark)**

- **Licence:** Commercial (individual licence advertised around **$3,995**, team and enterprise higher). Personal non-commercial learning/hobby use is free **with a watermark**; set `go.Diagram.licenseKey = "non-commercial"` before creating the first `Diagram`.
- **Maintenance:** Actively maintained (Northwoods; current `latest` docs and changelog).
- **Pedigree model:** No genealogy semantics; excellent samples for family trees and genograms if you model links yourself.
- **Animation:** Excellent.
- **Demos:** [Family tree](https://gojs.net/latest/samples/familyTree), [Genogram](https://gojs.net/latest/samples/genogram), [Pricing](https://gojs.net/latest/pricing).
- **Decision:** Use the samples as UX reference only.

#### Cytoscape.js — **optional later network view**

- **Licence:** MIT.
- **Maintenance:** `cytoscape@3.35.0`, published **10 November 2026**. Very active (University of Toronto / Bioinformatics).
- **Stack:** Vanilla JS, typings available, canvas/WebGL rendering for large graphs.
- **Pedigree model:** General directed graph. Fine for “show every connection” ; poor default for a classic pedigree.
- **Animation:** Good graph animation and zoom/pan; layout is force/cose/dagre-style, not family-chart style.
- **Demos:** [https://js.cytoscape.org](https://js.cytoscape.org).
- **Decision:** Optional third view, not v1.

#### d3-hierarchy / d3-zoom — **primitives only**

- **Licence:** ISC (d3).
- **Maintenance:** `d3-hierarchy@3.1.3`, `d3-zoom@3.0.1`; d3 v7 is what family-chart already uses.
- **Pedigree model:** Strict single-parent trees and clusters. Cannot express two parents or spouses.
- **Use:** Building our own fan chart or a custom timeline axis if Topola's fan is awkward to theme. Not a standalone engine.

#### Treant.js

Legacy Raphael/jQuery tree charts. npm may still say MIT, but the release history is old. Do not use.

### 4.3 Animation and mobile, summarised

For *smooth zoom and pan*, family-chart, FamilyTreeJS, React Flow, GoJS, Cytoscape, and Topola all qualify. For *expanding family branches with two parents and several spouses*, only family-chart, FamilyTreeJS, Topola, dTree, and a custom React Flow layout are honest fits. Combining **family-chart (family view)** + **Topola or a small custom d3 fan** + **a custom timeline** covers the brief without a commercial licence.

---

## 5. Claude Code — skills, plugins, and exact command

### 5.1 `--advisor` is a real flag

It is documented in Anthropic's official CLI reference and advisor pages (checked 29 November 2026):

- CLI reference: [https://code.claude.com/docs/en/cli-reference.md](https://code.claude.com/docs/en/cli-reference.md) — flag `--advisor <model>` “Enable the server-side advisor tool for this session… Takes precedence over the `advisorModel` setting.” Example: `claude --advisor opus`. It is **omitted from `claude --help`**, which is expected.
- Advisor guide: [https://code.claude.com/docs/en/advisor.md](https://code.claude.com/docs/en/advisor.md)
- Headless / print mode: [https://code.claude.com/docs/en/headless.md](https://code.claude.com/docs/en/headless.md) — `-p` / `--print` runs one non-interactive session and exits.
- Settings key: `advisorModel` in `~/.claude/settings.json` (persistent). `--advisor` overrides it for one session only and does not rewrite the saved default.

The advisor is **experimental**. Claude (the main model) decides when to consult it — typically before committing to an approach, when stuck, and before declaring a task done. You can also say in the prompt: “consult the advisor before you continue.” Each consultation is billed at the advisor model's rates (or counts against a subscription). Official recommended pairing for this kind of work: **Sonnet as main, Opus as advisor**.

It is **not** the same thing as **`opusplan`**. `opusplan` is a plan-mode setting: Opus (when allowed) plans, then the session switches to Sonnet to implement. The advisor stays attached during implementation and is consulted at decision points. For this build, use **`--model sonnet --advisor opus`**, not opusplan, unless an interactive planning pass is wanted first.

Constraints to respect on Ben's PC:

- Advisor requires the Anthropic API (or Anthropic-managed Claude Platform on AWS / Claude Models on Google Cloud, with a recent CLI). It is **not** available on Amazon Bedrock, Google Cloud's Agent Platform, or Microsoft Foundry.
- Do not set `CLAUDE_CODE_DISABLE_ADVISOR_TOOL=1` or `DISABLE_TELEMETRY` for this run; either can silently disable the advisor.
- Aliases `sonnet` and `opus` resolve to the CLI's current default in each family (as of late 2026 this is typically Sonnet 5.5 and Opus 5.5). Pin full ids only if you need reproducibility: e.g. `--model claude-sonnet-5-5 --advisor claude-opus-5-5`.
- Check `claude --version` first. Current advisor docs assume a recent 2.1.x client; update with `claude update` if the flag is rejected.
- Do **not** use `--bare` for this build. Bare mode skips skills, plugins, and `CLAUDE.md`, which we want loaded.

### 5.2 Plugins and skills to install

Install from the official marketplace `claude-plugins-official` (usually auto-added on first interactive `claude` start). Headless install from a shell:

```bash
claude plugin install frontend-design@claude-plugins-official --scope project -y
claude plugin install feature-dev@claude-plugins-official --scope project -y
claude plugin install modern-web-guidance@claude-plugins-official --scope project -y
```

If `-y` is rejected on that CLI version, run the same commands without `-y` once in an interactive session and choose **project** scope, so `.claude/settings.json` records them for the repo.

| Plugin | Why |
| --- | --- |
| **frontend-design** | Anthropic's official UI skill. Forces a distinctive typographic and motion direction and avoids generic “AI app” chrome. Activates automatically on frontend work. [Marketplace](https://claude.com/marketplace/plugins/frontend-design) |
| **feature-dev** | Official 7-phase feature workflow (explore, clarify, architect, implement, review). Useful if the build is kicked off interactively with `/feature-dev`. [Marketplace](https://claude.com/marketplace/plugins/feature-dev) |
| **modern-web-guidance** | Chrome-team guidance for current Web platform patterns (View Transitions, popovers, scroll, accessibility, performance). Ask it to be consulted for motion and mobile. [Marketplace](https://claude.com/marketplace/plugins/modern-web-guidance) |

Optional, not required: `code-review` or `code-simplifier` after the first passing build; Playwright plugin only if we add e2e later. Do not add Figma or Context7 unless Ben already uses them.

Also add a short project `CLAUDE.md` in the site repo that points at this brief, the privacy rules, and “consult the advisor before choosing architecture and before declaring done.”

### 5.3 Exact headless command

Run on **Bens-PC** only in Phase 2 (not during this research phase), from the site project directory, after the plugins are installed and this brief is copied into the repo (for example `design-brief.md`).

```bash
claude --version

claude -p --model sonnet --advisor opus \
  --permission-mode acceptEdits \
  --allowedTools "Read,Edit,Write,Glob,Grep,Bash,Skill,WebFetch,WebSearch,NotebookEdit" \
  --append-system-prompt "You are building a static Vite + React + TypeScript family tree website for Ben Griffiths. Follow design-brief.md strictly. Use family-chart for the pedigree canvas and custom React UI for search, person drawers, confidence badges, timeline, fan chart, and list/generation views. Consult the advisor before choosing architecture and again before declaring the work complete. Use the frontend-design skill for visual design and modern-web-guidance for motion, accessibility, and mobile. Do not invent private facts. Never include addresses, emails, phone numbers, or current residences. Living people must be minimal. Label generated portraits as illustrations. Confidence levels are proven_certificate, index_match, and possible, shown as solid vs dashed edges and badges. The site must build with npm run build and open locally with npm run dev or a static server." \
  "Read design-brief.md and build the interactive family tree website it describes. Start with a distinctive design plan, the Vite + React + TypeScript scaffold, the JSON schema and a small anonymised sample dataset, the privacy filter, and a working family view with zoom/pan, person cards, and a detail drawer. Then add search, confidence styling, a timeline view, a fan chart, and a list/generation view. Keep me a short progress log in PROGRESS.md. Stop when npm run build succeeds and the main views are usable on desktop and a narrow mobile viewport."
```

Notes for the operator:

- `-p` is the official headless/print flag (`--print` is the long form). Combine it with `--model` and `--advisor` as above.
- `--permission-mode acceptEdits` lets the agent apply file edits without a prompt; Bash still follows tool allow-lists. Tighten or widen `--allowedTools` to match how Ben's CLI is configured. Prefer this over `--dangerously-skip-permissions` unless Ben has already chosen that for unattended runs on that machine.
- If the session should continue later: capture `session_id` from `--output-format json` and resume with `claude -p --resume "$session_id" --model sonnet --advisor opus "…"`.
- If Claude Code hits its usage limit, fall back to a Cursor cloud agent with the same brief. Do not silently switch mid-command.
- This research phase must **not** run the command, and must **not** touch Ben's machines.

### 5.4 What Phase 2 should deliver (for the next agent)

1. Scaffold the Vite + React + TypeScript app in a dedicated folder (on the box first, or on Bens-PC when that phase starts).
2. Implement the schema, publish-time privacy filter, and a small fictional or already-approved sample so the UI can be developed without leaking vault data.
3. Family view on family-chart with HTML portrait cards, zoom/pan, focus-person recentring, and confidence-styled edges.
4. Person drawer / mobile bottom sheet, search, list/generation view, timeline, fan chart.
5. Distinctive visual design (frontend-design skill): typography and colour taken from family-history material culture, not a purple SaaS dashboard.
6. `npm run build` succeeds; `PROGRESS.md` kept up to date; previews sent to Ben as screenshots or a local URL.

---

## 6. Sources (opened or fetched for this brief)

- family-chart: GitHub, npm 0.9.0, docs and data-format, premium demo playground, MIT licence file
- Topola: GitHub, npm 3.12.0 (19 Nov 2026), viewer and upload demos
- BALKAN FamilyTreeJS: GitHub, EULA, pricing page, evaluation docs, demos, vendor pricing blog
- dTree: npm d3-dtree 2.4.1, GitHub, Treehouse demo
- GoJS: pricing, deployment/hobby licence, family tree and genogram samples
- @xyflow/react: npm 13.0.3 (23 Nov 2026)
- Cytoscape.js: npm 3.35.0 (10 Nov 2026), project site
- d3-hierarchy / d3-zoom documentation
- Ancestry, MyHeritage, FamilySearch, Geni, WikiTree living-people and view documentation; Leaves tree/exploration and confidence model
- Claude Code official docs: CLI reference, advisor, headless, plugin install, settings (`advisorModel`); marketplace pages for frontend-design, feature-dev, modern-web-guidance

Re-verify licences, npm versions, and FamilyTreeJS/GoJS prices immediately before any paid or locked-in decision. This phase made no purchases and ran nothing on Ben's computers.
