---
status: accepted
date: 2026-12-10
decision-makers: hawkeyexl
---

# Gate releases on the full test matrix; Linux-first pull requests

## Context and Problem Statement

[ADR 01000](01000-release-on-merge.md) cuts a release on every push to `main`. `release.yml` runs
`npm ci` and semantic-release, and nothing else. The unit tests (`ci.yml`) and the integration
legs that run the action on Ubuntu, Windows, and macOS (`test.yml`) run only on the pull request,
against the PR's merge commit. The merged tree that ships is never tested, and a release can go
out while a test on `main` is red.

Meanwhile every pull request waits for Windows and macOS runners. The Windows legs take the
longest (median 2.4 min, max 6.4) and set the PR's wall-clock, which reached 63 min while it
queued for runners.

The Doc Detective monorepo adopted the same split in its ADR 01269: a pull request gets fast,
partial feedback, and a release gets complete validation.

## Decision Drivers

* Nothing ships that hasn't passed the unit tests and every integration leg on every OS.
* A pull request that knowingly affects one platform can still get that platform's legs.
* Label names match the monorepo's, so contributors learn one set.
* `scripts/verify-major-release.test.mjs` pins the `release` job and its `npx semantic-release`
  step. Both stay.

## Considered Options

* **A. Release `needs` the unit and integration workflows; PR integration legs run on Ubuntu
  unless a `ci:*` label adds an OS** (chosen).
* **B. Add the release gate only, and keep every OS on pull requests.**
* **C. Leave it as it is.**

## Decision Outcome

Chosen: **option A**.

* `ci.yml` and `test.yml` gain `workflow_call`. `release.yml` calls them as `unit` and
  `integration`, and `release` has `needs: [unit, integration]`. On a push, `test.yml` runs every OS
  with `fail-fast`.
* On a pull request, `pass-tests` and `fail-tests` run on Ubuntu. The `ci:windows` and `ci:macos`
  labels add those OSes, and `ci:all-os` adds both. Adding or removing a label re-runs the workflow.
  Changes to any other label get their own concurrency group and skip every job, so they don't
  cancel a run or start one.
* A manual run (`workflow_dispatch`) runs every OS.

### Consequences

* Good, because a release is cut only from a tree that passed every test on every OS.
* Good, because a pull request no longer waits for Windows and macOS runners by default.
* Bad, because an unlabeled Windows-only or macOS-only regression surfaces on `main`, in the
  release run after merge. It blocks the release until it's fixed.
* Neutral, because a release takes a few minutes longer: it waits for the matrix.

### Confirmation

`scripts/verify-major-release.test.mjs` asserts that `release` needs `unit` and `integration`, that
both called workflows are callable, and that the integration matrix reads the `ci:*` labels and
runs every OS off a pull request. This PR's own run shows the Ubuntu legs only, and the first
release after merge shows all three OSes before `release`.

## Pros and Cons of the Options

### A. Release gate, Linux-first pull requests

* Good, because it closes the untested-release gap and shortens pull requests.
* Bad, because platform regressions can land on `main` before they're caught.

### B. Release gate only

* Good, because platform regressions stay on the pull request.
* Bad, because every pull request still waits for Windows and macOS runners.

### C. Leave it

* Good, because nothing changes.
* Bad, because releases ship from a tree no workflow tested.
