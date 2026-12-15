# Review guidance

Rules for anyone reviewing a PR in this repo, automated or human. This file says what matters and
how to report it.

## What failure looks like here

| Area | It's broken when… |
|---|---|
| Inputs and outputs (`action.yml`, `src/actionInputs.ts`) | A workflow that worked on `v2` stops working, a default changes silently, or `action.yml` and README.md disagree. |
| Outcome (`src/outcome.ts`, `src/index.ts`) | The step passes when a spec failed, or fails on something the user can't act on. |
| Issues, comments, pull requests | Results break out of their code block, a comment lands on the wrong PR, or a stale comment stays up. |
| Shell and git (`src/git.ts`, `src/runCli.ts`) | Arguments are joined into a string instead of passed as an array, or `working_directory` is ignored. |
| Caching (`src/runtimeCache.ts`) | A cache is saved after a failed install, or restored for a different CLI version. |
| Shards (`src/shards.ts`, `sharded.yml`) | Two shards or two calls overwrite each other's results, or a missing shard looks like a pass. |
| Platforms | It works on Linux only: Windows paths, quoting, or a tool the runner doesn't have. |
| CI and release | `dist/` doesn't match `src/`, a gate is skipped, or a floating tag moves backward. |

## Skip

Don't review the content of `dist/`. Check only that it was rebuilt when `src/` changed. Skip
`package-lock.json`.

Don't raise:

- Style or formatting with no effect on behavior.
- A choice a comment or ADR already explains, unless you show it's wrong.
- A PR description that lags the code.

## Findings

- Tag every finding with one of:
  - **Important**: a bug this PR introduces or makes worse. Fix it, or resolve it with a reason.
  - **Nit**: minor and optional. Post at most 3 nits per review. Drop the rest.
  - **Pre-existing**: a real bug the PR didn't introduce. It doesn't block.
- Cite file:line evidence for every finding: the line that's wrong, and what proves it.
  Don't guess from a name.
- Flag the class of bug, not one line. If the same mistake appears elsewhere in the diff, say where.
- For a bug fix, check that it fixes the root cause in the shared code, not one caller's symptom.
- Don't repeat a finding from an earlier review on this PR. On a later round, review only what
  changed since the last reviewed commit, and say so.
- From the 4th round, post only new **Important** findings. Ask the author to step back and
  reconsider the approach.
- Security findings come from a separate review and are tagged **Security**. Treat them like
  **Important**.

## Summary format

Open the review body with the count, for example "2 Important, 1 Nit, 0 Pre-existing". Then list
one line per finding with its file:line link. If earlier **Important** threads are still open, link
them and add their count to the first line. If there's nothing to fix and none are open, say
"Nothing to fix" and stop. Don't add praise or a recap of the diff.

## For authors

- Fix each finding, or reply with a reason, then resolve its thread.
- Before you resolve a bot finding, reply with its outcome and a reason. Use one of
  `outcome: fixed`, `outcome: wrong`, `outcome: intentional`, or `outcome: didn't matter`.
  The weekly review metrics count these.
- If a bug the reviewer should have caught reaches `main`, add a rule here or a test with the fix.
