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
| `workshop draft get` | Read draft state and every entry summary. `--section basic\|relations` also saves the editable section to `section.json`; `--entry-id` reads materialized native source into `entry.json`; `--script-review` reads the submitted draft's advisory report. |
| `workshop draft update` | Replace a complete `basic` or `relations` section from a JSON file at `--expected-revision`. |
| `workshop draft entry import` | Preview and append a native Worldbook, single/batch Regex, or single Character Script at `--expected-revision`. |
| `workshop draft validate` | Start or reuse validation of the current draft revision and wait for its gate result. |
| `workshop draft submit` | Submit `--expected-revision` and return `submissionId` and `reviewUrl`. |
| `workshop submission list` | Read the review queue; `--all` follows all pages, and `--cursor` resumes a page sequence. |
| `workshop submission status` | Read the submission and validation summary, save detail and the first findings page to an artifact, and return its `mutationToken`. `--diff` and `--script-review` include the review diff and advisory analysis. |
| `workshop submission approve` | Approve an explicitly reviewed submission using its `--mutation-token`; return its release publication ID and verify the decision by readback. |
| `workshop submission reject` | Reject an explicitly reviewed submission using its `--mutation-token` and `--reason`, then verify the decision by readback. |
| `workshop publication status` | Read a publication's state, attempts and retry availability. |
| `workshop publication wait` | Wait for publication success or failure; `--timeout-seconds` defaults to 300, up to 900. |

Use `pnpm -s daoyuan schema <command...>` for each command's exact flags. File
paths may be absolute or relative to the repository root. The existing
`creator` commands remain available for Creator release automation.

## Inspect and maintain existing packages

```sh
pnpm -s daoyuan workshop package list --target production --all
pnpm -s daoyuan workshop target search --target production --query daoyuan.regex.workshop_character_injection --all
pnpm -s daoyuan workshop package get --target production --package <packageId> \
  --version <version> --content
pnpm -s daoyuan workshop package list --target production --authoring --ownership others --all
pnpm -s daoyuan workshop package next-version --target production \
  --package-record-id <packageRecordId> --client-request-id <uuidv7>
```

Registry reads enumerate available published packages. Dashboard reads include
unpublished work and expose the record identities used by next-version creation.
Read both ownership scopes when maintaining all packages as an administrator.
The paged dashboard route and administrator editing of other authors' MODs
require their corresponding Workshop server release. A target still running the
older dashboard route cannot serve `package list --authoring`; deploy the current
server through the normal authorized release flow before using that command.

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
decision and requires reviewing current facts. Approval starts publication;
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
