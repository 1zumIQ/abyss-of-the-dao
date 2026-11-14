# ADR: Share Catalog search providers and prebuild Orama indexes

> Status: Accepted / Implemented; frozen architecture implemented.
>
> Date: 2026-07-29.
>
> Specification: [Catalog search provider](../architecture/catalog-search-provider-spec.md).
>
> Ownership amendment, 2026-10-25: [capability boundaries](../architecture/capability-package-boundaries.md) assign formats, algorithms, validation and provider cache/fallback to Search; Content/Data supply project admission and generation, Wiki owns browsing integration, and Publishing owns knowledge contracts/client/cursors. Registry retains its independent pinned-Index search behavior.
>
> Reader amendment, 2026-11-13: the build's restored-closure proof (each snapshot restores to the admitted canonical documents) and the reader's payload hash, bound to the verified manifest, replace the reader's per-document Zod decode and document-set re-hash. Readers keep format, count, hit-identity, prefix and expected-key checks; see the [stable specification](../architecture/catalog-search-provider-spec.md#artifact-and-loader-closure).
>
> Identity clarification, 2026-10-26: search artifact/cache identity excludes manifest `generatedAt`, matching the existing revision and immutable URLs. Historical initial document v1 below has been replaced by current document v2 as recorded in the [stable specification](../architecture/catalog-search-provider-spec.md); this clarification changes neither format nor knowledge-cursor timestamp checks.

## Context

Gallery and Lore loaded separate `{ id, searchText }[]` projections and performed domain filtering/ranking after closure validation. Fortune built text from on-demand descriptions through its synchronous adapter. Although all shared normalization/substring primitives, each surface owned loading, results, relevance, recovery, and state. Workshop lacked a reusable neutral provider contract.

Wiki should prefer prebuilt Orama and fall back to existing substring behavior when initialization, restoration, or querying fails. Workshop adapts only its existing public Registry substring query, without Orama or additional resources. The three historical app-local lineages recorded in [schema evolution](../architecture/schema-evolution.md) are replaced by one Catalog Search Index contract, rather than merely adding Orama calls to each page.

## Decision drivers

Share provider/result/ranking/cancellation contracts across Wiki and Workshop without forcing one engine/chain. Keep Orama internals private and substring independently usable. Unify Gallery/Lore/Fortune document schemas and artifacts while retaining capability-owned filters, navigation state and UI, with URL delivery and configured routing in Apps. Generate pinyin deterministically at build time; bound/version artifacts and fail closed. Search/Catalog packages must not depend on Next or import app source; Workshop must not consume Wiki/Catalog domain infrastructure.

## Options

### A. Keep three search implementations and add Orama to each page

Rejected: duplicates loading, fallback, cancellation, error classification, and restoration.

### B. Share the provider contract but retain three wire schemas

Rejected: retains nearly identical app-local projection contracts and does not achieve unified data ownership.

### C. Introduce a Catalog Search Index contract and shared provider pipeline

Accepted mechanism: Search owns formats, algorithms and the verified provider pipeline; Content/Data own project admission and data projection/generation. Wiki owns browsing acquisition bindings, filtering and UI; Registry owns its independent pinned-Index discovery behavior.

## Decision

### 1. Shared package boundaries

Use explicit `@daoyuan/search/{provider,ranking,query,query/pinyin,orama,substring}` subpaths and no root barrel. Provider owns requests/outcomes/fallback/cancellation; ranking owns ordinal tiers and comparator; query shares raw normalization; browser-safe pinyin query never imports `pinyin-pro`; Orama restores caller-validated artifacts; substring mechanically adapts the existing implementation without new relevance rules. The package reads no environment and depends on no Next/React/SWR/app source.

The original `@daoyuan/catalog/search` format and engine contracts now belong to Search through `/contracts`, `/resource`, `/artifacts-provider` and `/build`. Content retains project version/scope admission; Data owns game-field projection, build-only pinyin preparation and committed artifacts, invoking Search for index construction. The original delivery demonstrated real Wiki and Workshop consumers; that evidence is not a two-consumer admission requirement for current capability packages.

Search owns the artifact provider cache used by Wiki browsing and knowledge search. Its identity is runtime namespace plus `sourceVersion + searchRevision + scope`; reuse one in-flight/ready provider per identity. Identity changes release references naturally. Do not permanently cache rejected loads globally; degraded state belongs to the instance and explicit surface retry replaces it. Workshop identity is `registryGeneration + pinnedIndexIdentity`, constructed directly from the pinned in-memory Index without artifact-load cache.

Separate resource and query lifecycles. Shared bounded loading has no individual query signal; each signal cancels only its wait/result publication. Check signal/stale generation around each synchronous tier query. Cancellation/unmount/stale queries never trigger fallback. Identity change drops old references but lets bounded downloads finish; no reference counting or last-consumer cancellation in v1. Only whole-app resource teardown may abort loading. Workshop `preload()` is a no-op and has no second resource lifecycle/sticky state.

### 2. Unified search documents

```ts
type CatalogSearchDocument = {
  key: string;
  title: string;
  aliases: string[];
  keywords: string[];
  content: string;
  pinyin: string[];
  pinyinInitials: string;
};
```

Keys are `character:{id}`, `lore:{id}`, or `fortune:{id}`. Scope decoding validates its canonical prefix. Providers, expected keys, and joins use that key alone; no duplicate numeric source ID or kind discriminator. Do not invent business fields or arbitrary extension bags. Documents have no `href`/category; surfaces derive navigation/filtering from same-version authoritative data, placing searchable category names in keywords if needed.

### 3. Provider contract

The neutral runtime is generic over key/provider names; Catalog specializes providers to `orama | substring` and Workshop defines its own mapping. Hits expose `{ key, matchTier, score, provider }`, not page objects. `SearchMatchTier` is finite integer `0 | 1 | 2 | 3 | 4`; reject negatives/fractions/NaN. Compare ascending tier, then descending score. Generic ranking assigns no domain labels. Catalog maps titleExact/important/pinyin/content/pinyinInitials to 0/1/2/3/4; Workshop defines independent semantics in its own contract. Tier changes update `rankingFingerprint` and `searchRevision`.

`SearchProvider` exposes `preload(): void` and `search(query: string, signal: AbortSignal): Promise<SearchOutcome>`. A success has one provider and readonly hits; every hit provider must match the outcome. Unavailable reasons are only `stale-resource | provider-failed`; do not expose stages, exceptions, failed provider, or recoverable booleans.

Catalog uses Orama primary and substring fallback with these invariants:

- Zero primary hits is success, never fallback.
- Only initialization/artifact-validation/restoration/query failure permits fallback. Successful fallback identifies substring explicitly.
- First degradable failure makes the identity's instance sticky degraded; later queries use substring and share its on-demand artifact load. Only explicit surface retry replaces the cache entry/retries primary. No automatic circuit recovery/backoff/timers.
- Aborted queries reject with the unchanged `signal.reason`; no cancelled outcome. Generation changes abort previous calls, tiers check signals, and composition rechecks generation before publishing. Cancellation is not an error/fallback/degradation and cannot poison/cancel shared loading.
- `stale-resource` means the current deployment no longer serves the identity, forbids fallback, and offers manual hard reload. `provider-failed` means both paths unavailable and uses existing surface retry. Adapter logs own detailed diagnostics.
- Providers return complete recall and tier/score relevance. Surfaces apply same-version `sourceOrder`, then canonical key tie-break, domain/user filters, and pagination. Do not apply domain order or top-k prematurely.
- Wiki features own loading/error/retry UI, character filters, Lore grouping, Fortune categories and favorites; Registry owns its equivalent discovery surface. Search itself renders no UI. Apps supply route and provider configuration.

Search owns artifact identity verification and provider caching by runtime namespace, source version, revision and scope. Consumers supply resource acquisition and admitted content facts; Apps own resource URLs, configured origins and HTTP delivery. No generic reference counter or `dispose()` contract is added.

### 4. Prebuilt Orama and pinyin

Build indexes deterministically; browsers fetch/verify/restore rather than traverse all content on first query. Build-only `pinyin-pro` produces toneless full pinyin from title/aliases/keywords, and initials from title only. Content remains searchable as original text without a pinyin copy; explicit keywords cover proper terms. Use one deterministic reading per word, with repository dictionaries/aliases/keywords for additional readings rather than expanding every polyphonic option. Dictionary/parameters/Orama schema enter fingerprints.

Raw indexed text/query share `NFKC -> trim -> Unicode lowercase`, preserving punctuation, diacritics, and internal whitespace. Preserve user's input. Remove empty normalized aliases/keywords and deduplicate stably. Pinyin arrays are separately generated in title→aliases→keywords order and deduplicated, not concatenated; initials remain one title-derived string.

Derived pinyin query normalization preserves the raw branch and only treats compatible whole-query pinyin inputs specially. NFKC/lowercase supports fullwidth Latin input. ASCII apostrophe and curly apostrophe between Latin letters, plus ASCII spaces, are optional syllable separators; `xi an`, `xi'an`, and `xian` share the compact form. Canonical umlaut encoding is lowercase ASCII `v`; accept `ü`, `v`, and `u:` as equivalent without converting ordinary `u`. Remove tone diacritics and syllable-ending digits 1–5 only for complete pinyin-shaped input (`lǜ`, `lv4`, and `lu:4` become `lv`), never arbitrary numbers in mixed text. Initials participate only with at least two normalized Latin letters.

Orama's hard tier order is raw exact title, raw important fields, full pinyin important fields, raw content, title initials. Scores/boosts only sort within tiers. Query fields by tier, merge by key, retain best tier, and promote exact normalized full-title equality after important-field recall without another title map or private document-store access. Initial raw boosts are title 3, aliases 2, keywords 1; the public contract promises their order, not values. Values enter ranking fingerprints/revision.

Use default BM25, no QPS/PT15 plugin, and disable typo tolerance in v1. Fuzzy changes require real missed-query examples and a fixed evaluation set. Use official Mandarin token/prefix recall, no arbitrary infix/ngram fields; interior substring matching is not a primary guarantee. Every query specifies `threshold: 0` so all tokenizer-produced tokens match together in at least one queried field, and `limit: documentCount` so defaults cannot truncate to ten before filtering/tie-break/pagination.

A thin tokenizer wrapper uses `prop`: official fixed-version `@orama/stopwords/mandarin` applies only to content; title/aliases/keywords retain stopwords; pinyin/initials use no Mandarin stopwords. Do not copy/customize the list. Strategy, stopword set, dependency versions, schema/engine/ranking enter fingerprints and revision.

Substring preserves each surface's existing normalize/match/priority/query semantics and only adapts hits/priorities/order. It adds no pinyin, BM25, boosts, typo tolerance, relevance model, or mandatory coverage of every Orama tier. Future truncation needs measured scale evidence and a contract change; any opaque source ordinal remains uninterpreted by the provider.

### 5. Contracts and artifacts

`CatalogSearchManifest` Envelope v1 binds schema/document format, source version/deterministic `generatedAt`, scopes, engine/persistence versions, Orama schema/tokenizer/ranking fingerprints, counts/document-set hashes, payload SHA-256, and closure revision. Decode project descriptors/documents from `unknown` with Zod; third-party snapshots require version/hash/bounds/restored-closure proof, never a type assertion.

Three legacy payloads use `CatalogSearchDocuments` Envelope v1 with data `sourceVersion + generatedAt + scope + documentSetHash + documents`. Orama keeps native persistence JSON, without a project Envelope or duplicate project metadata. Neither payload contains `searchRevision` because revision includes its own hash. These initial readers accept v1 only; unknown future project versions fail closed under this recorded lineage.

Domain identity stays `key`; build adapters mechanically rename it to native Orama `id`, with no custom identity component or duplicate key/id. Restoration requires unique hit IDs matching raw document IDs, then reconstructs `key: hit.id`, removes `id`, and validates domain schema/prefix/expected keys/hash. Mapping enters fingerprints.

Writer/browser share unique `CATALOG_SEARCH_FORMAT`. Before primary restoration compare engine/persistence versions and `oramaSchemaFingerprint`, tokenizer, and ranking exactly. Orama-specific mismatch may degrade to same-revision legacy; incompatible `documentSchemaVersion` makes legacy unsafe too and yields provider-failed. No version negotiation or best-effort recovery. Manifest does not store all keys; the caller supplies authoritative same-version `expectedKeys` and restored/legacy keys must match exactly, without duplicate/missing/extra members.

### 6. Physical index topology

Each version has one Manifest and characters/lore/fortunes Orama/legacy pairs under `generated/catalog/{version}/search/`. Public URLs are:

```text
/api/v1/catalog/{version}/search/manifest.{searchRevision}.json
/api/v1/catalog/{version}/search/{characters|lore|fortunes}.{orama|legacy}.{searchRevision}.json
```

Data generates client-safe `sourceVersion -> searchRevision` metadata carried by Wiki's client bundle; static scope/version derive the Manifest URL. No RSC expansion, latest endpoint, or runtime discovery. Metadata, consumer, routes, and seven resources switch atomically in one deployment. Old bundles carry old revision and can use a complete immutable cached closure; a miss reaching the new deployment gets `410`.

All seven URLs share the full 64-lowercase-hex closure revision; Manifest stores `sha256:<hex>`. This is not an individual file hash. Each payload and response has its own SHA-256/strong `"sha256:<payloadHex>"` ETag. Readers bound decoded bodies and verify hash before legacy decoding or Orama restoration, without reading/comparing Content-Length.

Successful responses use one-year browser/CDN `immutable, no-transform`, individual strong ETags, and no stale-while-revalidate. Valid noncurrent revision returns `410 Gone`, no-store, classified stale-resource with no legacy request; surface offers manual hard reload without automatic loops/current-revision headers. Malformed revisions/unknown versions return `404`, no-store.

`SearchRevisionDescriptor` is Manifest Envelope v1 without `data.searchRevision` or `data.generatedAt`; fixed `scopes.characters/lore/fortunes` and `artifacts.orama/legacy` are canonical slots. Share the codec/constructor, not a duplicate field list. Deterministically serialize six payloads/hash each, form the descriptor, RFC 8785 JCS/hash it, and insert revision into final Manifest. Do not feed final Manifest bytes or derived locators back into the hash. Equal descriptors yield equal revisions even when generated timestamp metadata differs; payload or hashed Manifest semantics change revision.

Shared source/format/revision/fingerprint fields occur once at Manifest root; each scope stores count/document-set hash and two payload hashes. Source version must match the admitted surface identity. Deterministic source timestamp/`SOURCE_DATE_EPOCH` `generatedAt` remains schema-validated metadata, never current build time, and is excluded from artifact/revision identity; a timestamp-only update must not invalidate cached verified bytes at the same immutable URL. Manifest stores no locators/filenames; Wiki owns URL derivation from version/scope/kind/revision. A scope content change alters its hash and the global revision; scopes retain independent closure/cache identities.

Each surface loads its own scope. Future cross-scope search may load several from one Manifest; v1 has no fourth aggregate snapshot or unnecessary other-domain download. Primary snapshots load normally; legacy loads only after a degradable failure, never on zero hits/cancellation/stale results. Both bind the same scope document-set hash and cannot mix version/scope/hash.

Normalize fields, remove empties/stably deduplicate arrays, reject duplicate keys, sort documents by canonical-key ASCII, and JCS/hash the whole array to produce `sha256:<hex>` documentSetHash. Array element order remains first occurrence. The same array feeds both payloads; hash excludes repeated metadata, sourceOrder, and scope identity.

Read/bound Manifest, reconstruct descriptor and verify revision against bundle/URL, and compare source identity. Bound/hash payloads. Legacy checks its identity/scope/hash. Restore Orama and enumerate raw documents through its public search API with `limit: documentCount`; validate Zod schema, count, uniqueness/prefix, hash, and exact expected-key closure, without private document-store access.

UTF-8 decoded-body limits are 256 KiB Manifest, 2 MiB legacy, 8 MiB Orama, and 4,096 documents/scope. Writer overrun fails build; reader overrun rejects the resource. Load only the current scope. Measure real Chromium restoration/heap before freezing performance budgets; no invented time/memory thresholds.

### 7. Workshop consumer boundaries

Workshop consumes only generic provider/ranking/substring entries. It imports no Orama/Catalog versioned artifacts, Manifest, or domain constants and adds no search lineage. Its provider queries the same already verified/pinned Registry Index, excludes withdrawn/undiscoverable entries under existing Registry policy, and returns only packages discoverable in that pinned closure. No artifact/locator/Manifest/revision or RegistrySnapshot/Index/publication wire change.

The first real consumer is the public Registry directory, preserving SSR, URL query, type filters, pagination, and no-JavaScript forms. Browser search calls the existing substring query through the shared contract. Authoring relation-target search retains its database/permission boundary in this slice.

## Consequences

Wiki and Workshop genuinely consume the neutral Search package, while Catalog remains domain-specific. Catalog Data deterministically generates unified documents/pinyin/Orama; consuming/generating workspaces declare dependencies through root pnpm catalog versions. Apps retain URLs/UI/modal/filter/order. Format evolution uses versioned fail-closed codecs.

Gallery/Lore old search APIs and new resources switched atomically in the same deployment without cross-deployment compatibility; Fortune descriptions remain for detail rendering. Old cached clients may continue only through complete immutable old closures, as specified above.

## Decision log

| ID | Status | Decision |
| --- | --- | --- |
| D-001 | Accepted, revised | Generic runtime in Search; Catalog codecs in Catalog |
| D-002 | Accepted | Wiki and Workshop are real production consumers |
| D-003 | Accepted | Unified document schema/projection/index contract |
| D-004 | Accepted | One Manifest and three scopes per version |
| D-005 | Accepted | Primary/legacy pairs bind one document-set identity |
| D-006 | Accepted, revised | Generic runtime; Workshop adapts Registry substring only |
| D-007 | Accepted, refined | Pinyin important fields, initials title only, no content transliteration |
| D-008 | Accepted | One canonical reading; explicit additional readings |
| D-009 | Accepted | Optional ASCII apostrophe in derived pinyin |
| D-010 | Accepted | Pure-pinyin spaces share separator semantics; preserve raw query |
| D-011 | Accepted | Canonical v; accept umlaut/u-colon without changing ordinary u |
| D-012 | Accepted | Remove tones only for complete pinyin-shaped input |
| D-013 | Accepted | NFKC/lowercase and between-letter curly apostrophes |
| D-014 | Accepted, refined | Five hard domain tiers |
| D-015 | Accepted | Provider tier/score then surface order/key, then paginate |
| D-016 | Accepted | Search runtime; Catalog Data build-only pinyin/artifacts |
| D-017 | Accepted, revised | Seven flat revisioned URLs, no latest |
| D-018 | Accepted, revised | Full SHA-256 closure revision, independent payload ETags |
| D-019 | Accepted | Atomic resources/routes/consumers deployment |
| D-020 | Accepted | JCS descriptor hash excludes itself/derived locators |
| D-021 | Accepted | Noncurrent revision 410/no-store/manual reload/no fallback |
| D-022 | Accepted | Fixed body/count limits; measured performance budgets |
| D-023 | Accepted | No document href; authoritative navigation join |
| D-024 | Accepted | External expectedKeys rather than Manifest key list |
| D-025 | Accepted | No category field; keywords versus domain filters |
| D-026 | Accepted | Canonical key alone, no numeric sourceId |
| D-027 | Accepted | No kind discriminator; validate scope prefix |
| D-028 | Accepted | Initials require two Latin letters |
| D-029 | Accepted | Title-only initials |
| D-030 | Accepted | Stable per-item pinyin array |
| D-031 | Accepted | Shared raw normalization preserves punctuation/diacritics/whitespace |
| D-032 | Accepted | Typo tolerance off pending evaluation evidence |
| D-033 | Accepted | Official Mandarin token/prefix recall, no infix/ngram |
| D-034 | Accepted | Default BM25, no QPS/PT15 |
| D-035 | Accepted, refined | Stopwords for content only |
| D-036 | Accepted | Fixed official stopwords, no copied/custom list |
| D-037 | Accepted | Field-aware tokenizer and post-recall exact-title promotion |
| D-038 | Accepted | Tier queries merged by key, score/boost within tier |
| D-039 | Accepted | Initial boosts 3/2/1; public ordered relationship only |
| D-040 | Accepted | Mechanical existing substring adapter |
| D-041 | Amended | Search-owned provider cache keyed by runtime namespace/source version/revision/scope; content/data/App integration supplies admission and resource acquisition |
| D-042 | Accepted | Separate shared load/query cancellation |
| D-043 | Accepted | Sticky degradation; explicit retry replaces instance |
| D-044 | Accepted | Only stale-resource/provider-failed unavailable reasons |
| D-045 | Accepted | Neutral ordinal tiers, domain-specific names |
| D-046 | Accepted | Abort rejection preserves reason; generation recheck |
| D-047 | Accepted | No-argument preload, no public loader/dispose |
| D-048 | Accepted, evolved | Manifest v1 and current documents v2; native Orama persistence |
| D-049 | Accepted | One-year immutable/no-transform; failures no-store |
| D-050 | Accepted, refined | Bundle revision metadata without RSC/latest discovery |
| D-051 | Accepted, corrected | Workshop has no Orama or new search/Registry wire |
| D-052 | Accepted | Derive URLs in Wiki, no Manifest locator |
| D-053 | Accepted | Shared fields once at Manifest root |
| D-054 | Accepted | Canonical-key-sorted normalized JCS document hash |
| D-055 | Amended | Same sourceVersion/revision closure; deterministic generatedAt is metadata, not cache/admission identity |
| D-056 | Accepted | No payload revision; verify restored public documents |
| D-057 | Accepted, refined | Mechanical key/native-id mapping, no duplicate identity |
| D-058 | Amended | Descriptor excludes revision and generatedAt metadata |
| D-059 | Accepted | Shared format; engine mismatch degrades, document mismatch fails |
| D-060 | Accepted, simplified | No byteLength/Content-Length comparison, only bounded bodies/hash |
