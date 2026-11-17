# @daoyuan/agent-runtime

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Agent pieces shared by Script Review and Wiki summaries: the attempt Agent base both Agents extend (attempt Workflow start, turn settings, trusted files, sandbox, tool gating, release), the model adapter with stream-delta batching, the conversation runner (`runAgentConversation`) with answer correction and turn restart, model request retry, the settings policy, the Agent SDK definition, publication (commit export, manifest-last upload and compatibility checks) and published-commit reads, the workspace and sandbox contracts, and the Agents SDK and Workflows shells and attempt Agent doubles that Node tests use; Workshop supplies each Agent's bindings, model access, telemetry name and failure reporting

## Explicit entry examples

`/attempt-agent`, `/conversation`, `/model`, `/model-retry`, `/published-sdk`, `/sandbox`, `/sdk`, `/sdk-publication`, `/settings`, `/workspace`, `/testing/agents-sdk`, `/testing/attempt-agent`, `/testing/cloudflare-workflows`
