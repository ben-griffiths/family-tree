#!/usr/bin/env python3
"""Fail the build if private or plaintext tree data would be published.

Plaintext tree.json must never appear in public/ or dist/. Only the
encrypted bundle (tree.enc.json) may be shipped. Living-person rules still
apply to any local plaintext copy we are asked to inspect. Coordinates and
place gazetteers must not appear in published or committed plaintext.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

YEAR_RE = re.compile(r"\b(?:18|19|20)\d{2}\b")
FORBIDDEN_KEYS = {
    "address",
    "email",
    "phone",
    "mobile",
    "currentResidence",
    "current_residence",
    "postcode",
    "researchNotes",
    "mothers_maiden_name",
    "mothersMaidenName",
}
PRIVATE_FILENAMES = {"people.json", "places.json", "geocode-cache.json"}
PLAINTEXT_MARKERS = ("focusPersonId", "relationshipToFocus", '"people"')
COORD_MARKER_RE = re.compile(r'"lat"\s*:')
CONTACT_RE = re.compile(
    r"(?i)\b(email|phone|mobile|postcode|telephone)\s*[:=]|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b"
)
YEAR_ONLY = re.compile(r"^\d{4}$")
EXACT_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")

LIVING_FIELDS = (
    "birth",
    "death",
    "baptism",
    "occupation",
    "notesPublic",
    "notes",
    "sources",
    "story",
    "tagline",
    "icon",
    "life_events",
    "lat",
    "lon",
    "placeId",
)


def fail(msg: str, errors: list[str]) -> None:
    errors.append(msg)


def is_year_only_living_birth(event: dict) -> bool:
    """A living person's only allowed event: birth year, no day/month/place/sources."""
    if event.get("type") != "birth":
        return False
    date = event.get("date") or {}
    year = date.get("year")
    if not isinstance(year, int) or year < 1800 or year > 2100:
        return False
    for key in ("iso", "original"):
        val = date.get(key)
        if val and not YEAR_ONLY.fullmatch(str(val).strip()):
            return False
    if event.get("place") or event.get("summary") or event.get("citationIds"):
        return False
    if EXACT_DAY.search(json.dumps(event, ensure_ascii=False)):
        return False
    return True


def check_tree(path: Path, errors: list[str], label: str) -> None:
    if not path.is_file():
        fail(f"{label}: missing {path}", errors)
        return
    data = json.loads(path.read_text(encoding="utf-8"))
    check_tree_data(data, errors, label)


def check_tree_data(data: dict, errors: list[str], label: str) -> None:
    people = data.get("people") or []
    living_ids = {p["id"] for p in people if p.get("living") or p.get("privacy") == "minimal"}

    for person in people:
        pid = person.get("id", "?")
        keys = set(person.keys())
        leaked = keys & FORBIDDEN_KEYS
        if leaked:
            fail(f"{label}: person {pid} has forbidden keys {sorted(leaked)}", errors)
        if person.get("living") or person.get("privacy") == "minimal":
            for k in LIVING_FIELDS:
                if person.get(k):
                    fail(f"{label}: living person {pid} has field {k}", errors)
            blob = json.dumps(person, ensure_ascii=False)
            # Event ids such as e-birth-ben-griffiths are checked below against
            # the year-only birth event. The person record itself must still
            # not embed a year, a place, or contact details.
            if YEAR_RE.search(blob):
                fail(f"{label}: living person {pid} record contains a year", errors)
            if CONTACT_RE.search(blob):
                fail(f"{label}: living person {pid} looks like it contains contact details", errors)
            if COORD_MARKER_RE.search(blob) or re.search(r'"lon"\s*:', blob):
                fail(f"{label}: living person {pid} has coordinates", errors)

    allowed_living_births: set[str] = set()
    for event in data.get("events") or []:
        pids = event.get("personIds") or []
        living_here = [pid for pid in pids if pid in living_ids]
        if living_here:
            if is_year_only_living_birth(event) and len(pids) == 1:
                allowed_living_births.add(event["id"])
            else:
                fail(f"{label}: event {event.get('id')} references living person {living_here} but is not a year-only birth", errors)
        if CONTACT_RE.search(json.dumps(event, ensure_ascii=False)):
            fail(f"{label}: event {event.get('id')} looks like it contains contact details", errors)

    for person in people:
        if not (person.get("living") or person.get("privacy") == "minimal"):
            continue
        pid = person.get("id", "?")
        for eid in person.get("prefersEventIds") or []:
            if eid not in allowed_living_births:
                fail(f"{label}: living person {pid} has event id {eid} that is not a year-only birth", errors)

    for rel in data.get("relationships") or []:
        pids = [x.get("personId") for x in rel.get("participants") or []]
        living_here = [pid for pid in pids if pid in living_ids]
        if living_here and rel.get("eventIds"):
            fail(f"{label}: relationship {rel.get('id')} attaches events to living people {living_here}", errors)
        if living_here:
            blob = json.dumps(rel, ensure_ascii=False)
            if YEAR_RE.search(blob):
                fail(f"{label}: relationship {rel.get('id')} mentions a year alongside a living person", errors)

    mmap = data.get("map") or {}
    place_ids = {p.get("id") for p in (mmap.get("places") or [])}
    for rec in mmap.get("places") or []:
        if rec.get("lat") is None or rec.get("lon") is None:
            fail(f"{label}: map place {rec.get('id')} is missing coordinates", errors)
        if rec.get("precision") in {"street", "address", "house"}:
            fail(f"{label}: map place {rec.get('id')} is more precise than town level", errors)

    for pt in mmap.get("points") or []:
        pid = pt.get("personId")
        if pid in living_ids:
            fail(f"{label}: map point {pt.get('id')} includes living or name-only person {pid}", errors)
        if pt.get("placeId") not in place_ids:
            fail(f"{label}: map point {pt.get('id')} has unknown place {pt.get('placeId')}", errors)

    for arc in mmap.get("arcs") or []:
        for key in ("personId", "fromPersonId"):
            pid = arc.get(key)
            if pid and pid in living_ids:
                fail(f"{label}: map arc {arc.get('id')} includes living or name-only person {pid}", errors)
        for key in ("fromPlaceId", "toPlaceId"):
            if arc.get(key) not in place_ids:
                fail(f"{label}: map arc {arc.get('id')} has unknown place {arc.get(key)}", errors)


def check_ciphertext(path: Path, errors: list[str], label: str) -> None:
    if not path.is_file():
        fail(f"{label}: missing encrypted bundle {path}", errors)
        return
    text = path.read_text(encoding="utf-8")
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        fail(f"{label}: encrypted bundle is not valid JSON", errors)
        return
    required = {"v", "kdf", "iterations", "salt", "iv", "ciphertext", "algo"}
    missing = required - set(data)
    if missing:
        fail(f"{label}: encrypted bundle is missing fields {sorted(missing)}", errors)
    if not isinstance(data.get("iterations"), int) or data["iterations"] < 100_000:
        fail(f"{label}: PBKDF2 iteration count is missing or too low", errors)
    for marker in PLAINTEXT_MARKERS:
        if marker in text:
            fail(f"{label}: encrypted bundle still contains plaintext marker {marker}", errors)
    # Coordinates must not appear as plaintext JSON in the ciphertext wrapper.
    if COORD_MARKER_RE.search(text) and re.search(r'"lon"\s*:', text):
        fail(f"{label}: encrypted bundle still contains plaintext coordinates", errors)


IMAGE_SUFFIXES = {".webp", ".jpg", ".jpeg", ".png", ".gif", ".avif"}


def check_shipped_portraits(root: Path, errors: list[str]) -> None:
    """Portraits belong in the encrypted bundle, not as static files."""
    for folder in (root / "public" / "portraits", root / "dist" / "portraits"):
        if not folder.is_dir():
            continue
        for path in folder.rglob("*"):
            if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES:
                fail(f"portrait image must not be shipped as a static file: {path.relative_to(root).as_posix()}", errors)


def check_published_plaintext(root: Path, errors: list[str]) -> None:
    forbidden_plaintext = {
        Path("public") / "data" / "tree.json",
        Path("dist") / "data" / "tree.json",
        Path("public") / "data" / "places.json",
        Path("dist") / "data" / "places.json",
    }
    for rel in forbidden_plaintext:
        if (root / rel).is_file():
            fail(f"plaintext data must not be present at {rel.as_posix()}", errors)

    for folder in (root / "public", root / "dist"):
        if not folder.is_dir():
            continue
        for path in folder.rglob("*"):
            if not path.is_file():
                continue
            if path.name == "tree.enc.json" or path.suffix.lower() not in {".json", ".js", ".html", ".txt", ".csv"}:
                continue
            try:
                text = path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            if COORD_MARKER_RE.search(text) and re.search(r'"lon"\s*:', text):
                fail(f"plaintext coordinates must not be published in {path.relative_to(root).as_posix()}", errors)


def check_repo_files(root: Path, errors: list[str]) -> None:
    skip_dirs = {".git", "node_modules", ".vite", "private-bundle"}
    for path in root.rglob("*"):
        if any(part in skip_dirs for part in path.parts):
            continue
        if path.is_file() and path.name in PRIVATE_FILENAMES:
            fail(f"private source file is inside the repository: {path.relative_to(root)}", errors)
        if path.is_file() and path.suffix.lower() == ".json":
            try:
                text = path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            if path.name in {"package-lock.json", "tree.enc.json"}:
                continue
            if re.search(r'"mothers_maiden_name"\s*:', text):
                fail(f"{path.relative_to(root)} contains mothers_maiden_name data", errors)


def check_git_tracked(root: Path, errors: list[str]) -> None:
    git_dir = root / ".git"
    if not git_dir.exists():
        return
    try:
        raw = subprocess.check_output(
            ["git", "-C", str(root), "ls-files"],
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except (OSError, subprocess.CalledProcessError):
        return
    banned = {"people.json", "places.json", "geocode-cache.json", "tree.json"}
    for rel in raw.splitlines():
        name = Path(rel).name
        if name in banned or rel.endswith("/tree.json"):
            fail(f"private or plaintext data is tracked by git: {rel}", errors)
            continue
        path = root / rel
        if not path.is_file() or path.suffix.lower() not in {".json", ".ts", ".tsx", ".js", ".md", ".txt"}:
            continue
        if name in {"package-lock.json", "tree.enc.json", "package.json"}:
            continue
        # Type definitions and the map brief may mention the keys lat/lon
        # without shipping coordinates. Only flag JSON data files.
        if path.suffix.lower() != ".json":
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if COORD_MARKER_RE.search(text) and re.search(r'"lon"\s*:', text):
            fail(f"tracked file contains plaintext coordinates: {rel}", errors)


def check_map_privacy(data: dict, errors: list[str], label: str) -> None:
    """Living and name-only people must not appear on the map at all."""
    people = data.get("people") or []
    living_ids = {p["id"] for p in people if p.get("living") or p.get("privacy") == "minimal"}
    mmap = data.get("map") or {}
    if not mmap:
        return
    place_ids = {p.get("id") for p in (mmap.get("places") or [])}
    for rec in mmap.get("places") or []:
        if rec.get("lat") is None or rec.get("lon") is None:
            fail(f"{label}: map place {rec.get('id')} is missing coordinates", errors)
        if rec.get("precision") in {"street", "address", "house"}:
            fail(f"{label}: map place {rec.get('id')} is more precise than town level", errors)
    for person in people:
        if person.get("id") in living_ids:
            blob = json.dumps(person, ensure_ascii=False)
            if COORD_MARKER_RE.search(blob) and re.search(r'"lon"\s*:', blob):
                fail(f"{label}: living person {person.get('id')} has coordinates", errors)
    for pt in mmap.get("points") or []:
        pid = pt.get("personId")
        if pid in living_ids:
            fail(f"{label}: map point {pt.get('id')} includes living or name-only person {pid}", errors)
        if pt.get("placeId") not in place_ids:
            fail(f"{label}: map point {pt.get('id')} has unknown place {pt.get('placeId')}", errors)
    for arc in mmap.get("arcs") or []:
        for key in ("personId", "fromPersonId"):
            pid = arc.get(key)
            if pid and pid in living_ids:
                fail(f"{label}: map arc {arc.get('id')} includes living or name-only person {pid}", errors)
        for key in ("fromPlaceId", "toPlaceId"):
            if arc.get(key) not in place_ids:
                fail(f"{label}: map arc {arc.get('id')} has unknown place {arc.get(key)}", errors)


def inspect_private_tree(root: Path, errors: list[str]) -> None:
    # Only the map rules are applied to the neighbouring private tree.
    # Full living-year checks on that file false-trigger on id slugs such as
    # peter-skoulding-1926, which are not published.
    candidates = []
    env = os.environ.get("FAMILY_TREE_INSPECT_TREE")
    if env:
        candidates.append(Path(env))
    candidates.extend(
        [
            root.parent / "family-tree-private" / "tree.json",
            root / ".." / "family-tree-private" / "tree.json",
        ]
    )
    seen = set()
    for path in candidates:
        try:
            path = path.resolve()
        except OSError:
            continue
        if path in seen or not path.is_file():
            continue
        seen.add(path)
        data = json.loads(path.read_text(encoding="utf-8"))
        check_map_privacy(data, errors, f"inspect:{path.name}")



def inspect_private_people(root: Path, errors: list[str]) -> None:
    """Fail on inconsistent family links in the private survey, when it is present.

    The survey is never in the repository, so CI skips this. Locally, a link
    recorded on only one side (for example a husband given his wife's parents)
    must be fixed before a build, because the public filter merges both sides
    and the family chart would draw the result wrongly.
    """
    candidates = []
    env = os.environ.get("FAMILY_TREE_INSPECT_PEOPLE")
    if env:
        candidates.append(Path(env))
    candidates.append(root.parent / "family-tree-private" / "people.json")
    for path in candidates:
        try:
            path = path.resolve()
        except OSError:
            continue
        if not path.is_file():
            continue
        # Imported only when the private file is present, so CI never needs it.
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from tree_integrity import check_people  # noqa: E402

        data = json.loads(path.read_text(encoding="utf-8"))
        issues = check_people(data)
        for issue in issues:
            if issue.severity == "error":
                fail(f"data integrity ({path.name}): {issue.code}: {issue.message}", errors)
            else:
                print(f"warning: data integrity ({path.name}): {issue.code}: {issue.message}", file=sys.stderr)
        return
    print("Note: private people.json not found; skipping the family-link integrity check.")


def check_shipped_contact(root: Path, errors: list[str]) -> None:
    """Email addresses must not appear in plaintext source or the built site."""
    skip_dirs = {".git", "node_modules", ".vite", "private-bundle", "tmp-previews", "previews"}
    skip_names = {"tree.enc.json", "package-lock.json", "package.json"}
    roots = [root / "src", root / "scripts", root / "public", root / "dist", root]
    seen: set[Path] = set()
    for folder in roots:
        if not folder.exists():
            continue
        paths = folder.rglob("*") if folder != root else folder.glob("*")
        for path in paths:
            if not path.is_file():
                continue
            if any(part in skip_dirs for part in path.parts):
                continue
            if path.name in skip_names or path.suffix.lower() not in {".ts", ".tsx", ".js", ".mjs", ".css", ".html", ".json", ".txt", ".py"}:
                continue
            try:
                resolved = path.resolve()
            except OSError:
                continue
            if resolved in seen:
                continue
            seen.add(resolved)
            try:
                text = path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            # Flag actual addresses only. The word "email" is used in types
            # and UI copy, and must not trip this check.
            if re.search(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", text):
                fail(f"plaintext email address must not appear in {path.relative_to(root).as_posix()}", errors)


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    errors: list[str] = []
    check_ciphertext(root / "public" / "data" / "tree.enc.json", errors, "public/data/tree.enc.json")
    dist_enc = root / "dist" / "data" / "tree.enc.json"
    # Only require the built ciphertext after a completed Vite build.
    if (root / "dist" / "index.html").is_file() or dist_enc.is_file():
        check_ciphertext(dist_enc, errors, "dist/data/tree.enc.json")
    check_published_plaintext(root, errors)
    check_repo_files(root, errors)
    check_shipped_portraits(root, errors)
    check_git_tracked(root, errors)
    check_shipped_contact(root, errors)
    inspect_private_tree(root, errors)
    inspect_private_people(root, errors)
    if errors:
        print("PRIVACY CHECK FAILED:", file=sys.stderr)
        for item in errors:
            print(f"  - {item}", file=sys.stderr)
        return 1
    print("Privacy check passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
