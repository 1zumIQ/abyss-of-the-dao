# Character creator delivery fixtures

Scripts owns Regex assembly and the disposable Tavern delivery fixture. Character
Creator owns its behavior suites in
[packages/character-creator/e2e](../../../../packages/character-creator/e2e/README.md);
Tavern Runtime owns
[native installation and restoration acceptance](../../../../packages/tavern-runtime/e2e/README.md).
The Scripts authentication-return suite composes the built creator, Workshop
consumer preview and Auth session bridge. Package behavior suites consume built
artifacts and the emitted fixture manifest. They do not import Scripts build or
fixture implementation.

Assemble the Regex with the `build:character-creator` package script, which
requires `--workshop-origin <http(s)://host>` (the fixture origin; see the build
command below) and accepts `--out-dir`. Omit `--skip-debug` when HTTP or visual acceptance also needs `debug.html`,
`vue.runtime.global.prod.js` and `zod.global.js`. Package tests read those files
without rebuilding or deleting the supplied artifact directory.

The fixture runs SillyTavern 1.19.0 with a matching dependency installation and a
compiled JS-Slash-Runner distribution. `OPENING_TAVERN_SOURCE` selects its source;
`OPENING_TAVERN_NODE_MODULES` selects dependencies installed from that source's
native lockfile. `OPENING_TAVERN_HELPER_SOURCE` optionally selects matching Helper
`dist`, `lib`, `i18n` and `manifest.json` outputs. Defaults use the repository's
`third-party` checkouts. No existing users, cards, chats, secrets, configuration or
backups are copied.

`OPENING_CREATOR_SCENARIO` is the absolute path to the capability-owned JSON
scenario. The fixture validates it, serves its model replies and embeds it in
`fixture.json`; tests obtain their expected scenario from that file input. Set
`REPOSITORY_ROOT` below to this checkout's absolute root, then run fixture
commands from `apps/scripts`.

Create a fresh temporary dependency installation by copying only the package
manifest and lockfile; do not copy an existing `node_modules` or Tavern data:

```sh
REPOSITORY_ROOT=/absolute/path/to/daoyuan
TAVERN_SOURCE=/absolute/path/to/SillyTavern
TAVERN_DEPS_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/daoyuan-opening-dependencies-XXXXXX")"
cp "$TAVERN_SOURCE/package.json" "$TAVERN_SOURCE/package-lock.json" "$TAVERN_DEPS_ROOT/"
(cd "$TAVERN_DEPS_ROOT" && npm ci --ignore-scripts)
OPENING_TAVERN_SOURCE="$TAVERN_SOURCE" \
OPENING_CREATOR_SCENARIO="$REPOSITORY_ROOT/packages/character-creator/e2e/scenario.json" \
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
./node_modules/.bin/tsx tooling/build/build-character-creator.ts \
  --workshop-origin http://127.0.0.1:18766 \
  --out-dir /tmp/daoyuan-character-creator-local
./node_modules/.bin/tsx e2e/character-creator/seed-fixture.ts \
  /absolute/path/to/fixture.json \
  /tmp/daoyuan-character-creator-local/character-creator.regex.json
# Run the capability-owned suite from the repository root:
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
CHARACTER_CREATOR_ARTIFACT_DIR=/tmp/daoyuan-character-creator-local \
  pnpm --filter @daoyuan/character-creator test:e2e --max-failures=1
```

Seeding recreates only the disposable fixture's `opening-fixed`,
`opening-generated`, `opening-control`, `opening-visual`, `opening-recovery`,
`opening-timed-metadata` and `opening-extra-model` chats. Reseed before a repeated
journey. Existing private books remain untouched.

Original MVU and ZOD scripts and Helper CDN dependencies run natively; their
read-only imports must be reachable. Other card scripts are disabled to exclude
unrelated effects. Fixture settings pre-approve Helper scripts for the opening
cards only, under both their names and avatars; suites that exercise Helper's
consent prompt import cards under run-unique names and avatars. The local model service records requests and supports ordinary
and streaming responses. Tests do not replace host globals, fetch, persistence
or MVU APIs.

For authentication-return acceptance, restart only the signed-directory fixture
with `--auth`. It mounts the production `WorkshopConsumerPreview`, browser Auth
facade, session subscription, opening bridge and directory access policy. It
issues encrypted local sessions and signals the public session BroadcastChannel
from a separate same-origin return page.

```sh
# From apps/workshop, replace the existing signed-directory fixture process:
NODE_OPTIONS='--conditions=react-server --import=./tooling/testing/register-cloudflare-workers-stub.mjs' \
  ./node_modules/.bin/tsx tooling/testing/opening-directory-browser-fixture.ts --auth

# From the repository root, in another terminal:
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
CHARACTER_CREATOR_ARTIFACT_DIR=/tmp/daoyuan-character-creator-local \
  pnpm --filter @daoyuan/scripts test:e2e:character-creator:auth --max-failures=1
```

Each supported card version progresses from unauthenticated to denied to allowed
while preserving the same creator iframe, editor step, search and draft values.
Denied states never read the signed directory; the eventual result comes from
the current bridge handshake, and further preset selection adds no directory
reads. Session broadcasts update the consumer preview in place; the standalone
fixture adapts only Next router refresh to a document reload if a login result
requests one. The suite compares the complete seeded Regex with the selected
artifact, including activation metadata, before opening Tavern.

The Workshop fixture remains owned by its delivery. This local setup does not
perform Discord OAuth, contact a remote access provider, or establish a Production
release or TauriTavern device acceptance.
