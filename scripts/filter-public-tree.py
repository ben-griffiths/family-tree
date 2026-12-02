#!/usr/bin/env python3
"""Build a privacy-filtered public tree.json from the private people.json.

The private source must live outside the git repository (or in a gitignored
folder). Only the filtered output is safe to commit.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tree_integrity import check_people, format_report  # noqa: E402

CONF_MAP = {
    "proven-certificate": "proven_certificate",
    "proven_certificate": "proven_certificate",
    "index-match": "index_match",
    "index_match": "index_match",
    "possible": "possible",
    "disputed": "disputed",
}

# Treat unknown living-status as living when born on or after this year,
# or when no birth year is known and there is no death.
LIVING_CUTOFF_YEAR = 1925

STREET_WORDS = re.compile(
    r"\b(street|road|lane|avenue|close|drive|grove|terrace|row|way|place|crescent|gardens|court|yard)\b",
    re.I,
)
YEAR_RE = re.compile(r"\b((?:18|19|20)\d{2})\b")
FORBIDDEN_PERSON_KEYS = {
    "address",
    "email",
    "phone",
    "mobile",
    "currentResidence",
    "current_residence",
    "postcode",
    "zip",
    "researchNotes",
    "mothers_maiden_name",
}
FORBIDDEN_SUBSTRINGS = ("@", "postcode", "e-mail")

def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def map_confidence(raw: Any) -> str:
    if not raw:
        return "possible"
    key = str(raw).strip().lower()
    return CONF_MAP.get(key, "possible")


def extract_year(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, int):
        return value if 1000 <= value <= 2100 else None
    text = str(value)
    matches = YEAR_RE.findall(text)
    if not matches:
        return None
    return int(matches[0])


def event_year(event: dict | None) -> int | None:
    if not isinstance(event, dict):
        return None
    for key in ("date", "quarter", "year", "iso"):
        year = extract_year(event.get(key))
        if year:
            return year
    return None


def has_death(person: dict) -> bool:
    death = person.get("death")
    if isinstance(death, dict) and any(death.get(k) for k in ("date", "place", "quarter", "year")):
        return True
    if person.get("living") is False and death:
        return True
    return bool(isinstance(death, dict) and death)


def is_public_deceased(person: dict) -> bool:
    if person.get("living") is True:
        return False
    if person.get("living") is False:
        return True
    if has_death(person):
        return True
    birth_year = event_year(person.get("birth") if isinstance(person.get("birth"), dict) else None)
    if birth_year is None:
        return False
    return birth_year < LIVING_CUTOFF_YEAR


def split_name(display: str) -> tuple[str, str, str]:
    display = (display or "").strip()
    if not display:
        return "", "", ""
    parts = display.split()
    if len(parts) == 1:
        return parts[0], "", display
    return " ".join(parts[:-1]), parts[-1], display


def town_level_place(place: Any) -> str | None:
    if not place:
        return None
    text = str(place).strip()
    if not text:
        return None
    if STREET_WORDS.search(text):
        parts = [p.strip() for p in re.split(r",", text) if p.strip()]
        kept = [p for p in parts if not STREET_WORDS.search(p)]
        if kept:
            return ", ".join(kept)
        # If the whole string is a street, drop it rather than publish a street.
        return None
    return text


def iso_from_date(value: Any) -> str | None:
    if not value:
        return None
    text = str(value).strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        return text
    if re.fullmatch(r"\d{4}-\d{2}", text):
        return None
    if re.fullmatch(r"\d{4}", text):
        return None
    # Common vault forms: "Mar 1874", "12 March 1874", "1874 Q2"
    return None


def date_qualifier(event: dict) -> str:
    precision = str(event.get("date_precision") or "").lower()
    mapping = {
        "exact": "exact",
        "about": "about",
        "circa": "about",
        "c.": "about",
        "before": "before",
        "after": "after",
        "between": "between",
        "quarter": "about",
        "year": "about",
    }
    if precision in mapping:
        return mapping[precision]
    if event.get("quarter") and not (event.get("date") and re.search(r"\d{1,2}\s", str(event.get("date")))):
        return "about"
    if event.get("date") and re.fullmatch(r"\d{4}", str(event.get("date")).strip()):
        return "about"
    if event.get("date"):
        return "exact"
    if event.get("quarter"):
        return "about"
    return "unknown"


def sanitise_text(text: Any) -> str | None:
    if not text:
        return None
    s = str(text).strip()
    if not s:
        return None
    # Drop lines that look like contact details.
    lower = s.lower()
    if any(k in lower for k in ("@gmail", "@yahoo", "@hotmail", "phone:", "tel:", "mobile:", "postcode")):
        return None
    return s


def build_person_public(person: dict, deceased: bool) -> dict:
    display = person.get("name") or person.get("full_name") or person["id"]
    given, surname, disp = split_name(display)
    out: dict[str, Any] = {
        "id": person["id"],
        "living": not deceased,
        "privacy": "public" if deceased else "minimal",
        "names": [
            {
                "type": "preferred",
                "given": given,
                "surname": surname if deceased else surname,  # surname kept for tree labels; living partners not expanded in notes
                "display": disp,
            }
        ],
        "generation": person.get("generation"),
        "line": person.get("line"),
        "relationshipToFocus": person.get("relationship_to_ben"),
        "prefersEventIds": [],
    }
    aka = person.get("aka")
    if aka:
        aliases = aka if isinstance(aka, list) else [aka]
        for alt in aliases:
            if not alt:
                continue
            g, s, d = split_name(str(alt))
            out["names"].append({"type": "also_known_as", "given": g, "surname": s, "display": d})
    if deceased:
        occupation = sanitise_text(person.get("occupation"))
        if occupation:
            out["occupation"] = occupation
        tagline = sanitise_text(person.get("tagline"))
        if tagline:
            out["tagline"] = tagline
        icon = sanitise_text(person.get("icon"))
        if icon:
            out["icon"] = icon
        story = sanitise_text(person.get("story"))
        if story:
            # Public story only; raw research notes stay private.
            out["story"] = story
        # Do not copy person["notes"]: those are research to-dos and must not be published.
    return out


def add_event(events: list, citations_out: list, sources_index: dict, person_id: str, event: dict, typ: str) -> str | None:
    if not isinstance(event, dict):
        return None
    date_original = event.get("date") or event.get("quarter")
    if not date_original and not event.get("place") and not event.get("registration_district") and not event.get("detail") and not event.get("summary"):
        return None
    year_hint = event_year(event) or extract_year(event.get("date"))
    if typ in {"birth", "death", "baptism"}:
        eid = f"e-{typ}-{person_id}"
    elif year_hint:
        eid = f"e-{typ}-{year_hint}-{person_id}"
    else:
        eid = f"e-{typ}-{person_id}"
    # Keep event ids unique if the same type occurs more than once in a year.
    existing = {e["id"] for e in events}
    base = eid
    n = 2
    while eid in existing:
        eid = f"{base}-{n}"
        n += 1
    place_display = town_level_place(event.get("place"))
    rec: dict[str, Any] = {
        "id": eid,
        "type": typ,
        "personIds": [person_id],
        "date": {
            "original": str(date_original) if date_original else None,
            "iso": iso_from_date(event.get("date")),
            "qualifier": date_qualifier(event),
        },
        "confidence": map_confidence(event.get("confidence")),
        "citationIds": [],
        "privacy": "public",
    }
    summary = sanitise_text(event.get("detail") or event.get("summary"))
    if summary:
        rec["summary"] = summary
    year = event_year(event)
    if year:
        rec["date"]["year"] = year
    place: dict[str, Any] = {}
    if place_display:
        place["display"] = place_display
    rd = event.get("registration_district")
    if rd and (not place_display or str(rd) not in place_display):
        place["registrationDistrict"] = str(rd)
    if place:
        rec["place"] = place
    # Sources on the event
    for src in event.get("sources") or []:
        cid = add_source_citation(sources_index, citations_out, src, rec["confidence"], person_id, typ)
        if cid:
            rec["citationIds"].append(cid)
    if event.get("index_ref"):
        cid = add_source_citation(
            sources_index,
            citations_out,
            f"Index reference: {event['index_ref']}",
            rec["confidence"],
            person_id,
            typ,
        )
        if cid:
            rec["citationIds"].append(cid)
    events.append(rec)
    return eid


def slug_source(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:60] or "source"


def add_source_citation(
    sources_index: dict,
    citations_out: list,
    source_text: Any,
    confidence: str,
    person_id: str,
    claim: str,
) -> str | None:
    text = sanitise_text(source_text)
    if not text:
        return None
    sid = "s-" + slug_source(text)
    if sid not in sources_index:
        kind = "index"
        lower = text.lower()
        if "certificate" in lower or "gro cert" in lower:
            kind = "civil_certificate"
        elif "parish" in lower or "baptis" in lower:
            kind = "parish_register"
        elif "census" in lower:
            kind = "census"
        elif "probate" in lower or "will" in lower:
            kind = "probate"
        elif "gazette" in lower or "newspaper" in lower:
            kind = "newspaper"
        sources_index[sid] = {
            "id": sid,
            "kind": kind,
            "title": text,
        }
    cid = f"c-{person_id}-{claim}-{sid}"
    # keep citation ids unique
    existing = {c["id"] for c in citations_out}
    base = cid
    n = 2
    while cid in existing:
        cid = f"{base}-{n}"
        n += 1
    citations_out.append(
        {
            "id": cid,
            "sourceId": sid,
            "claim": claim,
            "confidence": confidence,
        }
    )
    return cid


def conflict_mentions_only_deceased(conflict: dict, deceased_ids: set[str], people_by_id: dict) -> bool:
    details = json.dumps(conflict).lower()
    # If it mentions a living person by id slug or display name, drop it.
    for pid, person in people_by_id.items():
        if is_public_deceased(person):
            continue
        tokens = [pid.replace("-", " ")]
        name = (person.get("name") or "").strip()
        if name:
            tokens.append(name.lower())
        for token in tokens:
            if token and token.lower() in details:
                return False
    return True




def norm_place_key(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip().lower())


# Surname-line colours and filters. In-laws are folded into the line they married.
FAMILY_LINE_GROUPS: list[tuple[str, str, tuple[str, ...]]] = [
    ("griffiths", "Griffiths", ("griffiths", "griffith", "griffen", "maskell", "kedge", "chandler", "hillyard", "tenman", "carter", "martin", "gardner", "holmes")),
    ("gigg", "Gigg", ("gigg",)),
    ("jackman", "Jackman", ("jackman",)),
    ("eitel", "Eitel", ("eitel", "tuckerman", "tuckermann", "longthorn", "longthorne", "kirkbright")),
    ("scoulding", "Scoulding", ("scoulding", "skoulding", "matthews", "mathews", "read")),
    ("fruin", "Fruin", ("fruin", "woodrow", "wilkins", "billing", "white", "parker")),
    ("williamson", "Williamson", ("williamson", "rippin")),
]
FAMILY_LINE_BY_SURNAME = {s: (lid, label) for lid, label, surnames in FAMILY_LINE_GROUPS for s in surnames}
NEE_RE = re.compile(r"n[eé]e\s+([A-Za-z][A-Za-z\-']+)", re.I)


def birth_surnames(person: dict) -> list[str]:
    display = (person.get("name") or person.get("full_name") or person.get("id") or "").strip()
    found: list[str] = []
    nee = NEE_RE.search(display)
    if nee:
        found.append(nee.group(1))
    # Drop parenthetical aliases, then take the last word.
    cleaned = re.sub(r"\([^)]*\)", " ", display).strip()
    parts = [p for p in re.split(r"\s+", cleaned) if p and p.lower() not in {"mr", "mrs", "miss", "ms"}]
    if parts:
        found.append(parts[-1].strip(".,"))
    for aka in person.get("aka") or []:
        token = str(aka).strip().split()[-1] if str(aka).strip() else ""
        if token:
            found.append(token.strip(".,"))
    return found


def family_line_for(person: dict) -> tuple[str, str]:
    for raw in birth_surnames(person):
        key = re.sub(r"[^a-z]+", "", raw.lower())
        if key in FAMILY_LINE_BY_SURNAME:
            return FAMILY_LINE_BY_SURNAME[key]
    side = (person.get("line") or "").strip().lower()
    if side == "paternal":
        return "griffiths", "Griffiths"
    if side == "maternal":
        return "other", "Other"
    return "other", "Other"


def index_gazetteer(private: dict) -> dict[str, dict]:
    by_raw: dict[str, dict] = {}
    for rec in private.get("places") or []:
        if not isinstance(rec, dict):
            continue
        if rec.get("lat") is None or rec.get("lon") is None:
            continue
        raw = rec.get("raw") or rec.get("label")
        if not raw:
            continue
        by_raw[norm_place_key(raw)] = rec
        label = rec.get("label")
        if label:
            by_raw.setdefault(norm_place_key(label), rec)
    return by_raw


def public_place(rec: dict) -> dict:
    out = {
        "id": rec["id"],
        "label": rec.get("label") or rec.get("raw"),
        "lat": float(rec["lat"]),
        "lon": float(rec["lon"]),
        "precision": rec.get("precision") or "town",
        "approximate": bool(rec.get("approximate")),
    }
    return out


MAP_POINT_TYPES = {
    "birth", "death", "baptism", "marriage", "census", "military",
    "residence", "probate", "burial", "emigration", "immigration",
}


def build_map(tree: dict, private: dict, deceased_ids: set[str]) -> dict:
    """Town-level map records for public-deceased people only."""
    gazetteer = index_gazetteer(private)
    people_by_id = {p["id"]: p for p in (private.get("people") or [])}
    used_places: dict[str, dict] = {}
    points: list[dict] = []
    lines_used: dict[str, str] = {}

    def resolve(*candidates: Any) -> dict | None:
        for cand in candidates:
            if not cand:
                continue
            rec = gazetteer.get(norm_place_key(town_level_place(cand) or cand))
            if rec:
                return rec
        return None

    def line_of(pid: str) -> tuple[str, str]:
        person = people_by_id.get(pid) or {}
        lid, label = family_line_for(person)
        lines_used[lid] = label
        return lid, label

    for event in tree.get("events") or []:
        pids = [pid for pid in (event.get("personIds") or []) if pid in deceased_ids]
        if not pids or any(pid not in deceased_ids for pid in (event.get("personIds") or [])):
            # Skip anything that touches a living or name-only person.
            if any(pid not in deceased_ids for pid in (event.get("personIds") or [])):
                continue
            if not pids:
                continue
        place_info = event.get("place") or {}
        rec = resolve(place_info.get("display"), place_info.get("registrationDistrict"))
        if not rec:
            continue
        typ = str(event.get("type") or "other")
        if typ not in MAP_POINT_TYPES:
            typ = "other"
        year = (event.get("date") or {}).get("year")
        used_places[rec["id"]] = public_place(rec)
        if isinstance(event.get("place"), dict):
            event["place"]["placeId"] = rec["id"]
            if rec.get("approximate"):
                event["place"]["approximate"] = True
        for pid in pids:
            lid, _label = line_of(pid)
            points.append({
                "id": f"mp-{event['id']}-{pid}",
                "personId": pid,
                "eventId": event["id"],
                "type": typ,
                "year": year,
                "placeId": rec["id"],
                "line": lid,
            })

    # Life-move arcs: consecutive distinct places in a person's dated events.
    # Canonicalise coincident pins (aliases such as Yarmouth / Great Yarmouth)
    # and skip very short "moves" that are really the same parish or an
    # approximate district centre sitting on top of the town.
    canonical = _canonical_place_ids(used_places)
    if canonical:
        for pid, cid in canonical.items():
            if pid != cid and pid in used_places:
                del used_places[pid]
        for pt in points:
            pt["placeId"] = canonical.get(pt["placeId"], pt["placeId"])
            pt["approximate"] = bool(used_places.get(pt["placeId"], {}).get("approximate")) or bool(pt.get("approximate"))
        for event in tree.get("events") or []:
            place = event.get("place")
            if isinstance(place, dict) and place.get("placeId") in canonical:
                place["placeId"] = canonical[place["placeId"]]

    arcs: list[dict] = []
    by_person: dict[str, list[dict]] = {}
    for pt in points:
        if pt.get("year"):
            by_person.setdefault(pt["personId"], []).append(pt)
    for pid, pts in by_person.items():
        pts = sorted(pts, key=lambda p: (p["year"], p["type"] != "birth", p["id"]))
        previous = None
        for pt in pts:
            if previous and previous["placeId"] != pt["placeId"]:
                if _is_meaningful_move(used_places.get(previous["placeId"]), used_places.get(pt["placeId"])):
                    arcs.append({
                        "id": f"ma-life-{previous['id']}-{pt['id']}",
                        "kind": "life",
                        "personId": pid,
                        "fromPlaceId": previous["placeId"],
                        "toPlaceId": pt["placeId"],
                        "fromYear": previous["year"],
                        "year": pt["year"],
                        "line": pt["line"],
                    })
            previous = pt

    # Generational arcs: parent's birthplace to child's birthplace.
    birth_point = {}
    for pt in points:
        if pt["type"] == "birth":
            birth_point.setdefault(pt["personId"], pt)
    for rel in tree.get("relationships") or []:
        if rel.get("type") != "parent_child":
            continue
        parent_id = next((p["personId"] for p in rel.get("participants") or [] if p.get("role") == "parent"), None)
        child_id = next((p["personId"] for p in rel.get("participants") or [] if p.get("role") == "child"), None)
        if parent_id not in deceased_ids or child_id not in deceased_ids:
            continue
        src = birth_point.get(parent_id)
        dst = birth_point.get(child_id)
        if not src or not dst or src["placeId"] == dst["placeId"]:
            continue
        if not dst.get("year"):
            continue
        if not _is_meaningful_move(used_places.get(src["placeId"]), used_places.get(dst["placeId"])):
            continue
        lid, _ = line_of(child_id)
        arcs.append({
            "id": f"ma-gen-{parent_id}-{child_id}",
            "kind": "generation",
            "personId": child_id,
            "fromPersonId": parent_id,
            "fromPlaceId": src["placeId"],
            "toPlaceId": dst["placeId"],
            "fromYear": src.get("year"),
            "year": dst["year"],
            "line": lid,
        })

    ordered = []
    seen = set()
    for lid, label, _surnames in FAMILY_LINE_GROUPS:
        if lid in lines_used:
            ordered.append({"id": lid, "label": label})
            seen.add(lid)
    for lid, label in sorted(lines_used.items(), key=lambda x: x[1]):
        if lid not in seen:
            ordered.append({"id": lid, "label": label})

    return {
        "attribution": "Map data © OpenStreetMap contributors, style © OpenFreeMap.",
        "yearStart": 1750,
        "yearEnd": 2000,
        "lines": ordered,
        "places": sorted(used_places.values(), key=lambda p: p["label"]),
        "points": points,
        "arcs": arcs,
    }


def _haversine_km(a: dict, b: dict) -> float:
    from math import radians, sin, cos, sqrt, atan2
    lat1, lon1 = radians(float(a["lat"])), radians(float(a["lon"]))
    lat2, lon2 = radians(float(b["lat"])), radians(float(b["lon"]))
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    h = sin(dlat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(dlon / 2) ** 2
    return 6371.0 * 2 * atan2(sqrt(h), sqrt(1 - h))


def _canonical_place_ids(places: dict[str, dict]) -> dict[str, str]:
    """Map place ids that sit on the same pin to a preferred id."""
    items = list(places.values())
    # Union-find by nearly identical coordinates (about 80 metres).
    parent = {p["id"]: p["id"] for p in items}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for i, a in enumerate(items):
        for b in items[i + 1 :]:
            if abs(a["lat"] - b["lat"]) < 0.0008 and abs(a["lon"] - b["lon"]) < 0.0008:
                union(a["id"], b["id"])
            elif _haversine_km(a, b) < 0.25:
                union(a["id"], b["id"])

    groups: dict[str, list[dict]] = {}
    for p in items:
        groups.setdefault(find(p["id"]), []).append(p)

    canonical: dict[str, str] = {}
    rank = {"parish": 0, "town": 1, "district": 2, "country": 3}
    for members in groups.values():
        members = sorted(
            members,
            key=lambda p: (
                int(p.get("approximate") or 0),
                rank.get(p.get("precision") or "town", 9),
                -len(p.get("label") or ""),
                p["id"],
            ),
        )
        winner = members[0]["id"]
        for m in members:
            canonical[m["id"]] = winner
    return canonical


def _is_meaningful_move(a: dict | None, b: dict | None) -> bool:
    if not a or not b:
        return False
    if a["id"] == b["id"]:
        return False
    dist = _haversine_km(a, b)
    if dist < 8:
        # Neighbouring hamlets or a district centre sitting on the town.
        return False
    coarse = {"district", "country"}
    if (a.get("precision") in coarse and a.get("approximate")) or (b.get("precision") in coarse and b.get("approximate")):
        # Ignore "Great Bedwyn -> Wiltshire" where Wiltshire is only a county pin.
        # Keep long journeys such as Germany (country, approximate) to York.
        if dist < 50:
            return False
    return True



def apply_site_settings(tree: dict) -> None:
    """Merge site-only settings from a file that stays outside this repository.

    The feedback address belongs in the encrypted payload, never hardcoded here.
    """
    here = Path(__file__).resolve()
    candidates = [
        here.parents[2] / "family-tree-private" / "site.json",
        here.parents[1].parent / "family-tree-private" / "site.json",
    ]
    seen = set()
    for path in candidates:
        try:
            path = path.resolve()
        except OSError:
            continue
        if path in seen or not path.is_file():
            continue
        seen.add(path)
        try:
            site = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        email = site.get("feedbackEmail") if isinstance(site, dict) else None
        if isinstance(email, str) and "@" in email.strip() and "." in email:
            tree["feedbackEmail"] = email.strip()
        return


def build(private: dict, now: datetime) -> dict:
    people_in = private["people"]
    people_by_id = {p["id"]: p for p in people_in}
    deceased_ids = {p["id"] for p in people_in if is_public_deceased(p)}

    events: list[dict] = []
    citations: list[dict] = []
    sources_index: dict[str, dict] = {}
    people_out: list[dict] = []

    for person in people_in:
        deceased = person["id"] in deceased_ids
        rec = build_person_public(person, deceased)
        if deceased:
            for typ, key in (("birth", "birth"), ("death", "death"), ("baptism", "baptism")):
                ev = person.get(key)
                if isinstance(ev, dict):
                    eid = add_event(events, citations, sources_index, person["id"], ev, typ)
                    if eid:
                        rec["prefersEventIds"].append(eid)
            for ev in person.get("life_events") or []:
                if not isinstance(ev, dict):
                    continue
                typ = str(ev.get("type") or "other")
                eid = add_event(events, citations, sources_index, person["id"], ev, typ)
                if eid:
                    rec["prefersEventIds"].append(eid)
            for src in person.get("sources") or []:
                add_source_citation(
                    sources_index,
                    citations,
                    src,
                    map_confidence(person.get("confidence")),
                    person["id"],
                    "person",
                )
        else:
            # Living and unknown-status people stay name-only, plus a birth year
            # when one is already recorded privately. Never publish the day,
            # month, place, notes, or sources of a living birth.
            ev = person.get("birth")
            year = None
            if isinstance(ev, dict):
                year = event_year(ev) or extract_year(ev.get("date")) or extract_year(ev.get("quarter"))
            if year:
                eid = f"e-birth-{person['id']}"
                events.append(
                    {
                        "id": eid,
                        "type": "birth",
                        "personIds": [person["id"]],
                        "date": {
                            "original": str(year),
                            "iso": str(year),
                            "year": year,
                            "qualifier": "exact",
                        },
                        "confidence": map_confidence(ev.get("confidence") if isinstance(ev, dict) else None),
                        "citationIds": [],
                        "privacy": "year_only",
                    }
                )
                rec["prefersEventIds"].append(eid)
        people_out.append(rec)

    # Relationships
    relationships: list[dict] = []
    seen_parent_child: set[tuple[str, str]] = set()
    seen_partnership: set[tuple[str, str]] = set()

    def add_parent_child(parent_id: str, child_id: str, confidence: str, reason: str | None = None) -> None:
        if not parent_id or not child_id:
            return
        if parent_id not in people_by_id or child_id not in people_by_id:
            return
        key = (parent_id, child_id)
        if key in seen_parent_child:
            return
        seen_parent_child.add(key)
        rel: dict[str, Any] = {
            "id": f"r-pc-{parent_id}-{child_id}",
            "type": "parent_child",
            "participants": [
                {"personId": parent_id, "role": "parent"},
                {"personId": child_id, "role": "child"},
            ],
            "kind": "biological",
            "preferredDisplay": True,
            "confidence": map_confidence(confidence),
        }
        if reason:
            rel["confidenceReason"] = reason
        # Only attach event ids / citations when the child is deceased
        relationships.append(rel)

    for person in people_in:
        child_id = person["id"]
        conf = person.get("confidence") or "possible"
        for parent_id in person.get("parents") or []:
            if isinstance(parent_id, dict):
                parent_id = parent_id.get("id")
            add_parent_child(str(parent_id), child_id, conf)
        for child in person.get("children") or []:
            if isinstance(child, dict):
                child = child.get("id")
            add_parent_child(person["id"], str(child), conf)
        for step in person.get("stepchildren") or []:
            if isinstance(step, dict):
                step = step.get("id")
            if not step:
                continue
            key = (person["id"], str(step))
            if key in seen_parent_child:
                continue
            seen_parent_child.add(key)
            relationships.append(
                {
                    "id": f"r-st-{person['id']}-{step}",
                    "type": "parent_child",
                    "participants": [
                        {"personId": person["id"], "role": "parent"},
                        {"personId": str(step), "role": "child"},
                    ],
                    "kind": "step",
                    "preferredDisplay": False,
                    "confidence": map_confidence(conf),
                }
            )
        for partner in person.get("partners") or []:
            if isinstance(partner, str):
                partner = {"id": partner}
            pid = partner.get("id")
            if not pid or pid not in people_by_id:
                # Skip partners who are not people in the tree, to avoid leaking a surname-only string.
                continue
            a, b = sorted([person["id"], pid])
            key = (a, b)
            if key in seen_partnership:
                continue
            seen_partnership.add(key)
            kind = "marriage" if partner.get("married") else (partner.get("type") or "partner")
            if kind in ("spouse", "wife", "husband", "married"):
                kind = "marriage"
            if kind in ("former-partner", "former_partner", "ex-partner", "ex"):
                kind = "separated"
            rel: dict[str, Any] = {
                "id": f"r-ps-{a}-{b}",
                "type": "partnership",
                "participants": [
                    {"personId": a, "role": "partner"},
                    {"personId": b, "role": "partner"},
                ],
                "kind": kind if kind in {"marriage", "civil_partnership", "partner", "separated", "unknown"} else "partner",
                "confidence": map_confidence(partner.get("confidence") or conf),
            }
            # Partnership dates/places only if BOTH people are deceased
            both_deceased = a in deceased_ids and b in deceased_ids
            if both_deceased:
                ev = {
                    "date": partner.get("date"),
                    "place": partner.get("place"),
                    "confidence": partner.get("confidence") or conf,
                    "index_ref": partner.get("index_ref"),
                    "sources": [],
                }
                if ev.get("date") or ev.get("place"):
                    typ = "marriage" if rel["kind"] == "marriage" else "other"
                    eid = f"e-{typ}-{a}-{b}"
                    # inline event
                    rec = {
                        "id": eid,
                        "type": typ,
                        "personIds": [a, b],
                        "date": {
                            "original": str(ev["date"]) if ev.get("date") else None,
                            "iso": iso_from_date(ev.get("date")),
                            "qualifier": date_qualifier({"date": ev.get("date")}),
                        },
                        "confidence": map_confidence(ev.get("confidence")),
                        "citationIds": [],
                        "privacy": "public",
                    }
                    year = extract_year(ev.get("date"))
                    if year:
                        rec["date"]["year"] = year
                    place = town_level_place(ev.get("place"))
                    if place:
                        rec["place"] = {"display": place}
                    if ev.get("index_ref"):
                        cid = add_source_citation(
                            sources_index,
                            citations,
                            f"Index reference: {ev['index_ref']}",
                            rec["confidence"],
                            a,
                            typ,
                        )
                        if cid:
                            rec["citationIds"].append(cid)
                    events.append(rec)
                    rel["eventIds"] = [eid]
            relationships.append(rel)

    # Focus person: relationship "self" or line self + generation 0
    focus = None
    for p in people_in:
        rel = (p.get("relationship_to_ben") or "").strip().lower()
        if rel == "self":
            focus = p["id"]
            break
    if not focus:
        for p in people_in:
            if p.get("line") == "self" and p.get("generation") == 0:
                focus = p["id"]
                break

    conflicts_out = []
    for conflict in private.get("conflicts") or []:
        if conflict_mentions_only_deceased(conflict, deceased_ids, people_by_id):
            topic = sanitise_text(conflict.get("topic"))
            details = sanitise_text(conflict.get("details"))
            if topic and details:
                conflicts_out.append({"topic": topic, "details": details})

    title = (private.get("meta") or {}).get("title") or "Family tree"
    tree = {
        "schemaVersion": 1,
        "generatedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "title": title,
        "focusPersonId": focus,
        "privacy": {
            "livingPolicy": "minimal",
            "cutoffYear": LIVING_CUTOFF_YEAR,
            "forbiddenFields": sorted(FORBIDDEN_PERSON_KEYS),
        },
        "people": people_out,
        "relationships": relationships,
        "events": events,
        "sources": list(sources_index.values()),
        "citations": citations,
        "conflicts": conflicts_out,
    }
    tree["map"] = build_map(tree, private, deceased_ids)
    apply_site_settings(tree)
    return tree


def main() -> int:
    parser = argparse.ArgumentParser(description="Filter private people.json into a public tree.json")
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--places", type=Path, help="Optional gazetteer JSON if not already on the private survey")
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Exit with an error (and write nothing) if the private data has inconsistent family links",
    )
    args = parser.parse_args()
    private = load_json(args.input)
    # Links recorded on only one side are merged below, which hides mistakes
    # such as a husband given his wife's parents. Report them loudly.
    # npm run privacy-check fails on the errors while they remain.
    issues = check_people(private)
    has_errors = any(i.severity == "error" for i in issues)
    if issues:
        print(format_report(issues, str(args.input)), file=sys.stderr)
        if has_errors and args.strict:
            print("Not writing the public tree (--strict).", file=sys.stderr)
            return 1
        if has_errors:
            print(
                "Writing the public tree anyway; npm run privacy-check (and so npm run build) "
                "will fail until these are fixed in people.json.",
                file=sys.stderr,
            )
    if args.places:
        gaz = load_json(args.places)
        if isinstance(gaz, dict) and "places" in gaz:
            # Gazetteer file wins on ids; do not drop a survey copy if both exist.
            existing = {p.get("raw"): p for p in (private.get("places") or []) if isinstance(p, dict)}
            for rec in gaz["places"]:
                existing[rec.get("raw")] = rec
            private["places"] = list(existing.values())
        elif isinstance(gaz, list):
            private["places"] = gaz
    public = build(private, datetime.now(timezone.utc))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(public, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    living = sum(1 for p in public["people"] if p.get("living"))
    deceased = sum(1 for p in public["people"] if not p.get("living"))
    mmap = public.get("map") or {}
    print(
        f"Wrote {args.output} people={len(public['people'])} living={living} deceased={deceased} "
        f"events={len(public['events'])} relationships={len(public['relationships'])} "
        f"map_places={len(mmap.get('places') or [])} map_points={len(mmap.get('points') or [])} "
        f"map_arcs={len(mmap.get('arcs') or [])}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
