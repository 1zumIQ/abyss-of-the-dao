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

Scripts owns character targeting, capture, managed identity, host mutation and
durable confirmation. Extend the existing installation ledger and apply path;
do not create a second script installation registry. Reuse a managed physical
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
Script writes join that workflow. Inspect actual native persistence and
activation behavior before choosing their write point: the Helper collection
setter returns synchronously while character settings persistence is asynchronous.
Returning from that setter alone is not durable installation success.

Confirm the operation's target content and enabled state from durable storage
before exposing its changes to Helper's runtime. First installation and content
replacement use the complete release content, including initial `data` and
buttons; same-release switch changes use `preserve-current`. Use the existing
native write, readback and refresh owner within the same apply operation. The
final enabled state remains the user's reviewed target; the character master
switch is left under host/user control. Verify the concrete write/refresh order
with the real host rather than treating the collection setter as the persistence
boundary.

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

## Existing implementation owners

| Responsibility | Owner to extend |
| --- | --- |
| Authored content and import | [Draft entries](../../../apps/workshop/src/modules/content/domain/draft.ts), [entry mutations](../../../apps/workshop/src/modules/authoring/domain/entry-mutations.ts), [Tavern JSON import](../../../apps/workshop/src/modules/authoring/domain/tavern-json-import.ts), existing authoring editor/WebMCP. |
| Publication and compiled artifact | [Build plan](../../../apps/workshop/src/modules/publication/domain/build-plan.ts), [content compiler](../../../apps/workshop/src/modules/dymod/server/content-compiler.ts), existing validation/review/Registry projections. |
| Shared signed and host contracts | [`.dymod` contracts](../../../packages/catalog/src/embed/protocol/workshop-dymod/contracts.ts), [Tavern protocol](../../../packages/catalog/src/embed/protocol/workshop-tavern/contracts.ts), their existing verifier/projector/ledger codecs. |
| Local configuration | [Local snapshot](../../../apps/workshop/src/modules/local-preview/domain/local-snapshot.ts), [Tavern apply plan](../../../apps/workshop/src/modules/local-preview/worker/tavern-apply-plan.ts), existing Worker and preview UI. |
| Native installation | [Scripts adapter](../../../apps/scripts/src/modules/workshop/tavern/adapters/silly-tavern.ts), [controller](../../../apps/scripts/src/modules/workshop/tavern/controller/controller.ts), existing durable-state owner. |

Keep app ownership and shared exports under the existing
[project structure](../../architecture/project-structure.md). No new workspace
or cross-app source import is needed.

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

## Contract evolution and rollout

Follow [schema evolution](../../architecture/schema-evolution.md) and
[post-launch compatibility](../../decisions/2026-08-30-workshop-post-launch-compatibility.md).
Adding a kind affects strict entry unions and cannot be inserted into an already
shipped strict format without examining its readers.

During implementation, version the affected Draft/slice/submission/build,
`.dymod`/ReleaseDocument/Registry, authoring/read HTTP, snapshot/apply and
installation-ledger contracts at their existing owners. Audit their actual
nested schemas and consumers; bump only affected lineages. Record the concrete
versions and rollout combinations in the schema registry when implemented.

Retain reachable historical readers. Verify original signed/hash-bound bytes
before normalizing old entries into the new model. Existing packages have no
script entries; do not rewrite immutable releases or frozen publication jobs.
Append database migrations only where current persisted constraints require them.

Ship supporting readers in both Workshop and Scripts before enabling publication
and installation of new script-bearing releases. Older peers that cannot
represent the new kind must reject the operation before mutation rather than
silently omitting scripts. Use existing version/incompatibility handling, with
no new compatibility framework. Actual deployment and CDN release remain
separately authorized work.

## Acceptance and delivery

Extend the narrowest existing tests that demonstrate each distinct behavior:

1. Create, import, edit, save and review a single script with code, buttons,
   initial variables and export settings. Multiple entries work in one package;
   folder import is rejected clearly. UI and WebMCP use the same operations.
2. Accept a self-contained script and reject invalid syntax and module-import
   loaders at submission. Rendering source or metadata never runs the script.
3. Publish and verify a deterministic signed artifact containing the exact
   authored script. Tampering is rejected through the existing verifier;
   supported historical packages and frozen publication replay still work.
4. Install a script-only package and a mixed package into the current character;
   verify durable native storage, code execution and a visible button through
   the actual Helper/host contract. Preserve unrelated scripts and folders.
5. Exercise author defaults, preview overrides and a disabled character-script
   master switch. Same-release enable/disable preserves current `data` at the
   write boundary; enabling may subsequently run the script's own updates.
6. Change `data` locally, then upgrade and downgrade: code, buttons and `data`
   match the selected release at durable readback before activation. A script
   that changes its own `data` or buttons on startup still installs successfully;
   subsequent capture shows those local changes. Uninstall removes only owned
   entries; runtime changes are not an automatic restoration trigger.
7. Extend existing character-change, source-drift, persistence-failure and mixed
   protocol-version cases for the new kind. Unsupported peers fail before a
   partial script-bearing installation; native startup/readback behavior is
   exercised rather than assumed from synchronous mocks.
8. A native ID rewritten by Helper is reported through existing ownership/source
   conflict handling. It does not cause automatic adoption or deletion of an
   unrecognized script.

Implementation crosses Workshop, shared contracts and Scripts. Run focused
checks first, then the README-required `pnpm check`, `pnpm build:cloudflare` and
`pnpm validate:module-boundaries`, with relevant production browser/native-host
acceptance. Local checks do not establish CDN or live-host deployment acceptance.

This documentation change has no implementation or runtime acceptance evidence.
Update the owning architecture documents and schema registry when the feature
is implemented; this draft does not describe already available functionality.
