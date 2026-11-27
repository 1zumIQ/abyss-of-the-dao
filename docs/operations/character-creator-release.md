# Character creator build and release

Updated: 2026-11-03.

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

- Tavern Helper supplies Zod v4 through the `z` global and Vue 3.5+ in the message
  iframe. The creator checks these host dependencies at startup; verify them
  before release.
- Use `https://daoyuan.mayuworld.com` for Production and
  `https://preview.daoyuan.mayuworld.com` for Preview. Current routing belongs to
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

## Opening behavior and compatibility

- A successful directory response with `presets: []` is an empty catalog state.
  Connection, authentication and handshake failures are separate errors. The
  communication page is `/workshop/embed/opening-presets`; its directory API is
  `/workshop/api/registry/opening-directory`. The standalone communication page
  has no list UI: inspect it through the creator or a logged-in API context.
- Local preset imports use the Domain schema's collection count, per-preset
  size and field limits. There is no separate 4 MiB file cap: valid collections
  can exceed it, and JSON indentation does not change their eligibility.
- Mobile access verification uses the remaining page height; the login form
  scrolls while preserving the same iframe and preset search state. Both creator
  artifacts and Workshop pages need updates for the complete layout.
- New openings preserve current `stat_data`. They update only original same-path
  fields actually supplied for the protagonist and configured relationships or
  traits. Missing fields, wrong types and values rejected by the active Zod
  schema are skipped and reported through persistent host feedback. The complete
  profile remains in the reference book. New named records use only current
  schema defaults; records that cannot initialize from `{}` are not auto-created.
  Existing collection entries and untouched life/intimacy values survive.
- Validation reuses the card's `registerMvuSchema` phase
  `mag_command_parsed_for_zod` on a copy. It does not access private helper stores,
  intercept registration or duplicate extension schemas. Unaccepted writes and
  Zod catch/coercion rewrites cannot masquerade as user-supplied values. Opening
  eligibility still checks the initial message, active swipe, completion evidence
  and chat baseline. Uninitialized MVU is a separate failure; the entire MVU no
  longer has to equal the original template.
- The editable draft still writes v4 to the same localStorage key and reads
  v1–v4. An autosave failure warns and leaves opening available. The opening
  writes one recovery record per chat to the Tavern owner's IndexedDB. Its
  transaction must commit before any Tavern writes. Confirmed completion
  deletes the record without creating another draft copy.
  The checkpoint freezes canonical setup text, setting entries and validated
  `mvu.statData`/`mvu.skipped`, then freezes the first reply before appending
  it. If saving the returned story fails, Continue opening retries persistence
  using the story in memory. Refreshing at that point can lose the session-only
  result. After a generation failure, retrying uses the confirmed setup and
  requests a new first turn. Once the story is available, recovery reuses it.
  An alternate worldbook is offered for a conflicting or incomplete guide
  while the original greeting can still be used.
  Historical v1/v2 pending
  values normalize to `mvu: null` and retain the old initialization/eligibility
  algorithm and original pending JSON where required. V3 pending retains its
  frozen MVU result and single-message delivery. Resuming a legacy attempt
  checkpoints it in IndexedDB first. Completion clears the legacy pending value
  before deleting the IndexedDB record. An older Regex cannot resume an
  IndexedDB checkpoint. Keep the updated creator installed until opening finishes.
  Storage failures keep the browser, parse or schema exception as `cause`.
  A localStorage draft write without matching readback is `unconfirmed`.
  IndexedDB uses transaction completion and compares the previously loaded
  checkpoint before updating or deleting it.
  Every action failure shows its known chat or draft outcome and offers copyable
  English diagnostics (operation, stable reason, outcome, core version, build
  identity, trace, host evidence and cause chain). Host failures and unexpected
  errors are also logged to the console once with the same trace; expected
  endings such as a changed chat are not. The build identity is a content hash of the shipped Regex artifact
  (`build.id`, also printed by the build and written to `authoring-notes.md`)
  with its Workshop origin, so a report can be matched to the Regex artifact
  that produced it. They stay local: the creator has no remote error reporter.
- Protagonist, technique, trait and partner settings become individually editable
  reference-book entries in the game's language; the setup message reuses their
  bodies. Historical owned JSON entries convert to this prose form while
  retaining unrelated entries and settings. Edits, deletion and disabled entries
  do not trigger whole-book hash/content checks. Completed openings can clear
  pending state after book edits/deletion/rebinding, without resetting MVU.
  New books carry independent lightweight write evidence to distinguish interrupted
  empty creation; historical ownership readers remain. Workshop directory and
  shared-preset versions remain unchanged. Completion writes v2 and reads v1/v2;
  independent setup and reply receipts each use v1.
- Reference books retain their explanatory role: new books are not automatically
  chat/character-bound or globally enabled and do not copy the chat worldbook.
  Preserve unique names, write/readback verification and retries. During current
  opening/recovery, detach only the exact book named by initial-message completion
  evidence or pending state. Never enumerate/read unrelated books. Missing,
  corrupt, unsupported or unconvertible historical entries do not block recovery.
- New openings save opening information and the complete initial MVU envelope at
  message 0. The canonical setup text enters the generation context. Generated
  first turns use the current Tavern preset, worldbook rules and streaming
  preference. The host owns generation completion, and the opening session
  stops its generation when the user stops it or leaves the chat.
  The complete response preserves HTML,
  variable blocks and code fences. A name alone is sufficient input. Native
  generation may update timed-world-info metadata. Setup facts are escaped literal
  text in message 0 so Tavern and Helper
  rendering cannot execute authored macros, HTML or Markdown. Canonical facts
  remain unchanged in pending state, the guide and the generation context.
- The first story reply is frozen and appended as assistant message 1 through
  native `createChatMessages` with `refresh: 'affected'`. MVU processes that
  message using message 0 as its baseline and owns the resulting variables and
  status bar. The creator never applies the reply's update commands itself.
  Reply creation alone does not establish successful MVU processing: check the
  native result and persisted readback before recording completion. Native MVU
  may defer its received-message handler; the creator waits for its result
  without replaying the message event. Recovery
  recognizes an existing reply from the same attempt instead of appending it
  again or resetting its variables.
- Unfinished message 0 keeps the creator marker so reloading retains a recovery
  entry. Completion removes that marker and preserves the opening information.
  Conflict detection checks the same chat/swipe, expected setup/reply boundary
  and attempt receipts. Historical single-message pending checks its placeholder
  or recorded first turn. Opening text uses the same substring matching
  as the creator Regex: native status markers, floor labels and other display
  additions around the placeholder or canonical setup do not block opening,
  recovery or worldbook retry. Replacing that text, changing the target/swipe,
  adding unrelated messages or using another attempt's completion still conflicts.
  Native reply processing may change reply text and variables. Start writes from
  the latest server message. Merge chat metadata only at the top level, preserving
  server values and adding missing host initialization fields; do not restore deleted nested fields or array items.
  Preserve the initial message's current EJS marker and read completion evidence from
  that same write. Real conflicts show field paths without chat text or variables.
  Completed recovery can clear pending state after later messages; incomplete
  initialization still verifies the expected message-count boundary.
- UUIDs use the existing `uuid` dependency. Shared SHA-256 supports LAN HTTP when
  SubtleCrypto is unavailable, covering drafts, fixed/generated openings and
  pending recovery. DPoP requirements remain unchanged.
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
for that environment. It uses the operator token (`DAOYUAN_WORKSHOP_OPERATOR_TOKEN`
or `daoyuan auth login`); `daoyuan auth whoami --target <env>` must report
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
