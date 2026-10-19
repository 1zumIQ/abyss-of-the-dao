# DaoYuan Workshop third-party API

Workshop was released on 2026-08-30. The facade and wire versions below are
shipped compatibility contracts governed by
[schema evolution](../architecture/schema-evolution.md) and the
[post-launch compatibility ADR](../decisions/2026-08-30-workshop-post-launch-compatibility.md).

Third-party SillyTavern scripts/plugins use frozen `window.DaoyuanWorkshopAPI`
(also accessible through `globalThis`) to open Workshop and read enabled managed
entries or their image index. Its only own methods are `open()`, `getEntry()` and
`getImages()`.

## Discovery and runtime upgrades

The user must install/enable Workshop and the script environment must provide
JS-Slash-Runner's `waitGlobalInitialized()`. A fresh page without a loaded runtime
has no API; an existing page can retain an older object. Callers that need bounded
startup must provide their own timeout.

```javascript
await waitGlobalInitialized('DaoyuanWorkshopAPI');
const workshop = window.DaoyuanWorkshopAPI;
if (!workshop) throw new Error('DaoyuanWorkshopAPI is unavailable');
```

The wait function signals name availability and returns no API object. Read the
global afterward; do not substitute fixed delays or polling. Availability does
not prove the newest script owns the object. Same release/channel/origin reruns
reuse the controller; upgrades need a complete Tavern-page reload. Restarting
only a script iframe leaves the parent controller intact, and enabled old/duplicate
scripts can recreate an old controller after reload.

When recovery asks for reload, finish/save the current operation, disable old or
duplicate scripts, then reload Tavern. The Workshop button and `/dymod` share
initialization/open results and persistent dismissible deduplicated recovery
feedback. Workshop never automatically reloads or disables scripts. See
[Tavern integration](../architecture/workshop-tavern-integration-v2.md) and the
[runtime-upgrade specification](../compose/spec/workshop-tavern-runtime-upgrade.md).

On `WORKSHOP_API_STALE`, stop using that reference and use your own fallback.
An old controller can retain the global while pending writes finish; immediate
rediscovery can return the same invalid object. Rediscover after user recovery or
page reinitialization. Do not delete globals, call internal unload methods or
manipulate private lifecycle state.

## Opening Workshop

```javascript
workshop.open();
```

`open(): void` synchronously requests the UI and does not wait for loading.

## Reading entries

`getEntry()` is a batch snapshot method despite its singular name; it takes no
entry identity:

```javascript
try {
  const index = await workshop.getEntry();
  for (const entry of index.data.entries) {
    console.log(entry.packageDisplayName, entry.packageId, entry.version,
      entry.entryId, entry.displayName, entry.primaryKeys);
  }
} catch (error) {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? error.code : undefined;
  if (code === 'WORKSHOP_ENTRIES_INVALID') {
    // Use your own fallback; ask the user to inspect/reapply managed content.
  } else if (code === 'WORKSHOP_ENTRIES_READ_FAILED') {
    // Retry only after an owning page/character lifecycle change.
  } else if (code === 'WORKSHOP_API_STALE') {
    // Rediscover only after recovery or page reinitialization.
  } else {
    throw error;
  }
}
```

The success result is a frozen current-only v1 envelope:

```typescript
interface WorkshopEntryIndexEnvelopeV1 {
  readonly schemaVersion: 1;
  readonly data: {
    readonly revision: number;
    readonly workshopOrigin: string;
    readonly entries: readonly {
      readonly packageId: string;
      readonly packageDisplayName: string;
      readonly version: string;
      readonly entryId: string;
      readonly kind: 'character' | 'worldbook';
      readonly displayName: string;
      readonly primaryKeys: readonly string[];
    }[];
  };
}
```

- `workshopOrigin` is the snapshot's canonical HTTP(S) origin.
- `packageDisplayName` is the signed mod/DLC title, distinct from entry display name.
- `primaryKeys` are the physical managed Worldbook entry's literal primary keys:
  at most 256 strings, each at most 4096 UTF-16 code units. Values are returned
  unchanged; callers trim/remove empty/deduplicate only according to their needs.
- `revision` is an opaque positive integer scoped to the same API identity for
  metadata equality. It is not a timestamp, persistent cross-page/reinstallation
  key or ordering signal.
- At most 4096 entries appear in stable identity order, without duplicate
  `packageId + version + entryId`. Envelope, entries and nested arrays are frozen.

A valid character with no publishable entries resolves `entries: []`; there is
no `WORKSHOP_ENTRIES_EMPTY`. Results require fully verified current-character
association, Binding, installation Ledger, marker and physical inventory, plus
`enabled === true`. Regex/control/unmanaged/ordinary Tavern entries, disabled
entries and entries without trusted static metadata are excluded.

The index exposes only literal-discovery identity/kind/title/keys. It contains
no navigation URL, secondary keys, Regex rules, body, image bytes, ReleaseDocument,
Registry locator, installation control, session or mutation data. Undocumented
route templates are not its contract. A returned origin does not authorize callers
to expand their iframe trust allowlist.

| Entry error | Meaning | Handling |
| --- | --- | --- |
| `WORKSHOP_ENTRIES_INVALID` | Ownership/Ledger/inventory/index cannot be safely verified | Fallback; ask user to inspect/reapply content |
| `WORKSHOP_ENTRIES_READ_FAILED` | Host read failed | Fallback; retry after page/character change |
| `WORKSHOP_API_STALE` | API reference retired | Stop/fallback; rediscover after recovery |

## Reading images

```javascript
try {
  const index = await workshop.getImages();
  const entityName = Object.keys(index.data.entities)[0];
  const entity = entityName ? index.data.entities[entityName] : undefined;
  const image = entity?.images.find(item => item.theme === 'default')
    ?? entity?.images[0];
  console.log(image?.url);
} catch (error) {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? error.code : undefined;
  // Use a fallback for the supported image errors below; do not poll.
  if (!['WORKSHOP_IMAGES_EMPTY', 'WORKSHOP_IMAGES_INVALID',
    'WORKSHOP_IMAGES_READ_FAILED', 'WORKSHOP_API_STALE'].includes(String(code))) {
    throw error;
  }
}
```

`getImages()` waits for current-character image data, then resolves frozen
ImageIndex v2. If the character switches while waiting, it waits for the new
character rather than returning the previous result.

| Image error | Meaning | Handling |
| --- | --- | --- |
| `WORKSHOP_IMAGES_EMPTY` | No available Workshop images | Fallback; no repeat retry for unchanged state |
| `WORKSHOP_IMAGES_INVALID` | Image configuration fails validation | Fallback; ask user to inspect/reapply |
| `WORKSHOP_IMAGES_READ_FAILED` | Image read failed | Fallback; retry after page/character change |
| `WORKSHOP_API_STALE` | API reference retired | Stop/fallback; rediscover after recovery |

An enabled entry without an image can appear in `getEntry()` while `getImages()`
rejects EMPTY. Image-name collisions across kinds invalidate only the image
projection, not verified entry identities.

## Snapshot lifecycle and performance

One authoritative host scan materializes entry index, random-character candidates
and images together. Both reads wait for the same attempt and return its frozen
in-memory snapshot, without rereading Worldbook or rebuilding indexes. New entry
revisions arise only when the authoritative scan observes title/display-name/key
changes; equal revisions permit matcher/derived-data reuse.

The methods provide no generic timeout or subscription. Bound waits outside the
call if necessary; reread on caller-owned page/character lifecycle events rather
than polling. Only error `code` is stable: do not rely on message, stack, constructor,
cause, other fields or assumed time-to-retry. Check caught `unknown`, without
cross-realm `instanceof` assumptions.

ImageIndex v2 follows the upstream [schema](https://github.com/YttriumCarbide/Daoyuan/blob/main/images.schema.json),
[example](https://github.com/YttriumCarbide/Daoyuan/blob/main/images.json) and
[SDK](https://github.com/YttriumCarbide/Daoyuan/blob/main/docs/sdk.md).
Entity names/themes/tags are open data, not closed enums. The API returns indexes
and URLs; browser image loads occur only when those URLs are used and may fail.
If already installed, use `daoyuan-images/query` against the returned index.

## TypeScript and supported surface

```typescript
import type { ImageIndex } from 'daoyuan-images/types';

type DaoyuanWorkshopApiErrorCode =
  | 'WORKSHOP_ENTRIES_INVALID'
  | 'WORKSHOP_ENTRIES_READ_FAILED'
  | 'WORKSHOP_IMAGES_EMPTY'
  | 'WORKSHOP_IMAGES_INVALID'
  | 'WORKSHOP_IMAGES_READ_FAILED'
  | 'WORKSHOP_API_STALE';

interface DaoyuanWorkshopApiError {
  readonly code: DaoyuanWorkshopApiErrorCode;
}

interface DaoyuanWorkshopAPI {
  readonly open: () => void;
  readonly getEntry: () => Promise<WorkshopEntryIndexEnvelopeV1>;
  readonly getImages: () => Promise<ImageIndex>;
}

declare global {
  interface Window {
    readonly DaoyuanWorkshopAPI?: DaoyuanWorkshopAPI;
  }
}
```

The optional global remains undefined before load; discover it on each script
initialization. Supported contracts are the global name, three frozen method
signatures/behaviors, shipped entry-index v1/ImageIndex v2, six error codes and
error `code`. Future breaking formats cannot reuse shipped versions in place.
Other implementation details can change; request a public capability rather than
relying on incidental internals.
