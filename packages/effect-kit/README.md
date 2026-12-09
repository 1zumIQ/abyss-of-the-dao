# @daoyuan/effect-kit

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

The boundaries between Effect and the rest of the code: running an Effect for a Promise or callback caller with its failure identity, span names and abort semantics intact; flattening a `Cause` for a reporter; scoped DOM listeners; a synchronous `Lifetime` with timer slots for imperative owners; the React hooks for a component's timed work; the seams for entries that must not load Effect (`TimerPort`, the span reader and the defect raiser); and the test runners with a virtual clock. It depends on `effect` alone and owns no business policy. See [writing code with Effect](../../docs/development/effect.md).

## Explicit entry examples

`/run`, `/failure`, `/failure-spans`, `/defect`, `/lifetime`, `/timers`, `/timer-runner`, `/dom`, `/react`, `/timer-port`, `/testing`, `/testing/react`, `/testing/virtual-timers`
