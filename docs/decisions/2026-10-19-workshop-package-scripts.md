# ADR: Add native character scripts as Workshop entries

> Status: Accepted; product choices agreed on 2026-10-19. Implemented, not yet
> deployed: milestones M1 and M2 delivered on 2026-10-26, M3 (preview and
> installation) and M4 (end-to-end verification and readiness) on 2026-10-27;
> see the specification's readiness and deployment order.
>
> Date: 2026-10-19.
>
> Specification: [Workshop package scripts](../compose/spec/workshop-package-scripts.md).
>
> Evidence: DaoYuan `3e8d262232495ff27c00e7f7ef30a5542e310ff4` and local
> JS-Slash-Runner `333e8a13dfabca359d0105cd0f3c90e9d341ea52`.
>
> Clarified on 2026-10-20: installation confirmation, native ID changes and
> advisory review timing. Native behavior rechecked at DaoYuan `22fc25c02`
> and local JS-Slash-Runner `4dd4b873f191accb5dd933089ddf36b846458585`.
>
> Clarified on 2026-10-21: Agent execution in a Durable Object, Sandbox analysis
> tools, parallel scan branches, direct Workflow classification and an Agent
> bypass threshold initially set to prevent all skips. Select Think with
> ThinkWorkflow.
>
> Target ownership aligned on 2026-10-25 with the
> [capability-package decision](./2026-10-24-capability-packages-and-domain-consolidation.md).
>
> Revised on 2026-10-26: package-script support no longer depends on Script
> Review, and native contracts were rechecked against local JS-Slash-Runner
> `cee1fb4503679efeaba0def4d42d19eaf87bd29c`.
>
> Revised on 2026-10-29: Script Review classifies with OpenAI Decisions
> (`gpt-6-luna`) through Cloudflare AI Gateway on the Workflow's Workers AI
> binding instead of Clef; input too large for it is reviewed by the Agent
> unclassified.
>
> Revised on 2026-10-29: the operator-supplied Agent API is an operator-edited
> settings Durable Object choosing an OpenAI-compatible, OpenAI Responses,
> Anthropic or AI Gateway provider, its model, effort and budget, fixed per
> attempt, with keys in named Worker secrets. The Tavern Helper reference is a
> pinned snapshot of the uncommitted JS-Slash-Runner checkout in the private
> bucket.
>
> Revised on 2026-10-30: the Agent's instructions, documents and references come
> from a [published review SDK](./2026-10-30-script-review-sdk.md), and it runs
> commands in its own sandbox instead of using skills and read-only tools.
>
> Authoring/storage amended on 2026-11-03 by
> [Manage Regex and script content as assets](./2026-11-03-workshop-regex-script-assets.md).
> That accepted, implementation-pending decision replaces field editing with
> resource replacement and basic metadata editing; native execution and release
> semantics below remain in force.

Native package-script support is delivered through the specification's
[implementation milestones](../compose/spec/workshop-package-scripts.md#implementation-milestones).
Script Review is a separate, independently delivered capability and remains
unimplemented; this revision creates no Script Review workspace, SDK
configuration, runtime or deployment.

## Context

Workshop packages currently publish Worldbook, Character and Regex runtime
entries. Authoring, signed publication, local configuration, installation
ownership and version replacement already have owners. A package containing
Tavern Helper scripts needs to participate in those same flows.

The inspected Helper exposes global, preset and character script collections.
Each native script carries code, metadata, buttons, `data` and export settings.
Enabled scripts run in native iframes; the character master switch also gates
execution. Script-scoped variable APIs mutate `data`. Native runtime instances
are ordered by script ID, not Workshop dependency order, and collection updates
do not synchronously confirm persistent character writes. The specification
links the inspected source owners.

An enabled script can change its own `data` or buttons as soon as it starts.
Helper can also rewrite native IDs when character/preset scripts conflict with
another scope. Installation confirmation therefore needs a durable write
boundary before activation, and ownership cannot depend on a permanently stable
native ID alone.

The agreed feature is deliberately limited to character scripts, bundled code,
single-script JSON import and existing package behavior. In particular, version
changes replace `data` instead of adding a separate local-state preservation or
migration policy.

## Decision

1. Add a `script` entry kind to the existing package content model. One package
   may contain multiple scripts or mix scripts with existing entry kinds.
   Workshop entry identity remains separate from native script IDs.
2. Installation targets only the current character's native script collection.
   Tavern Runtime owns the adapter, controller and installation ledger. Existing
   ownership evidence determines which entries may be updated or removed;
   ordinary scripts are not adopted by name or imported ID. A native ID that no
   longer matches the ledger follows existing ownership/source-conflict handling,
   without heuristic adoption or automatic deletion.
3. Publish directly executable JavaScript with the package. Authors are encouraged
   to bundle dependencies so code is reproducible; native Helper APIs remain
   available. Remote code loading and unbundled module imports are analyzed and
   surfaced as advisory warnings rather than blocking validation gates. Validation
   checks normal syntax and module loading cases, while review handles code-loading
   patterns; this does not claim sandbox isolation or exhaustive code analysis.
4. Editor owns script resource import/replacement and name/default-switch
   metadata editing through the existing entry and WebMCP operations. The
   [reference-assets decision](./2026-11-03-workshop-regex-script-assets.md)
   replaces the original field-editing requirement; its implementation is
   pending. One native script object represents one entry. Authored code and
   native fields retain their meaning; there is no script-folder model or hosted
   build service.
   Add a new Cloudflare Flagship key, `workshop-editor-scripts`, inside each
   environment's existing Workshop App, without creating new Flagship Apps or
   changing the existing access flag. It controls only Editor's script
   creation/import/editing entrypoints and corresponding WebMCP exposure.
   Workshop binds the existing environment-specific evaluation and supplies one
   boolean to Editor, allowing Production off and Preview on during early AI
   review development. Other entry kinds and downstream processing keep
   their existing behavior; this flag adds no mutation, validation, review,
   publication, Registry or Tavern gate.
5. Use author defaults and the user's preview selection for entry enablement.
   Leave the native character-script master switch under host/user control and
   distinguish installed state from actual execution when that switch is off.
6. Apply the existing content rules: first installation and version changes use
   verified release content; same-release switch changes preserve current
   content. Upgrade, downgrade and explicit restoration replace `data` along
   with the rest of the authored script. Confirm replacement content in durable
   storage before exposing it to native execution; subsequent startup changes
   are local changes and do not invalidate that write confirmation. Keep this
   ordering in the existing apply owner. Uninstall removes the managed entry,
   not arbitrary effects it previously produced elsewhere.
7. Let Tavern Helper own execution and lifecycle. Package dependencies select
   installed content; they do not schedule startup or wait for script readiness.
   Installation success remains a confirmed managed write, not proof that every
   script initialized successfully.
8. Affected contracts retain their versioned owners, reachable shipped readers
   and original signed bytes under
   [schema evolution](../architecture/schema-evolution.md). Script-bearing
   publication and installation require supporting readers; older peers must
   reject unsupported operations before mutation rather than silently drop scripts.
9. Package-script support does not depend on Script Review. Editor admits the
   frozen Submission without an analysis attempt, human reviewers may approve or
   reject without waiting for analysis, and no package-script capability depends
   on `@daoyuan/script-review`. Review owns human decisions and their
   audit/publication-admission transaction. Script Review is an independent,
   separately delivered capability that may later add advisory evidence: it owns
   analysis and attempt/report persistence for committed frozen script-bearing
   submissions, admitting and dispatching its own attempts outside the Submission
   transaction. Workshop supplies configured runtime resources and routes.
   Packages without script entries skip analysis. `ThinkWorkflow` owns prechecks, deterministic stage
   dependencies and final analysis settlement, with a `Think` Agent in a
   Cloudflare Durable Object. Run original-source JS-X-Ray scanning
   and optional webcrack in parallel in the Sandbox; scan derived code after
   webcrack produces it. Classify from a Workflow step with OpenAI Decisions
   (`gpt-6-luna`) through AI Gateway on its Workers AI binding. Analysis state
   never blocks a human decision, and model risk never decides approval. Tool
   or classification failures retain
   partial evidence, prevent Agent bypass and still attempt the remaining stages
   when their source and runtimes are available. A decision made while analysis
   evidence is shown records that specific attempt/report and state, which later
   retries cannot rewrite.
10. The analysis Workflow may skip Agent review using one configurable threshold:
    `bypassScore = 1 - max(riskProbabilities)` across all scripts and configured
    security/publishing-risk questions. Bypass requires complete pre-Agent
    analysis and `bypassScore > agentBypassThreshold`. Set the threshold to `1`
    for the first version, so even a score of `1` cannot skip the Agent. Later
    threshold changes use recorded classifier scores, Agent findings, human
    outcomes and existing telemetry to assess missed risks. Retain the effective
    threshold and bypass reason per attempt. A bypass leaves deterministic
    Validation and human review in place and is shown explicitly in the report.
    The [security review spec](../compose/spec/workshop-script-security-review.md)
    owns the detailed processing, threshold and failure rules.
11. The Think Agent and review workspace are scoped to one analysis attempt.
    Script Review's dispatch starts the Workflow through the configured Agent's
    `runWorkflow()` so the SDK supplies its context. Use `step.prompt()`
    and the Agent review-content Zod schema for durable Agent submission, result
    delivery and validation. The first Agent version uses `ls`, `read`, `find`
    and `grep`, SDK skill activation/resource reading, configured context tools
    and the SDK's final-answer tool. Provide a trusted reference directory with
    Tavern Helper documentation, declarations, examples and the Helper source
    tree, plus project-authored requirements, behavior notes and review guidance.
    Script Review assembles these versioned references for its trusted skill;
    upstream code and project contracts retain their existing owners.
    Executable SDK checks and `run_skill_script` are outside the first version
    and may be added later. Submitted source and
    evidence remain read-only; skill activation and Agent context management are
    supported through SDK facilities. The Agent cannot initiate additional
    scanning or unpacking. Workflow code retains Sandbox analysis stages and
    analysis settlement through Script Review's repositories using the configured
    database and storage clients. SDK turn completion is not the analysis
    business status.
12. Produce a complete readable report with an overall review and inline comments
    graded `high`, `medium` or `low`. The model returns comments and source
    locations; the Workflow extracts actual snippets from original or derived
    views and records their provenance. Formal reports and displayed snippets are
    permanent private R2 business data; PostgreSQL stores attempt state, exact
    report descriptors and human-review references, not duplicate report bodies.
    Reuse Blob's generic operations without depending on Publication. Ordinary
    logs, errors and model/tool-call tracing use Cloudflare's native observability
    with platform-managed retention. SDK/runtime facilities own temporary Agent
    state and workspaces, released after execution safely ends. Extra artifacts,
    such as complete deobfuscated files or dedicated accuracy-evaluation samples,
    are saved to R2 only for a concrete need with an explicit lifecycle; the
    default 90-day retention applies only to those artifacts. Failure to save
    optional extras cannot block the formal report or human review.

## Package boundaries

| Owner | Responsibility |
| --- | --- |
| `@daoyuan/domain` | Script entry and frozen-content models, versioned signed/host contracts, deterministic transformations and compilation/archive primitives. |
| `@daoyuan/rules` | Deterministic content, self-contained-code, compatibility and artifact-verification policies. |
| `@daoyuan/editor` | Complete authoring UI/state, editing/import, queries/mutations/repositories and frozen Submission admission. |
| `@daoyuan/previewer` | Configuration selection, source comparison and preview state without executing submitted scripts. |
| `@daoyuan/tavern-runtime` | Character targeting, managed identity, installation, persistence confirmation and recovery; native Tavern Helper owns script execution. |
| `@daoyuan/script-review` | Separately delivered; no package-script owner depends on it. Complete analysis attempt lifecycle, admission and dispatch/recovery, tool/model/Workflow execution core, attempt/report persistence, evidence views, bypass policy and browser-safe report presentation. No human approval or publication authority. |
| `@daoyuan/publication` | Release lifecycle and execution for human-approved frozen content, using Domain construction and Rules verification. |
| `@daoyuan/review` | Human review UI/state, reads and repositories, and atomic decision/audit/Publication admission using the exact frozen submission, plus any advisory analysis evidence shown once Script Review is delivered. |
| `@daoyuan/validation` | Validation runtime admission, runner and report lifecycle, composing deterministic Rules rather than owning script analysis. |
| `@daoyuan/database` | One shared schema/migration lineage and transaction primitives; capability repositories participate in the same required transaction. |
| Workshop App | Pages/routes, configured database/R2/Cloudflare entrypoints and credentials, provider binding and final delivery composition. |

Script Review and Publication are sibling capabilities with no dependency on
each other. Script Review uses Domain's content models and Rules where a precheck
needs deterministic content policy. Editor admits the frozen Submission without
analysis; Review admits Publication after approval. Script Review admits its
`pending` attempt for an already committed frozen Submission in its own
transaction; dispatch follows that commit. Review records the human decision, any
analysis evidence shown and any approved Publication atomically. Shared database
primitives preserve these transactions; package extraction never splits a commit
into independent operations. Analysis completion or later retries cannot create
Publication or rewrite an earlier decision.

The [capability-package specification](../architecture/capability-package-boundaries.md)
owns the complete target dependency constraints. App source and configured
providers do not become dependencies of these capability packages.

## Alternatives and tradeoffs

| Alternative | Reason for the chosen scope |
| --- | --- |
| Global/preset script installation | Adds installation lifetimes and ownership beyond Workshop's current character model. |
| Remote-import loader scripts | Allows executable code to change without a new package release; the agreed requirement binds submitted code to the release. |
| Always install scripts disabled | Separates the installed result from the configuration already reviewed by the user. The existing confirmation and native master switch remain sufficient. |
| Preserve or merge `data` across versions | Introduces field-specific state and migration behavior. Complete replacement follows the current release-restoration model, at the cost of resetting local script values. |
| Native folder import | Adds batch/folder semantics that are not needed for the agreed individual-script workflow. |
| Workshop execution scheduler or sandbox | Duplicates native execution ownership and materially expands the feature. Scripts coordinate their own initialization when needed. |
| Admit analysis inside Submission and wait for it before a decision | Makes package-script support depend on a separately delivered capability and its runtime availability. Advisory analysis attaches to committed submissions instead; the human decision and deterministic validation keep their authority. |
| PiHarness or a separate Workflow-to-Agent adapter | ThinkWorkflow already supplies the durable handoff and schema-validated report needed here. A second harness or custom completion protocol adds maintenance without a current requirement. |

The consequences are intentional: authors must prebundle code; an upgrade or
downgrade can reset script configuration and progress; a disabled host master
switch leaves scripts installed but not running; package selection order is not
an execution guarantee. The UI uses existing content diffs and status surfaces
to communicate these facts.

The native host still permits powerful JavaScript and asynchronous persistence.
Preserve existing trust, target identity and durable write confirmation at their
actual owners. Additional guards or recovery mechanisms require a demonstrated
failure in the real integration, rather than being added preemptively.

Server-side analysis tools run in a Sandbox with recorded versions and outbound
network access disabled. Classifier calls use the Workflow's Workers AI binding
and the environment's AI Gateway; Agent execution and its model calls stay in
the Durable Object. The Workflow
retains deterministic orchestration and the bypass decision; an Agent turn
completing does not by itself complete the analysis. This does not change
Tavern's native runtime. Tool failures and model findings remain visible evidence
for the existing human review, with deterministic publishing rules retaining
their authority.

## Goals and evidence limits

- Script entries participate in the existing content, review and installation
  contracts, preserving authored values, managed ownership and historical readers.
- When delivered, one independent analysis capability supplies attributable
  advisory evidence without replacing deterministic validation or the human
  decision, and without gating package-script support.
- Publication operates only on human-approved frozen content; analysis and release
  attempts retain separate identities and lifecycles.
- Runtime ownership stays explicit: analysis tools run in the Sandbox, model
  execution follows the chosen Think/ThinkWorkflow contract, and native script
  execution remains with Tavern Helper.

The specifications record required behavior, not implementation, detection quality
or runtime/deployment verification. SDK/image compatibility and the operator API's
streaming-tool and structured-answer behavior have no runtime verification evidence
from this documentation revision. Existing shipped compatibility remains binding.
