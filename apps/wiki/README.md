# Wiki

Wiki is an independent delivery unit and owns its complete browsing, preference,
page-data and navigation features. Page-local components, queries, styles and tests
stay near their routes; cross-route features live in `src/features`. Fortune's
page/API contracts and data live in `features/fortune`; Modal-specific assets and
diagnostics live with `features/modal`. `src/shared` keeps common content reads
and resource transport, Wiki search integration, character presentation, shell,
terms, routing, asset declarations, styles and test fixtures, each under a named
responsibility. All cross-feature Wiki search HTTP/provider/hooks/UI stay together
in `shared/search`; engine behavior remains in `@daoyuan/search`.

Auth, Applause, Sharing, Publishing,
Notifications and Wiki Observability retain their capability boundaries. Auth
supplies the client provider and its dialog state; the sign-in prompt and the
account settings dialog rendered from that state are Wiki code in
`src/app/composition`, beside the composition that mounts them. Search
owns shared search formats and execution; Modal owns shared detail presentation
and the iframe frame host and lifecycle bridge; Embed owns the iframe protocol. Packages never depend on Wiki source.

Wiki also owns configured routes, Worker/DO registration, environment/provider/
origin/Cookie bindings, deployment tooling and runtime composition. The
[capability boundaries](../../docs/architecture/capability-package-boundaries.md)
define ownership; [project structure](../../docs/architecture/project-structure.md)
records the current layout, shared-directory duties and package entries.

Cloudflare Workers Builds executes from this directory:

```sh
pnpm cloudflare-builds:prepare
pnpm cloudflare-builds:deploy
pnpm cloudflare-builds:upload
```

Local development uses `pnpm -s daoyuan dev start --zone wiki`. Branches, build variables, watched
paths and release boundaries belong to the
[Workers Builds runtime](../../docs/architecture/cloudflare-workers-builds-runtime.md).

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Quota/preferences/modal/markers | quota v4; portrait v3; image v1; favorites v2 entry IDs; other preference v1; history v2/scalar v1 | Quota v2/v3; portrait scalar/v1/v2; favorites legacy array/v1 names map through the permanent registry, unknown names drop; history raw path/flat/v1; other scalar/array lazy rewrite. Image v1 has no old reader. Owning colocated codecs |
| Vinext patch capability manifest | v2 | First lineage; unknown/missing capability rejects. Wiki patch verification |
| Response Store active R2 objects (Wiki and Workshop) | `revisionPrefix: "1"` in metadata, eight revision bytes before headers and payload | Each Worker version writes its own R2 namespace. Unmarked objects and objects shorter than eight bytes are cache misses. [Response Store patch](../../docs/development/vinext-patch-regression-tracking.md#a05--isolate-response-store-io-and-fence-r2-revisions) |
| Fortune description HTTP | v1 | Shipped first version; owning client-data codec |
| Wiki catalog pointer Durable Object state | v1, released 2026-11-17 | The pointer, pending and settling refreshes and the retry count, stored by the Wiki's `WikiCatalogPointer` across deployments. State this version cannot decode is replaced from the `wiki:current` copy with a full refresh, which loses no publication. The refresh target it holds is also the body of the Wiki's internal page-refresh request, sent within one Worker version. Wiki `platform/providers/cloudflare/catalog-pointer` |

Portrait v3 stores independent female/special preferences; old male/female/special becomes neither/female-only/special-only. Priority is special > female > default. New `daoyuan_character_gallery_image` v1 stores independent nai/real switches, both default off; invalid/missing/future values return both off.
