"""Reround command line."""

import argparse
import json
from pathlib import Path
import sys

from . import __version__
from .core import ReviewError, compare, safe_text
from .demo import demo
from .report import render_html


def render_text(report):
    lines = [report["title"], f'{report["old"]["label"]} -> {report["new"]["label"]}', ""]
    for row in report["rows"]:
        old = row["old"]["sha"] if row["old"] else "-"
        new = row["new"]["sha"] if row["new"] else "-"
        lines.append(f'[{row["status"].upper():7s}] {old:12s} -> {new:12s}  {row["subject"]}')
    if not report["rows"]:
        lines.append("Neither range contains a non-merge commit.")
    return "\n".join(lines) + "\n"


def build_parser():
    parser = argparse.ArgumentParser(prog="reround", description="See what changed after a Git patch series was rewritten.")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    commands = parser.add_subparsers(dest="command", required=True)
    review = commands.add_parser("review", help="review two locally available BASE..TIP ranges")
    review.add_argument("old", help="the previously reviewed BASE..TIP range")
    review.add_argument("new", help="the proposed BASE..TIP range")
    review.add_argument("--repo", type=Path, default=Path("."), help="path inside the local Git repository")
    review.add_argument("--title", default="Patch series review")
    example = commands.add_parser("demo", help="build and compare a synthetic rebase")
    for command in (review, example):
        command.add_argument("--creation-factor", type=int, default=60,
                             help="Git pairing sensitivity; larger values favor pairing (default: 60)")
        command.add_argument("--format", choices=("html", "text", "json"), default="html")
        command.add_argument("--output", "-o", type=Path, help="save to a new file instead of stdout")
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if not 1 <= args.creation_factor <= 999:
        parser.error("--creation-factor must be between 1 and 999")
    try:
        if args.command == "demo":
            report = demo(args.creation_factor)
        else:
            report = compare(args.repo, args.old, args.new, args.title, args.creation_factor)
        if args.format == "html":
            output = render_html(report)
        elif args.format == "json":
            output = json.dumps(report, indent=2) + "\n"
        else:
            output = render_text(report)
        if args.output:
            with args.output.open("x", encoding="utf-8", newline="\n") as stream:
                stream.write(output)
        else:
            if hasattr(sys.stdout, "reconfigure"):
                sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
            sys.stdout.write(output)
        return 0
    except BrokenPipeError:
        return 1
    except (OSError, ReviewError) as exc:
        print(f"reround: {safe_text(str(exc))}", file=sys.stderr)
        return 2
