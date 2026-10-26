# Workshop package scripts

> Status: Draft; product scope agreed on 2026-10-19. Implementation pending.
>
> Decision: [Add native character scripts as Workshop entries](../../decisions/2026-10-19-workshop-package-scripts.md).
>
> Source baseline: DaoYuan `610684b61ad53d88131455a0ac7e28f5d31de868`;
> local JS-Slash-Runner `333e8a13dfabca359d0105cd0f3c90e9d341ea52`.
>
> Installation lifecycle clarified on 2026-10-20 against DaoYuan `3138d12b7`
> and local JS-Slash-Runner `4dd4b873f191accb5dd933089ddf36b846458585`.
>
> Target package ownership aligned on 2026-10-25 with the
> [capability-package specification](../../architecture/capability-package-boundaries.md).

Native package-script support and Script Review remain unimplemented. This
revision defines target boundaries and behavior only; it creates no workspace,
SDK configuration, runtime implementation or deployment.

## Purpose and agreed scope

Allow a Workshop package to contain JS-Slash-Runner (Tavern Helper) scripts as
ordinary managed entries. Extend the existing authoring, publication, preview
and Tavern installation flow; Tavern Helper remains the script runtime.

| Concern | Agreed behavior |
| --- | --- |
| Installation scope | Current character's script collection only. |
| Code delivery | Author supplies bundled, directly executable JavaScript in the package; author code must not load additional remote code. Existing Tavern Helper APIs remain available. |
| Enablement | Author default, adjustable in Workshop preview; respect the host's character-script master switch. |
| Upgrade and downgrade | Restore the target release's complete authored script content, including `data`. |
| Authoring and import | Edit individual script entries; import one native script JSON object at a time. A package may contain multiple scripts. |
| Editor availability | Cloudflare Flagship controls script authoring entrypoints independently in Preview and Production; other processing does not use this flag. |
| Execution | Native Tavern Helper lifecycle; no Workshop guarantee of script startup order or readiness. |

This feature does not add global/preset installation, script-folder authoring or
folder import, a hosted JavaScript build service, a second execution runtime,
variable migration, or a script dependency scheduler. Package dependencies keep
their existing installation semantics.

## Entry content and authoring

Add a `script` entry kind alongside Worldbook, Character and Regex. Use the
existing stable Workshop `entryId`, authoring revision/CAS, entry mutation,
validation, review and release paths. Preserve identity across package versions.
Script-only packages are runtime packages and follow the same core/dependency
requirements as other runtime packages; mixed packages remain supported.

The authored body represents the native script fields:

- `name`, `content` and `info`;
- `button.enabled` and the ordered `button.buttons` list of `name`/`visible`;
- JSON-serializable `data`;
- `export_with.data` and `export_with.button`.

Native `enabled` supplies the authoring default, while the reviewed installation
plan supplies the desired installed switch. Keep one owning representation for
that choice. Native `id` is a host locator, not the Workshop entry identity or an
editable ownership credential. Importing an ID does not authorize adoption of an
existing script on a user's character.

Extend the existing typed entry editor and Tavern JSON import dialog, including
their existing WebMCP operations. One native object with `type: "script"` creates
one draft entry, using the existing import preview and confirmation flow. A
folder object is unsupported rather than silently flattened. Preserve the code
and authored values; apply documented native field defaults at the import
boundary. Do not rewrite script logic or infer settings from its source.

Reuse existing field editors and incomplete-draft saving behavior. Script
metadata and source may be inspected as text, but browsing, editing, reviewing,
importing and local configuration preview must not execute package code. Render
`info` through the existing safe content presentation policy. Add English and
Chinese UI messages through the existing typed i18n resources.

## Editor script entry availability

Add the boolean flag key `workshop-editor-scripts` to the existing Workshop
Flagship App for each environment, rather than creating new Flagship Apps for
this feature. It controls the Editor's script creation, import and editing
entrypoints. The same Editor availability value applies to its script-specific
WebMCP actions, while other entry kinds remain available under their existing
permissions.

Workshop binds evaluation through its existing environment-specific Flagship
configuration and passes a simple `scriptEditingEnabled` value to Editor.
Editor owns the corresponding buttons, import options, forms and WebMCP exposure;
it does not acquire a Cloudflare SDK dependency. Use a false fallback for an
unavailable flag, affecting only these script entrypoints. This is a separate
feature key from the existing Workshop access flag.

Preview and Production values are independent. Early versions may keep the
Production entrypoints off while enabling them in Preview to exercise script
support as AI review matures. Production already uses the
`daoyuan-workshop-production` App; Preview uses the existing App named
`daoyuan-workshop-preview`. Add the new key alongside `workshop-production-access`
in each App, retaining the existing Worker bindings and access flag behavior.
The [dated control-plane evidence](../../architecture/workshop-production-access-gate.md#0-current-control-plane-evidence)
records those App identities and bindings; the
[environment binding contract](../../architecture/workshop-production-access-gate.md#1-environment-and-provider-policy)
remains authoritative for configuration.

This flag controls Editor entrypoints only. Do not add flag checks to authoring
HTTP mutations, Domain/Rules, submission validation, Script Review, human Review,
Publication, Registry, Previewer or Tavern Runtime. Existing content, permissions
and downstream processing retain their normal behavior when the Editor entry is
closed; the flag is not a system-wide script enablement switch.

## Self-contained code policy

Each entry supplies one complete JavaScript module body that Tavern Helper can
execute directly. Authors bundle dependencies before submission. There is no
package-local module loader: static imports/re-exports or dynamic imports that
require another module are not supported. A remote-import loader is not an
acceptable substitute for submitted code. Runtime fetching followed by code
execution, including injecting remote scripts, also violates this publishing
rule. Ordinary data requests are not prohibited by this code-delivery decision.

Submission validation checks the native field shape, existing entry/resource
budgets, JavaScript syntax and unsupported module imports using appropriate
syntax tooling. The existing review process covers other runtime code-loading
patterns. Checks do not execute author code, fetch its dependencies, or claim
complete analysis of arbitrary JavaScript. This is a publishing rule, not a new
sandbox or a guarantee that native scripts cannot access the host.

The existing `.dymod` file inventory, hashes and signature bind the submitted
script JSON, including code and initial values. Code changes require a new
package release. Tavern Helper and its provided APIs retain their own lifecycle;
they are not vendored into each package or frozen by its signature.

The [script security review](./workshop-script-security-review.md) adds advisory
analysis of frozen submissions containing script entries before a human
decision. Packages without script entries skip AI review and retain their
existing review flow. The security review spec owns analysis timing, tool
failures and audit evidence; deterministic publishing validation retains its
existing authority.

## Preview, installation and local state

Show scripts in the existing package entry inventory, configuration selection
and content diff. Extend the current ordering representation only as needed for
deterministic storage and presentation; it does not establish execution order.
Local card-file import and live Tavern capture must agree on managed script
identity and observable installed content.

| Operation | Script content | Enabled state |
| --- | --- | --- |
| First installation | Complete verified release content, including initial `data`. | User-reviewed target, initially derived from the author default. |
| Same-release switch change | Preserve current content and `data`, using the existing `preserve-current` rule. | User-reviewed target. |
| Upgrade, downgrade or explicit restore | Complete target release content, including replacement of local `data` and button values. | User-reviewed target under existing selection rules. |
| Uninstall | Remove the package's managed script entries, including their embedded `data`. | Native execution ends through the host's removal lifecycle. |

Respect the character-script master switch without enabling it automatically.
When it is off, distinguish an installed/enabled entry from an actually running
script in the existing status UI. Installation confirmation remains the current
Workshop confirmation flow.

Tavern Runtime owns character targeting, capture, managed identity, host mutation
and durable confirmation. Scripts App owns its configured delivery entrypoints.
Script entries use the same installation ledger and apply path; there is no
second script installation registry. Reuse a managed physical
script ID for a stable logical entry where the existing identity rules permit
it. Matching a name or an imported ID alone is not ownership proof. Preserve
unrelated native scripts and folders; do not turn pre-existing card scripts into
Workshop-managed entries.

Helper may rewrite a character script's native ID when it conflicts with a
global or preset script. Treat a ledger locator that no longer resolves as an
existing ownership/source conflict. Do not infer a replacement by name, code or
similarity, or automatically adopt or delete the unrecognized script. Use the
existing conflict and recovery flow; installation remains character-scoped.

Retain prepare, fresh-source comparison, current-character fencing, bounded
writes, durable readback and partial-apply handling from the existing owner.
Script writes share those guarantees. The Helper collection setter returns
synchronously while character settings persistence is asynchronous.
Returning from that setter alone is not durable installation success.

Confirm the operation's target content and enabled state from durable storage
before exposing its changes to Helper's runtime. First installation and content
replacement use the complete release content, including initial `data` and
buttons; same-release switch changes use `preserve-current`. Use the existing
native write, readback and refresh owner within the same apply operation. The
final enabled state remains the user's reviewed target; the character master
switch is left under host/user control. Durable storage and the native activation
boundary, rather than the collection setter's return, determine write success.

After activation, script variable and button APIs may immediately change the
installed entry. Capture these as local changes; final capture must not require
`data` and buttons to remain equal to the pre-activation target or invalidate an
already confirmed write solely because startup changed them. Keep persistence,
character identity, ownership and refresh checks at their existing owners,
including partial-apply handling for actual write or refresh failures.
Installation success does not wait for script readiness or confirm every effect
of arbitrary JavaScript. Workshop does not continuously restore signed defaults.

There is no variable merge or migration on version changes. The normal content
diff must make the replacement of `data` visible. Disabling or removing a script
does not promise to reverse earlier changes to chats, character variables,
external services or other resources outside its managed entry.

## Target package ownership

| Owner | Script responsibility |
| --- | --- |
| Domain | Authored script/frozen-content models, signed and host contracts, import/content transformations and compilation/archive primitives. |
| Rules | Deterministic field, syntax/module, publication and installation policies and complete artifact verification. |
| Editor | Complete authoring: entry forms/import and WebMCP, Draft state, commands/queries/repositories, localized diff/issue presentation, and atomic frozen Submission plus analysis admission/post-commit dispatch. |
| Validation | Complete deterministic validation run/report lifecycle, runner, repositories and UI; consumes Rules judgments without redefining them. |
| Previewer | Script inventory, configuration, source comparison and local preview state; no author-code execution. |
| Tavern Runtime | Native capture, targeting, managed identity, apply/ledger, durable readback and recovery. Native Tavern Helper retains script execution. |
| Script Review | Complete independent analysis attempt, stage/evidence/report models, tool/model/Workflow execution, attempt/report persistence, retained report evidence, recovery, advisory findings and browser-safe report presentation before human review. |
| Review | Human decision/access orchestration, review queries and UI, decision/audit repositories and the atomic approval/Publication-start transaction. |
| Publication | Complete human-approved release lifecycle, frozen plan, execution, repositories and status UI; uses Domain construction and Rules verification without owning AI analysis. |
| Registry / Assets | Complete Registry acquisition/publication/storage/presentation and upload/asset/quota/cleanup capabilities respectively. |
| Workshop Governance / Workshop Client | Identity/access/moderation/administration and shared client-data/Auth/embed/shell integration respectively. |
| Database | One schema, append-only migration lineage and shared transaction/fencing mechanisms for capability repositories. |
| Apps | Page/route adapters, configured Worker/Workflow/Queue entrypoints, environment/provider binding and deployment. Scripts also owns final artifact/CDN delivery. No business orchestrator or repository remains in App glue. |

These owners follow the [capability-package specification](../../architecture/capability-package-boundaries.md).
Script Review depends on Domain and necessary deterministic Rules entries, never
Publication; Publication does not depend on Script Review. Editor owns frozen
Submission/analysis admission, and Review owns the human decision and approved
Publication-start transaction. Explicit participant operations preserve one Workshop
Database transaction without cyclic package imports or App orchestration. Each
capability owns its implementation and tests; the expanded package inventory is
target-only. Publication is not an analysis attempt, and analysis cannot authorize
publication.

The [security review specification](./workshop-script-security-review.md) owns
the report and evidence contract. Formal reports and their displayed snippets
remain permanent private business data in R2; PostgreSQL retains attempt state,
exact report descriptors and review references. Script Review reuses Blob's
generic storage capabilities without depending on Publication. Cloudflare owns
ordinary runtime logs, errors and model/tool-call tracing and their retention;
SDK/runtime capabilities own temporary Agent state and workspaces. Additional
analysis artifacts are optional and require their own justified lifecycle.

## Native evidence

Native evidence at the recorded checkout is
[`Script`/`ScriptFolder`](../../../third-party/JS-Slash-Runner/src/type/scripts.ts),
[collection APIs](../../../third-party/JS-Slash-Runner/src/function/script.ts),
[enablement](../../../third-party/JS-Slash-Runner/src/store/scripts.ts),
[character persistence](../../../third-party/JS-Slash-Runner/src/store/settings/character.ts),
[script variables](../../../third-party/JS-Slash-Runner/src/function/variables.ts)
and [runtime construction](../../../third-party/JS-Slash-Runner/src/store/iframe_runtimes/script.ts).
The later checkout also supplies the
[native ID conflict handling](../../../third-party/JS-Slash-Runner/src/panel/script/use_resolve_id_conflict.ts).
In particular, native runtime ordering is by script ID, and script `data` is the
backing value for script-scoped variable APIs. Native fixtures must model those
contracts rather than adding convenient behavior absent from the host.

## Contract compatibility

Follow [schema evolution](../../architecture/schema-evolution.md) and
[post-launch compatibility](../../decisions/2026-08-30-workshop-post-launch-compatibility.md).
Adding a kind affects strict entry unions and cannot be inserted into an already
shipped strict format without examining its readers.

Affected Draft/slice/submission/build, `.dymod`/ReleaseDocument/Registry,
authoring/read HTTP, snapshot/apply and installation-ledger contracts retain
their versioned owners. A new kind cannot change the meaning of a shipped strict
union in place. Unaffected contract lineages retain their existing versions.

Retain reachable historical readers. Verify original signed/hash-bound bytes
before normalizing old entries into the new model. Existing packages have no
script entries; do not rewrite immutable releases or frozen publication jobs.
Production database history remains immutable under the existing append-only
schema policy.

Script-bearing publication and installation require compatible Workshop and
Scripts readers. Unsupported peers fail before mutation rather than silently
omitting scripts or partially applying an unrepresentable plan. Existing version
and incompatibility handling remains authoritative; there is no second
compatibility framework. Deployment and CDN publication remain App-owned.

## Goals and evidence limits

Script-only and mixed packages share one authored identity, signed-content
contract and installation owner. Human-approved code and initial values are the
published content; analysis-derived code never substitutes for them. Native
storage confirmation precedes activation, and native startup mutations remain
observable local changes rather than failed installation evidence.

This draft establishes no implementation, runtime verification or deployment
evidence. Supporting scripts and their independent review capability remain
pending; package ownership does not change shipped bytes or compatibility.
