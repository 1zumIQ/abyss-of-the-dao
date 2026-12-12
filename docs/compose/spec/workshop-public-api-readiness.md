# Workshop public API discovery and readiness

## Two boundaries

The old frozen parent-window facade exposed `open()` and a synchronous images getter. Installation/character changes cleared content and started an asynchronous ownership/Worldbook/Regex/ledger scan; a present facade therefore did not imply ready content. Early reads threw a generic unavailable error without a reliable completion signal.

JS-Slash-Runner 4.8.14 provides `initializeGlobal`/`waitGlobalInitialized`. Publication wakes consumers already waiting and makes the Tavern value available through iframe getters. This only discovers a name: it does not establish ownership, report failure, uninstall, or model repeated content generations.

`await waitGlobalInitialized('DaoyuanWorkshopAPI')` establishes the owned frozen facade, not image readiness. The helper's actual completion is void; read the proxied current global after waiting, then call `getImages()` or `getEntry()`. Publish after ownership validation even when no content exists. Do not use fixed delays, synchronous getters, Promise-valued getters or a second ready API.

Host owns the frozen facade via frozen internal `runtime.api`, with `api.open === runtime.open`. Bootstrap alone publishes `window.DaoyuanWorkshopAPI` through `initializeGlobal`, after checking foreign ownership and before exact identity readback. The required JS-Slash-Runner 4.8.14-compatible capability must exist and succeed; no direct-assignment fallback may leave early waiters stranded. The internal runtime is not a public third-party entrypoint.

## Generations and disposal

All calls share current Host content completion. A replacement settles the previous attempt and waiting callers follow the latest identity loop; success linearizes at the current check. Completed values are deeply frozen. Empty/invalid/read-failed outcomes remain stable until an existing lifecycle event starts a new attempt. Public methods perform no scan or retry. Errors follow [the public code contract](./workshop-public-api-error-codes.md).

Same-install reruns reuse exact runtime/facade. Uninstall is terminal: retained open references become inert and reads settle stale; `registerBridge` cannot resurrect the instance. Pending mutations retain parent-visible ownership and the terminal-ACK transport until settlement, preventing a second writer. Remove only exact-owned globals; preserve foreign replacements. A later installation creates a new identity by calling the explicit idempotent controller installer, even when its ESM module is cached. [Runtime upgrade](./workshop-tavern-runtime-upgrade.md) owns cross-release admission and disposal.

Stale generation results, internal-stage public error taxonomies, per-entry rescans, public subscriptions and stale post-mutation caches are rejected because they duplicate lifecycle or weaken current-content truth.

## Failure and verification

Discovery has no helper failure/cancellation channel. Bootstrap failures use the existing console owner instead of publishing fake status/facades. Failed first publication removes only its newly written exact API property and retains owned internal runtime for retry. Consumers may bound discovery/churn waits externally; a deadline does not cancel the helper's internal waiter.

Fixtures reproduce real parent-window property and one-shot discovery events, covering both load orders. Verify current/historical lifecycle recognition, cold/concurrent/replaced reads, empty/invalid/read-failed/stale, mutation drain, replacement rejection before ACK, reinstallation and foreign collisions. The current API also includes `getEntry()` as specified in [installed entries](./workshop-installed-entry-api-term-widget.md); discovery never creates another facade, runtime or generation owner.
