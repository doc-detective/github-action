---
status: accepted
date: 2026-12-10
decision-makers: hawkeyexl
---

# Shard runs across jobs and merge their results

## Context and Problem Statement

A large doc set takes a long time to test in one job. Doc Detective 5.14.0 adds two CLI pieces:
`--shard <index>/<total>`, which runs one slice of the specs and adds a top-level `shard` object to
the results, and `doc-detective merge <paths...>`, which checks that a set of shard results is
complete and writes one results file with the normal run's shape and exit code.

The CLI can't move results between machines. In GitHub Actions, each shard is a job, and something
has to carry each job's results to one place, merge them, and report once: one pull request
comment, one issue, one compare-cache entry. How does the action expose that?

## Decision Drivers

* A user who wants sharding writes one short block of YAML, not a planner, a matrix, and an
  artifact dance.
* A user with an existing matrix (OS, browser) can still shard inside it.
* Reporting happens once per sharded run, not once per shard.
* No new token scope beyond what Actions artifacts already need.

## Considered Options

* **A. Building blocks only**: `shard` and `merge_shards` inputs; the user writes the matrix and
  merge job.
* **B. Building blocks plus a reusable workflow** that plans, shards, and merges (chosen).
* **C. The action dispatches its own shard workflows through the API** and waits for them.

## Decision Outcome

Chosen option: **B**, because the reusable workflow gives the one-line path, and the inputs it is
built from stay available to users whose workflows don't fit it.

Behavior decided:

1. **Inputs.** `shard` (string, default empty) takes the CLI's `<index>/<total>` form and passes it
   through as `--shard <value>`. `merge_shards` (boolean, default `false`) turns on merge mode.
   Setting both fails the step: ``Couldn't start: set `shard` or `merge_shards`, not both.`` A
   `shard` that isn't two whole numbers with `1 <= index <= total` fails the step:
   ``Couldn't read `shard`: set it to `<index>/<total>`, like `1/4`, not `<value>`.`` Both need
   Doc Detective 5.14.0 or later.
2. **Label.** Shard and merge jobs pair up through a label built from the `matrix` input with its
   `shard` key removed, keys sorted at every depth, and the `shard_group` input (string, default
   empty). The label is a readable slug of letters, digits, and dashes, at most 50 characters, then
   the first 8 hex digits of a SHA-256 of the canonical matrix and group, so matrices that slug
   alike still differ. A null or empty matrix with no group gives no label. The merge job's matrix
   lacks the `shard` key, so both sides compute the same label. `shard_group` keeps two suites
   sharded in one workflow run apart.
3. **Shard mode.** The action runs as usual with `--shard`, sets the `results` output, then uploads
   the results JSON as the artifact `doc-detective-shard-<index>-of-<total>[-<label>]`, through
   `@actions/artifact`. It still restores the previous results for comparison. It skips the pull
   request comment, `create_issue_on_fail`, `create_pr_on_change`, and saving the compare cache:
   those belong to the merged run.
4. **Merge mode.** The action lists this workflow run's artifacts named
   `doc-detective-shard-<n>-of-<total>[-<label>]` with an exactly matching label, downloads them to
   a fresh folder in the runner's temp directory, and runs `npx doc-detective merge <folder> --output
   <path>` through the same path as a normal run, adding `--fail-on new` when `fail_on` is `new`.
   `exit_on_fail` applies to the merge's exit code the way it applies to a run's. The action then
   sets `results` and `comparison`, comments on the pull request, files the issue on failure, and
   saves the merged results to the compare cache. It skips Android setup, the iOS cache, and
   `create_pr_on_change`: the merge job runs no tests. No artifact found fails the step:
   ``Couldn't merge results: no shard results were uploaded in this workflow run. Run the shard
   jobs with `shard` first.`` An incomplete set fails in the CLI, which names what is missing.
5. **Compare cache.** Shard and merge jobs use the job name `sharded-<label>` (`sharded` with no
   label) in the compare-cache key instead of their own job names, so shards restore what their
   merge job saved and independent suites keep separate baselines. Like a normal run,
   the key also holds the OS, `config`, `input`, and `working_directory`, so the merge job uses the
   same values and OS as its shards.
6. **Reusable workflow.** `.github/workflows/sharded.yml` (`on: workflow_call`) has three jobs.
   `plan` runs `doc-detective --dry-run --json --shard 1/1` and reads `shard.runSpecs`. With
   `shards: auto` it picks `min(max_shards, max(1, ceil(runSpecs / 10)))`; a whole number is used
   as given; `max_shards` must be a whole number of 1 or more. Both checks fail the plan with a
   ``Couldn't read `<input>`…`` message and exit code 2. A `group` input, defaulting to the `input`
   and `config` values, becomes `shard_group`, so two calls with different inputs stay apart. `shard` runs the action once per shard, `fail-fast: false`, after an optional `setup`
   command. `merge` runs with `if: always()` and `merge_shards: true` and exposes `results`,
   `comparison`, and `issue_url`. It references the action as `doc-detective/github-action@v2`,
   because inside a reusable workflow `uses: ./` resolves against the caller's checkout.

### Consequences

* Good: `uses: doc-detective/github-action/.github/workflows/sharded.yml@v2` is the whole setup
  for most users.
* Good: one pull request comment, one issue, one compare-cache entry per sharded run.
* Bad: `beforeAll` and `afterAll` hooks run once per shard, not once per run.
* Bad: file changes the shards make never reach `create_pr_on_change`.
* Bad: the reusable workflow runs the published `v2` action, not the commit the workflow file came
  from, so its own test exercises the release, not the pull request.
* Bad: `auto` sizes shards by spec count, not duration, so a few slow specs can make one shard the
  long pole.

### Confirmation

`npm test` covers input parsing, the label and artifact-name rules, the merge CLI arguments, and
the upload and download helpers against a fake artifact client. `test-sharded.yml` runs the
reusable workflow end to end with two shards on `workflow_dispatch`, once Doc Detective 5.14.0 is
published.

## Pros and Cons of the Options

### A. Building blocks only

* Good: the smallest change, and it fits any workflow shape.
* Bad: every user writes the planner, the matrix, and the merge job, and gets the label pairing
  wrong at least once.

### B. Building blocks plus a reusable workflow

* Good: one line for the common case; the building blocks remain for the rest.
* Bad: a reusable workflow is a second public interface to keep compatible.

### C. Action-dispatched workflows through the API

* Good: a single `uses:` step in the user's existing job.
* Bad: needs `actions: write`, a workflow file to dispatch, and a job that sits idle, billed, while
  it polls the others. Rejected.
