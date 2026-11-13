# Registry Index v4 Lossless Compact Projection

Source ownership follows the [capability-package specification](./capability-package-boundaries.md): Domain owns wire models and deterministic encode/decode projections; Rules owns complete trust/closure judgments. The target `@daoyuan/registry` package owns the complete client session, queries, presentation, repositories, writer and metadata lifecycle. Workshop binds configured routes/runtime/provider inputs. Target ownership does not claim every source move is complete and leaves the historical bytes and deployment evidence below unchanged.

Current wire writes strict canonical v4 while retaining one Index with cardManifests/packages/openingDirectory. Internal query/composition model remains complete v3 and is never directly serialized as new wire. encodeRegistryIndexWire uniquely projects; historical v3 schema stays literal 3 rather than following writer constant. Descriptor v1, CardManifest v1, RD v2, PublicationSource v3/database/HTTP DTO are unchanged.

## Representation and ownership

| Part | Stored v4 fact | Reconstructed model |
| --- | --- | --- |
| Package | packageId | DLC/MOD type and MOD publisher ID |
| Available package | one packageRecordId | exact immutable RD/thumbnail paths |
| Release | nonempty relation maps/nonzero content counts | empty maps/zero counts/derived dependency counts |
| State/presentation | withdrawn/yanked, nonempty tags and nonnull media/avatar | available/empty tags/null values |
| Artifact/document/thumbnail | original hash/bytes; thumbnail dimensions/LQIP | fixed MIME |
| Directory | hash/bytes | content-addressed path |
| Component | ID/display/nonempty members/relations | required only core, empty containers |
| Entry | stable entry/source binding or derived source ID | kind/provenance/sourceType/default enabled |
| Source Regex | source binding/switch/full other body | matching source ID/name/enabled |

Preserve component/member/entry order and stable identity, never substitute array index. Reconstructed CardManifest v1 hash is identical. Absent optional observable hash/Regex stays absent; generated Regex remains complete, no new dictionary/reference protocol. Raw canonical schema uses no defaults/transforms; explicit defaults are accepted and writer omits them without a second zero-omission gate. Owning full domain schema verifies recovered values.

Keep hashes/lengths/counts/relations/tombstones/source and observable hashes/dimensions/LQIP. Thumbnail byteLength remains because removing would need separate publication/typed-contract change; never invent it. Keep publisher summary per package rather than speculative dictionary requiring copied-model synchronization. Shared Scripts transport extends existing membership projection without duplicating full Index semantics.

Later versions keep this compact layout. v5 adds each release's entry-content tag and counts. v6 adds `pathnameVersion: 2` to a thumbnail that is a package-shared image; v4 and v5 store no thumbnail path and their readers rebuild the release-keyed one, so they represent an Index only while every thumbnail is release-keyed. [Schema lifecycle](./schema-evolution.md) owns the current versions and down-level emission.

Unused synchronous Brotli-Q11 publication/budget computation and result fields were removed; R2 stores raw JSON and CDN negotiates compression. Real canonical object/count/edge caps remain. Verified same-process readonly data passes directly; removed WeakSet capability/typed-object hostile-getter/duplicate renewal validation is not a new public bypass. External Blob readback retains path/bytes/hash/length; Preview closure budgets remain.

## Lifecycle and deployment

Workshop publishes immutable R2 Index bound by signed descriptor and Neon frozen plan; consumers include server, old/pinned pages and independent Scripts. Read v1–v4 after original canonical identity, then normalize. Descriptor-only renewal reuses verified original bytes. Frozen plans restore matching v1/v2/v3/v4 original hash/length regardless source version; no overwrite/replan/cleanup.

Server public sections share the verified ReleaseDocument reader; bounded consumer presentation owns its separate views and retains their shipped readers.

Scripts v4 reader releases before Workshop v1–v4 reader/new writer. Pinned old generation keeps bytes; old reader encountering new current rejects and needs refreshed build/LKG under old rules. Rollback retains v4. Reader retirement requires byte/reference/TTL/cleanup/deployment proof; no proof or remote historical deletion exists.

Reader-first Preview cutover was verified on 2026-10-12: Scripts changed from v1–v3 `20261008095320-3235e52` to `20261012074351-e697504` with latest promotion/purge/readback before Workshop active version `2c65cc6b-3496-4a55-811a-e20cc6c845d4`. It used existing Registry rather than clearing/rebuilding. Production Scripts remained `20261012020121-1b9298a` and Production Workers were unchanged. This proves Preview ordering only, never Production authorization.

## Comparable payload evidence

Read-only Production generation 493 sample had 155 packages/406 releases/7 Manifests, v3 hash `8c5729da8f48a6ae3b9e383b3a4ef168caabd8cf3739431332780b60460d2aa6`. Real v4 verifier restored identical full objects and Manifest hashes; projected hash `5893170033005ccf9b921b35e135a40682a420600303c335088759747a3517d6`.

| Representation | v3 bytes | v4 bytes | Reduction |
| --- | ---: | ---: | ---: |
| Canonical | 1,702,432 | 1,289,398 | 24.26% |
| gzip 6 | 374,902 | 363,326 | 3.09% |
| gzip 9 | 368,995 | 358,031 | 2.97% |
| Brotli 4 | 188,461 | 182,311 | 3.26% |
| Brotli 11 | 156,562 | 152,092 | 2.86% |

Same Node zlib parameters/TEXT/size hint make this comparable local sample, not guaranteed CDN transfer. Only new objects shrink; old R2 occupancy does not automatically reduce. Cross-version component dictionary was rejected for new reference complexity and worse sample Brotli. Future history cleanup/loading split needs separate lifecycle/measurement decision.

Verify lossless default/identity/ordering projection, literal historical reader/frozen plan restoration (including valid v3 distinct packageRecordId that v4 cannot express), signed installation/raw byte tamper/Blob readback/query/preview caps. Historical recovery must not first call v4 encoder. Removed unused defense/compression behavior has no replacement tests; surviving external invariants do.
