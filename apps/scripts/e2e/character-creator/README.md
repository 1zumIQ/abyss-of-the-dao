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
command below) and accepts `--out-dir`. Omit `--skip-debug` when HTTP or visual acceptance also needs `debug.html` and
`vue.runtime.global.prod.js`. Package tests read those files
without rebuilding or deleting the supplied artifact directory.

The fixture runs SillyTavern 1.19.0 with a matching dependency installation and a
compiled JS-Slash-Runner distribution. Manage it with `daoyuan tavern fixture`,
which runs this directory's fixture library through the Scripts `tavernFixture`
provision. `--tavern-source` selects the SillyTavern source and `--dependencies`
the dependencies installed from that source's native lockfile; `--helper-source`
optionally selects matching Helper `dist`, `lib`, `i18n` and `manifest.json`
outputs. Defaults use the repository's `third-party` checkouts. `--scenario` is
the capability-owned JSON scenario (default
`packages/character-creator/e2e/scenario.json`); the fixture validates it, serves
its model replies and embeds it in `fixture.json`, from which tests obtain their
expected scenario. No existing users, cards, chats, secrets, configuration or
backups are copied.

Create a fresh temporary dependency installation by copying only the package
manifest and lockfile; do not copy an existing `node_modules` or Tavern data:

```sh
TAVERN_SOURCE=/absolute/path/to/SillyTavern
TAVERN_DEPS_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/daoyuan-opening-dependencies-XXXXXX")"
cp "$TAVERN_SOURCE/package.json" "$TAVERN_SOURCE/package-lock.json" "$TAVERN_DEPS_ROOT/"
(cd "$TAVERN_DEPS_ROOT" && npm ci --ignore-scripts)
pnpm -s daoyuan tavern fixture create --port 18765 \
  --tavern-source "$TAVERN_SOURCE" --dependencies "$TAVERN_DEPS_ROOT/node_modules" \
  [--acceptance <acceptance-id>]
```

`create` always prepares a **new** fixture: a fresh `daoyuan-opening-tavern-*`
temporary root and a new `instanceId`. It starts the fixture's host detached, so
the host outlives the command, and waits until the port serves this fixture's
identity. `artifactPath` and `data.fixture.manifestPath` name its `fixture.json`.
The Tavern listens on the chosen loopback `--port` (default `18765`) and the
OpenAI-compatible model stub on a loopback port recorded in the manifest, so
independent runs use separate ports and data roots side by side. With
`--acceptance`, the fixture is recorded as a disposable resource of that
acceptance (see `daoyuan acceptance cleanup`). Port 8000 and project preview ports
3000–3002 are not used.

The remaining commands each act on one explicitly named `fixture.json`:

```sh
pnpm -s daoyuan tavern fixture status --fixture /abs/fixture.json [--expect-instance <instanceId>]
pnpm -s daoyuan tavern fixture start --fixture /abs/fixture.json   # restart over retained data
pnpm -s daoyuan tavern fixture stop --fixture /abs/fixture.json    # stop this host, keep its data
pnpm -s daoyuan tavern fixture clean --fixture /abs/fixture.json [--apply]
```

`status` reports the instance ID, URL, data root, host process, readiness (the
port serves this instance) and the pinned Tavern/Helper versions next to those
installed in the fixture. Before continuing a native journey, run it with
`--expect-instance` set to the instance the journey started with: it fails when
the fixture was recreated or when its port serves another instance, instead of
treating a new fixture as a persistence regression. `start` restarts a stopped
fixture with its cards, books and installation state, reuses a host that already
serves it, and refuses an occupied port (naming the occupying instance when it is
a fixture) without attaching to, stopping or reseeding that host. `stop` and
`clean` touch only the host recorded in the named fixture's root; `clean --apply`
also deletes that temporary root. Other fixtures and unrelated files are left
unchanged. Host output goes to `host.log` in the fixture root.

Fixture commands are local and do not need the shared verification slot; run
only the exclusive build or browser test itself through the slot.

Start the separate signed-directory bridge fixture from `apps/workshop` with
`NODE_OPTIONS='--conditions=react-server --import=./tooling/testing/register-cloudflare-workers-stub.mjs' ./node_modules/.bin/tsx tooling/testing/opening-directory-browser-fixture.ts`.
It listens only on `127.0.0.1:18766`; its cookie gate and signed publication data
are local fixtures, while its bridge runtime and HTTP handler are production code.
Then build the real creator Regex and seed its full JSON into the disposable cards
(run from `apps/scripts`):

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
`opening-timed-metadata`, `opening-extra-model` and `opening-tool-call` chats. Reseed before a repeated
journey. Existing private books remain untouched.

Original MVU and ZOD scripts and Helper CDN dependencies run natively; their
read-only imports must be reachable. Other card scripts are disabled to exclude
unrelated effects. Fixture settings pre-approve Helper scripts for the opening
cards only, under both their names and avatars; suites that exercise Helper's
consent prompt import cards under run-unique names and avatars. Tavern connects to the local model service on load, because it
generates nothing while disconnected. The service records requests, supports ordinary
and streaming responses, and answers a streaming request that offers a tool by calling it. Tests do not replace host globals, fetch, persistence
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
