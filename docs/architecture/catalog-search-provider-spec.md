# Shared Catalog Search Providers and Artifacts

`@daoyuan/search` owns query processing, matching, ranking, index construction and
restoration, search document/manifest formats, resource-integrity verification,
provider caching and fallback. It never depends on Content, Data or App source.
Content owns game models, version definitions and content admission constraints.
Data extracts search fields from game records, validates project versions and
entity/index membership, calls Search to build and verify indexes, and saves the
resulting products. Search's internal format and algorithms do not import the game
version registry; the content/data integration supplies and enforces those
constraints during both generation and consumption.

Wiki owns resource URLs, HTTP delivery and configured resource readers, React/SWR
page-data integration, search controls, filtering, navigation, result presentation
and page state. Publishing converts search hits into knowledge responses, cursors
and public links, and owns their HTTP response validation and continuation
contracts. The React-free Publishing client is separate from its WebMCP UI entry.
Shared search behavior is not duplicated in either consumer.
Workshop Registry owns its pinned-Index search behavior and reuses the substring
provider without acquiring Catalog artifact/Orama/revision lineage. See
[capability boundaries](./capability-package-boundaries.md).

## Documents and ranking

One canonical domain-prefixed key is identity; do not duplicate kind/sourceId/category/href. Title/aliases/keywords/content retain owning meaning. Character projects name/aliases/faction/realm/world/body, lore title/keys/category/body, fortune name/category/effect. Owning data resolves route/filter/sourceOrder. Normalize raw/query with NFKC/trim/Unicode lowercase, preserving punctuation/diacritics/internal spaces.

Build pinyin for title/aliases/keywords, stable deduplication, one canonical pronunciation with explicit dictionary/aliases for others; content is not transliterated. Title alone produces initials and only ≥2-letter normalized query recalls initials. Compact pinyin query accepts ASCII space/apostrophe/curly apostrophe between syllables, v/ü/u:, toned letters and syllable-final 1–5 tones for complete pinyin shapes; raw query stays intact.

Hard tiers: raw exact title, raw important fields, full pinyin important fields, raw content, title initials. Orama tier/score/provider combines key hits, then shared ranking applies the supplied sourceOrder/canonical key tie-breaks before consumer pagination. Official Mandarin tokenizer/token-prefix uses threshold 0 for all query tokens, default BM25, no initial typo/infix/ngram/plugin. Official fixed Mandarin stopwords apply content only; important/pinyin fields preserve them. Raw field boosts maintain title>aliases>keywords (initial 3/2/1). Complete substring matches join same closure for compatibility; generic tiers are ordinal 0–4 and each owner defines semantics.

## Artifact and loader closure

Per sourceVersion: one Envelope v1 manifest, three scopes characters/lore/fortunes, each with Orama native snapshot and Envelope v2 legacy documents. Legacy means fallback representation, not old-schema acceptance. Shared documentSetHash binds same canonical normalized documents sorted by canonical key, excluding sourceOrder/redundant metadata. Manifest scope stores payload hashes/count/closure facts; no key list/filename/locator/byteLength. SearchRevision is full 64-lowercase SHA-256 of JCS manifest semantics excluding itself, `generatedAt` and derived locators; six payloads omit revision. Each artifact URL uses its own digest, also the basis of its ETag.

Load bounded manifest (256 KiB), verify descriptor revision/client/URL and sourceVersion, then bounded decoded payload hash. Manifest `generatedAt` remains schema-validated metadata, not a second artifact identity. A cached immutable manifest with the same source version/revision remains valid when only a later dataset timestamp changes. Legacy is at most 2 MiB; Orama at most 8 MiB; scope at most 4,096 documents. Restore pinned native format and enumerate public search hits, not private storage. The build restores each snapshot and proves it reproduces the admitted canonical documents whose documentSetHash the manifest records, so a reader that bound the payload hash to the verified manifest checks only count, hit-ID uniqueness, prefix and the exact expected-key set; it neither decodes nor re-hashes restored documents. Legacy documents are admitted once by their codec when the payload is decoded, and the closure check reuses those values. Only then publish ready.

Publishing's response/cursor resource timestamps remain a separate knowledge-continuation
contract; removing a search-artifact timestamp gate does not change those cursor
checks or the persisted manifest/document format.

Resource load is signal-free/shared by precise identity; query cancellation propagates signal.reason, generation aborts stale calls and rechecks before publish. Search owns the page's in-flight/ready provider caching by source version, revision and scope; callers provide the admitted content identity and resource reader. A server never shares a load between requests: Data builds a provider per request and keeps only settled ones, at most two, in the isolate. Primary recoverable failure makes that identity sticky degraded; explicit retry replaces instance. Unavailable is stale-resource or provider-failed. Failed loading remains retryable and never masquerades as empty success.

## Delivery and compatibility

The server gives each builtin page a verified search revision and a Dataset token for its manifest. Providers keep that pin for their lifetime so an expired session cannot invalidate a replacement provider. The browser downloads each scope and kind by the SHA-256 from the verified manifest. The Dataset header lets the route resolve retained bytes without varying the cache by the pin. An unchanged index can be reused even when a different scope or the manifest timestamp changes. The [Wiki runtime](./wiki-cloudflare-runtime.md) also retains earlier Dataset-addressed URLs.

Successful immutable resources use one-year browser and CDN caching with no-transform. Missing or expired addresses return uncached 404 or 410 responses. On a 410 the browser refreshes the page once and searches the new session. A second 410 requires a manual reload. An incompatible project document schema fails the whole resource. An incompatible native engine can use the verified fallback.

Verify deterministic generation, pinyin/raw tier recall and complete closure, tampered hash/revision/count/source keys, all budgets, sticky degradation/retry/cancellation/generation, paging tie-break, same-deployment URL/cache, and Workshop no-Artifact/no-Catalog closure. No new relevance feature is implied by adapter extraction.
