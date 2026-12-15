## What and why

<!-- The problem, and how this change solves it. Link the issue if there is one. -->

## Testing

<!-- The commands you ran and their result. Paste output, don't just claim "tests pass". -->

## Risk

<!-- Low: docs and tests. Medium: ordinary src/ changes.
     High: action.yml, CI and reusable workflows, release config.
     Pick one, and say what could break. -->

## How to revert

<!-- Usually "revert this PR". Say so if it isn't, such as a release that already moved `v2`. -->

## Checklist

- [ ] Changed `src/`: ran `npm run build` and committed `dist/`
- [ ] Behavior change: ADR in `adrs/` (or N/A, with the reason)
- [ ] Changed an input or output: `action.yml` and README.md agree
- [ ] Every review thread is fixed or resolved, and each bot finding has an `outcome:` reply
