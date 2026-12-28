# @daoyuan/agent-runtime

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

`src/think-submission.workerd.test.ts` runs the installed Think in workerd and checks that the alarm that starts a submitted turn ends while the turn runs, which Think does itself since 0.25 ([cloudflare/agents#2699](https://github.com/cloudflare/agents/issues/2699)), and `src/prompt-deadline.workerd.test.ts` runs its prompt step behind `promptWithDeadline` across a shut-down invocation and its replay.

## Wire lineages

| Boundary | Writer | Historical policy and owner |
| --- | --- | --- |
| Turn usage baseline | Actor-local KV key `<task>:turn-usage-v1` | `attempt-agent` keeps one submission's starting counters and forced requests until the next submission replaces them or the Agent is destroyed. A missing, unreadable or unmatched baseline yields unknown measurements. Older Workers ignore the key. Budget enforcement and Workflow checkpoints are independent of it. |

## Agent turn measurements

In Workshop Workers Logs, match `agent.turn` to `agent.answer` on **executionId and stepName**. A correction or restart has a new step name. Deduplicate terminal records by Agent and submission ID, and answer checks by execution and step name when a step retries. A completed checkpoint replay skips the check.

- `agent.turn` reports the submission's terminal status. `usage.startedSteps` includes lost replies. `usage.completedSteps` counts finished model steps. Add `inputTokens` (including cached input) and `outputTokens` for tokens reported by providers. Missing usage reports add no tokens. Keep unknown measurements separate from zero.
- `forced` counts requests restricted to the final-answer tool, even if the reply was lost. Each request gets one reason. A cumulative limit (`unreadable`, `steps`, `tokens`) takes precedence over the last turn step and then the time reserve (`time`). For a forced-turn rate, count each turn with a positive counter once. A matching `agent.turn_measurement_failed` warning also identifies a forced turn whose counter could not be saved.
- `agent.answer` reports a checked answer's verdict and counts under `measurements`. Compare forced turns with unforced turns, separating turns without a matched check (including timeouts). For Script Review, divide total `complete` by total `scripts` and report `partial`, `notInspected` and `unknown` separately. These are model declarations. `reviewSucceeded` distinguishes a successful check from a terminal failure that also stops corrections. For Wiki, divide total `passed` by total `targets` across checks with outstanding entries. This measures validation before selection or publication. Corrections exclude entries already resolved.

## Known limits

- `promptWithDeadline` records its deadline just before Think's submission step. That step, and any retry of it, runs before the wait begins. So a shutdown after the recorded deadline but before the wait's own timeout still cancels the submission.
- The deadline and the check that compares against it read the clocks of the hosts that ran them. Clock skew larger than the submission step's gap can let a real timeout pass without a cancellation.
- A wait that a shutdown ends before the deadline still reaches the caller as Think's `ThinkPromptTimeoutError`, as it did before `promptWithDeadline`. Script Review then settles its Agent timeout and releases the Agent; Wiki Generation settles the group's timeout. This relies on those steps not persisting from an invocation that is shutting down. In the [#861](https://github.com/1zumIQ/abyss-of-the-dao/issues/861) evidence, every shut-down Script Review and Wiki Generation wait completed on its replay.
