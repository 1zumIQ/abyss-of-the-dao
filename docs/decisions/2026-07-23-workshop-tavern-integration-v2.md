# ADR: Define Workshop V2 Tavern integration boundaries

> Status: Accepted
>
> Date: 2026-07-23
>
> Specification: [Tavern V2 integration](../architecture/workshop-tavern-integration-v2.md)
>
> Patch 1: [Private artifact delivery](./2026-07-24-workshop-v2-patch-1-private-artifact-delivery.md)
>
> DaoYuan card runtime proposal: [Card integration](../architecture/workshop-daoyuan-card-integration.md)
>
> Later ordinary-component membership semantics are recorded in the [local-preview ADR](./2026-07-20-workshop-local-preview-and-registry-index.md). Current durable compatibility follows [post-launch rules](./2026-08-30-workshop-post-launch-compatibility.md); historical reader support cannot be removed merely by updating repository producers.

## Context

V1 already maintains local snapshots, verified pinned Registry generations, ReleaseDocuments, solving, and unified actual/proposed diffs without modifying Tavern. V2 adds a Scripts JS-Slash-Runner controller registering `/dymod`, opening a Workshop iframe, and passively subscribing to an existing host-configured Workshop button without creating/mutating it. The existing host event label is the fixed escaped value `\u9053\u6e0a\u5de5\u574a`; this names a host contract rather than development prose.

Users manage current-character DLC/MOD/install/uninstall/switches. Package bodies enter a controlled additional book; main-book writes are limited to safely matched switches. Cross-unit/origin/realm/local-durable boundaries must preserve privacy and consistency through character changes, drift, network/script reload, and partial host API failures.

## Decision drivers

Keep private card/books/Regex on-device; constrain main-book writes and controlled ownership; reuse V1 rather than duplicate configuration; isolate Tavern capabilities/Auth credentials/artifact trust; preserve independent app delivery and real-consumer shared extraction; bind writes to reverified previews; use bounded evolving fail-closed protocols without secret/private telemetry.

## Inherited V1 invariants

Reuse `/workshop/configurations` and V1 availability/resolution. The iframe diagnoses installed yanked/withdrawn versions; users explicitly resolve anomalies; only fully checked `verdict: valid` plans commit. Targets contain only available releases of available packages. Controller validates complete declared public inputs and unchanged Tavern read sets, then executes without resolving dependencies/versions/availability. Historical exceptional identities may appear in uninstall/disable/baseline references, never target installation/enabling/candidates.

## Decision

1. Scripts controller and Workshop iframe jointly deliver V2.
2. The [capability-package target](../architecture/capability-package-boundaries.md) assigns complete interaction/planning UI and state to Previewer, Registry consumption to Registry, and bridge/controller/Host execution to Tavern Runtime. Workshop and Scripts retain their configured entrypoints and independent delivery; source extraction neither merges their release lifecycles nor grants the iframe Host write authority.
3. Package Worldbook content goes into the controlled additional book.
4. Never add/delete/rewrite main-book bodies; only safely matched enabled projections.
5. Iframe login uses shared Auth without communicating Cookie/token/account secrets.
6. Private content never reaches DaoYuan HTTP/server storage/logs/telemetry.
7. All consumer/authoring/submission/review/publication/governance surfaces work in iframe; admin documents remain anti-framed and open top-level.
8. Use declarative protocol, not fine-grained host RPC. Controller rechecks character/ownership/drift/minimal writes before apply.
9. One unique additional book per Tavern character contains complete resolved package content/order.
10. Local character/avatar identity defines the installation target. Copies/imports/new IDs get new books; in-place same-ID updates retain theirs.
11. Ownership requires both actual current-character additional binding and exactly one valid matching relation entry. Names/external caches alone confer none; missing/corrupt/mismatched/duplicate evidence fails closed.
12. Separate disabled relation and durable-ledger entries use versioned `extra.daoyuanWorkshop` envelopes. No prompt-bearing copies/LLM context. If extra round-trip/prompt isolation cannot be proved, fail closed. New controllers migrate reachable shipped durable history.
13. Strict Snapshot CAS binds complete snapshot/canonical plan identity; reread/compare before first write; drift rejects whole apply without rebase.
14. Iframe anonymously reads fixed public descriptor/Index/documents. Patch 1 obtains private exact-path GET-only short URLs after login. Controller independently validates raw artifact identity/hash/signature/ZIP/schema/caps and applies its own decoded objects.
15. No durable operation journal or automatic rollback/resume. Stop first failure. Existing installations commit ledger after other writes/readbacks; first install uses complete-book-then-bind exception. Next capture exposes partial state as drift.
16. Original V1 package/component overall switches disable members while retaining installation; re-enable resets exact defaults; upgrades preserve stable-entry switches and default new entries. Later optional-component membership amendment refines this historical component rule.
17. Any main-book projection that cannot be precisely relocated invalidates preview with `LOCAL_STATE_CHANGED` before all writes; never skip it.
18. Last-package uninstall retains bound empty book, disabled relation/ledger, installationId, and empty inventory; no unbind/delete.
19. Initial name is `DaoYuan Workshop · <full installationId>`, no character name/synchronization. Manual rename retains ownership through actual binding/relation.
20. Session pins opening/explicit-reload character. Character changes invalidate snapshots/previews but leave blocked modal open; explicit load-current discards proposed and starts fresh.
21. One host/modal/session per parent. Latest bootstrap capability generation takes over/cleans old listeners/messages/snapshots/plans; never migrate across script realms/reloads.
22. Close/cancel is allowed before first mutation. After mutation begins, disable close/Escape/backdrop until success/failure/deadline. External unload still exposes possible partial apply, never background continuation.
23. Still-valid fully reverified last-known-good generations may produce valid applied plans. Controller adds no online/current/latest judgment.
24. Do not persist/compare highest Registry generation or claim cross-session rollback/freeze protection. Generation binds exact input, not trust rank.
25. Publish small `daoyuan-workshop` bootstrap and self-contained `daoyuan-workshop-controller` through explicit Scripts releases. Default follows same-channel latest; immutable copies support release checks/diagnosis/manual promote/rollback.
26. No separate protocolVersion. New readers migrate supported shipped history; current writers emit current envelopes. Old readers need not read future data, which fails closed.
27. Capture/preview migrate ownership/ledger in memory only. User-confirmed apply writes current relation/ledger at actual business commit steps; existing ledger remains last, with first-install exception.
28. First install creates/readbacks the full content/relation/revision-1-ledger book, then binds/readbacks character. Success requires actual binding, unique matching relation, ledger, and all targets. Report orphan markers without claiming/binding/deleting them.
29. Write/readback once per resource class: character Regex, main switches, additional content/relation/ledger, then first-install binding. No enable/disable two-phase protocol.
30. Ledger v1 stores trustDomain/generation/indexSha256/planHash plus load-ordered package/version/artifact/document hashes. No bytes/signatures/expiry/paths/availability/length/highest-generation copies. Future changes follow explicit lineage.
31. Managed Regex requires both stable ledger packageId/entryId/regexId and strict scriptName marker. Stable entries retain UUID across upgrades; missing/duplicate/conflicting evidence blocks, never auto-claims/renames/deletes.
32. Per-release minimal entries follow worldbookOrder then regexOrder. Books store entryId/kind; Regex adds regexId. No body/switch/default/marker/book UID/main-projection copy.
33. Send only bounded versioned LocalSnapshot needed for V1 recognition/diff/conflicts, confined to consumer-session memory. Character locators/IDs/raw relation-ledger/snapshotHash/unrelated host fields/capabilities stay controller-private; no network/storage/error-report/telemetry. Clear on leaving consumer routes/document lifecycle; author/review/admin never receive snapshots.
34. Each supported core defines mutually conflicting original/Workshop components for the same eight legacy random-Character Regex, same core version/dependency. Publishers explicitly declare Character package dependency on Workshop implementation; resolver never scans bodies/infers it/suggests switches. Preserve assistant-controlled disabled switches; original selection restores original code without field overrides.

## Consequences

**D-001/D-002:** Full non-admin iframe surfaces retain one business implementation; ordinary principal reads use primary then embed Cookie plus per-request profile/RBAC. Cookie-less DPoP is only the registered artifact issuer, with 200 credential envelope then credential-free provider hop; HEAD is preflight only. Admin top-level/noopener links and framing headers never weaken API Auth/source checks. Controller remains final ownership/CAS/replay executor, not a second solver or public host ABI.

**D-003a through D-003e:** Each local character independently owns one complete package book. Same names/core/content cannot merge installation targets. Actual binding plus relation restores ownership after cache loss and detects bounded orphans. Empty installs retain identity/control entries. Initial random-ID names reveal no character locator; manual names are respected. A preexisting candidate name is local drift, never permission to read/overwrite it; a new preview selects a fresh candidate.

**D-004:** Relation/ledger live only in the reserved extra key, with current writers and historical migrations; invalid/future/oversized data fails without name fallback. Entries stay disabled with empty bodies/keywords, zero probability, and recursion prohibited. Supported host versions require extra round-trip and prompt-sentinel tests before any writable session. Raw private envelopes do not enter iframe/messages/HTTP/logs.

**D-005:** Domain-separated JCS SHA-256 covers the full canonical read set internally. Iframe receives opaque snapshotId, not snapshotHash. Validated canonical plans have planHash and opaque previewId; any change requires preview again. Serialize applies per installation; preflight compares character/installation/ownership/revision/Registry/snapshot/plan. One-use actionId never writes twice. Preflight cannot create host transactions; post-check races follow partial-failure policy.

**D-006:** Signed/hash/ZIP/schema/size validation protects publication mismatch and remote supply-chain tampering, not an unmodifiable local root. Same-privilege code may replace controller/verifier/keys outside the threat model. No obfuscation/self-attestation/code-signing/anti-debug hardening. Reuse pure verifier only for real consumers. Credentials/capabilities remain iframe-owned, not controller protocol. Application `120/60s` and project exact-method/IP+JA4 `50/10s`/environment emergency stops are separate; existing URLs survive until expiry. No DRM/revocation against authenticated redistribution.

**D-007/D-012a/D-012b:** No pendingOperation/before-image/shadow books/durable resume/compensation. Fixed-order writes/readbacks stop on first error with possible-partial status. Existing ledger commits last; first install creates one complete revision-1 book then final binding, no revision-0 scaffold or repeated replace. Ledger/final capture mismatch never reports success. Future capture cannot distinguish interruption/manual edits/other scripts; repair needs fresh preview/confirmation. Unbound markers are diagnostic only.

**D-013a/D-014a/D-014b:** Ledger describes exact last successful inputs rather than copying public documents. Persisted generation supports history/drift, never freshness ranking; later expiry does not erase ownership. Compatible same-version additions normalize optional fields; breaking semantics increment schema. Regex dual evidence retains UUID for stable package/entry and allocates lowercase UUIDv4 for new entries. Modified bodies retain ownership but require preview before overwrite. Minimal entry inventory identifies even missing Regex after Registry-cache loss; current snapshots/defaults own content/settings/order.

**D-015a:** Worker retains recognition/content/conflict/diff ownership. Only bounded needed fields cross realm; no raw host objects or private execution identities. Consumer lifecycle clearing prevents author/review/admin access.

**D-008a/D-008b:** Actual host switches are durable authority, defaults are for addition/new entries/reset, and ledger contains no switch snapshots. Original owner-toggle semantics reset defaults on re-enable; optional-component membership later follows its amendment. Every planned main SourceBinding must rematch or all resources remain unchanged before first write. Later API failure still may partially apply.

**D-009a/D-009b/D-009c:** CHAT_CHANGED is early notification; every request also checks locators. Switching characters permanently invalidates prior previews and requires explicit reload, which discards Worker/proposed/caches. Bootstrap uses sourceWindow.SillyTavern parser to atomically replace the one dymod registration. Host button subscriptions use getButtonEvent/eventOn; clean only owned listeners and never mutate buttons/remove external listeners. New generation cleans bridges/pre-write work, reports reload, and requires fresh session. Parent singleton is cooperative, not tamperproof. Closing before mutation aborts without writes; after mutation wait for bounded terminal state. Unload/crash can interrupt. Closing/document reload invalidates channels/snapshots/previews.

**D-010a/D-010b/D-011a:** Valid old pinned generations can be used after full session verification; required input must exist, but pure uninstall/close needs no unrelated artifacts. Controller never fetches current/rechecks availability/resolves versions. No maxAcceptedGeneration anywhere. Scripts releases include minified/unminified bootstrap/controller; bootstrap loads adjacent same-channel/same-latest-or-release path. One loaded parent instance never silently replaces its bundle; no updater/SRI/self-check/attestation.

**D-011b/D-011c:** No negotiation, historical writers, old adapters, or second protocol version. A peer unable to decode/capability-check cannot establish writable sessions and requires full Tavern reload. Transient snapshots/plans never survive reload. Read-only migration never writes; unchanged history remains untouched until confirmed business apply, retaining existing/first-install commit rules.

**D-016:** Shared protocol owns exact v5.2/v5.3 component IDs and eight source/generated pairs. Manifest catalog/binder/apply reject extra/replaced/misowned derivations. Snapshot CAS/readback binds component replacement, outside package ledger. Mixed/custom groups permit explicit repair only with eight unique observable locators/settings, represented by empty source component; missing/duplicate groups cannot apply. Character displayName must bind to signed ReleaseDocument before durable ledger/runtime characters; unchanged releases may reuse consistent names, but older missing-name ledgers require artifact reverification. randLegacy uses core/chat/floor/candidate snapshot to produce deterministic eight unique selections. Local generated EJS execution is evidence; real Prompt Inspector readback remains an explicit Scripts-release acceptance requirement.

## Rejected options

### D-001: Consumer-only iframe

Rejected: product requires all existing non-admin Workshop capabilities inside iframe, without moving author/review/publication/governance to top-level.

### D-002: Fine-grained Tavern RPC

Rejected: exposes host API as ABI and puts orchestration/ownership checks outside the local executor.

### D-003c: Ownership from names or external maps

Rejected: collisions or lost/drifted caches could claim user content.

### D-003d: Unbind and delete after last uninstall

Rejected: two nontransactional steps add orphan/stale-binding failures; retain the self-describing empty installation.

### D-003e: Character-derived names and synchronization

Rejected: identity does not depend on names, and normalization/collisions/extra rename writes add no necessary capability.

### D-004: Name reconstruction or external-only ledger

Rejected: markers cannot prove full inventory/missing resources/last plan, and external caches cannot make books self-describing after loss.

### D-005: Automatically rebase previewed plans

Rejected: changed targets would not match confirmed planHash; require new preview/confirmation.

### D-006: Trust iframe-decoded objects

Rejected: controller must bind inputs to raw signed artifacts. Direct Tavern downloads are not the default because CORS/redirect would become host prerequisites.

### D-007: Durable journal and compensation

Rejected: no host atomicity supports the added private state/migrations/shadow books/resume/rollback complexity.

### D-008a: Remember switches from before disabling

Rejected: duplicates actual/default authority and unnecessary durable schema.

### D-008b: Skip failed projections

Rejected: executed contents would differ from confirmed plan and effective state.

### D-009a: Automatically recapture on character changes

Rejected: no implicit retarget/rebase/revival; blocked modal explains interruption and requires explicit loading.

### D-009b: Multiple hosts or reload migration

Rejected: old capabilities cannot safely stand in for current ones; latest takeover/fresh capture is simpler.

### D-009c: Continue after close or cancel mutations through close

Rejected: hidden continuation or deliberate partial execution misrepresents result; wait for deadline-bound termination after first write.

### D-010a: Controller online or version judgments

Rejected: duplicates Workshop solving/availability and deviates from fixed confirmed plan.

### D-010b: Persist maximum generations

Rejected: adds durable migration/recovery policy beyond accepted freshness guarantees.

### D-011a: Default immutable controller pinning

Rejected: normal users follow established latest release; immutable copies remain for checks/manual recovery.

### D-011b: Separate protocol versions or bidirectional compatibility

Rejected: no second negotiation/state-machine/writer stack; new readers support shipped history and fail on future bytes.

### D-011c: Rewrite ledger during capture

Rejected: opening/reading configuration must not cause unpreviewed host mutations or schema-cleanup partial failures.

### D-012a: Revision-zero scaffold

Rejected: extra durable intermediate state/repeated book writes solely to force ledger literally last are unnecessary.

### D-014a: Authorize Regex by ID or marker alone

Rejected: either can be copied/corrupted/conflicted; dual evidence uses existing fields without extra metadata.

### D-015a: Send only summaries or complete host objects

Rejected: summaries duplicate V1 recognition/diff responsibilities; raw host objects disclose unrelated local data. Bounded LocalSnapshot suffices.
