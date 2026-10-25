# Shared Catalog Search Providers and Artifacts

`@daoyuan/search` owns generic provider/fallback/ranking/query/substring/Orama runtime; Content owns Catalog document/manifest/byte-verifier contracts; Data owns deterministic build projection/pinyin/Orama persistence. The target `@daoyuan/catalog-browser` capability owns catalog resource acquisition/cache state, search interaction, filtering/paging/navigation behavior, feature UI and tests together with the rest of catalog browsing. It consumes Content definitions, Data readers and Search without moving generated-data access into Content. This target package is not implemented by this document.

Wiki retains configured HTTP routes, origin and cache-header/provider bindings and page composition. These bindings supply the catalog capability rather than own a second search controller. Workshop Registry owns its pinned-Index search behavior and reuses only the generic substring provider, with no Catalog artifact/Orama/revision lineage. See [capability boundaries](./capability-package-boundaries.md).

## Documents and ranking

One canonical domain-prefixed key is identity; do not duplicate kind/sourceId/category/href. Title/aliases/keywords/content retain owning meaning. Character projects name/aliases/faction/realm/world/body, lore title/keys/category/body, fortune name/category/effect. Owning data resolves route/filter/sourceOrder. Normalize raw/query with NFKC/trim/Unicode lowercase, preserving punctuation/diacritics/internal spaces.

Build pinyin for title/aliases/keywords, stable deduplication, one canonical pronunciation with explicit dictionary/aliases for others; content is not transliterated. Title alone produces initials and only ≥2-letter normalized query recalls initials. Compact pinyin query accepts ASCII space/apostrophe/curly apostrophe between syllables, v/ü/u:, toned letters and syllable-final 1–5 tones for complete pinyin shapes; raw query stays intact.

Hard tiers: raw exact title, raw important fields, full pinyin important fields, raw content, title initials. Orama tier/score/provider combines key hits, then the catalog capability applies sourceOrder/canonical key tie-breaks before pagination. Official Mandarin tokenizer/token-prefix uses threshold 0 for all query tokens, default BM25, no initial typo/infix/ngram/plugin. Official fixed Mandarin stopwords apply content only; important/pinyin fields preserve them. Raw field boosts maintain title>aliases>keywords (initial 3/2/1). Complete substring matches join same closure for compatibility; generic tiers are ordinal 0–4 and each owner defines semantics.

## Artifact and loader closure

Per sourceVersion: one Envelope v1 manifest, three scopes characters/lore/fortunes, each with Orama native snapshot and Envelope v2 legacy documents. Legacy means fallback representation, not old-schema acceptance. Shared documentSetHash binds same canonical normalized documents sorted by canonical key, excluding sourceOrder/redundant metadata. Manifest scope stores payload hashes/count/closure facts; no key list/filename/locator/byteLength. SearchRevision is full 64-lowercase SHA-256 of JCS manifest semantics excluding itself/derived locators; six payloads omit revision. Seven fixed revisioned URLs derive from version/scope/kind/revision and use their own payload ETag.

Load bounded manifest (256 KiB), verify descriptor revision/client/URL, sourceVersion/generatedAt, then bounded decoded payload hash. Legacy is at most 2 MiB; Orama at most 8 MiB; scope at most 4,096 documents. Restore pinned native format and enumerate public search hits, not private storage. Validate owning Zod documents/count/key uniqueness/prefix/documentSetHash and exact expected-key set. Only then publish ready. Decode each restored document once at that boundary; key-closure checks and canonical hash ordering operate on those decoded values without repeating field validation or sorting merely to check membership.

Resource load is signal-free/shared by precise identity; query cancellation propagates signal.reason, generation aborts stale calls and rechecks before publish. Cache in-flight/ready in the owning capability session, scoped by the App composition, not a global singleton. Primary recoverable failure makes that identity sticky degraded; explicit retry replaces instance. Unavailable is stale-resource or provider-failed. Failed loading remains retryable and never masquerades as empty success.

## Delivery and compatibility

Manifest, payloads, routes and consumers are full deployment-local atomic closure, current-only with no old search reader/latest discovery/RSC expansion. Client-safe version→revision metadata ships with page/routes. Wrong legal deployment revision returns 410/no-store and manual hard reload, never legacy fallback. Successful revisioned payload uses one-year browser/CDN immutable/no-transform; 404/410 no-store. Incompatible project document schema fails whole resource; incompatible native engine can use verified fallback.

Verify deterministic generation, pinyin/raw tier recall and complete closure, tampered hash/revision/count/source keys, all budgets, sticky degradation/retry/cancellation/generation, paging tie-break, same-deployment URL/cache, and Workshop no-Artifact/no-Catalog closure. No new relevance feature is implied by adapter extraction.
