"""Save immutable review checkpoints using local Git refs."""

import json
import re
import subprocess

from .core import ReviewError


PREFIX = "refs/reround"
NAME = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?")
OID = re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})")


def names(name):
    if not NAME.fullmatch(name):
        raise ReviewError("Use a checkpoint name of 1–64 lowercase letters, digits, or hyphens.")
    return f"{PREFIX}/{name}/base", f"{PREFIX}/{name}/tip"


def resolve(value):
    if not value.startswith("@"):
        return value
    base, tip = names(value[1:])
    return f"{base}..{tip}"


def save(git, name, spec):
    base_ref, tip_ref = names(name)
    base, tip = git.resolve_range(spec).split("..")
    try:
        git.run("update-ref", "--no-deref", "--stdin",
                input_text=f"create {base_ref} {base}\ncreate {tip_ref} {tip}\n")
    except ReviewError as exc:
        raise ReviewError(f"Could not create @{name}; choose a new name if it already exists. {exc}") from exc
    return base, tip


def list_saved(git):
    refs = git.run("for-each-ref", "--format=%(refname)", PREFIX).splitlines()
    bases = {ref[len(PREFIX)+1:-5] for ref in refs if ref.endswith("/base")}
    tips = {ref[len(PREFIX)+1:-4] for ref in refs if ref.endswith("/tip")}
    return sorted(bases & tips)


def github_range(git, repository, number):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+", repository):
        raise ReviewError("Use OWNER/REPO with --github.")
    if not re.fullmatch(r"[1-9][0-9]{0,9}", number):
        raise ReviewError("Use a numeric pull request number with --github.")
    try:
        result = subprocess.run(["gh", "pr", "view", number, "--repo", f"github.com/{repository}",
                                 "--json", "baseRefOid,headRefOid"],
                                cwd=git.path, capture_output=True, timeout=20, check=False,
                                env={**git.env, "GH_PROMPT_DISABLED": "1"}, stdin=subprocess.DEVNULL)
    except FileNotFoundError as exc:
        raise ReviewError("GitHub checkpoints require the gh CLI on PATH.") from exc
    except subprocess.TimeoutExpired as exc:
        raise ReviewError("GitHub did not respond within 20 seconds.") from exc
    if result.returncode:
        raise ReviewError(f"gh pr view failed: {result.stderr.decode('utf-8', errors='replace').strip()}")
    try:
        payload = json.loads(result.stdout)
        base, head = payload["baseRefOid"], payload["headRefOid"]
        if not OID.fullmatch(base) or not OID.fullmatch(head):
            raise ValueError("invalid commit ID")
    except (ValueError, TypeError, KeyError) as exc:
        raise ReviewError("GitHub returned invalid pull request commit IDs.") from exc
    try:
        git.resolve_range(f"{base}..{head}")
    except ReviewError as exc:
        raise ReviewError(f"PR commits are missing locally. Fetch the base branch and refs/pull/{number}/head "
                          "from the GitHub repository, then retry. Shallow clones may need more history.") from exc
    return f"{base}..{head}"
