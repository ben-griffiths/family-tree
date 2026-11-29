#!/usr/bin/env python3
"""Merge a research expansion file into the private people.json.

Default source: expansion-2026-11-29.json in the current directory (or next
to this script). Default people file: ../family-tree-private/people.json.

The expansion may be a {"people": [...]} document, a bare array, or an
object with "ancestors" or "records". If "updates" is present, each
updates[].set is applied as described in the file meta:

  - ordinary keys replace the existing sub-object
  - keys ending _add (children_add, siblings_add, partners_add,
    life_events_add) append, skipping duplicates
  - partners_update merges into the existing partner entry with that id

relationships[] (parent / spouse) are applied so both ends of each link
exist. Existing records are not overwritten by a new people[] entry unless
--replace is passed.

After a successful merge, rebuild the public tree and re-encrypt:

    python scripts/filter-public-tree.py --input <people.json> --output <tree.json>
    npm run encrypt
"""

from __future__ import annotations

import argparse
import copy
import json
import sys
from datetime import date
from pathlib import Path
from typing import Any


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def find_default_source() -> Path | None:
    names = [
        Path.cwd() / "expansion-2026-11-29.json",
        Path(__file__).resolve().parent.parent / "expansion-2026-11-29.json",
        Path(__file__).resolve().parent / "expansion-2026-11-29.json",
    ]
    for path in names:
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
    return []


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


def ensure_list(person: dict[str, Any], key: str) -> list[Any]:
    value = person.get(key)
    if not isinstance(value, list):
        value = []
        person[key] = value
    return value


def id_of(item: Any) -> str | None:
    if isinstance(item, str):
        return item
    if isinstance(item, dict) and item.get("id"):
        return str(item["id"])
    return None


def append_unique(target: list[Any], items: Any) -> int:
    if items is None:
        return 0
    if not isinstance(items, list):
        items = [items]
    existing = {id_of(x) for x in target if id_of(x)}
    # also compare plain strings/objects without id (life_events, notes)
    existing_dump = {json.dumps(x, sort_keys=True, ensure_ascii=False) for x in target}
    added = 0
    for item in items:
        key = id_of(item)
        if key:
            if key in existing:
                continue
            target.append(copy.deepcopy(item))
            existing.add(key)
            added += 1
            continue
        dumped = json.dumps(item, sort_keys=True, ensure_ascii=False)
        if dumped in existing_dump:
            continue
        target.append(copy.deepcopy(item))
        existing_dump.add(dumped)
        added += 1
    return added


def merge_partner(person: dict[str, Any], patch: dict[str, Any]) -> bool:
    pid = str(patch.get("id") or "").strip()
    if not pid:
        return False
    partners = ensure_list(person, "partners")
    for existing in partners:
        if isinstance(existing, dict) and existing.get("id") == pid:
            for key, value in patch.items():
                if key == "id":
                    continue
                existing[key] = copy.deepcopy(value)
            return True
    partners.append(copy.deepcopy(patch))
    return True


def apply_set(person: dict[str, Any], payload: dict[str, Any]) -> None:
    for key, value in payload.items():
        if key.endswith("_add"):
            field = key[: -len("_add")]
            append_unique(ensure_list(person, field), value)
        elif key.endswith("_update"):
            field = key[: -len("_update")]
            if field == "partners":
                patches = value if isinstance(value, list) else [value]
                for patch in patches:
                    if isinstance(patch, dict):
                        merge_partner(person, patch)
            elif isinstance(value, dict) and "id" in value:
                # generic merge into a list of {id: ...} objects
                items = ensure_list(person, field)
                found = False
                for existing in items:
                    if isinstance(existing, dict) and existing.get("id") == value["id"]:
                        existing.update(copy.deepcopy(value))
                        found = True
                        break
                if not found:
                    items.append(copy.deepcopy(value))
            else:
                person[field] = copy.deepcopy(value)
        else:
            person[key] = copy.deepcopy(value)


def append_sources_and_notes(person: dict[str, Any], update: dict[str, Any]) -> None:
    if update.get("sources"):
        append_unique(ensure_list(person, "sources"), update["sources"])
    notes = update.get("notes")
    if not notes:
        return
    existing = person.get("notes")
    if existing is None or existing == "":
        person["notes"] = copy.deepcopy(notes)
        return
    if isinstance(existing, list):
        append_unique(existing, notes if isinstance(notes, list) else [notes])
        return
    text = str(notes) if not isinstance(notes, list) else " ".join(str(x) for x in notes)
    if text and text not in str(existing):
        person["notes"] = f"{existing} {text}".strip()


def apply_relationship(index: dict[str, dict[str, Any]], rel: dict[str, Any]) -> bool:
    typ = str(rel.get("type") or "").strip().lower()
    src = str(rel.get("from") or "").strip()
    dst = str(rel.get("to") or "").strip()
    if typ not in {"parent", "spouse"} or not src or not dst:
        return False
    left = index.get(src)
    right = index.get(dst)
    if not left or not right:
        return False
    if typ == "parent":
        # from = parent, to = child
        append_unique(ensure_list(left, "children"), [dst])
        append_unique(ensure_list(right, "parents"), [src])
        return True
    # spouse, both directions
    patch_right = {"id": dst, "type": "spouse", "married": True}
    patch_left = {"id": src, "type": "spouse", "married": True}
    if rel.get("confidence"):
        # person-level partner entries do not use a confidence key in the
        # current schema; keep the link only.
        pass
    merge_partner(left, patch_right)
    merge_partner(right, patch_left)
    return True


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


def merge_conflicts(data: dict[str, Any], incoming: list[Any]) -> None:
    if not incoming:
        return
    existing = ensure_list(data, "conflicts")
    append_unique(existing, incoming)


def fix_joyce_birth(index: dict[str, dict[str, Any]]) -> str:
    """Make sure Joyce Eitel's birth is recorded as 1933."""
    person = index.get("joyce-m-e-eitel")
    if not person:
        return "Joyce M. E. Eitel (joyce-m-e-eitel) was not in the file."
    birth = person.get("birth")
    if not isinstance(birth, dict):
        birth = {}
        person["birth"] = birth
    text = json.dumps(birth)
    year = "1933" if "1933" in text else None
    if not year:
        birth["date"] = "1933"
        year = "1933"
    # Drop the old unresolved-conflict wording now that 1933 is settled.
    notes = birth.get("notes")
    if isinstance(notes, str) and "conflict unresolved" in notes.lower():
        birth.pop("notes", None)
    person["living"] = person.get("living")  # unchanged
    return f"Joyce M. E. Eitel birth is {birth.get('quarter') or birth.get('date') or year}."


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--source", type=Path, default=None, help="Expansion JSON.")
    parser.add_argument("--people", type=Path, default=None, help="Private people.json.")
    parser.add_argument(
        "--replace",
        action="store_true",
        help="Overwrite an existing person when a new people[] record has the same id.",
    )
    parser.add_argument("--dry-run", action="store_true", help="Show what would change without writing.")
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

    payload = load_json(source)
    incoming = extract_people(payload)
    updates = payload.get("updates") if isinstance(payload, dict) else None
    if not isinstance(updates, list):
        updates = []
    relationships = payload.get("relationships") if isinstance(payload, dict) else None
    if not isinstance(relationships, list):
        relationships = []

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
    replaced: list[str] = []
    updated: list[str] = []
    rel_applied = 0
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
                existing.update(copy.deepcopy(person))
                replaced.append(pid)
            else:
                skipped.append(pid)
            continue
        record = copy.deepcopy(person)
        people.append(record)
        index[pid] = record
        added.append(pid)

    for update in updates:
        if not isinstance(update, dict):
            continue
        pid = str(update.get("id") or "").strip()
        if not pid:
            errors.append("An update is missing id")
            continue
        person = index.get(pid)
        if not person:
            errors.append(f"Update target not found: {pid}")
            continue
        if isinstance(update.get("set"), dict):
            apply_set(person, update["set"])
        append_sources_and_notes(person, update)
        updated.append(pid)

    for rel in relationships:
        if isinstance(rel, dict) and apply_relationship(index, rel):
            rel_applied += 1

    joyce_note = fix_joyce_birth(index)
    if isinstance(payload, dict) and isinstance(payload.get("conflicts"), list):
        merge_conflicts(data, payload["conflicts"])

    recount(data)

    print(f"Source: {source}")
    print(f"People: {people_path}")
    print(f"Added {len(added)}: {', '.join(added) or 'none'}")
    print(f"Skipped (already present) {len(skipped)}: {', '.join(skipped) or 'none'}")
    print(f"Replaced {len(replaced)}: {', '.join(replaced) or 'none'}")
    print(f"Updated {len(updated)}: {', '.join(updated) or 'none'}")
    print(f"Relationships applied: {rel_applied} of {len(relationships)}")
    print(joyce_note)
    print(f"People count now: {len(people)}")
    if errors:
        print("Problems:")
        for item in errors:
            print(f"  {item}")

    if args.dry_run:
        print("Dry run: no file written.")
        return 1 if errors and not added and not updated else 0

    if added or updated or replaced or rel_applied:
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
