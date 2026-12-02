#!/usr/bin/env python3
"""Consistency checks for the private research file (people.json).

The public filter merges each person's ``parents`` list with every other
person's ``children`` list, so a link recorded on only one side still reaches
the published tree. That hides mistakes: a husband wrongly given his wife's
parents makes the couple look like siblings, and the family chart then draws
the shared parents twice.

This module only reads the private data and reports problems. It never
publishes anything. Messages contain person ids and names, so print them to
the local terminal only.

Usage: python scripts/tree_integrity.py --people ../family-tree-private/people.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, NamedTuple


class Issue(NamedTuple):
    severity: str  # "error" or "warning"
    code: str
    message: str


def _ref_id(value: Any) -> str | None:
    if isinstance(value, dict):
        value = value.get("id")
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _ids(person: dict, key: str) -> list[str]:
    out = []
    for value in person.get(key) or []:
        rid = _ref_id(value)
        if rid:
            out.append(rid)
    return out


def check_people(private: dict) -> list[Issue]:
    """Return every integrity problem found in a private people.json document."""
    people = [p for p in (private.get("people") or []) if isinstance(p, dict) and p.get("id")]
    by_id = {p["id"]: p for p in people}
    issues: list[Issue] = []

    def name(pid: str) -> str:
        person = by_id.get(pid) or {}
        label = person.get("name") or person.get("full_name")
        return f"{pid} ({label})" if label else pid

    def err(code: str, msg: str) -> None:
        issues.append(Issue("error", code, msg))

    def warn(code: str, msg: str) -> None:
        issues.append(Issue("warning", code, msg))

    seen_ids: set[str] = set()
    for p in people:
        if p["id"] in seen_ids:
            err("duplicate-id", f"person id {p['id']} appears more than once")
        seen_ids.add(p["id"])

    parents_of = {p["id"]: _ids(p, "parents") for p in people}
    children_of = {p["id"]: _ids(p, "children") for p in people}
    partners_of: dict[str, list[str]] = {}
    for p in people:
        # Partner entries without an id name someone who is not in the tree; they are not links.
        partners_of[p["id"]] = [rid for rid in (_ref_id(x) for x in (p.get("partners") or [])) if rid]

    # References to people who do not exist, and links to oneself.
    for p in people:
        pid = p["id"]
        for key in ("parents", "children", "partners", "stepchildren"):
            for rid in _ids(p, key):
                if rid == pid:
                    err("self-link", f"{name(pid)} lists themself in {key}")
                elif rid not in by_id:
                    err("unknown-id", f"{name(pid)} lists unknown id {rid!r} in {key}")
            ids = _ids(p, key)
            dupes = sorted({x for x in ids if ids.count(x) > 1})
            if dupes:
                warn("repeated-entry", f"{name(pid)} lists {', '.join(dupes)} more than once in {key}")

    # Parent and child lists must agree.
    for child, parents in parents_of.items():
        for parent in parents:
            if parent in by_id and parent != child and child not in children_of.get(parent, []):
                err(
                    "parent-not-reciprocal",
                    f"{name(child)} lists {name(parent)} as a parent, but {name(parent)} does not list them as a child",
                )
    for parent, children in children_of.items():
        for child in children:
            if child in by_id and child != parent and parent not in parents_of.get(child, []):
                err(
                    "child-not-reciprocal",
                    f"{name(parent)} lists {name(child)} as a child, but {name(child)} does not list them as a parent",
                )

    # Partner lists must agree.
    for a, partners in partners_of.items():
        for b in partners:
            if b in by_id and b != a and a not in partners_of.get(b, []):
                err(
                    "partner-not-reciprocal",
                    f"{name(a)} lists {name(b)} as a partner, but {name(b)} does not list them",
                )

    # What the public filter will actually publish: the union of both sides.
    merged: dict[str, set[str]] = {pid: set() for pid in by_id}
    for child, parents in parents_of.items():
        for parent in parents:
            if parent in by_id and parent != child:
                merged[child].add(parent)
    for parent, children in children_of.items():
        for child in children:
            if child in by_id and child != parent:
                merged[child].add(parent)

    for pid, parents in merged.items():
        if len(parents) > 2:
            err(
                "too-many-parents",
                f"{name(pid)} ends up with {len(parents)} parents ({', '.join(sorted(parents))}); "
                "only two can be drawn. Record step or adoptive parents as stepchildren instead",
            )

    # Partners who share a parent look like siblings to the chart, which then
    # draws that parent twice. This is almost always a parent added to the wrong spouse.
    seen_pairs: set[tuple[str, str]] = set()
    for a, partners in partners_of.items():
        for b in partners:
            if b not in by_id or a == b:
                continue
            pair = tuple(sorted((a, b)))
            if pair in seen_pairs:
                continue
            seen_pairs.add(pair)
            shared = merged.get(a, set()) & merged.get(b, set())
            if shared:
                err(
                    "partners-share-parent",
                    f"partners {name(a)} and {name(b)} share parent(s) {', '.join(name(s) for s in sorted(shared))}",
                )

    # A partner who is also a parent or child of the same person.
    for a, b in sorted(seen_pairs):
        if b in merged.get(a, set()) or a in merged.get(b, set()):
            err("partner-is-parent", f"{name(a)} and {name(b)} are recorded as both partners and parent/child")

    # Nobody may be their own ancestor.
    state: dict[str, int] = {}
    cycles: list[str] = []

    def visit(pid: str, path: list[str]) -> None:
        state[pid] = 1
        for parent in sorted(merged.get(pid, ())):
            if state.get(parent) == 1:
                loop = path[path.index(parent):] if parent in path else [parent]
                cycles.append(" -> ".join(loop + [parent]))
            elif not state.get(parent):
                visit(parent, path + [parent])
        state[pid] = 2

    sys.setrecursionlimit(max(10_000, sys.getrecursionlimit()))
    for pid in sorted(merged):
        if not state.get(pid):
            visit(pid, [pid])
    for loop in cycles:
        err("ancestry-cycle", f"ancestry loop: {loop}")

    order = {"error": 0, "warning": 1}
    issues.sort(key=lambda i: (order.get(i.severity, 2), i.code, i.message))
    return issues


def format_report(issues: list[Issue], source: str) -> str:
    errors = [i for i in issues if i.severity == "error"]
    warnings = [i for i in issues if i.severity == "warning"]
    bar = "!" * 72
    lines = [
        bar,
        f"DATA INTEGRITY: {len(errors)} error(s), {len(warnings)} warning(s) in {source}",
        bar,
    ]
    for issue in issues:
        lines.append(f"  [{issue.severity.upper()}] {issue.code}: {issue.message}")
    lines.append(bar)
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Check private people.json for inconsistent family links")
    parser.add_argument("--people", required=True, type=Path)
    args = parser.parse_args()
    issues = check_people(json.loads(args.people.read_text(encoding="utf-8")))
    if not issues:
        print(f"Data integrity check passed for {args.people}.")
        return 0
    print(format_report(issues, str(args.people)), file=sys.stderr)
    return 1 if any(i.severity == "error" for i in issues) else 0


if __name__ == "__main__":
    sys.exit(main())
