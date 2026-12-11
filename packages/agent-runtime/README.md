# @daoyuan/agent-runtime

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

`src/think-submission.workerd.test.ts` runs the installed Think in workerd and checks that the alarm that starts a submitted turn ends while the turn runs, which Think does itself since 0.25 ([cloudflare/agents#2699](https://github.com/cloudflare/agents/issues/2699)), and `src/prompt-deadline.workerd.test.ts` runs its prompt step behind `promptWithDeadline` across a shut-down invocation and its replay.

## Known limits

- `promptWithDeadline` records its deadline just before Think's submission step. That step, and any retry of it, runs before the wait begins. So a shutdown after the recorded deadline but before the wait's own timeout still cancels the submission.
- The deadline and the check that compares against it read the clocks of the hosts that ran them. Clock skew larger than the submission step's gap can let a real timeout pass without a cancellation.
- A wait that a shutdown ends before the deadline still reaches the caller as Think's `ThinkPromptTimeoutError`, as it did before `promptWithDeadline`. Script Review then settles its Agent timeout and releases the Agent; Wiki Generation settles the group's timeout. This relies on those steps not persisting from an invocation that is shutting down. In the [#861](https://github.com/1zumIQ/abyss-of-the-dao/issues/861) evidence, every shut-down Script Review and Wiki Generation wait completed on its replay.
