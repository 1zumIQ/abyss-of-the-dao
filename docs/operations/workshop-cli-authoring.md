# Workshop authoring through the CLI

These commands use the target's operator Profile and the same Workshop HTTP
operations as the editor. Run `daoyuan auth whoami --target <target>` for the
selected `preview` or `production` environment; it must grant `workshop.actor`.
Examples below use Preview; substitute the selected target consistently, using
that environment's package and draft identities. All writes require authorization
for the target.
Run each mutating command without `--apply`, inspect its plan, then repeat it
with `--apply`. Approval explicitly starts the existing release publication
flow; draft submission alone does not approve or publish a package.

The configured active administrator can maintain any MOD or DLC through the same
authoring permissions as the web workbench. MOD content quota and private resources
remain assigned to the original author; operation records identify the actual
operator Profile. Existing frozen submissions and published releases are immutable:
use the normal next-version or rejected-revision Draft flow before making changes.

| Command | Responsibility |
| --- | --- |
| `workshop target search` | Search live component/package dependency targets, their available versions and known dependency path to core. |
| `workshop package list` | Read published packages; `--all` follows every page. `--authoring` reads dashboard record IDs, stages and draft actions; `--ownership mine\|others` selects its scope. |
| `workshop package get` | Read a published package's latest or exact `--version`, entry inventory and bounded relations. `--content` includes the complete verified ReleaseDocument; `--readme` includes the bounded README preview; `--entry-id` includes a character or Worldbook preview. |
| `workshop package create` | Create a MOD or DLC and its initial draft. Supply a UUIDv7 `--client-request-id` and reuse it when retrying the same creation. |
| `workshop package next-version` | Create a draft from the server-selected latest release using `--package-record-id` and a stable UUIDv7 `--client-request-id`. Existing work and permissions remain subject to server policy. |
| `workshop draft get` | Read draft state and every entry summary. `--section basic\|relations` also saves the editable section to `section.json`; `--entry-id` reads materialized native source into `entry.json`; `--diff` saves the complete bounded draft diff to `diff.json`; `--validation-findings` saves every page of existing validation findings; `--script-review` reads the submitted draft's advisory report. |
| `workshop draft update` | Replace a complete `basic` or `relations` section from a JSON file at `--expected-revision`. |
| `workshop draft reset` | Plan discarding existing draft changes; with `--apply`, restore its exact reviewed published baseline at `--expected-revision`. |
| `workshop draft entry import` | Preview and append a native Worldbook, single/batch Regex, or single Character Script at `--expected-revision`. |
| `workshop draft entry convert` | Convert one existing Worldbook or Character entry to `--target-type worldbook\|character` at `--expected-revision`, retaining its entry ID and label and applying Editor's derived fields. |
| `workshop draft validate` | Start or reuse validation of the current draft revision and wait for its gate result. |
| `workshop draft submit` | Submit `--expected-revision` and return `submissionId` and `reviewUrl`. |
| `workshop dlc character-pool` | Plan the official injection release for `--core-version`. With `--apply`, write its core dependency and replacements at `--expected-revision`. Never submits. |
| `workshop submission list` | Read the review queue; `--all` follows all pages, and `--cursor` resumes a page sequence. `unavailable` lists, by ID, waiting submissions whose stored records failed verification. |
| `workshop submission status` | Read the submission and validation summary, save detail and the first findings page to an artifact, and return its `mutationToken`. `--diff` and `--script-review` include the review diff and advisory analysis. |
| `workshop submission approve` | Approve an explicitly reviewed submission using its `--mutation-token`; return its release publication ID and verify the decision by readback. |
| `workshop submission reject` | Reject an explicitly reviewed submission using its `--mutation-token` and `--reason`, then verify the decision by readback. |
| `workshop publication status` | Read a publication's state, attempts and retry availability. |
| `workshop publication wait` | Wait for publication success or failure; `--timeout-seconds` defaults to 300, up to 900. |
| `workshop publication retry` | Plan an eligible retry of an existing publication; reuse one UUIDv7 `--client-request-id` for that retry attempt. Apply registers and reads back the attempt without changing the approved source or release version. |

Use `pnpm -s daoyuan schema <command...>` for each command's exact flags. File
paths may be absolute or relative to the repository root. The existing
`creator` commands remain available for Creator release automation.

## Inspect and maintain existing packages

```sh
pnpm -s daoyuan workshop package list --target production --all
pnpm -s daoyuan workshop target search --target production --query dlc:daoyuan.workshop_character_pool --all
pnpm -s daoyuan workshop package get --target production --package <packageId> \
  --version <version> --content
pnpm -s daoyuan workshop package list --target production --authoring --ownership others --all
pnpm -s daoyuan workshop package next-version --target production \
  --package-record-id <packageRecordId> --client-request-id <uuidv7>
```

Registry reads enumerate available published packages. Dashboard reads include
unpublished work and expose the record identities used by next-version creation.
Read both ownership scopes when maintaining all packages as an administrator.

`package get` pins each partition to one exact version. Inspect
`relationsComplete` and the artifact's `relations.truncated` before treating the
relations as a complete replacement value. README previews retain
`previewTruncated`. An incomplete projection is insufficient evidence for bulk
dependency edits. Character and Worldbook previews show authored data without
executing it; they do not expose Regex or Script source.

For a complete content audit, use `--content`. It reuses the Creator release
reader to verify the target's current signed Registry descriptor, Index and
exact ReleaseDocument hashes and identities. The artifact's `releaseDocument`
contains the full relations, ordered entries, authored source, README and styles;
`contentVerified`, `registryGeneration` and `releaseDocumentSha256` record its
provenance. Reading it does not execute authored content or download/install the
`.dymod` archive. The overview's bounded relations keep their own completeness
flag; use the full verified document when those projections are truncated.

After authorized next-version creation, read the draft's basic and relations
sections, choose a new package version, and use the usual update, validate and
submit commands. Published releases stay immutable. Preserve unrelated
dependencies and conflicts when replacing the relations section.

Inspect an existing draft without changing, validating, submitting or freezing it:

```sh
pnpm -s daoyuan workshop draft get --target production --draft <draftId> --diff
```

`data.diffPath` points to the complete version-2 response envelope:
`{ schemaVersion: 2, data: { draftId, revision, diff } }`. The CLI decodes the
diff with the owning Domain schema, retains every bounded change collection,
and reports its `summary` and `sections` in `data.diff`. The diff must identify
the requested draft at the editor's revision; concurrent revision changes
require a fresh read. Combined reads keep their existing primary artifact;
always use `diffPath` to locate the diff.

The server compares against this draft's immutable release baseline. Verify
`baselinePackage` against the exact published version under maintenance before
reusing residual work. Section `totalCount`, `visibleCount` and `truncated`,
entry `fieldChangesTruncated`, and asset `metadataChangesTruncated` must remain
part of the evidence. A truncated projection cannot prove unchanged content.
Reusing a residual draft requires complete evidence of unchanged authored
content; inspect package-field changes separately from version and authorized
dependencies/conflicts. Do not overwrite other draft changes to make it reusable.

Read an existing completed validation report without starting validation or submitting:

```sh
pnpm -s daoyuan workshop draft get --target production --draft <draftId> --validation-findings
```

`data.validationFindingsPath` points to `validation-findings.json`, including
the exact run ID, draft revision, rule codes/messages, primary and related
locators, total/read counts, page offsets and completeness/truncation flags.
The CLI follows the existing endpoint's pages of at most 100 findings and
rechecks the draft revision and selected run after reading every page. A
different run/revision or inconsistent pagination fails instead of reporting
usable current findings. `isStale` retains the server's freshness judgment
(for example, catalog drift); reading findings never makes that run submit-ready.
Combined reads retain their existing primary artifact; use
`validationFindingsPath` to locate this report.

When discarding the recorded draft changes is explicitly authorized, reset the
existing draft to its own reviewed release snapshot:

```sh
pnpm -s daoyuan workshop draft reset --target production --draft <draftId> \
  --package-record-id <packageRecordId> --expected-release-id <reviewedReleaseId> \
  --expected-revision <revision>
# Inspect before-diff.json, then repeat with --apply only when authorized.
```

Reset replaces all draft content, including basic data and relations, entry
bodies and ordering, assets, README, styles and opening presets. It retains
the draft, work item, package identity and registered entry/asset IDs. It does
not delete, publish or change any release or immutable snapshot. Content quota,
entry-content bindings and released private images use their existing owners;
unreferenced private objects enter GC, which releases their storage quota when
deletion completes. A changed draft advances by one revision; an already exact
snapshot is an unchanged result at the existing revision.

The server checks operator authority, mutable workflow and exact revision in
the existing package transaction. Both the workflow's `baseReleaseId` and the
current published release must match `--expected-release-id`; mismatches refuse
the reset. It never chooses a newer release or rebases lineage. After failure or
interruption, read the draft and diff before retrying; do not adopt a new
revision just to repeat the reset. A normal version/dependency update and
publication can subsequently complete the same work item.

## Preinstalled content DLCs

For 5.7.0, use the existing administrator command `workshop package create`
with `--type dlc` and one of the reserved slugs in the [bundle mapping](../../packages/content/src/workshop-identity/bundles.ts).
Use the part after `dlc:daoyuan.` as the slug. On first creation the server verifies the corresponding
card originals and seeds the draft with their permanent entry IDs, native
switch defaults and exact core dependency. Check the initial draft with
`workshop draft get`. Do not reimport its entries from Tavern, which would
assign different IDs. Validation, submission and approval remain separate.

## Official character-pool DLC

`dlc:daoyuan.workshop_character_pool` has one
[release per supported core version](../compose/spec/workshop-single-core-and-entry-replacement.md#official-character-pool-dlc).
Card Data generates its contents. The 5.7.0 release uses the display name
Workshop Injection (创意工坊注入) and the same package ID. It carries eight
Regex replacements plus an EC 4 `textPatch` on each of UIDs 93 and 155 for the
three directory reads. Earlier releases carry the eight Regex replacements alone.

To publish the release for a core version, create or reuse that version's DLC
draft as an administrator: `workshop package create --type dlc` for the first
release, `workshop package next-version` after that. Set the draft's `version`
to the exact core version through `workshop draft update --section basic`.
Then plan the release content:

```sh
pnpm -s daoyuan workshop dlc character-pool --target preview --draft <draftId> \
  --expected-revision <revision> --core-version 5.7.0
# Inspect each target's action, then repeat with --apply.
```

The plan refuses a draft of another package, a draft whose version differs
from `--core-version`, any addition, any replacement outside that version’s
generated target list, duplicate targets and missing core targets. It
reports the relations change and, per target, `create`, `update` or
`unchanged`, and archives the generated release with the plan. Apply replaces
the relations with exactly the core dependency, creates missing replacements,
updates changed patches and leaves identical ones, each at the revision the
previous write returned. It then reads the draft back and requires the exact
release. Apply never validates, submits or publishes.

Continue through the normal flow: `workshop draft validate`, `workshop draft
submit`, then the authorized review with `workshop submission status` and
`workshop submission approve`, and `workshop publication wait`.

## Review and publication

```sh
pnpm -s daoyuan workshop submission list --target production --all
pnpm -s daoyuan workshop submission status --target production \
  --submission-id <submissionId> --diff --script-review
pnpm -s daoyuan workshop submission approve --target production \
  --submission-id <submissionId> --mutation-token <reviewedToken> --note <note>
# Inspect the approval plan, then repeat with --apply when authorized.
pnpm -s daoyuan workshop publication wait --target production --publication-id <publicationId>
```

The status artifact retains the submission detail and the first validation
findings page, with its total count. Review remaining evidence when that page is
incomplete. Script Review is advisory and does not decide approval. Copy the
mutation token from the detail actually reviewed: a changed token refuses the
decision and requires reviewing current facts. If you reviewed the Script Review
report, copy its `scriptReview.viewToken` from `submission status --script-review`
and pass it as `--analysis-view-token` when approving or rejecting. The explicit
`creator submission approve` command accepts the same flag. Omit it if no report
was reviewed; the CLI never fetches a newer token on your behalf.

Approval starts publication;
successful approval alone does not prove successful publication. Use publication
status/wait and read the exact Registry release back to verify its new relations.
To reject, use `submission reject` with `--reason` and the reviewed token;
the CLI sends no structured feedback items. Without `--apply`, commands only
report the current decision. With `--apply`, an already recorded decision still
goes through the server's replay checks: identical review content returns
`changed: false`; a different approval note, rejection reason or structured
feedback returns `SUBMISSION_ALREADY_DECIDED`. An opposite decision is refused.

## Create and prepare a draft

```sh
pnpm -s daoyuan workshop package create --target preview --type mod \
  --slug native_script_test --display-name 'Native script review test' \
  --client-request-id <uuidv7>
# Inspect the plan, then repeat with --apply; retain its draftId.
pnpm -s daoyuan workshop draft get --target preview --draft <draftId>
```

A blank draft starts at version `1.0.0`, with an empty summary and dependencies.
Complete those before validation. A `basic.json` file contains the complete
section value:

```json
{
  "version": "1.0.0",
  "displayName": "Native script review test",
  "summary": "Review an original Character Script from card v5.5.4.",
  "tags": []
}
```

A `relations.json` file declares the compatible core and any other actual
dependencies, for example:

```json
{
  "dependencies": { "daoyuan.core": "=5.5.4" },
  "conflicts": {}
}
```

Plan and apply `workshop draft update --section basic|relations --file <file>
--expected-revision <revision> --target preview --draft <draftId>` separately
for each section, using the revision returned by the previous write.

## Import, validate and submit

To change only an existing entity's representation, use `workshop draft entry
convert --target <target> --draft <draftId> --entry-id <entryId>
--expected-revision <revision> --target-type worldbook|character`. Inspect the
plan before repeating with `--apply`. It calls the existing entry conversion
operation, preserving entry identity and ordering. Apply archives the entry
before and after, checks its identity and content against Editor's conversion
preview, and reports the saved revision. Converting to Character uses Editor's
existing name-keyword defaults and deduplication; `contentPreserved` reports
whether the content is byte-equivalent after canonical JSON encoding. The plan
archives the expected converted entry alongside the original. After an
interrupted write, read the entry and draft before retrying; do not adopt a new
revision merely to repeat the conversion.

```sh
pnpm -s daoyuan workshop draft entry import --target preview --draft <draftId> \
  --expected-revision <revision> --file <native.json>
# Inspect counts and conversion warnings, then repeat with --apply.
pnpm -s daoyuan workshop draft validate --target preview --draft <draftId>
# Inspect the plan, then repeat with --apply.
pnpm -s daoyuan workshop draft submit --target preview --draft <draftId> \
  --expected-revision <revision>
# Inspect the plan, then repeat with --apply.
pnpm -s daoyuan workshop draft get --target preview --draft <draftId> --script-review
```

The importer uses Editor's native parser and normalization. Script folders are
refused; export each script separately. Script enabled state is preserved, and
the server enforces its editing availability. The plan records conversion
warnings and writes the normalized input to a local `import-preview.json`.
Regex/script resources upload before one atomic entry-import command commits
the draft revision. Failure cancels prepared uploads when possible; upload
expiry handles remaining unattached resources. A stale revision fails before
uploads and is checked again by the server at commit. After an interrupted
write, read the draft before deciding whether to retry; do not adopt a new
revision merely to repeat the same import.

Submitting freezes the specified revision and admits Script Review according to
the target's availability policy. Keep the returned review URL to inspect the
Agent report and human review separately. Agent completion does not approve or
publish the submission.
