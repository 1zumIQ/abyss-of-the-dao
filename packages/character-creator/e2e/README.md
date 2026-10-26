# Character Creator browser acceptance

Character Creator owns the opening, authentication return, visual/form and HTTP
startup/storage behavior suites here. Scripts remains the producer of the actual
Regex and its runtime sidecars, and owns the
[disposable Tavern fixture](../../../apps/scripts/e2e/character-creator/README.md).
The tests consume file/HTTP inputs; none imports or invokes an App builder.
Native installation, restoration and CAS belong to
[Tavern Runtime's suite](../../tavern-runtime/e2e/README.md).

Build the HTTP/visual artifact once through the existing Scripts command from
the repository root:

```sh
pnpm build:character-creator \
  --workshop-origin https://workshop.example \
  --out-dir "$PWD/artifacts/character-creator/acceptance"
```

Keep debug output enabled. The build directory contains the importable
`character-creator.regex.json`, `debug.html`, `vue.runtime.global.prod.js` and
`zod.global.js`. The HTTP suite decodes the Regex through the existing Domain
schema and exercises its production bootstrap with those exact runtime files.
It never builds source or deletes the supplied directory. The isolated
`https://workshop.example` build origin keeps the LAN-style HTTP check separate
from any running Workshop fixture and its frame-ancestor policy. Native Tavern
journeys use a separate build configured for their real loopback bridge origin.

```sh
CHARACTER_CREATOR_ARTIFACT_DIR="$PWD/artifacts/character-creator/acceptance" \
  pnpm --filter @daoyuan/character-creator test:e2e:http-crypto
```

For the visual/form suite, serve that directory with an ordinary local static
server, then pass the read-only debug document URL:

```sh
python3 -m http.server 18767 --bind 127.0.0.1 \
  --directory "$PWD/artifacts/character-creator/acceptance"
# In another terminal at the repository root:
OPENING_CREATOR_VISUAL_URL=http://127.0.0.1:18767/debug.html \
  pnpm --filter @daoyuan/character-creator test:e2e:visual
```

The visual suite retains its five viewport projects. The HTTP suite covers
loopback/LAN-style insecure HTTP and sibling/nested iframe draft recovery.

For native opening and authentication journeys, follow the Scripts fixture
setup, passing this package's `e2e/scenario.json` as `OPENING_CREATOR_SCENARIO`.
Seed the compiled Regex using Scripts' CLI, then pass its emitted manifest and
the exact artifact directory to the package runner:

```sh
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
CHARACTER_CREATOR_ARTIFACT_DIR=/tmp/daoyuan-character-creator-local \
  pnpm --filter @daoyuan/character-creator test:e2e --max-failures=1
```

The package-local reader validates the manifest, loopback URLs and isolated
filesystem relationships before any journey, then verifies that the fixture was
seeded with the complete selected Regex artifact, including activation metadata. The manifest also carries the
scenario used by the model service, avoiding duplicated authored fixture data.

The fixture and matrix both use `OPENING_CORE_VERSIONS`; every supported version
gets fixed and generated opening cases (currently v5.2, v5.3, v5.4 and v5.4.2). Each case uses the
actual compiled Regex and visible editor controls, independently reads
`/api/chats/get` and `/api/worldinfo/get`, verifies setup message 0, native assistant reply 1, the reference book through
the versioned completion marker, unchanged chat binding, source-book and control-chat
preservation, waits for the native chat refresh, and checks the active chat identity.
The reply must contain the native status marker and its actual status iframe must
show the configured protagonist. Generated replies include a JSONPatch location
change; only reply 1 inherits that change, while setup 0 retains the initial state.
A separate case selects extra-model analysis through MVU’s own settings UI and
requires both the story and variable-model requests before checking the reply state. It saves creator profile,
overview and completed-chat screenshots plus initial and final service readbacks.
Traces and screenshots go to a fresh `/tmp/daoyuan-opening-tavern-playwright-*`
folder; `OPENING_E2E_OUTPUT` can select a specific output directory.

The recovery case rejects one HTTP write for a newly created worldbook's body
with a 503 response. It then refreshes the real Tavern page and resumes with a
new owned book, proving that generation has not started before setup persistence, the eventual
first turn is generated once, the unowned empty book remains untouched, and the
original shared book and initial message survive the failure. Native generation may add its own empty timed-world-info metadata;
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
check and replacement algorithm; v3 retains its frozen single-message state.
New v4 pending uses the two-message flow.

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

# From the repository root, in another terminal:
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
CHARACTER_CREATOR_ARTIFACT_DIR=/tmp/daoyuan-character-creator-local \
  pnpm --filter @daoyuan/character-creator test:e2e:auth --max-failures=1
```

Each supported card version must progress from unauthenticated to denied to
allowed while preserving the same creator iframe, editor step, search and draft
values. The test verifies that denied states never read the signed directory,
the eventual result comes from the current bridge handshake, and further preset
selection adds no directory reads. Session broadcasts update the consumer preview
in place; the standalone fixture adapts only Next router refresh to a document
reload if a login result requests one.
