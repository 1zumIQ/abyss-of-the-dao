# Registry Index v4 Lossless Compact Projection

Source ownership follows the [capability-package specification](./capability-package-boundaries.md): Domain owns wire models and deterministic encode/decode projections; Rules owns complete trust/closure judgments. The target `@daoyuan/registry` package owns the complete client session, queries, presentation, repositories, writer and metadata lifecycle. Workshop binds configured routes/runtime/provider inputs. Target ownership does not claim every source move is complete and leaves the historical bytes and deployment evidence below unchanged.

Current wire writes strict canonical v4 while retaining one Index with cardManifests/packages/openingDirectory. Internal query/composition model remains complete v3 and is never directly serialized as new wire. encodeVerifiedRegistryIndex uniquely projects; historical v3 schema stays literal 3 rather than following writer constant. Descriptor v1, CardManifest v1, RD v2, PublicationSource v3/database/HTTP DTO are unchanged.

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

Later versions keep this compact layout. v5 adds each release's entry-content tag and counts. v6 adds `pathnameVersion: 2` to a thumbnail that is a package-shared image; v4 and v5 store no thumbnail path and their readers rebuild the release-keyed one, so they represent an Index only while every thumbnail is release-keyed. Index v7 keeps those compact v1 cards and adds native single-core CardManifest v2 data. The original envelope determines the card hash. [Schema lifecycle](./schema-evolution.md) owns the current versions and down-level emission.

## Lifecycle and deployment

Workshop publishes immutable R2 Index bound by signed descriptor and Neon frozen plan; consumers include server, old/pinned pages and independent Scripts. Read v1–v4 after original canonical identity, then normalize. Descriptor-only renewal reuses verified original bytes. Frozen plans restore matching v1/v2/v3/v4 original hash/length regardless source version; no overwrite/replan/cleanup.

Server public sections and [bounded browse projections](./workshop-cache-invalidation.md#exact-release-browsing) share the verified ReleaseDocument reader. The immutable Index and document readers keep their own histories.

Scripts v4 reader releases before Workshop v1–v4 reader/new writer. Pinned old generation keeps bytes; old reader encountering new current rejects and needs refreshed build/LKG under old rules. Rollback retains v4. Reader retirement requires byte/reference/TTL/cleanup/deployment proof; no proof or remote historical deletion exists.

Verify lossless default/identity/ordering projection, literal historical reader/frozen plan restoration (including valid v3 distinct packageRecordId that v4 cannot express), signed installation/raw byte tamper/Blob readback/query/preview caps. Historical recovery must not first call v4 encoder. Removed unused defense/compression behavior has no replacement tests; surviving external invariants do.
