# ADR: Keep Gallery rankings in the Applause store

> Status: Accepted; retain current ownership
>
> Date: 2026-07-24
>
> Related decision: [Workshop private SWR data plane](./2026-07-24-workshop-client-data-plane-swr.md)

## Context

Gallery ranked order and heat use public weekly/full ranking endpoints, but the store owns more than request caching: deduplicated first-use weekly loading, on-demand full ranking without polling, explicit same-week refresh, and a 15-second authoritative window computed from `asOf`, HTTP `Date`, CDN `Age`, and origin age. That window is not client TTL.

Authoritative applause POST responses monotonically merge Character, weekly, and already loaded full snapshots. Week changes, historical Top N fallback, quota, authorization, request generations, cooldown, and lifecycle share coordination. Gallery freezes committed weekly order during modals to preserve sequence and return position. Server Runtime Cache/CDN already coalesce reads; browser responses revalidate. Wiki has no SWR dependency.

## Decision

Keep ranking/heat in the existing store; Workshop's separate delivery unit does not imply a Wiki migration:

```text
Gallery ordering / modal freeze
  -> ApplauseProvider hooks
    -> ApplauseStore
      -> weekly/full endpoints
        -> Runtime Cache / CDN / Redis snapshot
```

Do not mirror snapshots into SWR, let SWR mutation compete with authoritative POST merges, add focus/reconnect/interval traffic, split cohesive quota/batching/cooldown/auth behavior merely for stack uniformity, move modal freeze into a request library, or import Workshop's provider/scope bridge into Wiki.

Reassess only with measured evidence: multiple independent ranking consumers cause duplicate requests/bundle cost, rankings become independent read-only resources, product freshness requirements explicitly change, or the client store is the measured bottleneck. First isolate/test ranking authority and mutation consistency, then evaluate replacement rather than layering a second cache.

## Consequences

### Positive

One ranking authority preserves timing, week boundaries, monotonic merges, and modal freeze without additional background traffic or dependencies. Workshop may independently use precise SWR invalidation.

### Costs

Workshop and Gallery use different client read mechanisms. Applause remains a complex cohesive state machine; future independent consumers may justify separation.

## Decision log

| ID | Question | Status | Decision |
| --- | --- | --- | --- |
| G-001 | Migrate Gallery ranking/heat with Workshop? | Accepted | Keep Applause ownership; require independent performance evidence. |
