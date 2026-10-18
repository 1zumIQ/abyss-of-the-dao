# Native creator installation acceptance

Run after the ordinary opening matrix, against the disposable Tavern identified
by `OPENING_TAVERN_FIXTURE`. The suite verifies the fixture identity before any
write and imports a fresh character for each version through Tavern's native
`/api/characters/import`; it does not modify the source cards or the opening
matrix's existing characters/chats. Imported copies preserve the original Regex
bodies and identities, retain the native MVU/ZOD scripts, and use a private copy
of the primary worldbook. Fixture preparation changes the first greeting to
`[重塑仙缘]` (Reshape Your Fate), preserving the exact marker matched by the
creator Regex, and uses Tavern's exported `allowScopedScripts` operation.
The test accepts Helper's native embedded-script confirmation for each newly
imported avatar before connecting the controller harness.

Build the real creator Regex first, then generate short-lived signed test input
from `apps/workshop`:

```sh
NODE_OPTIONS=--conditions=react-server ./node_modules/.bin/tsx \
  tooling/testing/creator-install-fixture.ts \
  /tmp/daoyuan-character-creator-local/character-creator.regex.json \
  /tmp/daoyuan-creator-install-fixture.json
```

The CLI uses the production archive compiler, Ed25519 archive and registry
signers, published CardManifests for `OPENING_CORE_VERSIONS`, and the real WASM
resolver. Package dependencies use the same supported-version list. It emits
local bytes only. Regenerate before rerunning so the signed registry descriptor
is fresh. Its verification keys are test keys, used only by the compiled browser
harness; they are never registered in a deployed application.

From `apps/scripts`, with the isolated Tavern running:

```sh
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
CREATOR_INSTALL_FIXTURE=/tmp/daoyuan-creator-install-fixture.json \
  ./node_modules/.bin/playwright test \
  -c e2e/character-creator/install-native.config.ts --max-failures=1
```

The test bundles an in-memory protocol client and invokes the existing
`WorkshopTavernController`, the production transport/signature verifier,
`createSillyTavernWorkshopAdapter`, and `createWorkshopTavernOwnerBridge` against
a real JS-Slash-Runner script realm. The fixture client constructs bounded
source/target protocol requests from real captured state and resolver output;
it does not reimplement the mutation, installation ledger, CAS, persistence or
readback code. This is native controller integration, not a Workshop UI or
Worker plan-drafting acceptance journey.

For each supported version the controller installs the compiled creator and a
separate ordinary worldbook MOD, disables the original creator, rejects a stale
Regex capture without changing native state, reloads the native page, then removes the creator package
and restores the original creator while preserving the ordinary MOD. Assertions
include independent `/api/characters/get` and `/api/worldinfo/get` readbacks,
byte-for-byte preservation of unrelated native Regexes, the original creator's
restored fields, native installation inventory, and a final read after reload.
No helper global, host fetch, verifier, or write operation is replaced.

Evidence is saved as `native-install-restore.json` and attached by path; traces and screenshots on
failure are stored in a fresh `/tmp/daoyuan-creator-install-playwright-*`
directory. Set `INSTALL_E2E_OUTPUT` to choose an explicit evidence directory.
This suite does not establish Production publication, a TauriTavern device
result, or acceptance of the Workshop author/configuration UI.
