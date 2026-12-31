# Catalog generated artifact lifecycle

## Contract

### [S2.1] Classify lifecycle before adding compatibility

Every versioned JSON boundary remains decoded from `unknown`, emits only its current schema and
fails closed on malformed, older or unknown-future versions. A `schemaVersion` remains useful for
validating the current shape and diagnosing stale or mismatched bytes; it does not by itself imply
that the current reader must migrate historical schemas.

A historical reader is required only when old bytes can legitimately reach a new reader because
the producer, storage or consumer has an independent lifecycle. This includes browser
`localStorage`/`sessionStorage`, databases and Redis/runtime caches, mutable stable remote keys,
rolling or mixed-version deployments, independently published public/signed protocols, and user
or operator state that is not atomically regenerated. Their existing compatibility readers are
not changed by this feature.

A boundary is current-only when its writer, complete byte set, reference/index closure and reader
are regenerated from the same checkout and switched as one release, with no supported path that
feeds an earlier artifact to the new reader. Recovery from stale bytes is regeneration or a
failed-closed response, not in-process migration. A proposal to add a historical reader must first
document the concrete mixed-lifecycle path and retention window. Current-only is not a rollback
protocol: if an artifact moves to a mutable key, staged rollout or independent consumer, reclassify
its lifecycle and design reader-first deployment, dual writing, a new keyspace or a bounded
historical-reader window from evidence.

### [S2.2] Catalog generated artifacts use current-only codecs

Data's Dataset index, Character, Lore index/file, Fortune index and Changelog codecs accept
only their existing current schema versions. The checked-in generated tree is rebuilt completely
by the owning build and consumed by same-checkout Data, Wiki and Scripts code. The dead
v1-v4 schemas and migrations are removed, including the shared Character v4 portrait migration
once it has no current consumer.

This holds only for the copies a build compiles in. The same named resources published to KV as
Wiki Datasets have an independent lifecycle under [S2.1]: a new version is released
[reader first](../../operations/wiki-datasets.md#publication).

Unified Catalog Search documents likewise accept only the existing current Envelope v2. Its
current `.legacy.json` substring-search artifact, manifest reference, fallback behavior and
same-revision checks remain intact: `legacy` names a current search implementation, not a schema
compatibility path.

The Image Asset Manifest keeps its current v6 schema and exact R2 object/usage integrity checks but
does not decode v5. The tracked manifest is the current checkout's build-maintenance state; old
branches retain their matching reader and manifest, while a schema change is applied by an
explicit current-state regeneration/synchronization operation. Existing immutable R2 objects do
not require retaining an obsolete manifest representation.

### [S2.3] Wiki content-addressed projections use current-only codecs

Wiki Modal Character assets accept only the existing v3 Envelope and Modal Links assets accept
only the existing v2 Envelope. A sync deletes and regenerates the complete asset body and manifest
closure; the current manifest names content-hashed current assets. An old page either reads its old
immutable bytes with its old bundle or receives a missing-resource response, so a new bundle's
v1/v2 migration cannot provide deployment compatibility.

Current byte limits, strict Zod decoding, source-version checks, content-digest identity, route
availability and manifest closure validation remain unchanged. Fortune descriptions stay on their
current schema and revision-pinned HTTP contract; they have no historical reader to remove.

### [S2.4] Rules, records and regression boundaries stay truthful

Project rules and schema-evolution architecture documentation define the lifecycle classification
above and list current-only Catalog generated artifacts separately from genuinely compatible
state. Current ADRs/specifications are amended where they promise obsolete readers. Tests prove
current round trips, malformed and non-current version rejection, identity/closure invariants and
the retained current search fallback; tests whose only contract was successful obsolete migration
are replaced with current-only boundary behavior.
