# Actionable error feedback

## Error facts and recovery

Preserve stable failure classifications and the known outcome of each operation. A rejected operation, a completed operation whose refresh failed, and an uncertain post-commit outcome require different recovery actions. Tavern read failures before the first mutation must remain uncommitted; post-commit failures retain partial-apply or unknown-outcome semantics. Review submission decodes valid business results before standard error envelopes and does not treat every 422/503 as an unknown outcome.

Autosave, review decisions, quotas, input validation, downloads, login and readiness use their existing owning error mappings. Explain the actual limit or permission, preserve unsaved input, and offer actions the producer can justify. Input diagnostics distinguish encoding, syntax, shape and resources, with safe limit/actual values. Downloads distinguish authentication, permissions, unavailable versions, throttling, temporary failures and byte-integrity failures without exposing signed URLs. Login relay failures must not be attributed to Discord without evidence. Unknown egress regions are unconfirmed. Applause and readiness logs retain the actual failure stage.

## Bounded diagnostics

Ownership rejection keeps bounded candidate names, binding state, control-record counts and matching facts; truncation and omission are explicit. Never include content, complete ledgers or credentials, or infer authority to take over or delete resources.

The existing Workshop reporter assigns one failure ID to a reported HTTP failure. `X-Workshop-Failure-Id` carries it through the client, session and shared feedback UI, including initialization, directory reads, creation, failed refreshes after successful operations and stale-data notices. Accept this header only from a current Workshop response, never an external object store. Older clients ignore it; new clients accept old responses without it. Existing status/body, HEAD, caching, authentication and retry behavior remain intact. Do not remotely report the same server failure again.

Copied summaries contain only audited failure IDs, stable codes and known operations/stages. Exclude raw messages, content, URLs, request parameters, cookies and identities. Support manual copying if clipboard access fails. A locally generated ID is not proof of delivery. Local raw exceptions stay at the existing console boundary. User cancellation, page closure and superseded requests stay quiet; actual timeouts retain diagnostics. Owning projectors classify known integrity/size errors; `UnknownFailure` is reserved for unclassified failures.

## Protocol lifecycle

The diagnostics rollout introduced host/snapshot Envelope v4, retaining host v1-v3, raw snapshot v1 and snapshot Envelope v2-v3 readers; snapshot data v3 adds bounded ownership evidence. Local Preview Worker writes v2 and reads v1/v2. Apply/detail/resolver Worker lineages remain v1. These are shipped versions: later writers and readers follow [schema evolution](../../architecture/schema-evolution.md), preserving all reachable historical bytes.

Deploy readers supporting old and new versions in Workshop before publishing Scripts writers. Old pages must refresh; rollback must retain readers for versions already emitted. Installation Ledger, signed artifacts, database migrations, authorization, CAS, quotas and durable confirmation keep their owning contracts. No second error registry, telemetry framework or recovery state machine is required.

## Verification boundary

Behavior regressions cover failure-to-action mapping, known commit outcomes, old/new decoding, matching response/report IDs, private-data exclusion and the full producer-to-UI path. Desktop/mobile rendering checks verify readable feedback and copy fallback. Local simulation is not live Tavern or production acceptance.
