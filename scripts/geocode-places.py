#!/usr/bin/env python3
"""Build a town-level place gazetteer from people.json using Nominatim.

Polite, cached, one request per second, identifying User-Agent.
Historic registration districts and ambiguous names are mapped by hand
and flagged approximate. Results are written to a private places file.
Do not commit the output to the public repository.
"""

from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

UA = "GriffithsWilliamsonFamilyTree-geocoder/1.0 (private family-history gazetteer; cached one-time build)"
NOMINATIM = "https://nominatim.openstreetmap.org/search"
MIN_INTERVAL = 1.1

# Raw place string (lower, stripped) -> gazetteer hints.
# query: what to send Nominatim (None if coords are supplied).
# precision: town | parish | district | country
# approximate: True for district centres and uncertain places.
# countrycodes: Nominatim filter.
MANUAL: dict[str, dict] = {
    "towersey, buckinghamshire": {
        "query": "Towersey, Oxfordshire, England",
        "label": "Towersey, Buckinghamshire",
        "precision": "town",
        "notes": "Historically in Buckinghamshire, now in Oxfordshire. Placed at the village, not a street of the same name in Aylesbury.",
    },
    "greenhow hill / bewerley, yorkshire": {
        "query": "Greenhow, Bewerley, North Yorkshire, England",
        "label": "Greenhow Hill, Yorkshire",
        "precision": "parish",
        "notes": "The Nidderdale hamlet near Bewerley and Pateley Bridge, not Ingleby Greenhow.",
    },
    "greenhow hill area, yorkshire": {
        "query": "Greenhow, Bewerley, North Yorkshire, England",
        "label": "Greenhow Hill, Yorkshire",
        "precision": "parish",
        "approximate": True,
        "notes": "The Nidderdale hamlet near Bewerley and Pateley Bridge, not Ingleby Greenhow.",
    },
    "moorhouses, greenhow hill": {
        "query": "Greenhow, Bewerley, North Yorkshire, England",
        "label": "Moorhouses, Greenhow Hill",
        "precision": "parish",
        "approximate": True,
        "notes": "A locality at Greenhow Hill in Nidderdale; placed at the hamlet. Not Ingleby Greenhow.",
    },
    "germany (town unknown)": {
        "label": "Germany (town unknown)",
        "lat": 51.1657,
        "lon": 10.4515,
        "precision": "country",
        "approximate": True,
        "notes": "Hometown not found. Placed at a conventional centre of Germany so the later move to Islington can be drawn.",
    },
    "flegg": {
        "query": "Fleggburgh, Norfolk, England",
        "label": "Flegg, Norfolk",
        "precision": "district",
        "approximate": True,
        "notes": "Former Flegg registration district. Placed at Fleggburgh, a parish in the old West Flegg hundred.",
    },
    "flegg, norfolk": {
        "query": "Fleggburgh, Norfolk, England",
        "label": "Flegg, Norfolk",
        "precision": "district",
        "approximate": True,
        "notes": "Former Flegg registration district. Placed at Fleggburgh.",
    },
    "hoxne": {
        "query": "Hoxne, Suffolk, England",
        "label": "Hoxne, Suffolk",
        "precision": "district",
        "approximate": True,
        "notes": "Hoxne registration district, placed at Hoxne village.",
    },
    "hartismere": {
        "query": "Eye, Suffolk, England",
        "label": "Hartismere, Suffolk",
        "precision": "district",
        "approximate": True,
        "notes": "Hartismere registration district, historically administered from Eye.",
    },
    "thingoe": {
        "query": "Bury St Edmunds, Suffolk, England",
        "label": "Thingoe, Suffolk",
        "precision": "district",
        "approximate": True,
        "notes": "Thingoe registration district, placed at Bury St Edmunds.",
    },
    "essex south western": {
        "query": "Walthamstow, London, England",
        "label": "Essex South Western",
        "precision": "district",
        "approximate": True,
        "notes": "Essex South Western registration district (Walthamstow, Leyton and neighbouring parishes). Placed at Walthamstow.",
    },
    "hungerford district": {
        "query": "Hungerford, Berkshire, England",
        "label": "Hungerford",
        "precision": "district",
        "approximate": True,
        "notes": "Hungerford registration district, placed at Hungerford.",
    },
    "hungerford": {
        "query": "Hungerford, Berkshire, England",
        "label": "Hungerford",
        "precision": "town",
    },
    "ampthill": {
        "query": "Ampthill, Bedfordshire, England",
        "label": "Ampthill",
        "precision": "district",
        "approximate": True,
        "notes": "Ampthill registration district, placed at Ampthill.",
    },
    "medway": {
        "query": "Rochester, Medway, England",
        "label": "Medway, Kent",
        "precision": "district",
        "approximate": True,
        "notes": "Medway registration district, placed at Rochester.",
    },
    "medway, kent": {
        "query": "Rochester, Medway, England",
        "label": "Medway, Kent",
        "precision": "district",
        "approximate": True,
        "notes": "Medway registration district, placed at Rochester.",
    },
    "denham": {
        "query": "Denham, Buckinghamshire, England",
        "label": "Denham, Buckinghamshire",
        "precision": "town",
        "notes": "Where the record is not qualified, this is treated as Denham, Buckinghamshire, not Denham near Eye.",
    },
    "denham, buckinghamshire": {
        "query": "Denham, Buckinghamshire, England",
        "label": "Denham, Buckinghamshire",
        "precision": "town",
    },
    "denham, near eye, suffolk": {
        "query": "Denham, Mid Suffolk, Suffolk, England",
        "label": "Denham, Suffolk",
        "precision": "parish",
        "notes": "The Suffolk village near Eye, not Denham in Buckinghamshire.",
    },
    "yarmouth": {
        "query": "Great Yarmouth, Norfolk, England",
        "label": "Great Yarmouth",
        "precision": "town",
    },
    "great yarmouth": {
        "query": "Great Yarmouth, Norfolk, England",
        "label": "Great Yarmouth",
        "precision": "town",
    },
    "uxbridge?": {
        "query": "Uxbridge, London, England",
        "label": "Uxbridge",
        "precision": "town",
        "approximate": True,
        "notes": "The original record marks this place as uncertain.",
    },
    "brentford district (hanwell?)": {
        "query": "Hanwell, London, England",
        "label": "Hanwell",
        "precision": "town",
        "approximate": True,
        "notes": "Recorded as Brentford district, possibly Hanwell.",
    },
    "burbage or collingbourne ducis area, wiltshire": {
        "query": "Collingbourne Ducis, Wiltshire, England",
        "label": "Collingbourne Ducis area, Wiltshire",
        "precision": "parish",
        "approximate": True,
        "notes": "The record is uncertain between Burbage and Collingbourne Ducis. Placed at Collingbourne Ducis.",
    },
    "cranborne area, dorset (or coombe)": {
        "query": "Cranborne, Dorset, England",
        "label": "Cranborne area, Dorset",
        "precision": "town",
        "approximate": True,
        "notes": "Recorded as the Cranborne area, or possibly Coombe.",
    },
    "bewerley, yorkshire": {
        "query": "Bewerley, North Yorkshire, England",
        "label": "Bewerley, Yorkshire",
        "precision": "parish",
    },
    "st george hanover square": {
        "query": "Hanover Square, London, England",
        "label": "St George Hanover Square",
        "precision": "parish",
    },
    "holloway / islington": {
        "query": "Holloway, London, England",
        "label": "Holloway, Islington",
        "precision": "town",
    },
    "tufnell park, islington": {
        "query": "Tufnell Park, London, England",
        "label": "Tufnell Park, Islington",
        "precision": "town",
    },
    "cambrai, france": {
        "query": "Cambrai, France",
        "label": "Cambrai, France",
        "precision": "town",
        "countrycodes": "fr",
    },
    "wiltshire": {
        "query": "Devizes, Wiltshire, England",
        "label": "Wiltshire",
        "precision": "district",
        "approximate": True,
        "notes": "County only. Placed at Devizes, a traditional centre of Wiltshire.",
    },
}

# Default Nominatim query polish for ordinary English places.
def default_query(raw: str) -> str:
    s = raw.strip()
    if re.search(r"\b(england|scotland|wales|france|germany|ireland)\b", s, re.I):
        return s
    if re.search(r",\s*(wiltshire|suffolk|norfolk|dorset|yorkshire|kent|essex|oxfordshire|buckinghamshire|bedfordshire|berkshire)\b", s, re.I):
        return s + ", England"
    return s + ", England"


def collect_raw_places(people: list[dict]) -> list[str]:
    found: list[str] = []

    def add(value: object) -> None:
        if not value:
            return
        s = str(value).strip()
        if s:
            found.append(s)

    for person in people:
        for key in ("birth", "death", "baptism"):
            ev = person.get(key)
            if isinstance(ev, dict):
                add(ev.get("place"))
                add(ev.get("registration_district"))
        for ev in person.get("life_events") or []:
            if isinstance(ev, dict):
                add(ev.get("place"))
        for part in person.get("partners") or []:
            if isinstance(part, dict):
                add(part.get("place"))
    return found


def hint_for(raw: str) -> dict:
    key = re.sub(r"\s+", " ", raw.strip().lower())
    if key in MANUAL:
        return {"raw": raw, **MANUAL[key]}
    return {
        "raw": raw,
        "query": default_query(raw),
        "label": raw,
        "precision": "town",
        "approximate": False,
        "countrycodes": "gb",
    }


def load_json(path: Path, default):
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def nominatim(query: str, countrycodes: str | None, cache: dict) -> dict | None:
    cache_key = f"{query}|{countrycodes or ''}"
    if cache_key in cache:
        return cache[cache_key]
    params = {
        "q": query,
        "format": "jsonv2",
        "limit": "1",
        "addressdetails": "1",
    }
    if countrycodes:
        params["countrycodes"] = countrycodes
    url = NOMINATIM + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    hit = data[0] if data else None
    cache[cache_key] = hit
    return hit


def main() -> int:
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--people", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    people = load_json(args.people, {})
    if isinstance(people, dict):
        people = people.get("people") or []
    cache = load_json(args.cache, {})
    raw_places = collect_raw_places(people)
    unique = []
    seen = set()
    for raw in raw_places:
        key = re.sub(r"\s+", " ", raw.strip())
        if key not in seen:
            seen.add(key)
            unique.append(key)

    last_request = 0.0
    places = []
    errors = []
    fetched = 0
    for raw in unique:
        hint = hint_for(raw)
        record = {
            "id": re.sub(r"[^a-z0-9]+", "-", raw.lower()).strip("-"),
            "raw": raw,
            "label": hint.get("label") or raw,
            "precision": hint.get("precision") or "town",
            "approximate": bool(hint.get("approximate")),
            "source": "manual" if "lat" in hint else "nominatim",
        }
        if hint.get("notes"):
            record["notes"] = hint["notes"]
        if "lat" in hint and "lon" in hint:
            record["lat"] = hint["lat"]
            record["lon"] = hint["lon"]
            places.append(record)
            continue
        query = hint.get("query") or default_query(raw)
        countrycodes = hint.get("countrycodes")
        if hint.get("precision") != "country" and "france" not in query.lower() and "germany" not in query.lower():
            countrycodes = countrycodes or "gb"
        cache_key = f"{query}|{countrycodes or ''}"
        hit = cache.get(cache_key)
        if hit is None and cache_key not in cache:
            wait = MIN_INTERVAL - (time.time() - last_request)
            if wait > 0:
                time.sleep(wait)
            try:
                print(f"geocode: {query}", flush=True)
                hit = nominatim(query, countrycodes, cache)
                last_request = time.time()
                fetched += 1
                args.cache.parent.mkdir(parents=True, exist_ok=True)
                args.cache.write_text(json.dumps(cache, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            except Exception as exc:
                errors.append(f"{raw}: {exc}")
                print(f"ERROR {raw}: {exc}", file=sys.stderr)
                continue
        if not hit:
            errors.append(f"{raw}: no result for {query}")
            record["unresolved"] = True
            places.append(record)
            continue
        record["lat"] = float(hit["lat"])
        record["lon"] = float(hit["lon"])
        record["query"] = query
        record["osm_type"] = hit.get("type") or hit.get("class")
        record["display_name"] = hit.get("display_name")
        record["source"] = "nominatim"
        places.append(record)

    out = {
        "meta": {
            "generated": date.today().isoformat(),
            "source": "Nominatim (OpenStreetMap) plus manual district centres",
            "licence": "Open Database Licence (ODbL). Attribution: OpenStreetMap contributors.",
            "fetched_this_run": fetched,
        },
        "places": places,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {args.out} places={len(places)} fetched={fetched} errors={len(errors)}")
    for item in errors:
        print("  ", item)
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
