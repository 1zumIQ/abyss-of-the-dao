# Shared rule engine

## Execution core

`@daoyuan/rule-engine/engine` is browser-safe and consumed by Workshop authoring/editor and Catalog installation checks used by Scripts. It owns typed rules, bindings, explicit ordered rulesets, synchronous/asynchronous execution and severity counts, without app/Node/React/database/business DTO dependencies.

Rules declare stable ID/version, descriptive target and `evaluate(input)` findings. Frozen rulesets declare version, ordered registrations and severity, rejecting empty sets, duplicate IDs and invalid identities/severities. Bindings preserve the source rule and adapt inputs/locators only; `scopeRule` maps ordered input/scope pairs. No string lookups, dynamic registry or hidden business redefinition is involved.

Sync/async paths share ordering, scope traversal and result construction, collecting all or stopping after error. Exceptions never pass; sync rejects Promise and stops nested input execution immediately. A whole binding is one logical rule for budget/completion notification. Output retains rule identity, severity and findings; business owners decide submit/write eligibility. Avoid DSLs, plugin tables, DAGs, universal contexts, caches or transaction frameworks.

## Domain selection

Tavern installability rules belong to shared Catalog. Author-only naming/submission/version/dependency/private-resource rules remain Workshop-owned. Editor, import, author and install select explicit rulesets; severity comes from registration, while code/message/judgment belongs to the rule. `character.name` applies to editor/author and is deliberately absent from installation, preserving historical signed packages containing colons.

Inspector and projector share installability results and the same capability matrix, including keyword limits and unsupported vectorized/secondary combinations. Narrow shared Worldbook/Regex field schemas preserve shipped acceptance and precise errors; author asset wrappers and public URL wrappers retain separate ownership. Editor/status graphs must not acquire broad Dymod, ZIP or executable server rules.

## Adapters and safety

Editor synchronous rules retain touched fields, pointer mapping, localized messages and deduplication. Temporary numeric strings, empty fields and unattached images remain drafts. Naming runs independently so another incomplete field cannot hide an invalid name. Strict-content failure leaves field diagnostics responsible instead of running unsafe Tavern projection.

Import preserves warning-level publication format issues, error-level installation incompatibility and source JSON paths. Author runner owns detached frozen snapshots, five-second per-binding budget, aggregate deadline, lease notifications, failure mapping and the existing V1 report adapter. Ruleset version changes only for semantic changes; preserve Snapshot/ExecutionReport/HTTP/Workflow/database history.

Validation attempt exhaustion or forced Workflow settlement before the aggregate deadline produces `rule_execution_failed`; only an observed rule or aggregate deadline produces `rule_execution_timed_out`. Terminalizing a retryable runner report preserves its failure code, message and rule identity. Execution/settlement exceptions are reported through the existing safe reporter before durable serialization, retaining the deepest phase and correlating `actionId` with the validation run. Historical V1 reports remain readable and immutable; these classifications apply to new reports without changing their wire shape, rule semantics or retry budgets.

Installation executes explicit stages: Registry trust, transfer set/byte identity, archive/signature, signed content/file/asset closure and plan inventory. Existing Zod, Crypto, ZIP and Markdown/CSS tools remain. Later stages consume only verified outputs. Bounded archive reads before signature are not trusted content or write authority. Preserve descriptor/Index binding, raw-byte protected signatures, zero-artifact Registry verification, ordered source subsets and exact target signed inventory. Non-Regex body raw HTML and README raw-HTML prohibition retain their distinct contracts.

Project failures to existing verification errors and safe stage/field diagnostics; do not expose rule internals as a new wire format. Controller retains character/session/epoch/capture/token/CAS/write-order/readback authority. Verify registration, scopes, ordering, severities, sync/async exceptions, whole-binding budgets and real signed-package/controller regressions.
