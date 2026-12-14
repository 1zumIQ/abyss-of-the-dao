# Wiki

Wiki is an independent delivery unit. [Project structure §4.1](../../docs/architecture/project-structure.md#41-wiki)
records its ownership, layout and shared-directory duties.

Local development uses `pnpm -s daoyuan dev start --zone wiki`. Build commands, branches, build variables, watched
paths and release boundaries belong to the
[Workers Builds runtime](../../docs/architecture/cloudflare-workers-builds-runtime.md).

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Quota/preferences/modal/markers | quota v4; portrait v3; image v1; favorites v2 entry IDs; other preference v1; history v2/scalar v1 | Quota v2/v3; portrait scalar/v1/v2; favorites legacy array/v1 names map through the permanent registry, unknown names drop; history raw path/flat/v1; other scalar/array lazy rewrite. Image v1 has no old reader. Owning colocated codecs |
| Response Store active R2 objects (Wiki and Workshop) | `revisionPrefix: "1"` in metadata, eight revision bytes before headers and payload | Each Worker version writes its own R2 namespace. Unmarked objects and objects shorter than eight bytes are cache misses. [Response Store patch](../../docs/development/vinext-patch-regression-tracking.md#a05--isolate-response-store-io-and-fence-r2-revisions) |
| Optimized image Workers Cache entries | Image cache props `output` `1:scale-down:image/webp:static` | Where the Worker shares its cache across versions (Preview and Production), entries one version stores are served by later versions with the same props. A change to output bytes changes the props through `IMAGE_OUTPUT` or `IMAGE_CACHE_REVISION`, which starts new entries; old ones are never read again. [Image cache identity](../../docs/architecture/wiki-cloudflare-runtime.md#image-cache-identity-across-deployments) |
| Fortune description HTTP | v1 | Shipped first version; owning client-data codec |
| Wiki catalog pointer Durable Object state | v1, released 2026-11-17 | The pointer, pending and settling refreshes and the retry count, stored by the Wiki's `WikiCatalogPointer` across deployments. State this version cannot decode is replaced from the `wiki:current` copy with a full refresh, which loses no publication. The refresh target it holds is also the body of the Wiki's internal page-refresh request, sent within one Worker version. Wiki `platform/providers/cloudflare/catalog-pointer` |

Portrait v3 stores independent female/special preferences; old male/female/special becomes neither/female-only/special-only. Priority is special > female > default. New `daoyuan_character_gallery_image` v1 stores independent nai/real switches, both default off; invalid/missing/future values return both off.
