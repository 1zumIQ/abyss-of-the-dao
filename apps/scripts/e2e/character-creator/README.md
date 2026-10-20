# Isolated real Tavern acceptance

This suite runs a SillyTavern 1.19.0 server and the local
`third-party/JS-Slash-Runner` distribution (currently 4.11.3). It does not replace
`window.SillyTavern`, `TavernHelper`, `Mvu`, `fetch`, message writes, or worldbook
writes. Playwright is an automatic test runner here; it is distinct from a
separate CUA visual review.

Use commands from `apps/scripts`. Supply a local SillyTavern 1.19.0 source
checkout and matching dependencies installed from that checkout's native
`package-lock.json`. The fixture checks the exact source version, the dependency
installation's owning package version, and the presence of every source dependency.
Only dependencies are linked; no existing Tavern configuration, users, chats,
cards, secrets, backups, or extensions are copied. The fixture copies only
program files and default settings from `OPENING_TAVERN_SOURCE`, which defaults
to `third-party/SillyTavern` in this checkout.

Create a fresh temporary dependency installation by copying only the package
manifest and lockfile; do not copy an existing `node_modules` or Tavern data:

```sh
TAVERN_SOURCE=/absolute/path/to/SillyTavern
TAVERN_DEPS_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/daoyuan-opening-dependencies-XXXXXX")"
cp "$TAVERN_SOURCE/package.json" "$TAVERN_SOURCE/package-lock.json" "$TAVERN_DEPS_ROOT/"
(cd "$TAVERN_DEPS_ROOT" && npm ci --ignore-scripts)
OPENING_TAVERN_SOURCE="$TAVERN_SOURCE" \
OPENING_TAVERN_NODE_MODULES="$TAVERN_DEPS_ROOT/node_modules" \
  ./node_modules/.bin/tsx e2e/character-creator/serve-fixture.ts
```

The process prints a `fixture.json` path and starts Tavern on
`http://127.0.0.1:18765` plus an OpenAI-compatible model stub on a dynamically
assigned loopback port. It keeps the server alive. Stop only this process with
Ctrl-C when finished. All runtime output, data, configuration and webpack caches
live under its fresh `daoyuan-opening-tavern-*` temporary directory. Port 8000 and
project preview ports 3000–3002 are not used.

Start the separate signed-directory bridge fixture from `apps/workshop` with
`NODE_OPTIONS='--conditions=react-server --import=./tooling/testing/register-cloudflare-workers-stub.mjs' ./node_modules/.bin/tsx tooling/testing/opening-directory-browser-fixture.ts`.
It listens only on `127.0.0.1:18766`; its cookie gate and signed publication data
are local fixtures, while its bridge runtime and HTTP handler are production code.
Then build the real creator Regex and seed its full JSON into the disposable cards:

```sh
./node_modules/.bin/tsx tooling/build-character-creator.ts \
  --workshop-origin http://127.0.0.1:18766 \
  --out-dir /tmp/daoyuan-character-creator-local
./node_modules/.bin/tsx e2e/character-creator/seed-fixture.ts \
  /absolute/path/to/fixture.json \
  /tmp/daoyuan-character-creator-local/character-creator.regex.json
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
  ./node_modules/.bin/playwright test \
  -c e2e/character-creator/playwright.config.ts --max-failures=1
```

Seeding recreates only the fixture cards and their `opening-fixed`,
`opening-generated`, `opening-control`, `opening-visual`, `opening-recovery`, and `opening-timed-metadata` chats. Reseed before
rerunning the matrix because a successfully started chat must refuse a second
opening. Previously created private books are retained in this disposable
instance; the creator never deletes or overwrites them to make a test pass.

The cards retain the original MVU and ZOD scripts. Their original read-only CDN
imports must be reachable. Other card scripts are disabled in the isolated
copies to exclude unrelated Wiki and configuration-assistant effects. The helper's
own CDN dependencies also remain intact. No model credentials are imported. The
local model stub serves both ordinary and streaming completion responses and
records requests under the temporary fixture root; generation still crosses the
real helper and Tavern backend APIs.

The fixture and matrix both use `OPENING_CORE_VERSIONS`; every supported version
gets fixed and generated opening cases (currently v5.2, v5.3, v5.4 and v5.4.2). Each case uses the
actual compiled Regex and visible editor controls, independently reads
`/api/chats/get` and `/api/worldinfo/get`, verifies the reference book through its completion marker, unchanged chat binding, source-book and control-chat
preservation, waits for the native chat refresh, checks the active chat identity,
and reads the completion marker again after refresh. It saves creator profile,
overview and completed-chat screenshots plus initial and final service readbacks.
Traces and screenshots go to a fresh `/tmp/daoyuan-opening-tavern-playwright-*`
folder; `OPENING_E2E_OUTPUT` can select a specific output directory.

The recovery case rejects one HTTP write for a newly created worldbook's body
with a 503 response. It then refreshes the real Tavern page and resumes with a
new owned book, proving that the first turn is generated once, the unowned empty
book remains untouched, and the original shared book and initial message survive
the failure. Native generation may add its own empty timed-world-info metadata;
this is recorded separately from creator initialization writes. No helper or
host global is replaced for fault injection.

The directory journey loads presets from sources without an installed Workshop
runtime, then applies complete and atomic values across multiple editor steps.
Requests are counted per actual Vue/bridge iframe instance. MVU initialization
can rebuild a message iframe, yielding two real instances and two API reads;
this is recorded explicitly. Each instance loads at most once, stable step/search/
selection changes add no requests, and backend cached Index/directory bytes are
not reread. This is not a claim of one request across every native iframe rebuild.

Native `convertCharacterBook`, `saveWorldInfo`, `selectCharacterById`, and
`openCharacterChat` are used only for isolated fixture preparation. MVU
initialization can populate the disabled source `[initvar]` entry: both source
cards specify encounter cooldown 20, and the shared ZOD clamps it to 15 after
registration. New openings preserve that current state, including the encounter cooldown.
Same-path character updates are validated on copies through the native MVU Zod
command phase. Historical v1/v2 pending still uses the original default-state
check and replacement algorithm.

A missing Workshop server at the chosen origin produces the creator's recoverable
directory failure state. It does not establish catalog authorization acceptance;
that is covered by the separate Workshop bridge journey. Likewise, this browser
matrix does not establish TauriTavern device acceptance or a Production release.

Each seeded opening has two swipes and starts on the second one. The suite
checks that the inactive swipe's text, variables and native metadata survive
initialization, and that the active swipe retains its metadata wrapper while
merging the completion marker into its nested extra. This catches helper API
behavior that a single-swipe fixture cannot reveal.

The timed-metadata case adds a sticky entry to the isolated primary worldbook and
starts a generated opening through the real UI. Native World Info scanning must
update `chat_metadata.timedWorldInfo`, and that update must survive alongside the
committed first turn. It does not mock generation or the metadata update itself.

For the authentication-return journey, restart only the signed-directory fixture
with `--auth`, then run `auth-playwright.config.ts` against the same isolated
Tavern manifest. This mode mounts the production `WorkshopConsumerPreview` for
the Preview environment. Its browser auth facade, session subscription and opening
bridge run unchanged; the directory API still applies the real access policy.
The fixture issues encrypted local sessions and signals the public session
BroadcastChannel from a separate same-origin return page. It does not perform
Discord OAuth or contact a remote access provider.

```sh
# From apps/workshop, replace the existing signed-directory fixture process:
NODE_OPTIONS='--conditions=react-server --import=./tooling/testing/register-cloudflare-workers-stub.mjs' \
  ./node_modules/.bin/tsx tooling/testing/opening-directory-browser-fixture.ts --auth

# From apps/scripts, in another terminal:
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
  ./node_modules/.bin/playwright test \
  -c e2e/character-creator/auth-playwright.config.ts --max-failures=1
```

Each supported card version must progress from unauthenticated to denied to
allowed while preserving the same creator iframe, editor step, search and draft
values. The test verifies that denied states never read the signed directory,
the eventual result comes from the current bridge handshake, and further preset
selection adds no directory reads. Session broadcasts update the consumer preview
in place; the standalone fixture adapts only Next router refresh to a document
reload if a login result requests one.
