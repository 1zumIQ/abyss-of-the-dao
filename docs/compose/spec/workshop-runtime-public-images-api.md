# Workshop runtime and public images

## Content flow

| Content | `.dymod` | Registry ReleaseDocument | Tavern plan and host |
| --- | --- | --- | --- |
| Worldbook | Entry JSON | Full entry | Managed worldbook entry |
| Character | Character entry | Full entry | Worldbook projection and display-name inventory; no separate character-card import |
| Regex | Entry JSON | Full entry | Character Regex or reviewed builtin replacement |
| CSS | Archive CSS | Styles | No installation |
| Images | External content-addressed Blob mapping | Asset metadata | Artifact/Character closure only; no CSS-resource installation |
| JavaScript files | Rejected | Absent | Absent |

The ZIP whitelist retains Worldbook, Character, Regex, README and CSS payloads. Controllers execute only declared plan resources and never derive writes from styles, assets, README or undeclared files.

## Runtime and public facade

`window.__DaoyuanWorkshopRuntime__` is the frozen internal singleton owning host lifecycle and character randomization. Generated v5.2/v5.3 Character Regex reads its `characters.randLegacy` path. Legacy `window.DaoYuanWorkshop`/`window.workshop` aliases are absent. Current external callers use the frozen `window.DaoyuanWorkshopAPI` three-method facade documented in [the API guide](../../guides/daoyuan-workshop-api.md); internal lifecycle/random/bridge/write state is not public.

Check ownership of runtime and API before installation and never overwrite foreign values. Reruns and disposal obey [runtime upgrade](./workshop-tavern-runtime-upgrade.md), preserving parent-visible ownership until mutations settle. CardManifest's EJS builder is the sole generated-runtime-path writer.

## Images and ledger

`getImages()` projects upstream ImageIndex schema v2 format without reading upstream `images.json`. The sole source is verified, currently installed and enabled Workshop Character inventory. Primary portraits use theme `default`; variants use stable variant ID with author label as comment and empty tags. Match pinned Registry ReleaseDocument paths exactly to signed manifest Blob URLs. Exclude CSS-only and unreferenced assets.

Plans carry only referenced `assetId -> URL` mappings and ordered asset/theme/comment references. Artifact verification closes plan, release and manifest before compact metadata reaches the ledger. The image-metadata rollout introduced ledger data schema v2, retaining v1 readers with missing images represented as unknown. Incomplete same-release metadata must force artifact transfer; a successful normal apply lazily writes current metadata. Retain later envelope evolution and shipped readers under [schema evolution](../../architecture/schema-evolution.md).

Host refresh atomically derives random candidates and image/entry snapshots from one scan after bootstrap, character change and terminal apply. Merge same-name entities in stable package/release/entry order and deduplicate full image records; deeply freeze results. Pending/invalid/empty/read-failed states never return stale images. Current public empty/invalid/read/stale errors follow the API guide.

Verify exact image closure, missing historical metadata transfer, foreign ownership, stale/uninstall/reinstall behavior, active/disabled entities and generated deterministic random semantics. Public reads add no Registry polling, remote writes or second image schema.
