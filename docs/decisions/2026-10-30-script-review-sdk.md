# ADR: Run the Script Review Agent on a published SDK

> Status: Accepted (chosen by the user) and implemented. Not yet run on Cloudflare.
> Date: 2026-10-30.
>
> Specification: [Workshop script security review](../compose/spec/workshop-script-security-review.md#agent-sandbox).
>
> Amends: that specification's read-only Agent tool set and its statement that
> the first version adds no executable SDK, and the
> [third-party guide](../development/third-party.md#script-reviews-sdk), for the
> Script Review copies of these checkouts, and retires the Tavern Helper snapshot
> manifest in [schema evolution](../architecture/schema-evolution.md#3-registered-wire-lineages).

## Context

The Agent's instructions were a string in `@daoyuan/script-review`, its project
documents a generated module, and its Tavern Helper reference an uploaded
snapshot of one pinned commit. Changing a prompt meant a monorepo commit, full
verification and a Workshop deployment, and the Agent could only read: it could
not rerun a tool on part of a script or look at remote code a script loads.

Reviews need to change faster than Workshop releases, and the Agent needs more of
the runtimes than Tavern Helper alone. The prior design left executable SDK
validation for later.

## Decision

The Agent's instructions, documents, runtime references and tools move to the
private `kyriwebblight/daoyuan-review-sdk` repository. A command publishes one
commit to an immutable R2 prefix, an operator names it as the `sdk_revision`
setting, and each attempt fixes it when its analysis starts. The Worker needs no
GitHub credential, and reviews do not depend on GitHub being available.

Each attempt's Agent gets a container holding a working copy of the SDK, through a
`run_command` tool. It may edit files and run code there, and downloads through a
logged outbound Worker that allows `GET` and `HEAD` to the hosts `sdk.json` lists.
Internet access is otherwise off.

These stay in this repository, in `@daoyuan/script-review`, which Workshop
deploys, so no SDK commit can change them: `check_review_answer`, the answer
schema and citation gate, the materials layout, the tool allow-list and a short
safety frame ahead of `AGENTS.md`. The Workflow's JS-X-Ray, webcrack and
classification stages also stay, so reports keep their pinned tool versions.

## Alternatives

| Option | Why not |
| --- | --- |
| A monorepo subdirectory | Every prompt change takes monorepo verification, AGPL and PolyForm source enters this repository's history, and a GitHub pull fetches the whole monorepo. |
| The Worker pulls from GitHub | It needs a read token in the Worker and makes reviews depend on GitHub. |
| Copying references into the Agent's workspace | About 2,600 files per attempt would pass the old 2,000-file bound and bill storage writes each time. |
| Full internet access in the sandbox | Unpublished source could leave through a prompt-injected Agent to any host, and no request would be recorded. |
| Offline after installing | The Agent could not fetch remote code a script loads. |
| Think skills for delivery | Think fixes its skill registry when the Agent starts, before the attempt's SDK commit is known. A per-turn system prompt and plain files need none of it. |

## Consequences

- A prompt change is a commit in the SDK repository, a publish and a setting.
  A report records the commit under `project-documents`, whose meaning already
  covered instructions and documents, so report v1 is unchanged.
- The trust boundary moved. The Agent runs arbitrary code in a container holding
  private submitted source. Isolation rests on that container, the allowlist and
  the absence of credentials, and the host list is now a security decision that
  ships with the SDK.
- Workshop now needs a container for every Agent review. An environment without
  one fails the stage as `SCRIPT_REVIEW_SANDBOX_UNAVAILABLE`, including local
  development without Docker, where a read-only review ran before.
- Each attempt costs a container for its whole turn and a registry install.
- The review SDK's `contract` couples the two repositories: a change that needs a
  matching Workshop change raises it, and Workshop refuses a commit it cannot serve.
- The monorepo's specifications stay the engineering record. The SDK keeps a copy
  of the sections the Agent reads, refreshed by a script, and no test now catches
  drift between them.

## Evidence

Unit and Worker tests cover the manifest, allowlist, tool gating, sandbox setup and
outbound policy with fake containers. The SDK's setup and tools ran in the built
image under Docker on 2026-10-30, with direct internet access. Outbound
interception and the certificate trust step have not run on a real Cloudflare
container, and no live review has run on this path.
