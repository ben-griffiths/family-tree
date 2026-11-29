#!/usr/bin/env python3
"""Fail the build if private or plaintext tree data would be published.

Plaintext tree.json must never appear in public/ or dist/. Only the
encrypted bundle (tree.enc.json) may be shipped. Living-person rules still
apply to any local plaintext copy we are asked to inspect.
"""

from __future__ import annotations

import json
import re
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
PRIVATE_FILENAMES = {"people.json"}
PLAINTEXT_MARKERS = ("focusPersonId", "relationshipToFocus", '"people"')
CONTACT_RE = re.compile(
    r"(?i)\b(email|phone|mobile|postcode|telephone)\s*[:=]|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b"
)


def fail(msg: str, errors: list[str]) -> None:
    errors.append(msg)


def check_tree(path: Path, errors: list[str], label: str) -> None:
    if not path.is_file():
        fail(f"{label}: missing {path}", errors)
        return
    data = json.loads(path.read_text(encoding="utf-8"))
    people = data.get("people") or []
    living_ids = {p["id"] for p in people if p.get("living") or p.get("privacy") == "minimal"}

    for person in people:
        pid = person.get("id", "?")
        keys = set(person.keys())
        leaked = keys & FORBIDDEN_KEYS
        if leaked:
            fail(f"{label}: person {pid} has forbidden keys {sorted(leaked)}", errors)
        if person.get("living") or person.get("privacy") == "minimal":
            if person.get("prefersEventIds"):
                fail(f"{label}: living person {pid} has event ids", errors)
            for k in ("birth", "death", "baptism", "occupation", "notesPublic", "notes", "sources", "story", "tagline", "icon", "life_events"):
                if person.get(k):
                    fail(f"{label}: living person {pid} has field {k}", errors)
            blob = json.dumps(person, ensure_ascii=False)
            if YEAR_RE.search(blob):
                fail(f"{label}: living person {pid} record contains a year", errors)
            if CONTACT_RE.search(blob):
                fail(f"{label}: living person {pid} looks like it contains contact details", errors)

    for event in data.get("events") or []:
        for pid in event.get("personIds") or []:
            if pid in living_ids:
                fail(f"{label}: event {event.get('id')} references living person {pid}", errors)
        if CONTACT_RE.search(json.dumps(event, ensure_ascii=False)):
            fail(f"{label}: event {event.get('id')} looks like it contains contact details", errors)

    for rel in data.get("relationships") or []:
        pids = [x.get("personId") for x in rel.get("participants") or []]
        living_here = [pid for pid in pids if pid in living_ids]
        if living_here and rel.get("eventIds"):
            fail(f"{label}: relationship {rel.get('id')} attaches events to living people {living_here}", errors)
        if living_here:
            blob = json.dumps(rel, ensure_ascii=False)
            if YEAR_RE.search(blob):
                fail(f"{label}: relationship {rel.get('id')} mentions a year alongside a living person", errors)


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


IMAGE_SUFFIXES = {".webp", ".jpg", ".jpeg", ".png", ".gif", ".avif"}


def check_shipped_portraits(root: Path, errors: list[str]) -> None:
    """Portraits belong in the encrypted bundle, not as static files."""
    for folder in (root / "public" / "portraits", root / "dist" / "portraits"):
        if not folder.is_dir():
            continue
        for path in folder.rglob("*"):
            if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES:
                fail(f"portrait image must not be shipped as a static file: {path.relative_to(root).as_posix()}", errors)


def check_repo_files(root: Path, errors: list[str]) -> None:
    skip_dirs = {".git", "node_modules", ".vite"}
    forbidden_plaintext = {
        Path("public") / "data" / "tree.json",
        Path("dist") / "data" / "tree.json",
    }
    for rel in forbidden_plaintext:
        if (root / rel).is_file():
            fail(f"plaintext tree.json must not be present at {rel.as_posix()}", errors)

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


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    errors: list[str] = []
    check_ciphertext(root / "public" / "data" / "tree.enc.json", errors, "public/data/tree.enc.json")
    dist_enc = root / "dist" / "data" / "tree.enc.json"
    # Only require the built ciphertext after a completed Vite build.
    if (root / "dist" / "index.html").is_file() or dist_enc.is_file():
        check_ciphertext(dist_enc, errors, "dist/data/tree.enc.json")
    check_repo_files(root, errors)
    check_shipped_portraits(root, errors)
    if errors:
        print("PRIVACY CHECK FAILED:", file=sys.stderr)
        for item in errors:
            print(f"  - {item}", file=sys.stderr)
        return 1
    print("Privacy check passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
