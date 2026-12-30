"""Run Git's range comparison and parse its presentation output."""

import os
from pathlib import Path
import re
import subprocess


LIMIT = 4 * 1024 * 1024
MAX_PATCHES = 100

HEADER = re.compile(
    r"^\s*(\d+|-): +([0-9a-f]{4,64}|-+) +([=!<>]) +"
    r"(\d+|-): +([0-9a-f]{4,64}|-+)(?: +(.*))?$"
)
STATUSES = {"=": "same", "!": "edited", "<": "removed", ">": "added"}


class ReviewError(Exception):
    """The requested comparison cannot be built."""


def safe_text(value):
    return "".join(char if char in "\n\t" or char.isprintable() else f"\\u{{{ord(char):04x}}}"
                   for char in value)


def parse(raw):
    if len(raw.encode("utf-8")) > LIMIT:
        raise ReviewError("Range diff exceeds 4 MiB; compare a smaller series.")
    rows = []
    for number, line in enumerate(raw.split("\n"), 1):
        match = HEADER.fullmatch(line)
        if match:
            old_pos, old_id, mark, new_pos, new_id, subject = match.groups()
            old_present, new_present = mark != ">", mark != "<"
            if ((old_pos != "-" and not old_id.startswith("-")) != old_present or
                    (new_pos != "-" and not new_id.startswith("-")) != new_present or
                    (not old_present and (old_pos != "-" or not old_id.startswith("-"))) or
                    (not new_present and (new_pos != "-" or not new_id.startswith("-")))):
                raise ReviewError(f"Invalid range-diff header on line {number}.")
            rows.append({
                "old": {"position": int(old_pos), "sha": old_id} if old_present else None,
                "new": {"position": int(new_pos), "sha": new_id} if new_present else None,
                "status": STATUSES[mark], "subject": safe_text(subject or "(no subject)"),
                "delta": [],
            })
        elif rows and rows[-1]["status"] == "edited" and line.startswith("    "):
            # Remove Git's four-column interdiff indent; retain both diff markers.
            rows[-1]["delta"].append(safe_text(line[4:]))
        elif line.strip():
            raise ReviewError(f"Unrecognized range-diff output on line {number}.")
    return rows


class Git:
    def __init__(self, path):
        self.path = Path(path)
        self.env = {**os.environ, "LC_ALL": "C", "GIT_OPTIONAL_LOCKS": "0",
                    "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1"}

    def run(self, *args, input_text=None):
        try:
            result = subprocess.run(
                ["git", "--no-pager", "-c", "core.abbrev=12", "-c", "i18n.logOutputEncoding=UTF-8",
                 "-c", "diff.renames=false", "-c", "diff.noprefix=false", "-C", str(self.path), *args],
                env=self.env, capture_output=True, timeout=45, check=False,
                **({"stdin": subprocess.DEVNULL} if input_text is None else {"input": input_text.encode("ascii")}),
            )
        except FileNotFoundError as exc:
            raise ReviewError("Git is required and must be on PATH.") from exc
        except subprocess.TimeoutExpired as exc:
            raise ReviewError("Git took more than 45 seconds; compare a smaller local series.") from exc
        if result.returncode:
            diagnostic = result.stderr.decode("utf-8", errors="replace").strip()
            raise ReviewError(diagnostic or f"Git {args[0]} failed ({result.returncode}).")
        if len(result.stdout) > LIMIT:
            raise ReviewError("Git output exceeds 4 MiB; compare a smaller series.")
        return result.stdout.decode("utf-8", errors="replace")

    def resolve_range(self, spec):
        parts = spec.split("..")
        if len(parts) != 2 or any(not p or p.startswith(".") or p.endswith(".") for p in parts):
            raise ReviewError("Specify each range as BASE..TIP with both endpoints present.")
        commits = [self.run("rev-parse", "--verify", "--end-of-options", part + "^{commit}").strip()
                   for part in parts]
        if not all(re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit) for commit in commits):
            raise ReviewError("Could not resolve a range to exactly two commit IDs.")
        return "..".join(commits)


def compare(repo, old, new, title, creation_factor):
    return compare_ranges(Git(repo), old, new, title, creation_factor)


def compare_ranges(git, old, new, title, creation_factor):
    left, right = git.resolve_range(old), git.resolve_range(new)
    counts = [int(git.run("rev-list", "--count", "--no-merges", rev, "--")) for rev in (left, right)]
    if max(counts) > MAX_PATCHES:
        raise ReviewError(f"Compare at most {MAX_PATCHES} non-merge commits per range (got {counts[0]} and {counts[1]}).")
    rows = []
    if all(counts):
        raw = git.run("range-diff", "--no-color", "--no-dual-color", "--no-notes", "--no-ext-diff",
                      "--no-textconv", "--no-renames", "--patch", f"--creation-factor={creation_factor}",
                      left, right)
        rows = parse(raw)
    elif any(counts):
        side = "old" if counts[0] else "new"
        rev = left if counts[0] else right
        subjects = git.run("log", "--no-notes", "--no-color", "--no-merges", "--reverse",
                           "--format=%h%x00%s", rev, "--")
        for position, line in enumerate(subjects.rstrip("\n").split("\n"), 1):
            sha, subject = line.split("\0", 1)
            row = {"old": None, "new": None, "status": "removed" if counts[0] else "added",
                   "subject": safe_text(subject or "(no subject)"), "delta": []}
            row[side] = {"position": position, "sha": sha}
            rows.append(row)
    if [sum(row[side] is not None for row in rows) for side in ("old", "new")] != counts:
        raise ReviewError("Git returned incomplete patch details for the selected ranges.")
    size = 0
    for row in rows:
        row["patch"] = None
        if row["status"] in ("added", "removed"):
            revision = (row["old"] or row["new"])["sha"]
            patch = git.run("show", "--format=", "--no-color", "--no-notes", "--no-ext-diff", "--no-textconv",
                            "--no-renames", "--no-relative", "--submodule=short", "--patch", revision, "--")
            size += len(patch.encode("utf-8"))
            if size > LIMIT:
                raise ReviewError("Unpaired patches exceed 4 MiB; compare a smaller series.")
            row["patch"] = safe_text(patch)
    return {
        "format": "reround/1", "title": safe_text(title), "git": git.run("--version").strip(),
        "old": {"label": safe_text(old), "range": left},
        "new": {"label": safe_text(new), "range": right}, "rows": rows,
    }
