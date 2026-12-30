import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from reround.checkpoint import github_range, list_saved, resolve, save
from reround.core import Git, ReviewError, compare, parse
from reround.demo import demo
from reround.report import render_html


class ParserTests(unittest.TestCase):
    def test_preserves_both_diff_layers_and_ignores_blank_lines(self):
        rows = parse(" 1: aaaa ! 1: bbbb Adjust timeout\n    @@ config.js\n    -+20\n    ++30\n\n")
        self.assertEqual(rows[0]["delta"], ["@@ config.js", "-+20", "++30"])

    def test_rejects_corrupt_output(self):
        for raw in ("not a range diff", "1: aaaa > 1: bbbb Invalid"):
            with self.subTest(raw=raw), self.assertRaises(ReviewError):
                parse(raw)

    def test_report_embeds_untrusted_text_as_data(self):
        data = {"title": "</script><script>alert(1)</script>", "rows": []}
        html = render_html(data)
        self.assertNotIn(data["title"], html)
        payload = re.search(r'<script id="review-data" type="application/json">(.*?)</script>', html)[1]
        self.assertEqual(json.loads(payload), data)


class IntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = demo(60)

    def test_real_series_contains_all_four_statuses(self):
        rows = {row["status"]: row for row in self.report["rows"]}
        self.assertEqual(set(rows), {"same", "edited", "removed", "added"})
        self.assertNotEqual(rows["same"]["old"]["sha"], rows["same"]["new"]["sha"])
        self.assertIn("-+  attempts: 3,", rows["edited"]["delta"])
        self.assertIn("++  attempts: 5,", rows["edited"]["delta"])
        self.assertIn("retry.test.js", rows["added"]["patch"])
        self.assertIn("rollout-notes.txt", rows["removed"]["patch"])
        self.assertNotIn("Document worker deployment", json.dumps(self.report))

    def test_empty_ranges_and_worktree_unchanged(self):
        with TemporaryDirectory() as directory:
            repo = Path(directory)
            git = Git(repo)
            git.run("init", "--quiet", "--template=")
            git.run("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
                    "-c", "core.hooksPath=.", "commit", "--allow-empty", "-m", "Root")
            path = repo / "a.txt"
            path.write_text("checked in\n", encoding="utf-8")
            git.run("add", "--", "a.txt")
            git.run("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
                    "-c", "core.hooksPath=.", "commit", "-m", "Add a")
            path.write_text("local edit\n", encoding="utf-8")
            self.assertEqual(compare(repo, "HEAD..HEAD", "HEAD..HEAD", "Empty", 60)["rows"], [])
            for old, new, status in (("HEAD..HEAD", "HEAD~..HEAD", "added"), ("HEAD~..HEAD", "HEAD..HEAD", "removed")):
                row, = compare(repo, old, new, "One side empty", 60)["rows"]
                self.assertEqual(row["status"], status)
                self.assertIn("+checked in", row["patch"])
            self.assertEqual(path.read_text(encoding="utf-8"), "local edit\n")
            self.assertEqual(save(git, "pr-42-v1", "HEAD~..HEAD"), tuple(git.resolve_range("HEAD~..HEAD").split("..")))
            self.assertEqual(list_saved(git), ["pr-42-v1"])
            original = git.resolve_range(resolve("@pr-42-v1"))
            with self.assertRaisesRegex(ReviewError, "already exists"):
                save(git, "pr-42-v1", "HEAD..HEAD")
            self.assertEqual(git.resolve_range(resolve("@pr-42-v1")), original)

    def test_github_lookup_reads_current_ids_only(self):
        base, head = "a" * 40, "b" * 40
        with patch("reround.checkpoint.subprocess.run") as run, patch.object(Git, "resolve_range") as local:
            run.return_value = subprocess.CompletedProcess([], 0, json.dumps({"baseRefOid": base, "headRefOid": head}).encode(), b"")
            self.assertEqual(github_range(Git("."), "friend/project", "42"), f"{base}..{head}")
            self.assertEqual(run.call_args.args[0], ["gh", "pr", "view", "42", "--repo", "github.com/friend/project", "--json", "baseRefOid,headRefOid"])
            local.side_effect = ReviewError("missing")
            with self.assertRaisesRegex(ReviewError, "refs/pull/42/head"):
                github_range(Git("."), "friend/project", "42")

    def test_invalid_checkpoint_names_are_rejected(self):
        for name in ("@other/pr", "@../bad", "@", "@UPPER"):
            with self.subTest(name=name), self.assertRaises(ReviewError):
                resolve(name)

    def test_invalid_ranges(self):
        for ref in ("main...topic", "main..", "..HEAD", "--help"):
            with self.subTest(ref=ref), self.assertRaises(ReviewError):
                Git(".").resolve_range(ref)

    def test_cli_refuses_to_clobber_a_report(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "review.html"
            path.write_text("keep me", encoding="utf-8")
            result = subprocess.run([sys.executable, "-m", "reround", "demo", "-o", str(path)], capture_output=True)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(path.read_text(encoding="utf-8"), "keep me")
