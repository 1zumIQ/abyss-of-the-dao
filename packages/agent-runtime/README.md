# @daoyuan/agent-runtime

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Agent pieces shared by Script Review and Wiki summaries: the attempt Agent base both Agents extend (attempt Workflow start, turn settings, turn budgets that end every turn with an answer before its Workflow stops waiting, trusted files, sandbox, tool gating, release), the model adapter with stream-delta batching and Anthropic prompt-cache breakpoints, the per-attempt model usage record (`AgentModelUsage`: input, cache reads and writes, output, reasoning, peak request and the upstream models that answered), the conversation runner (`runAgentConversation`) with answer correction and turn restart under a cumulative budget of model steps and tokens per conversation, which the attempt Agent opens, counts at every step started and finished whatever the provider transport, treats as spent when its record does not decode, and reports to the runner, model request retry, the settings policy, the Agent SDK definition, publication (commit export, manifest-last upload and compatibility checks) and published-commit reads, the shared path reader for immutable workspace documents and bounded sandbox pages, the workspace and sandbox contracts, and the Agents SDK and Workflows shells and attempt Agent doubles that Node tests use; Workshop supplies each Agent's bindings, model access, telemetry name and failure reporting. `src/think-submission.workerd.test.ts` runs the installed Think in workerd for the [submission handoff patch](../../patches/README.md#think-submission-turns)

## Explicit entry examples

`/attempt-agent`, `/conversation`, `/model`, `/model-retry`, `/published-sdk`, `/sandbox`, `/sdk`, `/sdk-publication`, `/settings`, `/usage`, `/workspace`, `/testing/agents-sdk`, `/testing/attempt-agent`, `/testing/cloudflare-workflows`
