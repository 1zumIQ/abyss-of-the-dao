# Character creator build and release

Character Creator owns the Vue interface, draft persistence, creation-specific Host
orchestration, diagnostics and behavior tests. Domain/Rules/Card Data and Tavern
Runtime retain their own shared contracts, policies, data and installation behavior.
Scripts owns configured startup values and final Regex/IIFE/CSS assembly. Three
steps stay distinct: `daoyuan creator build` only writes a local artifact; the
Scripts CDN release (`daoyuan scripts release`) does not ship the creator; users
receive it only when the Regex is imported into a Workshop package that is
published and then installed. Any remaining feature lifecycle in an App entrypoint is migration
work under the [capability target](../architecture/capability-package-boundaries.md);
this runbook retains the current build/release commands and compatibility evidence.

## Host and release requirements

- Tavern Helper supplies Vue 3.5+ and Tavern APIs in the message iframe.
  The creator bundles the workspace Zod so directory and draft limits stay
  independent of the host's Zod. Card MVU validation still runs in the host.
- Use `https://daoyuan.mayuworld.com` for Production and
  the private `DAOYUAN_PREVIEW_ORIGIN` for Preview. Current routing belongs to
  [project structure](../architecture/project-structure.md). Historical Workshop
  subdomains are unsuitable creator origins.
- Supported versions come from each `opening` flag in
  [version definitions](../../packages/content/src/versioning/definitions.ts).
  After changing them, run `pnpm -s daoyuan version generate --apply` before building. Every
  supported version uses the original supported starting world.
  Widening a dependency range does not add card support.
- Card recognition maps official names/aliases to `coreVersion` through the shared
  CardManifest version registry and checks the card's alternate-opening marker.
  The opening identity projection excludes manifest hashes and component builds:
  classification/member/hash changes do not invalidate it. Names, aliases and new
  supported versions require regeneration. Old installed Regex releases may still
  bind hashes; repository updates do not replace installed scripts.
- Release the complete Regex JSON with `daoyuan creator release` (below). It reads
  back both the saved entry and the actual published `.dymod`: the signed Regex
  entry, including `replaceString`, must equal the local file. A successful
  save/release response alone does not prove the package bytes. Builds never
  publish automatically.

Real compiled mounting/draft recovery is checked by:

```sh
pnpm build:character-creator \
  --workshop-origin https://workshop.example \
  --out-dir "$PWD/artifacts/character-creator/acceptance"
CHARACTER_CREATOR_ARTIFACT_DIR="$PWD/artifacts/character-creator/acceptance" \
  pnpm --filter @daoyuan/character-creator test:e2e:http-crypto
```

This acceptance build uses the `build:character-creator` package script because
it needs the fixture origin `https://workshop.example`; `daoyuan creator build` accepts only a
deployment target's origin.

Behavior E2E lives in `packages/character-creator/e2e` and consumes the existing
Scripts build outputs; [the suite README](../../packages/character-creator/e2e/README.md)
documents opening, visual and HTTP acceptance. Scripts retains fixture
assembly/startup/seeding and the [authentication-return composition suite](../../apps/scripts/e2e/character-creator/README.md),
run with `pnpm --filter @daoyuan/scripts test:e2e:character-creator:auth`. That suite
needs the isolated Tavern fixture (`OPENING_TAVERN_FIXTURE`), the signed-directory
fixture restarted with `--auth`, and a seeded creator build in
`CHARACTER_CREATOR_ARTIFACT_DIR`; follow the README's setup before running it.
Tavern Runtime owns native installation/restore tests.
Host-boundary tests prove opening persistence. Installed Regex/MODs require the
normal build, release and import workflow to receive changes.

## Build

`--target` binds the Workshop origin of that environment, so the artifact cannot
be built against the wrong one. `--out-dir` is relative to the repository root;
without it the artifact is written into the CLI run directory and its path is
returned as `artifactPath`:

```sh
pnpm -s daoyuan creator build --target production \
  --out-dir artifacts/character-creator/prod \
  --skip-debug
```

The `build:character-creator` package script takes the origin explicitly and
exists only for e2e fixtures that need a loopback or fixture origin; do not use it
for release artifacts.

Read the adjacent `authoring-notes.md` for dependencies and conflict details. A
wrong origin can cause preset handshake timeouts; duplicated editor HTML can cause
`Unexpected token '<'`.

## Release

The release writes to the target Workshop: run it only with explicit authorization
for that environment. It uses the [operator credentials for that target](../compose/spec/workshop-cli-operator-authority.md#cli-credential-management).
`daoyuan auth whoami --target <env>` must report
`workshop.actor`. Its configured active administrator can maintain the Creator package
through the normal cross-publisher authoring permissions. Package ownership and quota
remain with the original author; writes record the operator Profile. Approval uses
normal administrator review authority. The draft id is the one in the Workshop editor URL. `--entry-id` is the
draft entry's platform id (`entry_<UUIDv7>`), not the Regex `id` inside the
artifact: run `pnpm -s daoyuan creator draft get --target production --draft
<draftId>` and take the `data.regexEntries` item whose `localId` equals the
artifact's `id`.

```sh
pnpm -s daoyuan creator release --target production \
  --draft <draftId> --entry-id <entryId> \
  --artifact artifacts/character-creator/prod/character-creator.regex.json
```

The plan only reads: check `steps` and `data`, then rerun the same command with
`--apply`. It saves the entry with the current revision and rereads it exactly,
validates, submits, approves, waits for the publication and verifies the release:
the signed Registry snapshot, the authenticated artifact hash and download, the
`.dymod` signature and signed contents, and the Regex entry against the local file.
On failure inspect the envelope's `debugCommand` (the granular `creator draft`,
`creator submission` or `creator publication` command for that step) before
running it; a retry can write. Fix the cause, and rerun `creator release`; it
resumes from the draft's current stage. A
`blocked` result names the missing credential or authority. Never substitute
browser automation, a one-off script or direct database writes.

`creator publication verify --target <env> --package <packageId> --version <v>
--artifact <path>` repeats the readback for an already published release.
Installation inside a Tavern host is verified by the Tavern runtime's own signed
transport checks when users install the package.
