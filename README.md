# Reround

**Pick up where you left off after a rebase.**

When both the branch and its base move, a diff between the two tips can show upstream work you never needed to review. Reround compares the **two patch series** and gives you one interactive HTML file: see which patches stayed the same, inspect edits side by side, and mark what you've reviewed.

[**Try the interactive demo**](https://k1yr5.github.io/reround/) · [Download the release](https://github.com/k1yr5/reround/releases/latest) · [MIT](LICENSE)

[![CI](https://github.com/k1yr5/reround/actions/workflows/ci.yml/badge.svg)](https://github.com/k1yr5/reround/actions/workflows/ci.yml)

[![Reround showing an edited retry policy, with the old and new versions side by side](docs/preview.png)](https://k1yr5.github.io/reround/)

## Try it

From a checkout, with Python 3.10+ and Git 2.30+ on `PATH`:

```sh
python -m reround demo -o review.html
```

Open `review.html` in a browser. The demo builds real commits in a temporary repository. The base moves, a retry limit changes from **3 to 5**, and another commit is added. Try the Edited filter and export a Markdown review checklist.

To use `reround` outside the checkout, install the wheel from the release with `python -m pip install reround_git-0.3.0-py3-none-any.whl`, or install from source with `python -m pip install .`. There are no Python runtime dependencies.

## Save a review before the next force-push

Fetch the PR's base and head into your local clone, then save the current round. After the author pushes, fetch again and save the new round:

```sh
reround save pr-42-v1 42 --github owner/repo
# After the update, fetch the PR's base branch and head again.
reround save pr-42-v2 42 --github owner/repo
reround review @pr-42-v1 @pr-42-v2 --title "PR #42 / round 2" -o review.html
```

For example, `git fetch origin main refs/pull/42/head` fetches a PR targeting `main` when `origin` points at the base repository. GitHub mode uses your existing `gh` authentication to read the current base and head commit IDs. It requires the corresponding objects and history in your local clone; it doesn't fetch or post to GitHub. For a local branch, use `reround save NAME BASE..TIP`. `reround list` shows saved checkpoints.

Each checkpoint keeps both commits reachable in `refs/reround/` even if the branch moves. Existing checkpoints cannot be overwritten, and ordinary branch pushes leave them local. Avoid `git push --mirror` if you want them to stay private.

## Compare your own review rounds

```sh
reround review reviewed-base..reviewed-tip proposed-base..proposed-tip -o review.html
```

Each range must be available locally. Use the base that was appropriate to **that** round, not today's main branch for both. For example, these commands use two snapshots you've already saved as `review-v1` and `review-v2`:

```sh
git merge-base main review-v1
git merge-base main review-v2
# Substitute the two printed hashes for BASE_V1 and BASE_V2 below.
reround review BASE_V1..review-v1 BASE_V2..review-v2 -o review.html
```

If the old tip isn't saved, look for it in a local reflog before it expires. Reround can't reconstruct objects that aren't in the repository. `--repo PATH` selects a checkout, and `--title "Checkout PR / round 2"` names your report. `--format text` gives a terminal summary; `--format json` gives a versioned snapshot with the interdiff and unpaired patches. Output goes to stdout by default; `-o` never overwrites an existing file.

| Label | How to read it |
| --- | --- |
| Same | Git matched the same patch; rebasing can still give it a new commit ID. |
| Edited | Git matched related patches. In the side-by-side view, the first diff layer is the color; any leading `+`/`-` in the cell belongs to the patch itself. |
| Added / Removed | Git did not pair the commit. The report includes its local patch. Dropped, squashed, or substantially revised patches can also appear unpaired. |

Select a commit in the patch map to jump to its comparison. Click a status card to filter patches, or press `/` to search by subject or displayed commit ID. The arrow keys move through patches when the list has focus. The Unreviewed filter and progress bar help finish a round. Review ticks are session-only; download the Markdown checklist before closing the tab. The HTML includes commit subjects and source changes, so share it with the same care as the diff. The report runs offline, respects the browser's reduced-motion preference, and sends no telemetry.

## How it compares

[Git range-diff](https://git-scm.com/docs/git-range-diff) does the matching. Reround is useful when you want an offline interface or a portable artifact; for a terminal-only workflow, `git range-diff old-base..old-tip new-base..new-tip` already performs the comparison. [gh-post-range-diff](https://github.com/svenvanheugten/gh-post-range-diff) covers the separate case of posting a report on force-push events.

- Pairing is heuristic, not proof of equivalent behavior. Use `--creation-factor N` to adjust pairing; larger values favor matching (default `60`). Merge commits are excluded.
- Up to 100 non-merge commits per side. The interdiff and the combined unpaired patch text each have a 4 MiB output cap. Binary content is described by Git, not embedded.
- Exit `0` means the report was generated, even if there are edits; `2` means input, Git, or output failed.

## Develop

```sh
python -m unittest discover -s tests -v
```

If you edit `ui/app.js`, run `npm ci` and `npm run build` to rebuild the bundled controller, then commit it. The report embeds [Motion](https://motion.dev/) (formerly Framer Motion) and its [MIT notice](reround/web/motion-license.txt). End users don't need Node, React, or a CDN.
