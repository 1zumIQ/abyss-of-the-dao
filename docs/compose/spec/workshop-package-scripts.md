# Workshop package scripts

> Status: Implemented, not yet deployed; product scope agreed on 2026-10-19.
> Milestones M1 (content contracts and compatibility) and M2 (authoring,
> deterministic validation, publication and Registry presentation) delivered on
> 2026-10-26, and M3 (preview and Tavern installation) and M4 (end-to-end
> verification and readiness) on 2026-10-27; see
> [implementation milestones](#implementation-milestones) and
> [readiness](#readiness).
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
>
> Native contracts rechecked on 2026-10-26 against local JS-Slash-Runner
> `cee1fb4503679efeaba0def4d42d19eaf87bd29c`. Script support decoupled from
> Script Review on 2026-10-26.
>
> Authoring/storage amended on 2026-11-03 by
> [Regex and script reference assets](./workshop-regex-script-assets.md):
> replacement-only content and basic metadata editing, reusing the image asset
> lifecycle. Source implements this amendment; its delivery waits for the
> target-environment backfill and acceptance. The M1–M4 delivery evidence below
> describes the preceding implementation.

Native package-script support is delivered in the
[implementation milestones](#implementation-milestones) below; M1 supplies the
content model and versioned contracts, M2 the authoring, validation, review,
publication and Registry presentation path, M3 the preview and native
installation path, and M4 the end-to-end, real-host and cross-version evidence
and the [deployment order](#deployment-order-and-rollback).
Script Review is a separately delivered capability that script support does not
depend on; it remains unimplemented.

## Purpose and agreed scope

Allow a Workshop package to contain JS-Slash-Runner (Tavern Helper) scripts as
ordinary managed entries. Extend the existing authoring, publication, preview
and Tavern installation flow; Tavern Helper remains the script runtime.

| Concern | Agreed behavior |
| --- | --- |
| Installation scope | Current character's script collection only. |
| Code delivery | Author supplies directly executable JavaScript in the package; bundling dependencies is encouraged, while remote code loading and unbundled module imports are surfaced as advisory warnings without blocking publication. Existing Tavern Helper APIs remain available. |
| Enablement | Author default, adjustable in Workshop preview; respect the host's character-script master switch. |
| Upgrade and downgrade | Restore the target release's complete authored script content, including `data`. |
| Authoring and import | Accepted target: import/replace a script JSON resource and edit name/default-switch metadata; content fields are readonly. One native script object represents one entry, and a package may contain multiple scripts. |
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

Use the existing Tavern JSON import preview and confirmation flow to create or
replace a referenced script resource. One native object with `type: "script"`
creates one draft entry; a folder object remains unsupported rather than silently
flattened. Preserve the code and authored values and apply documented native
field defaults at the import boundary. Do not rewrite script logic or infer
settings from its source.

The accepted [reference-assets target](./workshop-regex-script-assets.md) replaces
script field editors and body-patch WebMCP operations with resource replacement
and name/default-switch metadata changes. Code, `info`, buttons, `data` and export
settings are readonly content changed through replacement. Incomplete Draft
metadata can still save under the existing policy; content that needs correction
requires another resource. Source inspection, reviewing, importing and local
configuration preview must not execute package code. Render `info` through the
existing safe content presentation policy and use typed English/Chinese i18n.

Import normalization is visible or rejected (M2). Code is not rewritten except
for line endings: CR and CRLF become LF with a `text-normalized` warning, which
matches what the host's HTML embedding already does to the inline module. Code
that is not in Unicode NFC form is rejected with `field-invalid` instead of being
normalized, because NFC could change string literals or identifiers. `name`,
`info` and button names use the existing text normalization with its warning.
Any field the native schema would discard, at the top level or inside `button`,
a button or `export_with`, is reported as `unsupported-field`. Native defaults
fill only absent fields, as the host's own import does; a present value of the
wrong type is `field-invalid`. The host `id` is dropped by design and is not
reported. While script editing is unavailable, a script object is an
`unsupported-root` error, as a folder is in every case.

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

This flag controls Editor entrypoints. Under the reference-assets amendment it
also governs script resource authoring actions on the server: entry-content
upload, attach/replace and script metadata commands are refused while it is
closed. Do not add flag checks to Domain/Rules, submission validation, Script Review, human Review,
Publication, Registry, Previewer or Tavern Runtime. Existing content, permissions
and downstream processing retain their normal behavior when the Editor entry is
closed; the flag is not a system-wide script enablement switch. Script Review
has its own availability key, `workshop-script-review`
([Script Review rollout](./workshop-script-security-review.md#deployment-order-and-rollback)),
which this flag neither reads nor implies.

M2 evaluates the key once per Editor request at environment scope, without a user
context, through the same `WORKSHOP_ACCESS_FLAGS` binding as the access flag; an
unavailable binding, evaluation error or rejection yields false. When false, the
Editor omits the script entry type and script import, shows existing script
entries read-only with a notice, keeps their order fixed, and its WebMCP entry
tool neither advertises nor accepts script creation, script import or a script
order. Script entries remain listed, inspectable and deletable like any entry.

## Self-contained code policy

Each entry supplies one complete JavaScript module body that Tavern Helper can
execute directly. Authors are encouraged to bundle dependencies before
submission so that submitted code remains self-contained, reproducible and
frozen with the package release. There is no package-local module loader.
Module loading constructs—including static imports, re-exports and dynamic
`import()`—are parsed and surfaced as advisory warnings (`warning`) rather than
hard-blocking errors, so remote code loading remains permissible without
blocking saving, import, or submission. Ordinary data requests are also not
prohibited by this code-delivery decision.

Submission validation checks the native field shape, existing entry/resource
budgets, JavaScript syntax and module loading patterns using syntax tooling.
The existing review process covers code-loading patterns and risks. Checks do not
execute author code, fetch its dependencies, or claim complete analysis of
arbitrary JavaScript. This is a validation and review policy, not a new sandbox
or a guarantee that native scripts cannot access the host.

The syntax rule (`script.code`, Rules `entry/script-code`) parses the exact text
the host runs. Tavern Helper at `cee1fb45` unwraps one Markdown code fence and
embeds the code as an inline `<script type="module">`, so the parse goal is an
ECMAScript module: strict mode, top-level `await` and `export` are valid, while
HTML-like comments, `with`, legacy octal literals and a hashbang are syntax
errors. An inline `</script` followed by a tag delimiter would end the element
early, so it is reported. Static `import`, `export … from` and `import()` are
reported at their own source ranges; identifiers, strings, comments and property
names that merely contain `import` are not. The parser is `acorn`, pinned to an
exact catalog version because its grammar defines the accepted language;
upgrading it requires a new validation ruleset version. Bracket nesting beyond
256 levels is reported instead of depending on parser stack depth (see
[content capacities](./workshop-content-capacities.md)). Findings carry a 1-based
line/column range inside `content`. These diagnostics are advisory warnings in the
Editor, Tavern JSON import, and submission validation; they inform authors and
reviewers of reproducibility risks without blocking submission.

The existing `.dymod` file inventory, hashes and signature bind the submitted
script JSON, including code and initial values. Code changes require a new
package release. Tavern Helper and its provided APIs retain their own lifecycle;
they are not vendored into each package or frozen by its signature.

Script support does not depend on [Script Review](./workshop-script-security-review.md).
Submissions containing script entries use the existing Validation, human review
and Publication flow: Submission does not admit an analysis attempt, a human
decision does not wait for analysis, and no script-support package depends on
`@daoyuan/script-review`. Script Review is an independent, separately delivered
capability that may later add advisory evidence for reviewers. Deterministic
publishing validation and the human decision retain their existing authority.

## Security review policy

Script Review supports human security admission of submitted scripts to Workshop.
Its primary target is malicious or unauthorized behavior distributed through the
platform; concrete, consequential script vulnerabilities are secondary. Routine
functional, compatibility and style review is outside its scope.

- Each entry supplies directly executable JavaScript, with bundled dependencies
  recommended. Loading additional executable code at runtime (including remote imports,
  fetched-code evaluation and injected remote scripts) is evaluated as advisory review
  evidence and security risk, rather than a deterministic block. Existing host APIs
  remain available; ordinary data requests are permitted.
- Examine credential/private-data collection and external transmission, destructive
  or unauthorized data changes, interference with the host or other scripts,
  concealed payloads and attempts to manipulate review. Author descriptions help
  establish purpose but do not authorize harm or override publishing rules.
- Normal scoped variable/worldbook/chat updates, UI changes, encoded data,
  minification and conditional behavior are not violations by themselves. Trace
  actual triggers, data flows and effects before assigning security impact.
- Scripts use the native Tavern Helper lifecycle and can affect the host. Installation
  is character-scoped, but this does not sandbox script capabilities or establish
  startup order. Disabling/uninstalling a script need not reverse earlier effects.
- Authored source, initial data, buttons and package claims are review evidence.
  Tools and classifier probabilities supply leads, not safety guarantees. Record
  missing evidence and distinguish demonstrated behavior from hypotheses. The
  human reviewer makes the publication decision.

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
| Editor | Complete authoring: entry forms/import and WebMCP, Draft state, commands/queries/repositories, localized diff/issue presentation and frozen Submission admission. |
| Validation | Complete deterministic validation run/report lifecycle, runner, repositories and UI; consumes Rules judgments without redefining them. |
| Previewer | Script inventory, configuration, source comparison and local preview state; no author-code execution. |
| Tavern Runtime | Native capture, targeting, managed identity, apply/ledger, durable readback and recovery. Native Tavern Helper retains script execution. |
| Script Review | Separately delivered advisory capability: analysis attempt, stage/evidence/report models, tool/model/Workflow execution, attempt/report persistence, retained report evidence, recovery and report presentation. No script-support owner depends on it. |
| Review | Human decision/access orchestration, review queries and UI, decision/audit repositories and the atomic approval/Publication-start transaction. |
| Publication | Complete human-approved release lifecycle, frozen plan, execution, repositories and status UI; uses Domain construction and Rules verification without owning AI analysis. |
| Registry / Assets | Complete Registry acquisition/publication/storage/presentation and upload/asset/quota/cleanup capabilities respectively. |
| Workshop Governance / Workshop Administration / Workshop Client | Identity/access/moderation policy, the administration console, and shared client-data/Auth/embed/shell integration with the access gate's state views respectively. |
| Database | One schema, append-only migration lineage and shared transaction/fencing mechanisms for capability repositories. |
| Apps | Page/route adapters, configured Worker/Workflow/Queue entrypoints, environment/provider binding and deployment. Scripts also owns final artifact/CDN delivery. No business orchestrator or repository remains in App glue. |

These owners follow the [capability-package specification](../../architecture/capability-package-boundaries.md).
Script Review depends on Domain and necessary deterministic Rules entries, never
Publication. Editor, Validation, Review, Publication, Previewer and Tavern Runtime
do not depend on Script Review for script support. Editor owns frozen Submission
admission, and Review owns the human decision and approved Publication-start
transaction. Explicit participant operations preserve one Workshop Database
transaction without cyclic package imports or App orchestration. Each capability
owns its implementation and tests; the expanded package inventory is target-only.
Publication is not an analysis attempt, and analysis cannot authorize publication.

When delivered, the [security review specification](./workshop-script-security-review.md)
owns the report and evidence contract. Formal reports and their displayed snippets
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

Rechecked at `cee1fb4503679efeaba0def4d42d19eaf87bd29c` for M1. The `Script`
schema is unchanged from `4dd4b873`: `type` defaults to `script`, `enabled` to
`false`, `name`/`content`/`info` coerce to strings defaulting to empty, `id`
defaults to a new UUID, `button` defaults to `{ enabled: true, buttons: [] }`
with required `visible` per button, `data` falls back to `{}`, and `export_with`
fields default to `true`. A native export is the complete `Script` object, with
`data` or buttons cleared when the corresponding export option is off. Character
identity changed from `name` to `avatar`: the character master-switch list
(`settings.script.enabled.characters`), the character-settings persistence guard,
ID-conflict detection, the script source label and the variable-replacement
character guard are all keyed by the character's avatar from Helper 4.11.0.
Tavern Runtime targeting uses SillyTavern's avatar; the master-switch capture
follows the running Helper release (below).

Rechecked at the same commit for M3, with SillyTavern's character endpoints:

- A character's scripts live in `data.extensions.tavern_helper.scripts`
  (`setting_field`, `src/type/settings.ts`). `getSettings`
  (`src/store/settings/character.ts`) reads an entry-list field as an object,
  migrates the older `TavernHelper_scripts`/`TavernHelper_characterScriptVariables`
  fields only while `tavern_helper` is absent and deletes them otherwise, and
  replaces the whole collection with `[]` when any item fails `ScriptTree`
  (`.catch([])`); `ScriptTree` requires an explicit `type`, and every parse
  strips unknown fields and gives a missing `id` a new UUID.
- `replaceScriptTrees` (`src/function/script.ts`) parses and sets the store
  synchronously and returns nothing; the store's deep watcher saves later
  through `writeExtensionField` (`src/util/tavern.ts`), which skips an equal
  value, posts the loaded card to `/api/characters/edit` and only logs a
  failure. SillyTavern's `getOneCharacter` reloads one card without events, and
  `/api/characters/merge-attributes` deep-merges objects and replaces arrays.
  Tavern Runtime therefore persists with `merge-attributes`, reads back, reloads
  the loaded card, and only then calls `replaceScriptTrees`, which is when Helper
  starts, restarts or stops iframes.
- A running script rewrites its own `data` (`src/function/variables.ts`),
  `button.buttons` (`_replaceScriptButtons`) and `info` (`_replaceScriptInfo`,
  `src/function/script.ts`); Tavern Runtime treats those three as local runtime
  state when comparing captures with targets.
- Helper runs a character script only while the character is in
  `extension_settings.tavern_helper.script.enabled.characters`
  (`src/store/scripts.ts`, `src/store/settings/global.ts`), ordered by ID
  (`src/store/iframe_runtimes/script.ts`). The list identity depends on the
  running release: releases before 4.11.0 (including the 4.9.3 used by native
  acceptance) list the display name, and 4.11.0 onwards (`bf19f07d`) the avatar.
  From 4.11.0 Helper also reads a list whose first entry is not an avatar as
  `<name>.png` without saving it back. Tavern Runtime captures the switch under
  the identity `getTavernHelperVersion()` reports and leaves it unknown when
  the release cannot be read. A name-keyed release keeps the previous card's
  character store when the user switches between cards sharing a display name
  (`src/store/settings/character.ts`) and would save into it, so for a card
  whose display name another loaded card shares, the switch is unknown and
  script writes are refused before any request. Loading a character rewrites a
  character script ID that collides with a global or preset script
  (`src/panel/script/use_resolve_id_conflict.ts`), so new managed IDs avoid both
  scopes and a rewritten ID is recovery drift.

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

M1 decided the following versions. Each affected contract had a shipped strict
entry union or ordering shape, so a script entry required a new version rather
than an in-place kind; each reader still decodes the historical versions after
verifying their hashed or signed bytes, and writers emit only the current one.

| Contract | Owner | Current version |
| --- | --- | --- |
| Authoring Draft and Draft slices | Domain `mod-content` | Draft v3, slices v3, adding `script` entries and `ordering.scriptOrder`. |
| Submission content and release authoring snapshot | Domain `submission` | v3 each. |
| Validation snapshot and trusted catalog snapshot | Domain `submission` / `resolution` | Snapshot v3, catalog v2, because trusted release entries may be scripts. |
| Content compiler profile, frozen build plan, publication build and package release | Domain `dymod` / Publication | Profile v3, plan v3, build v4, release v4. |
| `.dymod` manifest and protected signature | Domain `dymod` | Manifest v3, admitting `scripts/<entryId>.json` payload files. |
| ReleaseDocument, Registry Index and Registry publication source | Domain `registry` / Registry | ReleaseDocument v3, Index v5 (compact `counts.scriptEntries`), publication source v4. |
| Workshop database | Database | Forward migration `20261026221638_contract_tavern_helper_scripts` adds the `script` release-entry kind and order group and widens version checks as supersets. |

The native Script conversions live in Domain's `tavern/helper-script` module:
import applies native defaults only to absent fields, rejects folders and other
kinds, and drops the host `id`; projection writes the released body with the
reviewed installed switch and no locator. M3 decided the Tavern versions below.

M2 added the following versions. Each changed a shipped strict entry-kind union,
so the writer moved to a new version while the reader keeps decoding every
shipped version; historical data keeps its meaning because it never contained
scripts.

| Contract | Owner | Current version |
| --- | --- | --- |
| Authoring entry list and entry read HTTP | Editor `authoring/domain/editor-read-model` | v2 (script summary with `localId: null`, Draft v3 entry); reads v1. |
| Authoring entry commands (create, update, import, reorder) | Editor `domain/entry-mutations` | Command v2 adds `script` and `scriptOrder`; v1 commands keep their meaning and cannot carry scripts. |
| Authoring Draft diff HTTP | Editor `authoring/domain/draft-diff` | v2; reads v1. |
| Review diff, sections, detail and raw entry HTTP | Review `domain/transport` | Diff v2, sections v3, detail v4, raw entry v2; each reads its shipped versions. |
| Registry exact release, package detail and release entries HTTP | Registry `domain/contracts` | v3 with `contentCounts.script` and `script` release entries after Regex; reads v1/v2 with a zero script count. |
| Validation ruleset | Rules `ruleset-version` | `2026-10-27.v1` adds `script.code` and closes script entries against `scriptOrder` (`archive.submission-closure` v3); earlier runs become `ruleset_changed`. `2026-10-26.v1`, without that closure, was never deployed and is not reused. |

Server-internal and same-build projections were widened in place: the Domain
content diff, the in-process materialized Index query and the browser
ReleaseDocument presentation.

The shipped consumer package/exact-release page v1 also gained an optional
`script` count in place, as `openingPresets` did after launch (443358ca5). The
[post-launch ADR](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)
requires a new version only for a breaking change, and this one is additive
both ways: the v1 reader has always ignored unknown fields, so pages from
`bd3063dbe` accept the new bytes, and an absent count reads as zero as a fact,
not a guess, because producers before it reject Index v5 and so never project a
script release. The page is a transient HTTP projection held only in memory,
so nothing stores or hashes its bytes. One stale-page effect is accepted until
reload: a page loaded before step 2 and open after step 4 shows a script
release's counts without its scripts, and labels a release of only opening
presets and scripts as preset-only.

Shipped readers reject the new versions instead of dropping scripts; the
[deployment order](#deployment-order-and-rollback) keeps every supported peer
working through the rollout.

M3 added the following Tavern versions. Each changed a shipped strict shape, so
the writer moved to a new version while every reader keeps the shipped ones.

| Contract | Owner | Current version |
| --- | --- | --- |
| Source-target apply plan and frame command | Domain `tavern` | Plan v2 adds tagged source and target entries (including `script`) and reviewed in-place character-pool upgrades in one Production increment. Frame v1 remains the down-level wire when it represents the complete plan; all other plans use v2. Scripts reads v1/v2; a Scripts host released before M3 rejects v2 at the message port before preparing it. |
| Host snapshot | Domain `tavern` | Envelope v6 (data V4) adds captured top-level scripts with Ledger identities, `characterScripts` and `scriptExecution` coverage and the character script switch; v1–v5 decode with no scripts and unknown script coverage. |
| Host messages | Domain `tavern` | Envelope v9 adds the `character-scripts` field, write target and readback slot and the script failure reasons; reads v1–v9. |
| Package Installation Ledger | Tavern Runtime `domain/durable-state` | v3 inventories may record `{ kind: 'script', scriptId }`; reads v1–v3, and a Scripts host released before M3 rejects v3. |

The Index writer emits v5 only while an available release counts scripts.
Scriptless v5 bytes would differ from compact v4 only in their version, so a
scriptless Index stays v4 and Scripts runtimes released before script support
keep verifying it (M4).

The Ledger script ID is the only ownership proof: native `Script` drops unknown
fields, so a script carries no marker, and a name, code or imported ID proves
nothing. Snapshot and plan readers use the same native observation
(`observeTavernHelperScriptTreesV1`, `readTavernHelperCharacterScriptCollectionV1`)
for card files and Tavern capture, so both agree on observable content; a card
file has no Ledger, so it never names a managed script.

## Implementation milestones

| Milestone | Scope | Depends on | Status |
| --- | --- | --- | --- |
| M1 Content contracts and compatibility | Domain script model and native conversions; versioned Draft, Submission, Validation, Publication, `.dymod`, ReleaseDocument and Registry contracts with a forward migration; Rules artifact verification of script files; explicit fail-closed consumers; Script Review decoupling. | None | Delivered on 2026-10-26. |
| M2 Authoring, deterministic validation and publication | Editor entry forms, import and WebMCP behind `workshop-editor-scripts`; authoring reads and HTTP contracts; field, syntax, module and resource-limit Rules; Validation; Review diff and presentation; publication of script-bearing releases; Registry release presentation as inert text. | M1 | Delivered on 2026-10-26. |
| M3 Preview and Tavern installation | Previewer inventory, configuration and diff; Tavern snapshot, apply-plan and ledger versions; Rules transport and entry installability for scripts; native writes with durable confirmation. | M1; M2 only for fixtures | Delivered on 2026-10-27. |
| M4 End-to-end verification and readiness | Cross-capability end-to-end coverage, deployment ordering and readiness evidence. | M1 to M3 | Delivered on 2026-10-27; see [readiness](#readiness). |

M1 verification evidence (2026-10-26, uncommitted working tree on
`claude/tavern-helper-native-scripts-eae7b9`):

- Package suites pass: Domain 454, Rules 199 (signed script archives, tamper
  rejection and the fail-closed transport path), Publication 241, Registry 755,
  Previewer 1,146, Review 256, Validation 159, Assets 71, Database 112, Editor
  798, verification tooling 408 (frozen-fixture registry), Workshop App 1,938,
  and unchanged dependants (Tavern Runtime, Character Creator, Card Data, Terms
  Widget, Workshop Governance, Blob, Scripts App).
- Repository checks pass serially through the verification slot: `pnpm typecheck`,
  `pnpm validate:module-boundaries`, `pnpm validate:unused`, and Database
  `db:check` (17 migrations) and `db:verify-current-lineage`.

M2 verification evidence (2026-10-26, uncommitted working tree on the same
branch):

- Package suites pass: Domain 454, Rules 209 (syntax/module/nesting cases with
  look-alike text, editor-blocking and import-warning severities, located
  submission findings), Editor 815 (script create/edit/save, flag on and off for
  Editor entrypoints and WebMCP, import of one script with visible normalization,
  folder, invalid-field and non-NFC rejection, dropped host ID, script reads,
  reorder and the 1 MiB entry budget against PGlite), Review 262 (script field,
  button and data-replacement diffs, script sections, inert modal), Publication
  241, Registry 760 (v3 contracts, script inventory and inert entry modal),
  Validation 159, verification tooling 396 and Workshop App 1,951 including a
  cross-boundary test that publishes a worldbook, Regex and two-script package
  through the Publication harness and checks the hostile-reader verified signed
  `.dymod`, the ReleaseDocument v3 from the real projector, the composed Index v5
  (`scriptEntries: 2`) and the `script` release-entry rows.
- HTTP authoring mutations accept script commands without consulting the flag;
  the flag is evaluated only for the Editor page and falls back to false.
- Repository checks pass serially through the verification slot: `pnpm typecheck`,
  `pnpm lint`, `pnpm validate:module-boundaries`, `pnpm validate:unused` and the
  Editor capability browser suite (38 tests).

M3 verification evidence (2026-10-27, uncommitted working tree on the same
branch):

- Package suites pass: Domain 464 (literal shipped snapshot v5 and host v8
  bytes, plan v2 and frame v2 against the shipped v1 schema, observation of
  Helper defaults, coercion, folders and unreadable collections), Rules 209
  (signed script material for a plan v2), Tavern Runtime 546 and Previewer 1,164.
- Tavern Runtime drives the controller, adapter and owner bridge against a host
  fixture modelling Helper's schemas, synchronous collection setter with
  asynchronous `writeExtensionField` saves, master switch, global/preset ID
  conflicts and SillyTavern `merge-attributes`/`get`: a mixed first install
  writes scripts after character Regex and before the Worldbook and is durable
  before Helper runs it; same-release `preserve-current` keeps code, buttons and
  `data`; upgrade, downgrade and explicit restore replace them; uninstall removes
  only managed scripts and leaves unrelated scripts, folders and unknown fields;
  foreign scripts with the same name, code or ID are never adopted; a rewritten
  ID is recovery drift and is neither adopted nor deleted; HTTP failure and
  unconfirmed readback are partial applies that never reach Helper; startup
  `data` and button changes after the confirmed write are local; an unsaved
  Helper change refuses the write as stale; the master switch is read, never
  changed; a host without Helper's collection API rejects a script plan before
  writing. Ledger v1/v2 literal bytes still decode.
- Previewer: card-file and Tavern projections of one stored collection agree;
  scripts are claimed only through the captured Ledger; the content workspace
  and field diff show local `data` and buttons whole and restore them; enabled
  but not running scripts and version replacement of local changes are shown in
  typed en/zh copy; plans order scripts after entity and Regex entries, use the
  author default and are rejected (`target-scripts-unsupported`) for a host
  without script coverage; the bridge sends only script plans in frame v2.
- Repository checks pass serially through the verification slot: `pnpm typecheck`,
  `pnpm lint`, `pnpm validate:module-boundaries`, `pnpm validate:unused`, the
  Previewer browser suite (20 tests) and the built Scripts/Tavern runtime suite
  `turbo run test:workshop-runtime` (44 tests). The native installation
  acceptance against a disposable SillyTavern was not run (M4).

M4 verification evidence (2026-10-27, uncommitted working tree on the same
branch); the [readiness](#readiness) section summarizes what it establishes:

- Native script acceptance (`pnpm --filter @daoyuan/tavern-runtime test:e2e:install
  install-scripts`, signed inputs from `apps/workshop/tooling/testing/script-install-fixture.ts`)
  passes against a disposable SillyTavern 1.19.0 with Tavern Helper `cee1fb45`, and
  the creator acceptance (`install-native`) passes for all four opening versions.
- Fixes found by M4: the realm-dependent script `data` check (every capture of a
  character with Helper scripts failed on the real host), the Index writer's
  version selection (deployment order), and the Workers composer failure that
  M1's extra recovery candidate caused.
- A probe running readers archived from the pre-feature commit against current
  bytes, and current readers against bytes from the earlier writers, matches the
  expected acceptances and rejections in every case.
- Repository checks pass serially through the verification slot: `pnpm check`
  (static 100/100 tasks, tests 50/50), `pnpm validate:catalog-versions`,
  `pnpm peers check`, `pnpm verify:local` (including `test:workshop-runtime` 44,
  navigation suites, database checks, `pnpm build` and the Cloudflare preview
  suite), `pnpm test:e2e:capabilities` and `pnpm test:e2e:workshop-composition`.

Entry-content (Option A) re-verification evidence (2026-10-27, uncommitted
working tree on the same branch), after the unshipped script versions took the
[entry-content tag](./workshop-entry-content-contract.md#6-lineage-by-lineage-migration-option-a):

- Native acceptance (`pnpm --filter @daoyuan/tavern-runtime test:e2e:install`)
  passes 5/5 against a disposable SillyTavern 1.19.0 with Tavern Helper
  `cee1fb45`, and again 5/5 with `0af42106` (`cee1fb45` plus a bundle, an
  upload feature and editor settings): in each run the creator suite on all
  four opening versions, its frame v1 read through the frame codec, and the
  script suite with plan packages tagged 2 against ReleaseDocument v3.
- Readers archived from the pre-feature commit `bd3063dbe` accept the current
  writers' scriptless bytes: frame v1, a compact Index v4, ReleaseDocument v2
  and Manifest v2 (including end-to-end transport verification of the decoded
  frame's plan, signed descriptor, Index and artifacts) and Ledger v2. They
  reject frame v2, Index v5, ReleaseDocument v3, Manifest v3 and Ledger v3. The
  earlier frame, Ledger and Index writers produce the same bytes (the Index
  after canonical JSON) as the current ones, which read them as entry-content 1.
- Repository checks pass serially through the verification slot after each
  milestone: `pnpm check:static` (100/100 tasks) and `pnpm test` (50/50).

## Deployment order and rollback

Run this sequence within the selected environment. It is the
[entry-content Option A order](./workshop-entry-content-contract.md#7-deployment-and-version-skew):
unshipped script versions carry an entry-content tag and are written down-level
whenever their content is entry-content 1. The planned combined release also
includes the capacity writer, so all new release approvals must wait for the
Scripts reader, including approvals for scriptless content. This is a plan,
not a record that the release has occurred.

1. Apply the forward migration `20261026221638_contract_tavern_helper_scripts`.
   Workshop code before this feature runs unchanged against it.
2. Deploy Workshop. It reads entry-content v1–v2 and every shipped version,
   writes tagged carriers, and while content is entry-content 1 emits Manifest
   v2, ReleaseDocument v2, a compact Index v4 and plan packages tagged 1. Frame
   v1 is used unless a character-pool upgrade requires frame v2. It reads host
   messages v1–v9 and snapshots v1–v6 from either Scripts runtime. Before
   deploying Workshop, hold all new release approvals and publication retries,
   and let in-flight publications settle. Keep that hold until
   step 3 is verified: this release also enables larger capacity writes, which
   an earlier Scripts reader cannot safely consume. Metadata publications
   (withdraw, yank, restore, publisher profile, card manifests) continue.
   Workshop pages loaded earlier reject the new HTTP versions until reloaded,
   and the validation ruleset `2026-10-27.v1`
   marks earlier runs `ruleset_changed`, so authors re-run validation before
   submitting.
3. Release Scripts for this environment (`daoyuan scripts release --channel preview`
   for Preview, `--channel prod` for Production). The new runtime reads Index v1–v5
   with per-release isolation of unknown entry-content versions, Manifest and ReleaseDocument
   v1–v3, frame v1/v2 and Ledger v1–v3. It checks each plan package's tag
   against its signed ReleaseDocument, writes Ledger v2 unless the inventory
   records a script (then v3), snapshot v6 and host messages v9. Workshop pages
   loaded before step 2 and still open fail the Tavern connection until
   reloaded. Neither version has a down-level: a host that reads character
   scripts, as every current Tavern Helper allows, needs snapshot v6 even when
   none are installed, and such pages already reject step 2's HTTP versions.
   Verify the released manifest and a freshly reloaded Tavern connection and
   scriptless installation, then resume scriptless release approvals and retries. Until
   then, an old Scripts runtime also rejects an upgrade plan using frame v2.
4. Resume script-bearing approvals and add the boolean `workshop-editor-scripts`
   key, default false, to the selected environment's Workshop Flagship App,
   enabling it when requested. A missing key already
   evaluates false, and the key gates only Editor entrypoints; the authoring HTTP
   API accepts script commands earlier, which is why step 2 holds script-bearing
   approvals until this step rather than relying on the flag. The first
   script-bearing release makes the Index v5; Tavern pages still running a
   Scripts runtime from before step 3 then fail closed on every installation until reloaded, because their
   v4 reader cannot isolate one release.

The larger entry, package and installation budgets for scripts follow their own
[reader and writer constraints](./workshop-content-capacities.md#script-capacity-rollout).
The Scripts release in step 3 must contain the widened reader; the approval hold
prevents the already-deployed writer from publishing before it is verified.

Rollback constraints:

- The migration is forward-only: PostgreSQL cannot drop the added `script` enum
  values, and earlier Workshop code ignores them.
- Rolling Workshop back below this release makes every Draft, slice,
  Submission, validation snapshot, plan, build, release and publication source
  written since step 2 unreadable to it (fail closed, never rewritten), and
  after step 4 its Registry readers reject Index v5. Roll forward instead once
  authoring has resumed.
- For scriptless installations the new runtime writes Ledger v2, which the
  earlier runtime reads. Rolling Scripts back still risks rejecting published
  content above earlier capacity limits, including Registry snapshot failure; see
  the [capacity rollback limits](./workshop-content-capacities.md#script-capacity-rollout).
  An installation that records a script has Ledger v3, which the earlier runtime reports as
  ownership-ambiguous and refuses to change; no content is deleted, but such
  managed packages stay frozen until the new runtime returns.
- Cached Workshop pages and Tavern pages recover by reloading; no state needs
  repair.

## Readiness

Implemented: the original script-support behavior, behind the Editor flag for
authoring entrypoints only. The accepted 2026-11-03 reference-assets amendment is
not part of this delivery evidence and remains implementation pending. Verified
by M4 (2026-10-27):

- Real host (re-run on 2026-10-27 after the entry-content reshape, passing with
  Helper `cee1fb45` and again with `0af42106`). A disposable SillyTavern 1.19.0
  with Tavern Helper `cee1fb45`
  (`packages/tavern-runtime/e2e/install-scripts.spec.ts`, via the production
  controller, verifier, adapter and owner bridge bound to a Helper script iframe)
  installs a script-only and a mixed Worldbook/Regex/script package; Helper
  starts each enabled script only after its `merge-attributes` write returned;
  startup `data` and button changes persist through Helper as local changes;
  Helper's own follow-up save drops a field its schema does not know; same-release
  `preserve-current`, upgrade, downgrade and explicit restore behave as specified
  under stable host IDs; Helper rewrites a managed ID that a global script took on
  the next character switch, capture reports recovery, and recovery installs a new
  copy without adopting or deleting the rewritten one; uninstall keeps unrelated
  scripts and folders; a character whose scripts the user declined stores the
  enabled script without running it.
- The real host found that values the owner bridge clones through the script
  iframe belong to that realm, which the script `data` check rejected, so every
  capture of a character with Helper scripts failed. The plain-object rule now
  has one realm-independent owner (`@daoyuan/schema/canonical-json`), and the
  host fixture clones into a separate realm. The creator acceptance, whose cards
  carry Helper scripts, passes again on all four opening versions.
- Cross-version with real code (re-run on 2026-10-27 after the entry-content
  reshape): readers archived from the pre-feature commit accept the current
  scriptless frame v1, compact Index v4, ReleaseDocument v2, Manifest v2 and
  Ledger v2 for content within the older capacity limits; they reject frame v2,
  Index v5, ReleaseDocument v3,
  Manifest v3, host messages v9, snapshot v6 and Ledger v3. Current readers
  accept the earlier frame, host-message, Ledger and Index writers' bytes.
  Historical Draft/Submission/Manifest/ReleaseDocument/Index bytes keep their
  literal-byte tests.
- Cross-capability: the App publication test publishes a mixed package through
  Validation, Review and Publication to a verified `.dymod`, ReleaseDocument v3,
  Index v5 and `script` release rows; Editor, Review, Registry and Previewer
  suites cover authoring, diff, presentation and planning.

Validation closure defect (found and fixed 2026-10-27): since `175475880` the
active validation ruleset `2026-10-26.v1` ran Rules `archive.submission-closure`
v2 with script entries counted as Worldbook entries (Worldbook order group,
archive path `regex/<id>.json`), so every Draft with a script got
`worldbook_order_incomplete` and no script-bearing Submission could pass
validation. The rule, now v3 in the new ruleset `2026-10-27.v1`, closes each
entry ordering of the Draft's entry-content version against the entries of its
kinds and reports under that ordering's order group (`script_order_incomplete`
at `/ordering/scriptOrder` for scripts), with archive paths from the
entry-content facts; the inline lint exemptions on its sites are removed.
Evidence: Rules tests pass mixed and script-only Drafts, report a missing,
duplicated or foreign `scriptOrder` as `script_order_incomplete` alone, and keep
the exact findings of the scriptless fixtures; a temporary randomized
differential against the previous rule matched on all 2,000 scriptless
snapshots; the Validation runner passes a script-bearing Draft through the
complete active ruleset to a submission candidate; `pnpm check:static` and
`pnpm test` passed. Both versions are new because the judgment changed
([reason](./workshop-entry-content-contract.md#6-lineage-by-lineage-migration-option-a)):
`2026-10-26.v1` and its rule v2 judgment of scripts remain only in the commits
before the fix and are never reused, so a ruleset ID always names one judgment
and step 2 has no ruleset precondition.

Not verified, with reason: no deployment, CDN release or Flagship change was
made (outside this work's authority); the Workshop author-to-install journey is
covered by capability suites and the native controller suite, not by one browser
journey through a deployed Workshop page; TauriTavern was not run; the Ledger-v3
refusal of an earlier runtime, and its use of Ledger v2 after a rollback, are
established by its decoder and code reading, not by driving that runtime.

## Goals and evidence limits

Script-only and mixed packages share one authored identity, signed-content
contract and installation owner. Human-approved code and initial values are the
published content; analysis-derived code never substitutes for them. Native
storage confirmation precedes activation, and native startup mutations remain
observable local changes rather than failed installation evidence.

M1 establishes contract and compatibility evidence only. M2 adds authoring,
validation, review, publication and Registry presentation evidence. M3 adds
preview and installation evidence against host fixtures that model the recorded
native sources, and M4 runs the installation lifecycle against a real
SillyTavern with Tavern Helper and checks shipped readers against the new
bytes. Deployment evidence does not exist until the sequence above runs.
Script Review remains separately pending. Package ownership does not change
shipped bytes or compatibility.
