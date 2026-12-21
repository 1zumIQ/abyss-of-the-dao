# Native Tavern installation acceptance

The Tavern Runtime package owns installation, restoration and CAS behavior.
Scripts supplies the compiled Regex and the
[isolated Tavern fixture](../../../apps/scripts/e2e/character-creator/README.md).
Run after the [ordinary opening matrix](../../character-creator/e2e/README.md),
against the disposable Tavern identified by `OPENING_TAVERN_FIXTURE`. The suite
verifies the fixture identity before any write and imports a fresh character for each version through Tavern's native
`/api/characters/import`; it does not modify the source cards or the opening
matrix's existing characters/chats. Imported copies preserve the original Regex
bodies and identities, retain the native MVU/ZOD scripts, and use a private copy
of the primary worldbook. Fixture preparation changes the first greeting to
`[重塑仙缘]` (Reshape Your Fate), preserving the exact marker matched by the
creator Regex, and uses Tavern's exported `allowScopedScripts` operation.
The test accepts Helper's native embedded-script confirmation for each newly
imported card before connecting the controller harness. The fixture pre-approves
its opening cards under both their official names (Helper 4.9.x) and avatars
(Helper 4.11+). Creator imports keep their registered names for card recognition
and receive fresh avatars. The test checks that the new avatar has no prior
consent and answers the prompt if Helper asks. Script cases use a registered opening card name for Preview resolution and
fresh avatars for the avatar-based Helper consent tests.

Build the real creator Regex with Scripts' existing command; the test consumes
its signed fixture bytes and never imports the App builder. From the repository
root:

```sh
pnpm build:character-creator \
  --workshop-origin http://127.0.0.1:18766 \
  --out-dir /tmp/daoyuan-character-creator-local
```

From `apps/workshop`, generate short-lived signed test input and its adjacent
`.preview.js` bundle. Keep the two files together. The bundle runs the Preview
session, Registry reader and resolver Worker from this checkout.

```sh
NODE_OPTIONS=--conditions=react-server ./node_modules/.bin/tsx \
  tooling/testing/creator-install-fixture.ts \
  /tmp/daoyuan-character-creator-local/character-creator.regex.json \
  /tmp/daoyuan-creator-install-fixture.json
```

The CLI uses the production archive compiler and Ed25519 archive and Registry
signers. The domain groups every registered CardManifest by the owner of the
creator entry. Each group gets a separate signed patch and dependencies on the
matching core and owner versions. Generate both fixture files from this checkout for each run.
The harness inlines the disposable public key registry and content base URL
at Worker build time. The production Registry client verifies the signed bytes.

For the full suite, also generate the [script input](#native-script-installation).
The creator-only selection is `test:e2e:install install-native.spec.ts`.

From the repository root, first confirm that the isolated Tavern you are about
to write to is the one this journey uses, then run the suite:

```sh
pnpm -s daoyuan tavern fixture status --fixture /absolute/path/to/fixture.json \
  --expect-instance <instanceId>
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
CREATOR_INSTALL_FIXTURE=/tmp/daoyuan-creator-install-fixture.json \
SCRIPT_INSTALL_FIXTURE=/tmp/daoyuan-script-install-fixture.json \
  pnpm --filter @daoyuan/tavern-runtime test:e2e:install --max-failures=1
```

`status` fails when the fixture was recreated (a new instance) or its port serves
another host; restart a stopped fixture with `daoyuan tavern fixture start`
rather than creating a new one. Within an acceptance run, `daoyuan verify suite
--suite tavern-native --acceptance <id> … --fixture … --expect-instance …
--install-fixture … --apply` runs the same identity check and then this suite
(through the shared verification slot when `DAOYUAN_SLOT` names it), and records
both as checks of that acceptance.

The suite bundles its own `src/entrypoint/__fixtures__/install-native.ts` harness
from this package's working directory, then invokes the existing
`WorkshopTavernController`, the production transport/signature verifier,
`createSillyTavernWorkshopAdapter`, and `createWorkshopTavernOwnerBridge` against
a real JS-Slash-Runner script realm. A `WorkshopPreviewSession` sends that
capture to a dedicated Preview Worker with the WASM resolver. The controller
prepares the Worker's exact plan using its verified release documents and the
local signed archives. The test compares the source snapshot ID, Registry and
proposed membership with the result and stored Ledger on install and removal.
It does not exercise the deployed Workshop UI or network downloads.

For each supported version the controller installs the compiled creator and a
separate worldbook MOD, patches its body with a signed text edit, rejects a stale
Regex capture without changing native state, reloads the native page, then removes the creator package
and restores the original creator and the retained MOD's original body. Assertions
include independent `/api/characters/get` and `/api/worldinfo/get` readbacks,
byte-for-byte preservation of unrelated native Regexes, the original creator's
restored fields, native installation inventory, and a final read after reload.
No helper global, host fetch, verifier, or write operation is replaced.

Evidence is saved as `native-install-restore.json` and attached by path; traces and screenshots on
failure are stored in a fresh `/tmp/daoyuan-creator-install-playwright-*`
directory. Set `INSTALL_E2E_OUTPUT` to choose an explicit evidence directory.
This suite does not establish Production publication, a TauriTavern device
result, or acceptance of the Workshop author/configuration UI.

## Native script installation

`install-scripts.spec.ts` drives the same production owners against Tavern
Helper's own script store and iframes, using signed script packages instead of
the creator. It needs only the isolated Tavern. Generate its short-lived signed
input from `apps/workshop`:

```sh
NODE_OPTIONS=--conditions=react-server ./node_modules/.bin/tsx \
  tooling/testing/script-install-fixture.ts /tmp/daoyuan-script-install-fixture.json
```

For the [browser install benchmark](../../../docs/operations/ci.md#layered-performance-benchmarks),
append `--heavy` after the output path to add deterministic high-entropy
comments to the scripts before signing. Use the same file across revisions.

The CLI builds a script-only runtime package (two releases) and a mixed
Worldbook, Regex and script package with the production compiler and archive
builder, and signs an Index descriptor with a fresh test key. From the
repository root, with the isolated Tavern running:

```sh
OPENING_TAVERN_FIXTURE=/absolute/path/to/fixture.json \
SCRIPT_INSTALL_FIXTURE=/tmp/daoyuan-script-install-fixture.json \
  pnpm --filter @daoyuan/tavern-runtime test:e2e:install install-scripts --max-failures=1
```

The script harness submits package pins, switches, explicit restores and
removals through the same Preview session as the creator harness. Both verify
the source snapshot, selection, Registry, release identity and ownership
against the Controller result. It imports fresh cards with an unrelated script (carrying a field Helper does
not know) and a folder, adds a global script as the runtime realm, and accepts
or declines Helper's character-script prompt. It covers first installation of
both packages, durable storage before Helper starts an iframe, startup `data` and
button changes kept as local state, same-release `preserve-current`, upgrade,
downgrade, explicit restore, Helper's ID rewrite on a character switch with
recovery that neither adopts nor deletes the rewritten copy, uninstall, and an
installed but not running script while the character switch is off. Like the
creator suite it allows the card's scoped Regex first, so the final chat
refresh's embedded-Regex prompt does not open. Evidence is attached as
`native-script-install.json`. Global scripts persist in the fixture's settings,
so use a fresh Tavern per run.

One case holds a real Helper save, then changes the variable back so the
loaded and stored values agree while requests are outstanding. Workshop
refuses the installation until the saves settle. A Helper save during the
next merge restores the old Regexes. The test verifies that installation
retains both switches and the new variable through reload
([#883](https://github.com/1zumIQ/abyss-of-the-dao/issues/883)).

Another case submits a player Regex and a variable through Helper during
the recovery merge. Apply must report a partial outcome and the player's
saved data must survive a reload.

Another case holds a native chat save carrying a new message across a
first mixed installation. The verified result does not wait on it. The
Worldbook binding leaves the character form untouched and the signed scripts
survive a reload. The first installation checks the
[five settings reads](../../../docs/compose/spec/workshop-tavern-capture-read-scope.md#freshness)
and one settings save. The chat refresh waits for the busy save to settle,
then repaints the live chat. The next chat save stores the message beside
a later one
([#1091](https://github.com/1zumIQ/abyss-of-the-dao/issues/1091)).

Every Regex apply ends with one chat refresh
([#1099](https://github.com/1zumIQ/abyss-of-the-dao/issues/1099)). The cases
record the page's requests and check that the Regex, script and Worldbook
writes come in that order and a durable card read follows them. Authorized
cards update the visible messages and Regex panel without a chat request.
On a card SillyTavern has never asked about, a native chat load opens the
embedded-Regex prompt while storage already holds the Regex and the script.
Allowing it triggers SillyTavern's own consent reload. The shown replies
change without another package write and return to their original form on
removal. On a card with two scoped Regexes the native panel lists the installed third after
the refresh, so reordering the first two through the panel's sortable handler
stores all three in the new order.

A slower case (over a minute) accepts Helper's consent for a card with a
character script, so Helper runs the installed one, then holds a script
switch's character write past the 60-second write deadline. Once it lands, the
next capture reports
`script-activation-unconfirmed` while Helper still runs the disabled script,
and the same target applied again has Helper stop it without a second script
write; the following capture no longer reports it, and a native character save
keeps the switch
([#1102](https://github.com/1zumIQ/abyss-of-the-dao/issues/1102)).

## Native binding writes

`native-write-order.spec.ts` drives the production owner bridge against stock
SillyTavern and Tavern Helper. It verifies that an idle tab persists a binding
with one settings POST and no character form POST when Web Locks are unavailable
([#159](https://github.com/1zumIQ/abyss-of-the-dao/issues/159)). A tab whose
settings predate another card's confirmed binding reports a conflict and leaves
that binding saved ([#884](https://github.com/1zumIQ/abyss-of-the-dao/issues/884)).
A binding refused while an earlier settings POST of the same tab is
undelivered succeeds after that POST settles and stays saved. A
Worldbook save the page queued on its debounce before a confirmed deletion
cannot recreate the book ([#882](https://github.com/1zumIQ/abyss-of-the-dao/issues/882)).
Each outcome is checked with an independent settings read, and the deletion
also with a fresh installation inspection.

Stock settings and Worldbook writes are unconditional whole-file replacements.
A write the owner cannot observe, one dispatched before Workshop attached to the
page or by another page, can still overwrite a confirmed binding or recreate a
deleted Worldbook when it arrives later. Those host scenarios are not reproduced
here; the
[four original fixture reproductions](https://github.com/1zumIQ/abyss-of-the-dao/blob/5e5538c8398c549b1d50f641eb2e546ffb025837/packages/tavern-runtime/e2e/native-write-order.spec.ts#L140-L221)
record them.

## Background refresh transport regression

```sh
pnpm --filter @daoyuan/tavern-runtime test:e2e:transport
```

This self-contained Chromium/WebKit suite serves finite 2 MiB Worldbook responses
over a real loopback HTTP/1.1 server. It bundles the production host runtime,
adapter, read scopes and HTTP body reader. Only Tavern's loaded memory and lifecycle
events are fixtures; fetch, cancellation, streaming and socket limits are native.
No SillyTavern instance, remote services or saved user data are needed.

The regression verifies that saves of the same book during a background refresh
share its one request, that a chat change replacing the refresh closes its
unfinished response, that the latest public content and a concurrent foreground
capture finish, and that uninstall releases an unfinished read. Responses continuously progress and
finish in about 3.3 seconds if left alone. The test does not inject a permanently
pending host function or a lost response.
`pnpm verify:local` runs it through `pnpm test:e2e:tavern-transport`.

### Loopback response compression

For [#318](https://github.com/1zumIQ/abyss-of-the-dao/issues/318) the server
also checks the browser's actual `Accept-Encoding` on foreground and background
reads. The [HTTP reader](../src/host-operations/http.ts) requests identity on
loopback. The regression checks negotiation and cancellation without a timing
threshold.

On December 14, 2026, an isolated SillyTavern 1.19.1 (`82b64a45c`) with Helper
4.13.0 (`9ae1ea4f`) served Edge 159 on macOS. The test used a local copy of
Scripts `20261214093500-800f5ad` and a locally built Preview controller. Both
ran in the same native host with a Helper script iframe. This stress test
limited Linux Node 24.23.0 to 4% of **one** logical CPU and started three
other character reads alongside each operation. All payloads were synthetic.

Each pair shows Brotli → identity, in milliseconds. Server times start at
request arrival. Browser times start at the client call and include queueing.
The last column measures decoded body completion and JSON parse completion.

| Read | Handler | First server body write | Browser headers | Body / parsed |
| --- | ---: | ---: | ---: | ---: |
| Character, 11.79 MB | 4,900 → 2,300 | 11,202 → 2,300 | 21,065 → 7,434 | timeout → 7,641 / 7,647 |
| Settings, 3.73 MB | 5,502 → 5,000 | 6,499 → 5,001 | 21,564 → 13,431 | timeout → 13,541 / 13,548 |
| Runtime Worldbook, 12.16 MB | 5,605 → 1,699 | 7,701 → 1,700 | 13,947 → 3,428 | timeout → 14,135 / 14,138 |

The binding scan stopped before any write, 2 ms late. Its two requests and
the separate runtime read all closed on the server with compression still
incomplete. The Worldbook sent 177 chunks before cancellation, and the browser
had decoded 3,948,325 bytes. No browser long task overlapped the failed reads.
The same handler took about 700 ms in both runs with a smaller 3.68 MB book.
Node wrote 153 compressed chunks over 19.9 seconds from request arrival, or
handed off the full body at 700 ms and finished at 3.2 seconds with identity.
This demonstrates a performance improvement under extreme CPU contention.
The December 14 reports include two transfers stopping at exactly 17,881
decoded bytes and a character/settings pair whose last chunks arrived 8 ms
apart. This experiment reproduced neither pattern. The reported machines'
effective CPU share, the cause of those stalls and the cause of late timers
in hidden tabs remain unknown.

### Windows binding and read overlap

On December 14, 2026, the same host and Helper versions ran on Windows 11
with Node 22.12.0, Edge 159 and
[Launcher 1.0.8](https://github.com/al01cn/sillyTavern-launcher/releases/tag/v1.0.8).
A local signed mixed install used a 20.9 MB card assembled from real card
and extension data, 13 enabled character scripts and a 369-entry primary book.
No CPU quota, response delay or extra log traffic was applied.

The original binding triggered a character form POST and a native card GET.
During that GET, two synchronous PNG text decodes took 786 and 500 ms.
The overlapping settings response had a 1,486 ms server write gap and
a 1,487 ms browser receive gap. No stdout or stderr writes occurred during
the installation, including controls with WARN logging or direct Node launch.
This explains one shorter pause during binding. The 30-second failures and
the repeated 17,881-byte prefix did not recur.

At `e0064ad6a`, with the same imported card, the first installation
made eight character reads and six settings reads, down from nine and seven.
The six Worldbook reads stayed unchanged. A separate two-tab check on
SillyTavern 1.19.0 confirmed that binding and unbinding preserved a newer
description saved by the other tab. For a directly copied PNG with no stored
chat, both install and removal kept the original chat file.

### Large settings during first binding

A Windows 11 comparison used the same Node, SillyTavern, Helper and Edge
versions, direct Node launch and a separate browser profile per run. A local
signed package changed a Worldbook, a scoped Regex and a script. The 20.9 MB
card ran 13 scripts with MVU ready. Image data in global variables increased
the settings size. No CPU quota, response delay or request interception was
used. Each row reports the mean of two pairs in opposite orders.

| Settings response | First install at `e0064ad6a` | With shared post-save verification and in-memory repaint |
| --- | ---: | ---: |
| 129.25 MB | 17.76 s | 16.84 s |
| 256.96 MB | 26.59 s | 24.43 s |

The operation times exclude the observation window for deferred saves.
Counting those saves, installation went from six settings reads and two
saves to five reads and one save. After the native list refresh the owner
still reads settings independently to catch links saved by another tab.
The first final capture reuses only the post-save settings read. Removal
kept its two reads and dropped its one save. The authorized chat and Regex
panel updated without a chat load. No individual read reached 30 seconds.

### Frame startup regressions

`frame-startup.spec.ts` runs in the same transport suite. It serves two
same-origin HTTP 200 frame documents: the first starts Workshop's real frame
bridge, requests a connection before iframe `load` and replaces itself while a
held image keeps it loading; the second listens only after load, so the offer
made at load misses it. The real host must offer again to the replacement's own
request ([#812](https://github.com/1zumIQ/abyss-of-the-dao/issues/812)); before
that fix the frame stayed hidden until the `frame startup` timeout.

Its host fixture, `fixtures/frame-startup-host.ts`, also serves the Workshop
Cloudflare preview suite's `tavern-startup.spec.ts`. That suite opens the
production-built configuration page in the real host, once healthy and once with
only the emitted bridge chunk blocked, which the host must present as a
`frame-startup-failed` reload recovery rather than a timeout
([#807](https://github.com/1zumIQ/abyss-of-the-dao/issues/807)).

### Reproduced failure and evidence limits

On 2026-11-01, before the cancellation fix, a slower variant used 16 KiB chunks
every 75 ms and 24 successive `worldinfo_updated` events. Each 2 MiB response
finished in about 9.8 seconds, but superseded refreshes filled Chromium's six
HTTP/1.1 connections. A foreground `scanOwnership()` failed at 30,000 ms with
`ownership-scan / worldbook-control-entry / host-operation-timeout`,
`getWorldbook`, `awaiting-response` and zero timer lag. With the same workload
after the fix, at most two connections remained active and the foreground read
finished in about 9.8 seconds. The 30-second deadline was unchanged.

The same finite-transfer workload was also run twice through Android Chrome's
actual network stack over ADB/CDP, on the `Pixel_10` ARM64 emulator (Android 17,
SDK 37; Chrome 145.0.7632.218):

| Android run | Before cancellation | With cancellation | Peak active responses |
| --- | --- | --- | --- |
| 1 | Timeout at 30,001 ms | Success at 9,804 ms | 6 → 2 |
| 2 | Timeout at 30,642 ms | Success at 10,243 ms | 6 → 2 |

Both failures reported `getWorldbook / awaiting-response`. This is Android
browser transport evidence with a loopback fixture server on the development
machine, not a Termux server or the reporter's device. The reported Chrome 153
and Edge Android versions were not installed on that emulator.

A separate isolated SillyTavern 1.19.0 / Helper 4.11.3 stress experiment used
three 61 MiB books and a Linux Node container restricted to 0.05 CPU. The actual
owner/controller capture timed out at 30,161 ms, including both header waits and
an unfinished body. This confirms that host resource pressure can produce the
same broad diagnostics; the artificial CPU quota is not a calibrated model of
the affected phones. It was a baseline stress run, not a before/after acceptance
of this cancellation fix against the full host.

This demonstrates one code-owned cause of host-read timeouts under overlapping
refreshes. It does not establish that the same event burst occurred on the
original reporters' devices. [#318](https://github.com/1zumIQ/abyss-of-the-dao/issues/318)
also contains older Windows samples stalled after response headers. Newer Android
Chrome/Edge samples from October 31–November 1 instead show requests still waiting
for headers, on local SillyTavern 1.17/1.18 and Helper 4.11.3. Those released
Scripts (`20261026175130-401dbaa`) predate the stream-byte diagnostics, so the
historical evidence cannot prove browser queueing versus server work. The
unbounded mutation-event waits tracked in
[#439](https://github.com/1zumIQ/abyss-of-the-dao/issues/439) are a separate mechanism.
