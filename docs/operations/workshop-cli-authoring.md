# Workshop authoring through the CLI

These commands use the target's operator Profile and the same Workshop HTTP
operations as the editor. Run `daoyuan auth whoami --target preview` first; it
must grant `workshop.actor`. All writes require authorization for the target.
Run each command without `--apply`, inspect its plan, then repeat it with
`--apply`. No command approves a submission or publishes its package.

The configured active administrator can maintain any MOD or DLC through the same
authoring permissions as the web workbench. MOD content quota and private resources
remain assigned to the original author; operation records identify the actual
operator Profile. Existing frozen submissions and published releases are immutable:
use the normal next-version or rejected-revision Draft flow before making changes.

| Command | Responsibility |
| --- | --- |
| `workshop package create` | Create a MOD or DLC and its initial draft. Supply a UUIDv7 `--client-request-id` and reuse it when retrying the same creation. |
| `workshop draft get` | Read draft state and every entry summary. `--entry-id` also reads the materialized native source into `entry.json`; `--script-review` reads the submitted draft's advisory report. |
| `workshop draft update` | Replace a complete `basic` or `relations` section from a JSON file at `--expected-revision`. |
| `workshop draft entry import` | Preview and append a native Worldbook, single/batch Regex, or single Character Script at `--expected-revision`. |
| `workshop draft validate` | Start or reuse validation of the current draft revision and wait for its gate result. |
| `workshop draft submit` | Submit `--expected-revision` and return `submissionId` and `reviewUrl`. |

Use `pnpm -s daoyuan schema <command...>` for each command's exact flags. File
paths may be absolute or relative to the repository root. The existing
`creator` commands remain available for Creator release automation.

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
