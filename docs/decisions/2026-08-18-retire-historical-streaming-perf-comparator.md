# ADR: Retire the historical streaming performance comparator

> Status: Implemented. Date: 2026-08-18.
>
> Sources: [project structure](../architecture/project-structure.md) and [non-production simplification](../compose/spec/non-production-overdesign-trim.md).

## Context

`run-streaming-perf-compare.ts` maintained temporary worktrees, historical dependency/build handling, three repository layouts, multiple static servers, Playwright metrics, and reports. Its implicit baseline `origin/main` represented an old Vercel line rather than the current Cloudflare delivery line.

The current browser harness still measures observable token behavior, DOM mutation, long tasks, and frame pacing. Its previous scratch-first Widget lookup could mix an old bundle with the current term index. The build's `--allow-baseline-term-summaries` bypass had no current v49–v53 data consumer and was explicitly not release-safe.

## Decision

Remove the comparator, root/Scripts `perf:streaming-compare` commands, historical layout/worktree machinery, scratch candidates, baseline bypass flag/options/help/examples, and validator acceptance parameter. Retain recognition of `generatedBy: "no-llm-baseline"` so validation unconditionally rejects it with a clear integrity failure.

Retain the real current-build Playwright harness, HTML fixture, metric collection, smoke, and small loopback path-safety helper/tests. Resolve Widget, runtime, and term index from the same `public/scripts/prod/latest/manifest.json` channel root, manifest completion marker, and required `data.files` closure. Validate channel/release ID/Git SHA and reject missing/mismatched/incomplete manifests. This proves artifact closure, not per-file content hashes.

## Future comparison contract

A specific regression investigation may provide an explicit trusted baseline bundle/artifact/ref and report its resolved identity. Do not restore implicit `origin/main`, multi-era layout guesses, shared-current-dependency historical builds presented as clean, committed scratch reports, or baseline data bypass. Build a small reusable tool only after repeated concrete demand.

## Contract boundary

Keep `build:script`, `build:test-assets`, explicit release output, Widget/CDN contract, browser-observable metrics, loopback sibling-prefix/`..` escape protection, baseline rejection, and the rule that ordinary platform builds never publish CDN assets.

## Verification

Current harness asset closure, directory escape cases, build argument success/unknown-argument rejection, unconditional baseline-data rejection, Scripts typecheck/tests, streaming Playwright, and build/test-asset freshness were checked at their owning layers. Comparator-only tests were retired while safety cases were migrated.

## Consequences

Current performance smoke uses one real bundle. Old comparisons require an explicitly prepared baseline. Merely renaming the implicit ref, deleting the browser harness, or forgetting how to reject historical baseline data would not solve the ownership and integrity problems.
