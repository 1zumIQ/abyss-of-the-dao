# ADR: Use capability-driven Auth plans and one flow coordinator

> Status: Accepted; both milestones and the first Wiki applause DPoP consumer were implemented.
>
> Date: 2026-07-23
>
> Authority: [Discord Auth specification](../architecture/discord-auth-spec.md)
>
> Scope: Wiki, Workshop, Scripts/TauriTavern host adapters, `@daoyuan/auth`
>
> Ownership amendment, 2026-10-25: the [capability-package specification](../architecture/capability-package-boundaries.md) assigns complete Auth implementation and repositories to explicit package entries. Wiki remains the exclusive deployed issuer; changing source ownership does not grant issuer authority to Workshop or claim that extraction is complete.
>
> Navigation amendment, 2026-12-24 (#1456): the popup below is superseded. See [the amendment](#amendment-navigation-by-document-lifetime).

## Context

Top-level/iframe/Storage Access/popup/Tauri/external-attempt/Partitioned-Cookie paths mixed independent dimensions: surface, authorization navigation, credential transport, and probe/authorize/wait/install/verify/cancel lifecycle. Duplicated state machines obscured cancellation, deadlines, stale results, and distinctions among network, Cookie, OAuth, and session failures.

Workshop high-risk authoring/private/submission/review/publication/role/admin APIs may use an embed Cookie that actually round-trips, followed by profile/RBAC; they never accept user Bearer/DPoP. Admin documents require top-level opening. Public Registry stays anonymous. Explicit low/medium-risk consumers may use DPoP when Cookies cannot return; the original allowlist contained Wiki applause, with Patch 1 targeting `workshop.artifact-download.v1` only. It returns a canonical 200 capability envelope for an installable published artifact, then a separate credential-free Blob request.

A round-trip probe proves neither CHIPS isolation nor parent identity. The product accepts ordinary third-party Cookie behavior and arbitrary-parent clickjacking/overlay/input/host control for authoring/review/publication, without parent allowlists/attestation. Admin documents independently prohibit framing. Logout cannot enumerate other CHIPS partitions; inaccessible Tavern sessions may retain even admin permissions until fixed 30-day expiry. This stateless tradeoff is explicit.

UA/version/native settings assist diagnostics but do not prove runtime capabilities.

## Considered options

### 1. Add branches to AuthProvider

Rejected: duplicates lifecycle and allows one transport's failure to trigger another.

### 2. Rewrite all authentication

Rejected: simultaneous protocol/state/UI changes would discard proven OAuth state, PKCE, Cookie, popup, external-attempt, and error boundaries.

### 3. Enumerate omniscient platform strategies

Rejected: versions are diagnostic/test inputs, not capability evidence.

### 4. Use pure planning, one coordinator, and small adapters

Accepted: probe unprivileged capabilities, choose transport before authorization, and execute through one lifecycle.

## Decision

### 1. Separate only three responsibilities

`AuthPlanPolicy` is pure over surface/risk/capabilities. `AuthFlowCoordinator` owns stages/cancellation/deadlines/stale results. Narrow adapters own probing/navigation/credential installation, never global UI. The Auth specification alone owns executable types/failures/exact route matrices.

The original two same-origin clients established real reuse for `@daoyuan/auth/browser`; consumer count is not the current admission rule. Its direction remains configured client integration -> one public facade -> coordinator/pure policy -> narrow browser/Wiki-HTTP/host ports -> contracts. The facade exports immutable state/results and minimal ports; internal policy/coordinator/presenter/default adapters/transitions stay cohesive. Core reads no React/Next/UA/Cookie/Redis/Workshop database. Wrappers do not reimplement lifecycle, errors/copy/recovery, bootstrap, or confirmation.

Cookie plans have no consumer policy; DPoP plans require a server-registry-derived `ConsumerPolicyId`, never an arbitrary string. Planning precedes key creation, so `jkt` belongs to runtime adapter/attempt binding. Redirect/opener/BroadcastChannel/external polling are result-delivery mechanisms owned by navigation adapters, not fallback policies.

### 2. Choose transport before OAuth

Verify existing credentials first; a valid session skips probing. A new explicit login with unavailable credentials runs a short unauthenticated/unprivileged Cookie round-trip probe. Do not cache capabilities in browser/server storage or globals; deduplicate only the current active generation and discard results when it ends.

Only a valid current envelope explicitly confirming no Cookie return, or a precisely validated official host report, yields `capability-unavailable` and permits another authorized transport. Network/deadline/5xx/non-JSON/invalid-or-future-schema/400/401/403/other failures retain exact stage/reason and stop before OAuth. `unknown` is not a visible error code. Retry only the failed network stage; security/OAuth/source/schema errors fail. Never exchange Cookie/DPoP after OAuth begins or after credential installation/verification failure.

A DPoP adapter creates a nonexportable key and one attempt bound to `attemptId + consumerPolicyId + jkt`. HTTP/Redis/OAuth state originally shared envelope v1/Zod, rejecting unknown future versions; later wire lineage belongs to the Auth specification. Callback consumes the same binding. Server policy determines exact method/path/audience/scope/TTL/quota/rate limits; tokens carry registered values and `cnf.jkt`; resources verify policy/token/proof. DaoYuan is issuer and owns this binding, without requiring Discord `dpop_jkt`.

The original in-memory DPoP plan disallowed same-page redirect because it destroys the key. Use a popup preserving the page; popup denial is a typed navigation error, never automatic navigation/credential fallback. External Tauri navigation requires a live key-holding WebView polling that same attempt. [Persistent DPoP grants](./2026-07-24-persistent-dpop-consumer-grants.md) subsequently defines narrowly owned IndexedDB persistence; it does not authorize arbitrary navigation fallback.

### 3. Keep risk boundaries simple

- Working Cookies produce a Wiki principal, then Workshop profile/RBAC decides permissions.
- If valid primary/embed Cookies identify different accounts, primary wins. Explicit adoption synchronizes only the visible embed partition; reads never write Cookies or touch other partitions.
- When Cookies cannot return, public reads remain anonymous; registered low/medium-risk endpoints alone may use DPoP. DPoP cannot become `WorkshopActor`. Patch 1 targets only canonical published-artifact capability issuance, never Blob/authoring/unpublished objects or arbitrary Workshop routes. Stable policy-scoped subjects share `GET + HEAD` application `120/60s`; project `IP+JA4 50/10s` and emergency stops are separate cost/operations controls.
- High-risk Cookie-unavailable UI directs the user to the exact top-level Workshop page.
- Admin documents include both `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`, merging the CSP directive into existing policy. Embedded admin links use constrained relative URLs, `_blank`, and `noopener noreferrer`, retaining the Tavern host. These do not replace Cookie/RBAC/mutation/source checks.
- New top-level pages use their visible primary Cookie. Do not elevate embed Cookies via opener/messages/URL grants/copy/relay. Missing primary requires Wiki top-level login returning to the exact admin path and renewed RBAC.

### 4. Keep authority and extraction ownership explicit

The coordinator uses ports only; it neither builds OAuth URLs nor writes Cookies/Redis/RBAC. Auth owns browser planning/lifecycle/failures/adapters and, through separate server entries, OAuth/PKCE, session/grant/exchange/signing operations and repositories. Wiki alone exposes issuer routes and binds Cookie/origin/secret/provider configuration. Workshop binds verification; Workshop Governance owns profile/RBAC/access policy and its persistence, while routes invoke the owning operation. Host capability adapters own constrained navigation and Scripts binds their delivery entrypoints; hosts never receive credentials.

`@daoyuan/ui/account-settings-dialog` is pure presentation over DTO/copy/actions and independent of non-React Auth. Lightweight wrappers call the facade. Same-origin `/workshop/**` login preserves the current document/iframe/memory/partition; bootstrap and confirmation occur there. Workshop then authoritatively rereads session and constructs its own actor/RBAC. Direct upstreams are outside this user-entry contract.

Auth owns no application shell or Workshop profile/RBAC. Auth-specific presentation stays with Auth; neutral dialog primitives stay with UI, while Workshop Client and Wiki features own their respective application integration and Apps bind route destinations. A pure exhaustive presenter returns severity, localized English-first copy with Chinese translations, and semantic recovery actions. Wrappers choose placement only and execute restricted facade commands; they do not override classification/copy or navigate arbitrary URLs. Inputs are constrained surfaces/return paths/host ports/typed state, never OAuth URLs/scopes/Cookie values/custom transitions. No second implementation, locator, plugin registry, or DI container.

### 5. Accept cross-partition logout limits

Logout clears visible primary/embed Cookies only. Other inaccessible Tavern partitions may retain full permissions until fixed 30-day expiry or local login/logout replacement. Do not add revocation tables/session-key flags/per-request checks/cross-partition synchronization. Platform versions remain diagnostic; temporary adapter exceptions need explicit retirement conditions.

## Consequences

Navigation/transports share lifecycle without allowing every combination. Probing costs one round trip but avoids post-OAuth downgrade. Network failures retain precise typed recovery and never silently choose tokens. One facade/presenter prevents app drift while preserving Wiki authority and Workshop RBAC. Primary precedence, no embed elevation, stateless cross-partition logout, accepted non-admin iframe risks, and anti-framing admin documents remain explicit. Historical external result v1 remains Cookie-only; DPoP has its own versioned attempt/result, and exact current consumer/wire support comes from the authority specification.

## Migration

First establish structural equivalence through characterization of redirect/popup/Storage Access/external success/cancel/network/deadline/resume/source refusal, move Wiki into the single facade, and delete old branches without policy changes. Only then migrate Workshop and separately verify probes, Cookie sources/embed principals, document preservation, admin headers/links, RBAC/source drift, and accepted limits. Both stages and `wiki.applause.v1` were implemented locally.

Minimum DPoP invariants: Cookie plans have no policy; unregistered DPoP plans cannot be constructed; redirect/popup denial cannot persist keys or silently downgrade; callback policy/key mismatch fails closed; server registration alone defines token resource and risk parameters. Later persistence/wire evolution follows its own ADR and the current specification.

## Amendment: navigation by document lifetime

Date: 2026-12-24 (#1456). This replaces every popup choice above; the credential rules, risk boundaries and single coordinator stand.

**Context.** The first design opened Discord in a popup and let desktop or mobile hints choose between popup and redirect. In-app browsers open no usable popup, so the hint chose wrong. An embed posted a form across windows, tracked the window, and accepted results from an opener message, a BroadcastChannel, a grant and a session poll, while the TauriTavern relay already did the same job with one link and one poll.

**Decision.** Choose navigation by the lifetime of the document, and credentials by the requested capability and the evidence in the requesting context. A top-level page that may be replaced leaves through the same-tab form. Every other page keeps its document and opens one bound link, whose attempt it polls; the host bridge changes only how that link opens. `AuthPlanPolicy` no longer names plans: `selectAuthNavigation` takes the surface, the host capability and whether the document must stay, and the credential follows from Storage Access and the Cookie probe. The [specification](../architecture/discord-auth-spec.md#shared-browser-orchestration) owns the table of entries and the order of steps.

**Rejected.**

- Keep the popup for browsers that granted Storage Access. It keeps the whole second protocol to save a click that a link prepared on consent saves too.
- Detect in-app browsers. The list is never complete, and the redirect needs no detection.
- Redirect live Workshop pages with a saved draft. It needs snapshots of file bytes, configuration and pending plans, and a rule for replaying them.
- Open the tab in the first click and navigate it later. It needs a window handle, an intermediate page and a way to clean up both.

**Consequences.** Accepting the terms prepares the link where the sign-in click has no Storage Access to ask for, so live Workshop pages and embeds with that access still take one click. An embed without it takes two. A prepared link that nobody opens leaves an attempt that expires within five minutes. Top-level Wiki pages take one click and lose no state worth keeping. Popup tracking, popup results and their two channels, the grant redemption and the redundant session poll leave the browser client. Wiki and Workshop ship the removal together (#1461). The server drops the popup state reader, result delivery, one-time grant store and bootstrap endpoint in the same release. Older first-party pages can still submit a popup form after release. Its error page offers a fresh Wiki sign-in in the sign-in tab to preserve work in the original tab. This depends on a shared Cookie session and a still-waiting client. The [lineage rows](../../packages/auth/README.md#wire-lineages) record the remaining in-flight lifetimes.

**Acceptance evidence.** The [browser and host controls](../architecture/discord-auth-spec.md#browser-and-host-acceptance) showed why the requesting document must verify its own credential. Safari and WKWebView on the same simulator differed on partitioned Cookies. A frame could also retain a consumer credential across reload and lose it across host restart. Test Storage Access, Cookie delivery and storage lifetime independently.
