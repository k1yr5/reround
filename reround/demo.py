"""Build a real, synthetic rebase to exercise Git end to end."""

from pathlib import Path
from tempfile import TemporaryDirectory

from .core import Git, compare_ranges


def demo(creation_factor):
    with TemporaryDirectory(prefix="reround-") as directory:
        root = Path(directory)
        hooks = root / "no-hooks"
        hooks.mkdir()
        git = Git(root)
        git.env.update({
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": str(root / "no-global-config"),
            "GIT_AUTHOR_NAME": "Reround Demo", "GIT_AUTHOR_EMAIL": "demo@example.invalid",
            "GIT_COMMITTER_NAME": "Reround Demo", "GIT_COMMITTER_EMAIL": "demo@example.invalid",
            "GIT_AUTHOR_DATE": "2026-01-01T12:00:00Z", "GIT_COMMITTER_DATE": "2026-01-01T12:00:00Z",
        })
        for name in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY",
                     "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS",
                     "GIT_TEMPLATE_DIR", "GIT_NAMESPACE"):
            git.env.pop(name, None)
        git.run("init", "--quiet", "--initial-branch=main", f"--template={hooks}", "--object-format=sha1")
        git.run("config", "core.hooksPath", str(hooks))
        git.run("config", "core.autocrlf", "false")
        git.run("config", "commit.gpgSign", "false")

        def commit(subject, path, content):
            (root / path).write_bytes(content.encode("utf-8"))
            git.run("add", "--", path)
            git.run("commit", "--quiet", "-m", subject)

        commit("Start the worker service", "README.md", "# Driftline worker\n")
        def policy(retries):
            return (
                'export const retryPolicy = {\n'
                '  retryableStatusCodes: [408, 429, 500, 502, 503, 504],\n'
                '  respectRetryAfter: true,\n'
                f'  attempts: {retries},\n'
                '  initialDelayMs: 200,\n  maxDelayMs: 2_000,\n  jitter: true,\n};\n'
            )

        commit("Seed worker defaults", "retry.js", policy(1))
        git.run("tag", "base-v1")

        def series(retries):
            commit("Tag outbound requests", "headers.js",
                   'export function withRequestId(headers, id) {\n'
                   '  return { ...headers, "x-request-id": id };\n}\n')
            commit("Tune retry policy", "retry.js", policy(retries))

        git.run("checkout", "--quiet", "-b", "review-v1")
        series(3)
        commit("Add temporary rollout logging", "rollout-notes.txt", "Log rollout IDs during the staging trial.\n")

        git.run("checkout", "--quiet", "main")
        commit("Document worker deployment", "README.md", "# Driftline worker\n\nDeploy via the staging queue first.\n")
        git.run("tag", "base-v2")
        git.run("checkout", "--quiet", "-b", "review-v2")
        series(5)
        commit("Test retry exhaustion", "retry.test.js",
               'import assert from "node:assert/strict";\nimport { retryPolicy } from "./retry.js";\n\n'
               'assert.equal(retryPolicy.attempts, 5);\n')
        return compare_ranges(git, "base-v1..review-v1", "base-v2..review-v2", "Retry policy · second review", creation_factor)
