# Shared rules and rule execution

Status: accepted target boundaries and behavioral requirements. Package ownership
follows the [capability-package specification](../../architecture/capability-package-boundaries.md)
and its [ADR](../../decisions/2026-10-24-capability-packages-and-domain-consolidation.md).
These boundaries do not describe the current source layout.

Script Review and Script entry support referenced below are **not implemented**.
Their target ownership is documentation only; this change adds no implementation,
workspace or runtime configuration.

## Package ownership

`@daoyuan/rules` owns shared business judgments, structured diagnostics, scenario
rulesets and complete verification operations for base-card components, Mod/DLC
and Tavern interoperability. This includes author naming/submission/version rules,
component membership, dependencies/conflicts, resource and artifact closure,
Registry/signature verification, Tavern installability and opening/apply policies.
Unrelated applause, sharing, authentication, notification, script-analysis and release-lifecycle
policies retain their owners.

`@daoyuan/domain` owns the models, protocols and foundational operations used by
Rules: CardManifest/Draft/Entry/Manifest definitions, contract decoding,
canonicalization, transformations, content-diff computation, dependency solving,
resource analysis and compilation/archive operations. Schema-owned validity
constraints and historical readers remain authoritative; Rules reuses them without
duplicating their judgments.

Rules depends on Domain and Rule Engine. Domain and Rule Engine do not depend on
Rules or each other. Data owns the base-card source exports; Card Data owns the
CardManifest, character-pool and opening data derived from them, with their
generators, artifacts and loaders. Rules receives explicit facts rather than
loading Data, Card Data or application repositories.

Checked projection and complete content/artifact verification belong to Rules.
Publication owns release lifecycle and execution: frozen plans, attempts, object
inventories, fenced operation coordination, retry, recovery and cleanup. It
depends on Domain and Rules; neither depends on Publication. Publication owns its
complete execution, repositories, presentation and tests. Registry owns its complete
read/write and consumer-session capability, including repositories. Database
owns the single schema, migration lineage and transaction/fencing mechanisms; each
capability repository participates in that same transaction through explicit operations.
App entrypoints bind provider/signing/Workflow configuration, without retaining
business orchestration. Acquisition and actual Tavern writes remain with their
capability owners.

The target `@daoyuan/script-review` owns advisory analysis attempts, tool/model
coordination, evidence, bypass/completeness policies and reports. It uses Domain's
frozen script content and necessary deterministic Rules entries, independently of
Publication. Neither package depends on the other. Editor owns atomic frozen
Submission and analysis-attempt admission plus post-commit dispatch. Review owns
human decision timing/audit and approved Publication creation, using explicit
participant operations in one Database transaction; publication retries
do not rerun analysis. Script Review owns its attempt/report repositories and
recovery lifecycle, not just a detached analysis core. The [Script Review specification](./workshop-script-security-review.md)
defines these unimplemented behavior contracts.

Rules owns Script syntax, self-contained-code and installability judgments;
Script Review consumes deterministic policy facts without redefining them.
Long-running scanning, deobfuscation and model analysis remain outside the
deterministic Validation runner and its five-second per-binding budget. An advisory
report does not replace deterministic content or artifact verification.

The target `@daoyuan/registry` package owns the Registry consumption session and
its pinned identity, caches, expiry and acquisition lifecycle alongside the complete
Registry server/storage/presentation capability. Previewer accesses it through its
explicit snapshot/release port; neither Rules nor Previewer owns a second Registry
client. Workshop Client binds shared browser integration; App pages/routes bind
configured entries. These target packages are not claims of completed extraction.

Domain owns shared dependency-solving semantics; Rules owns scenario admission
judgments. Equivalent normalized requests, catalog facts and declared constraints
have consistent satisfiability across server and Worker implementations, verified
by one semantic vector corpus owned by Domain. Previewer owns Worker/WASM lifecycle; execution failure or missing facts cannot become a
successful or unsatisfiable business verdict.

## Execution core

`@daoyuan/rule-engine/engine` is browser-safe. It owns the generic mechanisms for
typed rules, bindings, explicitly ordered rulesets, synchronous/asynchronous
execution and severity counts, without app/Node/React/database/business DTO
dependencies. Business definitions and scenario policy belong to Rules.

Rules declare stable ID/version, descriptive target and `evaluate(input)` findings. Frozen rulesets declare version, ordered registrations and severity, rejecting empty sets, duplicate IDs and invalid identities/severities. Bindings preserve the source rule and adapt inputs/locators only; `scopeRule` maps ordered input/scope pairs. No string lookups, dynamic registry or hidden business redefinition is involved.

Sync/async paths share ordering, scope traversal and result construction, collecting all or stopping after error. Exceptions never pass; sync rejects Promise and stops nested input execution immediately. A whole binding is one logical rule for budget/completion notification. Output retains rule identity, severity and findings. Engine totals alone do not establish complete submission or installation eligibility; the applicable Rules verification owns required evidence and stages. Avoid DSLs, plugin tables, DAGs, universal contexts, caches or transaction frameworks.

## Scenario policy and shared judgments

Rules owns both author-only policies and shared installation judgments. Editor,
import, author validation and installation use explicitly selected scenario
rulesets whose membership, order and severities are defined in Rules. Consumers
adapt inputs and diagnostic locations without copying predicates, overriding
severity or silently skipping required checks. Rule definitions own stable
identity/version, code, diagnostic parameters and judgment.

`character.name` applies to editor/author and is absent from the import and
installation rulesets, preserving historical signed packages containing colons.
Import keeps warning-level publication format issues and error-level installation
incompatibility. These are explicit scenario differences, not separate rule
implementations. Missing facts and partial checks never establish full eligibility.

Each business invariant has one implementation, including package identity,
component membership, entry inventory and resource closure. Publication and
installation execute shared judgments independently at their trust boundaries.
Editor approval does not replace server validation; a published artifact still
requires installation verification. Rules receives explicit time, keys, bytes and
catalog/resource facts without acquiring trust from their presence alone.

Inspector and checked projector share installability results and the same capability matrix, including keyword limits and unsupported vectorized/secondary combinations. Domain owns projection mechanics; Rules owns the checked projection operation and its judgment. Narrow shared Worldbook/Regex field schemas preserve shipped acceptance and precise errors; author asset wrappers and public URL wrappers retain separate contracts. Editor/status graphs must not acquire broad Dymod, ZIP or executable server rules.

## Adapters and safety

Editor owns touched-field behavior, pointer mapping, localized messages and display
deduplication around the shared synchronous rules. Temporary numeric strings, empty
fields and unattached images remain drafts; display filtering does not redefine
publication eligibility. Naming runs independently so another incomplete field
cannot hide an invalid name. Strict-content failure leaves field diagnostics
responsible instead of running unsafe Tavern projection.

Import adapters preserve source JSON paths. The target `@daoyuan/validation`
capability owns the complete author-validation runner, detached frozen snapshots,
five-second per-binding budget, aggregate deadline, lease notifications, failure
mapping, V1 report adapter, repositories, report presentation and lifecycle tests.
Rules remains the deterministic judgment owner. Configured Workflow entrypoints
invoke Validation operations; no runner, report repository or recovery orchestrator
remains in the App. Ruleset version
changes only for semantic changes; preserve Snapshot/ExecutionReport/HTTP/Workflow/
database history. Validation reuses eligible runs by snapshot ID and ruleset version and marks
them `ruleset_changed` when the stored and active ruleset versions differ, so any change to a member rule's version, the membership,
order or a severity takes a new ruleset version, also between Production releases
because Preview keeps runs too. The submission ruleset test records each merged
version's rule list and fails when the active version runs a different one.
Rules owns semantic/scenario test coverage, Rule Engine owns generic execution
coverage, and consumers own their integration behavior.

Validation attempt exhaustion or forced Workflow settlement before the aggregate deadline produces `rule_execution_failed`; only an observed rule or aggregate deadline produces `rule_execution_timed_out`. Terminalizing a retryable runner report preserves its failure code, message and rule identity. Execution/settlement exceptions are reported through the existing safe reporter before durable serialization, retaining the deepest phase and correlating `actionId` with the validation run. Historical V1 reports remain readable and immutable; these classifications apply to new reports without changing their wire shape, rule semantics or retry budgets.

Rules owns the complete installation verification stages: Registry trust, transfer set/byte identity, archive/signature, signed content/file/asset closure and plan inventory. Later stages consume only verified outputs. Bounded archive reads before signature are not trusted content or write authority. Preserve descriptor/Index binding, raw-byte protected signatures, zero-artifact Registry verification, ordered source subsets and exact target signed inventory. Non-Regex body raw HTML and README raw-HTML prohibition retain their distinct contracts.

Runtime adapters project failures to existing verification errors and safe
stage/field diagnostics; rule internals do not become a new wire format. Tavern
Runtime's controller retains character/session/epoch/capture/token/CAS/write-order/
readback authority. Successful rule evaluation does not grant Host write authority.
