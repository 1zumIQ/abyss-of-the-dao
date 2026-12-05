# @daoyuan/agent-runtime

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Agent pieces shared by Script Review and Wiki summaries: the attempt Agent base both Agents extend (attempt Workflow start, turn settings, turn budgets that end every turn with an answer before its Workflow stops waiting, trusted files, sandbox, tool gating, release), the model adapter with stream-delta batching and Anthropic prompt-cache breakpoints, the per-attempt model usage record (`AgentModelUsage`: input, cache reads and writes, output, reasoning, peak request and the upstream models that answered), the conversation runner (`runAgentConversation`) with answer correction and turn restart under a cumulative budget of model steps and tokens per conversation, which the attempt Agent opens, counts at every step started and finished whatever the provider transport, treats as spent when its record does not decode, and reports to the runner, the Workflow-owned prompt deadline (`promptWithDeadline`), which cancels an Agent submission only once that deadline passes, model request retry, the settings policy, the Agent SDK definition, publication (commit export, manifest-last upload and compatibility checks) and published-commit reads, the shared path reader for immutable workspace documents and bounded sandbox pages, the workspace and sandbox contracts, and the Agents SDK and Workflows shells and attempt Agent doubles that Node tests use; Workshop supplies each Agent's bindings, model access, telemetry name and failure reporting. `src/think-submission.workerd.test.ts` runs the installed Think in workerd for the [submission handoff patch](../../patches/README.md#think-submission-turns), and `src/prompt-deadline.workerd.test.ts` runs its prompt step behind `promptWithDeadline` across a shut-down invocation and its replay

## Known limits

- `promptWithDeadline` records its deadline just before Think's submission step. That step, and any retry of it, runs before the wait begins. So a shutdown after the recorded deadline but before the wait's own timeout still cancels the submission.
- The deadline and the check that compares against it read the clocks of the hosts that ran them. Clock skew larger than the submission step's gap can let a real timeout pass without a cancellation.
- A wait that a shutdown ends before the deadline still reaches the caller as Think's `ThinkPromptTimeoutError`, as it did before `promptWithDeadline`. Script Review then settles its Agent timeout and releases the Agent; Wiki Generation settles the group's timeout. This relies on those steps not persisting from an invocation that is shutting down. In the [#861](https://github.com/1zumIQ/abyss-of-the-dao/issues/861) evidence, every shut-down Script Review and Wiki Generation wait completed on its replay.

## Explicit entry examples

`/attempt-agent`, `/conversation`, `/model`, `/model-retry`, `/prompt-deadline`, `/published-sdk`, `/sandbox`, `/sdk`, `/sdk-publication`, `/settings`, `/usage`, `/workspace`, `/testing/agents-sdk`, `/testing/attempt-agent`, `/testing/cloudflare-workflows`
