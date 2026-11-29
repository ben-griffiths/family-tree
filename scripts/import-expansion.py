#!/usr/bin/env python3
"""Merge a research expansion file into the private people.json.

Default source: expansion-2026-11-29.json in the current directory (or next
to this script). Default people file: ../family-tree-private/people.json.

The expansion may be a {"people": [...]} document, a bare array, or an
object with "ancestors" or "records". People are merged by id. Existing
records are left alone unless --replace is passed.

After a successful merge, rebuild the public tree and re-encrypt:

    python scripts/filter-public-tree.py --input <people.json> --output <tree.json>
    npm run encrypt
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path
from typing import Any


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def find_default_source() -> Path | None:
    names = (
        "expansion-2026-11-29.json",
        Path(__file__).resolve().parent.parent / "expansion-2026-11-29.json",
        Path(__file__).resolve().parent / "expansion-2026-11-29.json",
    )
    cwd = Path.cwd() / "expansion-2026-11-29.json"
    candidates = [cwd, *names]
    for path in candidates:
        path = Path(path)
        if path.is_file():
            return path
    return None


def find_default_people() -> Path | None:
    here = Path(__file__).resolve()
    candidates = [
        Path.cwd() / "people.json",
        here.parents[1].parent / "family-tree-private" / "people.json",
        Path.cwd().parent / "family-tree-private" / "people.json",
        Path.home() / "Dev" / "family-tree-private" / "people.json",
    ]
    for path in candidates:
        if path.is_file():
            return path
    return None


def extract_people(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        return [p for p in payload if isinstance(p, dict)]
    if not isinstance(payload, dict):
        raise SystemExit("Expansion file must be a JSON object or array of people.")
    for key in ("people", "ancestors", "records"):
        value = payload.get(key)
        if isinstance(value, list):
            return [p for p in value if isinstance(p, dict)]
        if isinstance(value, dict):
            return [p for p in value.values() if isinstance(p, dict)]
    raise SystemExit(
        "Could not find a people list. Use a {\"people\": [...]} object, "
        "or a top-level array, or an \"ancestors\" / \"records\" key."
    )


def person_index(people: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    index: dict[str, dict[str, Any]] = {}
    for person in people:
        pid = str(person.get("id") or "").strip()
        if pid:
            index[pid] = person
    return index


def validate(person: dict[str, Any], source: Path) -> str | None:
    pid = str(person.get("id") or "").strip()
    name = str(person.get("name") or person.get("full_name") or "").strip()
    if not pid:
        return f"{source.name}: a record is missing id"
    if not name:
        return f"{source.name}: {pid} is missing name"
    return None


def recount(data: dict[str, Any]) -> None:
    people = data.get("people")
    if not isinstance(people, list):
        return
    living = sum(1 for p in people if p.get("living") is True)
    deceased = sum(1 for p in people if p.get("living") is False)
    unknown = len(people) - living - deceased
    data["counts"] = {
        **(data.get("counts") if isinstance(data.get("counts"), dict) else {}),
        "people": len(people),
        "living": living,
        "deceased": deceased,
        "living_status_unknown": unknown,
    }
    meta = data.get("meta")
    if isinstance(meta, dict):
        meta["updated"] = date.today().isoformat()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--source",
        type=Path,
        default=None,
        help="Expansion JSON (default: expansion-2026-11-29.json if present).",
    )
    parser.add_argument(
        "--people",
        type=Path,
        default=None,
        help="Private people.json to merge into (default: ../family-tree-private/people.json).",
    )
    parser.add_argument(
        "--replace",
        action="store_true",
        help="Overwrite existing people with the same id.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show what would change without writing.",
    )
    args = parser.parse_args()

    source = args.source or find_default_source()
    people_path = args.people or find_default_people()
    if source is None:
        print(
            "No expansion file found. Pass --source, or add expansion-2026-11-29.json "
            "to the project folder when the research is ready.",
            file=sys.stderr,
        )
        return 1
    if people_path is None:
        print("No people.json found. Pass --people path to the private survey.", file=sys.stderr)
        return 1
    if not source.is_file():
        print(f"Source not found: {source}", file=sys.stderr)
        return 1
    if not people_path.is_file():
        print(f"People file not found: {people_path}", file=sys.stderr)
        return 1

    incoming = extract_people(load_json(source))
    data = load_json(people_path)
    if isinstance(data, list):
        data = {"people": data}
    people = data.get("people")
    if not isinstance(people, list):
        print("people.json does not contain a people list.", file=sys.stderr)
        return 1

    index = person_index(people)
    added: list[str] = []
    skipped: list[str] = []
    updated: list[str] = []
    errors: list[str] = []

    for person in incoming:
        problem = validate(person, source)
        if problem:
            errors.append(problem)
            continue
        pid = str(person["id"]).strip()
        if pid in index:
            if args.replace:
                existing = index[pid]
                existing.clear()
                existing.update(person)
                updated.append(pid)
            else:
                skipped.append(pid)
            continue
        people.append(person)
        index[pid] = person
        added.append(pid)

    recount(data)

    print(f"Source: {source}")
    print(f"People: {people_path}")
    print(f"Added {len(added)}: {', '.join(added) or 'none'}")
    print(f"Skipped (already present) {len(skipped)}: {', '.join(skipped) or 'none'}")
    print(f"Updated {len(updated)}: {', '.join(updated) or 'none'}")
    if errors:
        print("Problems:")
        for item in errors:
            print(f"  {item}")

    if args.dry_run:
        print("Dry run: no file written.")
        return 1 if errors and not added and not updated else 0

    if added or updated:
        people_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print("Wrote people.json.")
        print("Next: filter the public tree, then encrypt it:")
        print("  python scripts/filter-public-tree.py --input <people.json> --output <tree.json>")
        print("  npm run encrypt")
    else:
        print("Nothing to write.")
    return 1 if errors and not added and not updated else 0


if __name__ == "__main__":
    raise SystemExit(main())
