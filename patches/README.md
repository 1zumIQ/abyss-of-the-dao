# Dependency patches

## xyflow static node measurement

`@xyflow/react@12.11.2` and `@xyflow/system@0.0.79` backport the
`skipMeasurement` contract from [xyflow/xyflow#5826](https://github.com/xyflow/xyflow/pull/5826).
The Workshop dependency graph has authoritative static node dimensions and Handle geometry, so
observing and remeasuring every node is unnecessary and can participate in ResizeObserver delivery
loops during sustained viewport panning.

Remove both xyflow patches together after an official `@xyflow/react` release includes equivalent
static-node measurement opt-out support. Do not retain a compatibility alias or dual path.
