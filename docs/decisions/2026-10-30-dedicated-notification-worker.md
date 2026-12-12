# ADR: Rewrite notifications on a dedicated Worker with a client join

> Status: Accepted
>
> Date: 2026-10-30
>
> Supersedes the delivery, Actor and change-signal sections of the earlier
> site-notification design, including its rule against another Worker. Current
> behavior lives in [site notifications and polls](../architecture/site-notifications-and-polls.md).

## Context

Production telemetry for the 24 hours ending 2026-10-30, from Workers Observability
and the Durable Object analytics dataset:

| Source | Requests per day | CPU per day |
| --- | ---: | ---: |
| `GET /api/notifications/unread-count` in the Wiki Worker | 65,833 | 928 s |
| Global and account socket upgrades in the Wiki Worker | about 36,900 | about 569 s |
| All three Actor classes (7-day average) | not applicable | about 234 s |
| List, detail, read and dismiss | about 170 | about 3 s |

Notifications took about 41% of the Wiki Worker's request CPU and about 54% of its
requests. About 99.8% of those requests only kept the bell badge fresh. Only about 1,650
`changed` frames went out per day, at most 2.5% of the count reads: the cost came
from each page mount opening two sockets and reading twice, plus a read on every
focus, visibility or online event. About 70 sockets per type were open on average,
each for about 6 minutes.

At list prices the whole module cost a few dollars a month. The motivation is Wiki
headroom, Actor overload failures ([#266](https://github.com/1zumIQ/abyss-of-the-dao/issues/266))
and the volume of code that existed only to keep split state consistent.

The owner's direction was to keep Durable Objects and WebSockets, use a small amount
of HTTP, and rebuild without inheriting the old structure.

## Decision

1. **Feed DO and per-account User DO, two sockets per tab.** The owner chose this over
   a single hub, which remains viable at this scale.
2. **A client join with no calls between Durable Objects.** `NotificationFeed` owns all
   content, polls and ballots, including personal notices. `NotificationUser` owns only
   read and dismiss marks. The browser merges the two hello frames.
3. **A dedicated Worker, `apps/notification-worker`.** It has a thin bundle, and Wiki
   deployments no longer disconnect every socket or restart these objects.
4. **Data in frames.** Reads and writes use socket requests. HTTP remains only for the
   WebView ticket and Workshop's administration, which reaches the Worker over a
   service binding.
5. **The raw hibernation API** instead of the beta `@cloudflare/actors`.
6. **Start empty.** The owner decided not to migrate existing notifications, ballots or
   read state. This decision is what makes removing the earlier v1 readers acceptable;
   see Retirement below.

## Alternatives

- **Server join (User DO computes the view from a cached feed).** Similar estimated CPU
  with stronger personal-notice isolation and server enforcement of dismiss rules. It
  needed a client-relayed sync, a copy of the feed in every User DO, and two-step
  personal publication with retry state, which brings back the problem being removed.
- **One hub DO.** The least code; rejected by the owner in favor of isolating account state.
- **Stay in the Wiki Worker.** No new deployment target, but about 80% rather than about
  90% estimated savings, and Wiki deployments would still drop every socket.
- **Multi-tab socket sharing.** Rejected for v1: the main cost is navigation churn, which
  it does not reduce, and hibernated sockets are nearly free.

## Consequences

Estimated CPU falls from about 1,735 s to about 130 s per day. This has **not been
measured**: session verification cost on the new Worker is the main unknown, and
two upgrades per page load are now the largest remaining cost.

Costs accepted, and approved by the owner as behavior cuts: the badge covers only the
newest 100 rows; vote counts do not tick live; toasts cover only live arrivals; blocked
WebSockets leave the center unavailable with no HTTP read fallback; dismiss and read-stage
rules are enforced only in the browser, where tampering affects only that account. The
full list is in the [behavior table](../architecture/site-notifications-and-polls.md#outcome-and-scope).

The main risk is that every personal notice shares one Durable Object, so one bad query
could expose it across accounts. Every read path goes through a single visibility check,
with real-workerd isolation tests. Any future server-side digest or push would have to
rebuild the join.

## Reachability evidence for removed readers

The earlier public HTTP, socket, RPC and persisted v1 contracts are removed under the
owner's start-empty decision, recorded here as `CONTRIBUTING.md` requires:

- **Storage:** old Actor rows are unreachable once Wiki serves inert classes. They stay
  on disk, unread, until the explicitly authorized tombstone deploys.
- **Cached clients:** open tabs from earlier builds receive 410 with a decodable error
  from the Worker's catch-all, which they treat as an ordinary rejection, and never a
  401 that would end their sessions. Their socket retries stop after three attempts.
- **Independent deployments:** Workshop's administration wire contract is unchanged.
  Only its binding moves, as described in [retirement of the earlier system](../architecture/site-notifications-and-polls.md#retirement-of-the-earlier-system).
- **Failure behavior:** a rollback before a tombstone restores the old system with its
  data intact, and loses anything written to the new Worker. After a tombstone, only
  forward recovery exists.
