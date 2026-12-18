---
status: accepted
date: 2026-12-18
decision-makers: hawkeyexl
---

# Take the results and summary paths from Doc Detective

## Context and Problem Statement

Issue #86 asks for `results_path` and `summary_path` outputs, so a later step can upload or read the results file and
the Markdown summary without hard-coding paths. The action knows the `--output` file it passes, and it reads
`<runDir>/testResults.md` for comments and issues. Both are the action's guesses at what Doc Detective wrote.

Doc Detective now names the files it wrote in the results, in `files`, as absolute paths
(doc-detective/doc-detective ADR 01307). Where should the outputs come from, and what do they hold in `shard` and
`merge_shards` jobs and with older CLIs?

## Decision Drivers

- The same paths any other CI system reads, not rules the action copies.
- An output never names a file that isn't there.
- Older CLIs, which the `version` input still allows, keep working.

## Considered Options

- **A. Read `files`, and fall back to the action's own paths for an older CLI.**
- **B. Derive both paths in the action.**

## Decision Outcome

Chosen option: **A**, as `reportPaths` in `src/loadResults.ts`.

| Output | From `files` | Older CLI, without `files` |
|---|---|---|
| `results_path` | `files.output`, the `--output` file | The `--output` path the action passed |
| `summary_path` | `files.runSummary`, or empty | `<runDir>/testResults.md` if it exists, or empty |

When `files` is there but has no `runSummary`, Doc Detective wrote none, so `summary_path` is empty rather than a
derived path.

`results_path` is the `--output` file, as the issue asks: it's the whole report, `files` included. The run folder's
`testResults.json` sits beside the screenshots, and `summary_path`'s folder leads to it.

Each call of the action passes `--output` a file in a new folder under `RUNNER_TEMP`, so a second call in the job can't
overwrite the file an earlier step's `results_path` names.

A `shard` job sets both from its own run, so they name that shard's slice. A `merge_shards` job runs
`doc-detective merge` with `--output`, so they name the merged results and the merged run folder's summary. The
reusable `sharded.yml` doesn't expose them: a path on the merge job's runner means nothing to the caller's job.

### Consequences

- Good: no new path rules in the action, and an older CLI still gets both outputs where the files exist.
- Bad: with an older CLI, `summary_path` relies on the run folder layout, as the comment and issue already do.

### Confirmation

`src/loadResults.test.ts`: `files` wins, a `files` without `runSummary` gives an empty `summary_path`, and an older
CLI's results fall back to the `--output` path and an existing `testResults.md`.

## Pros and Cons of the Options

### A. Read `files`

- Good: matches what Doc Detective wrote, in every job type.
- Bad: two code paths until older CLIs age out.

### B. Derive in the action

- Good: works the same on every CLI version.
- Bad: names a summary that failed to write, and repeats rules every other CI system would also have to repeat.
