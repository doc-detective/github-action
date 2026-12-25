---
status: accepted
date: 2026-12-19
decision-makers: hawkeyexl
---

# Fail on an unsupported Node.js

## Context and Problem Statement

`npx` runs Doc Detective on the job's Node.js. CLI 5.2.1 and later need `^24.22.1 || >=26.12.1`. The action checked
`node --version` and logged a warning when the job's Node.js was outside that range, then ran anyway. The run then
failed later, or not at all, in ways that don't point at Node.js.

A project that pins its own Node.js, such as 22 in `.nvmrc`, could set up two Node.js versions in one job: its own for
install and its server, and a supported one for the action. Should the action keep warning and leave that to the
workflow, or fail?

## Decision Drivers

- A wrong Node.js shows up as one clear error, at the start.
- Workflow templates stay one `actions/setup-node` step.
- A setup that a pinned CLI supports keeps working.

## Considered Options

- **A. Fail the action when the job's Node.js is outside the range.**
- **B. Keep the warning, and teach workflows to set up a second Node.js.**

## Decision Outcome

Chosen option: **A**, as `assertSupportedNode` in `src/nodeVersion.ts`. When `version` is `latest`, or a version or
range that can install CLI 5, and `node --version` is outside the range, the action fails before it runs Doc Detective,
with an error that names the range it checked and the `actions/setup-node` versions to use. An exact `version` from
5.0.0 through 5.2.0 uses that release's range, `>=24.15.0`. Unreadable `node --version` output, an empty `version` and
dist-tags still pass.

### Consequences

- Good, because the error names the Node.js the job runs and the `actions/setup-node` step to add.
- Good, because templates need one `actions/setup-node`, with `node-version: ^24.22.1` or `^26.12.1`. A bare
  `24` or `26` can resolve to an older release cached on the runner.
- Bad, because a job that ran with the warning and passed now fails. A range such as `^5` on Node.js 24.15 is one.
- Bad, because a project whose install needs an older Node.js has to set that up itself, then a supported one before the
  action.

### Confirmation

`src/nodeVersion.test.ts` covers the throw, the supported versions, unreadable output, and exact pins before 5.2.1.

## Pros and Cons of the Options

### A. Fail the action

- Good, because the failure is early and says what to change.
- Bad, because it can fail jobs that used to pass.

### B. Keep the warning

- Good, because nothing that runs today breaks.
- Bad, because a warning in a log is easy to miss, and the later failure doesn't name Node.js.
- Bad, because every workflow template carries a second setup step for a case most projects don't have.
