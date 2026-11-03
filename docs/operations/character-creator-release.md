# Character creator build and release

Updated: 2026-11-02.

Character Creator owns the Vue interface, draft persistence, creation-specific Host
orchestration, diagnostics and behavior tests. Domain/Rules/Card Data and Tavern
Runtime retain their own shared contracts, policies, data and installation behavior.
Scripts owns configured startup values, final Regex/IIFE/CSS assembly and explicit
release tooling. Any remaining feature lifecycle in an App entrypoint is migration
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
  After changing them, run `pnpm generate:versions` before building. The current
  set is 5.2.0, 5.3.0, 5.4.0 and 5.4.2, with the original supported starting world.
  Widening a dependency range does not add card support.
- Card recognition maps official names/aliases to `coreVersion` through the shared
  CardManifest version registry and checks the card's alternate-opening marker.
  The opening identity projection excludes manifest hashes and component builds:
  classification/member/hash changes do not invalidate it. Names, aliases and new
  supported versions require regeneration. Old installed Regex releases may still
  bind hashes; repository updates do not replace installed scripts.
- Import complete Regex JSON. After saving and after publishing, read back both
  the entry and actual `.dymod` package: `replaceString` must match the local file
  without duplicated HTML. A successful save/release response does not prove the
  final package contains correct bytes. Builds never publish automatically.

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
- The draft writer emits v4; readers retain v1–v4 under the same localStorage
  key. New pending writes freeze canonical setup text, setting entries and
  validated `mvu.statData`/`mvu.skipped`, then freeze the first reply when it is
  available. A returned story stays in the current session if its draft save
  fails; Continue opening retries persistence before appending that same story,
  without calling the model again. Refreshing before a failed save succeeds can
  still lose that session-only result. Retries never recalculate frozen results.
  Historical v1/v2 pending
  values normalize to `mvu: null` and retain the old initialization/eligibility
  algorithm and original pending JSON where required. V3 pending retains its
  frozen MVU result and single-message delivery. Old creators cannot read v4: update them and preserve
  the draft instead of clearing it or rolling back without the matching reader.
  Storage failures keep the browser, parse or schema exception as `cause`. A
  write the browser accepted but did not read back unchanged is `unconfirmed`,
  not unsaved. A retry confirms an already-stored identical candidate; a different
  value remains a conflict instead of being overwritten.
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
  first turns use current Tavern presets and worldbook rules, preserving HTML,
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

This acceptance build keeps the legacy script because it needs the fixture
origin `https://workshop.example`; `daoyuan creator build` accepts only a
deployment target's origin.

Behavior E2E lives in `packages/character-creator/e2e` and consumes the existing
Scripts build outputs; [the suite README](../../packages/character-creator/e2e/README.md)
documents opening, visual and HTTP acceptance. Scripts retains fixture
assembly/startup/seeding and the [authentication-return composition suite](../../apps/scripts/e2e/character-creator/README.md),
run with `pnpm --filter @daoyuan/scripts test:e2e:character-creator:auth`.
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

The legacy script takes the origin explicitly. Run it at the repository root
with an absolute output path; pnpm filter resolves a relative path under
`apps/scripts`:

```sh
pnpm build:character-creator \
  --workshop-origin https://daoyuan.mayuworld.com \
  --out-dir "$PWD/artifacts/character-creator/prod" \
  --skip-debug
```

Import `artifacts/character-creator/prod/character-creator.regex.json`. Read the
adjacent `authoring-notes.md` for dependencies and conflict details. A wrong origin
can cause preset handshake timeouts; duplicated editor HTML can cause
`Unexpected token '<'`. Verify installed package bytes after release.
