---
status: accepted
date: 2026-12-15
decision-makers: hawkeyexl
---

# Review by risk tier, and require all of CI

## Context and Problem Statement

The Claude review ran on every pull request, but nothing depended on it: no rule said which changes
need a person, and `main` required an approval without requiring any check to pass. The Doc Detective
monorepo solved this in its [ADR 01291](https://github.com/doc-detective/doc-detective/blob/main/adrs/01291-verified-convergent-review-and-security-pass.md) (verified, capped review rounds and a
security pass), [ADR 01292](https://github.com/doc-detective/doc-detective/blob/main/adrs/01292-risk-tiered-approval.md) (risk tiers), and
[ADR 01294](https://github.com/doc-detective/doc-detective/blob/main/adrs/01294-measure-and-improve-the-reviewer.md) (metrics). How much of that fits here?

## Decision Drivers

* A change that can break users' workflows gets a person's review. Others don't wait for one.
* A pull request no person reviews must pass all of CI, not a chosen subset.
* The rules match the monorepo's, so maintainers learn one set.

## Considered Options

* **A. Adopt the monorepo's review, tiers, gate, and weekly metrics** (chosen).
* **B. Also copy its reviewer test set and nightly review.**
* **C. Leave it as it is.**

## Decision Outcome

Chosen: **option A**.

* `REVIEW.md` holds the review rules. The Claude review follows it, after a separate job reviews
  security.
* `.github/CODEOWNERS` lists the High paths: workflows, release config, the major-release guard, the
  gate scripts, and `action.yml`. They need a maintainer as well as the Claude bot. Every other path
  can merge on the bot's approval.
* The bot may approve only a maintainer's pull request with no open **Important** or **Security**
  finding. A workflow step dismisses any other bot approval.
* `all-checks` waits for every other check and fails if one fails. It's the one required check.
* `ci.yml`, `test.yml`, and `all-checks.yml` run in the merge queue. The integration legs run on
  Ubuntu there. The release still runs every OS, per [ADR 01002](01002-gate-releases-on-the-full-test-matrix.md).
* The scripts are copies of the monorepo's. A change to one should go to the others.

### Consequences

* Good, because low-risk changes merge without waiting for a person.
* Good, because `main` can't take a pull request with a failing check.
* Bad, because `dist/` isn't a High path. Every source change rebuilds it, so the `ci.yml` check that
  it matches `src/` guards it instead.
* Bad, because the copied scripts can drift from the monorepo's.

### Confirmation

`scripts/review-gate.test.mjs` covers the approval rule, what `all-checks` counts as passing, the High
paths, and the merge queue triggers.

### Amendment: the reviewer has to run its subagents (2026-12-16)

A model can skip the finders and verifiers and still post a clean review. The review job now counts
the subagents that ran, as the monorepo's ADR 01294 describes.

* A review that falls short fails its job, and the workflow dismisses the bot's approval. The approval
  exists until then, and stays if GitHub refuses the dismissal.
* A rejected review doesn't cover its commit, so a re-run reviews the same diff again.

### Amendment: Opus for every review (2026-12-16)

Every review now uses Opus 5.5, not only those of sensitive paths. On the monorepo's eval it found 4 of 8
bugs, and Sonnet 5.5 found 2. The sensitive paths still get the deeper review.

## Pros and Cons of the Options

### A. Review, tiers, gate, and metrics

* Good, because it covers the merge decision and costs no tokens beyond the reviews.

### B. Everything

* Bad, because a nightly review uses tokens every night on a small codebase.

### C. Leave it

* Bad, because a pull request with a failing check can merge.
