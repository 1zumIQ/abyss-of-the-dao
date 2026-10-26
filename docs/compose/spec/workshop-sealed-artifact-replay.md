# Workshop sealed artifact replay

Source ownership follows the [capability-package specification](../../architecture/capability-package-boundaries.md): Domain owns deterministic compilation/archive/replay construction, Rules owns complete verification, and Publication owns execution/recovery and frozen-build/object repositories. Review owns approval/start orchestration. Database owns the shared schema and transaction/fencing mechanisms; the App binds configured signers/providers/entrypoints. These target boundaries neither change historical bytes nor claim completed extraction.

## Authority and replay

A verified sealed build is the authority for exact replay. Reconstruct the original Manifest v1 or v2 and deterministic ZIP bytes, preserve signatures and all persisted build/object identities, and verify the complete result before any Blob write. Retain the verified-artifact fast path. Missing, inconsistent or unsupported evidence fails closed; retries never replace a sealed build or resolve a historical private signing key merely to reuse a stored signature.

A historical compiler profile v1 includes both Manifest v1 and v2 output. A sealed manifest therefore takes precedence over preset presence or profile inference. For unsealed historical execution, choose output using the hash-verified original SubmissionContent envelope version. Preserve raw nested envelopes because immutable hashes may include additive fields discarded by normalization. Historical v1 output must not silently discard opening presets.

## Version lifecycle

New approvals select compiler profile v2 in Plan v2. Build v3 admits original Plan v1/v2; PackageRelease v3 admits original Build v1/v2/v3. Retain all shipped schemas and raw nested discriminators. Two JSON-version CHECK constraints evolve through an appended forward migration accepting supersets; historical SQL and rows remain immutable. See [schema evolution](../../architecture/schema-evolution.md).

Compilation, file closure, canonical encoding and deterministic ZIP assembly retain one owner. Version differences belong to narrow payload/replay selection. Keep the ZIP profile unchanged while serialization is unchanged, and preserve publication fences, cleanup and authorization.

## Verification boundary

Historical sealed-but-unuploaded Manifest v1 and legacy-profile Manifest v2 must resume with identical bytes and identities under a new execution fence. Independently sourced historical ZIP goldens prove byte identity. Also verify unsealed historical selection, current profile selection/rejection, verified fast paths and tampered evidence rejection before writes. Migration checks verify only the intended constraint expansion.
