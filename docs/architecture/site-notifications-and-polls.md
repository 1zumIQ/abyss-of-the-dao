# Site notifications and polls

Status: Existing notification behavior, with implementation and recorded release evidence below. Package ownership follows the accepted [capability boundaries](./capability-package-boundaries.md); this document update does not move source or establish that the target extraction is complete.

## Outcome and scope

Add one notification entry to the Wiki and Workshop topbars. Logged-in users open a shared responsive dialog, browse notifications and open details without leaving the current app page. Support ordinary Markdown notifications and notifications containing multiple independent single-choice or multiple-choice polls.

The voting capability is topic-independent. Weekly illustration-theme selection is one example; acting on its results and choosing applause characters remain the operator's workflow. Notification code does not own illustration generation, applause selection, asset publication or recurring scheduling.

| Behavior | Settled decision |
| --- | --- |
| Audience | Shared site-wide list and personal inbox; the entire center requires login. |
| Personal sending | Manual backend sending, with a transient Discord user ID input. No user directory or arbitrary-account existence verification. |
| Voting eligibility | Every logged-in recipient, including Wiki users without a Workshop profile. |
| Multiple polls | Independent polls, submitted separately; users can participate in any subset. |
| Selection | Single choice requires one option; multiple choice permits one to all options. |
| Option illustrations | An option may carry up to eight https or root-relative images (example shots plus the schematic), shown beneath its label in the choice list; each has optional alt text with a localized fallback. Selecting an illustration opens a fullscreen preview with prev/next controls, arrow-key and horizontal-swipe navigation across the poll's flattened image list, and it stays available after voting ends. |
| Ballot changes | Replace one current ballot per account and poll while voting remains active. |
| Deadline | One common deadline per voting notification. Change it only while active and only to a future time. No reopening ended voting. |
| Results | Counts and automatic ranking are available during voting and after closure. Equal counts use competition ranks such as 1, 1, 3; ties display in published option order. |
| Read trigger | Opening and successfully displaying details acknowledges the displayed reminder stage. |
| Result reminder | Original notification becomes result-unread at the deadline and moves up by deadline time. Every original recipient is eligible, regardless of participation. |
| List ordering | Open voting notifications come first regardless of read state, followed by other unread notifications, then other read notifications. Each group orders by reminder time (publication time before closure, deadline after closure), newest first, with a stable ID tiebreaker. Read state is shown by the dot and title weight with no read/unread chips: gold dot and full-strength title for unread. An entry whose poll is still open always carries a thin gold voting-time bar; when already read, it keeps a jade dot and the full-strength title. Read state remains available to assistive technology. |
| Editing | Notification text, question text, option labels and option illustrations can change. Poll/option IDs, order, voting type and existing ballots remain intact. |
| Read state after edits | Editing does not reset read state. |
| Dismissal | Each account can hide ordinary notifications and closed polls from its own list, with a five-second Undo toast. Open polls cannot be dismissed. Hiding acknowledges the current reminder; restoring keeps it read. |
| Deletion | Administrators delete a selected notification after confirmation. Its content and votes are removed, and it disappears from recipient lists. |
| Body and UI | Shared Workshop Markdown editor with source, preview, and split views; on desktop an anchored popover lists notifications and a centered dialog shows the detail, with arrival toasts; on mobile a bottom drawer switches between list and detail views. |
| Updating | No polling. Each Actor subscription has a fixed read scope: count and visible list homepage for feed/inbox, current detail for its notification owner. Initial connection/reconnection and surface opening read the corresponding snapshot. |
| History | Ordinary read rules apply: an unseen historical notification is unread. No special first-use rule. |

The user repeatedly requested the simplest direct implementation. The following are implementation defaults, rather than additional interview requirements: one recipient per personal notice; a unified chronological list of global and personal notices; aggregate results plus the requesting user's own ballot; active Workshop admins manage notifications; published history remains available with bounded pagination. Batch recipients, voter lists, draft persistence, archive controls and automatic business-event integration remain outside scope. Notification management includes creating, editing, previewing, and deleting one notification at a time.

## Existing architecture and reusable surfaces

Wiki and Workshop are independent delivery units on the same main-site origin. Wiki hosts the configured Discord session issuer; Auth owns its implementation. Workshop verifies shared principals and applies its profile/RBAC capability. Browser `sessionKey` changes per login and is not a durable account identifier. A valid Wiki login does not imply a Workshop profile exists. Preserve the existing session precedence and administration policy.

Sources: [project structure](./project-structure.md), [monorepo decision](../decisions/2026-07-16-monorepo-turborepo-multi-zone.md), [Discord authentication](./discord-auth-spec.md), `packages/auth/src/server/principal.ts`, `packages/auth/src/contracts/browser-session.ts` and `packages/workshop-governance/src/identity/server/read-only-identity.ts`.

Use the existing desktop topbar composition and the mobile collapse ("...") menu footer. Both apps already use SWR and shared Dialog/Markdown styles:

- Desktop opens a `@base-ui/react` popover anchored to the topbar bell for the list; selecting an item closes the popover and opens a centered `@daoyuan/ui/dialog` detail. Back reopens the list with focus on the opened item; dismissing the detail returns focus to the bell. The popover stays on base-ui because `@daoyuan/ui/popover` is a Tailwind-styled Radix wrapper that cannot carry this surface's BEM styling without order-dependent overrides, and base-ui is already the toast primitive, so no dependency is added.
- Arrival toasts use the app-wide `ToastProvider` from `@daoyuan/ui/toast`, mounted once at each app root and anchored bottom-right. Up to two arrivals show individually with a View action that opens the detail; any further arrivals collapse into one count-free summary.
- Mobile carries a Notifications row in the collapse menu footer, and the menu trigger mirrors the unread count. The row opens the bottom drawer (`@daoyuan/ui/drawer`) that switches between list and detail views in place.
- Every bottom sheet in Wiki and Workshop uses the same drag-to-close drawer. `@daoyuan/ui/sheet` remains only for right-side drawers.
- `@daoyuan/ui/markdown` is a direct React Markdown/GFM leaf. Pass `skipHtml={true}` and retain the maintained URL transform. Do not use Workshop's asset-owning authoring preview.
- Notification management and Editor reuse neutral text/Markdown/code-input controls owned by `@daoyuan/ui` (`/text-code-editor`, `/text-code-editor/markdown`, `/text-code-editor/css` and `/markdown-view-tabs`). Notifications must not depend on Editor, because Wiki consumes Notifications and must stay outside the Editor/Domain/Rules workspace closure. Notifications owns the complete management form, state, services and tests. The form loads when an administrator opens the editor. Preview uses the same safe Markdown renderer and includes a read-only poll preview.
- Use authenticated, account-scoped SWR reads with periodic refresh disabled. Wiki's immutable public catalog fetcher omits credentials, and Workshop's private-page provider does not wrap its topbar; neither is the notification cache boundary.

Relevant source: `packages/ui/src/components/{dialog,drawer,markdown,popover,textarea,toast,mobile-shell}.tsx`, `packages/workshop-client/src/data/provider.tsx`, `packages/workshop-client/src/shell/DataScopeBridge.tsx` and Workshop's configured binding in `apps/workshop/src/app/workshop/[locale]/(site)/_components/WorkshopSiteNotifications.tsx`.

Keep UI strings in typed English/Chinese resources, with English as default. Authored notification text is content, distinct from interface translations.

## Delivery and code ownership

Use the existing Wiki Worker to deploy the notification API and Durable Objects. Both topbars use its main-origin API. Workshop hosts the protected administration pages/routes and supplies its verified primary-session/capability result to notification management, invoking the deployed notification owner through explicit bindings and contracts. Workshop must remain fail-closed under its existing enable flag. Do not import app source across delivery units or add another Worker.

`@daoyuan/notifications` owns the complete capability: consumer and administration contracts, business rules/operations, repositories and SQLite persistence, Actor core and durable lifecycle, client state, forms/UI, diagnostics and behavior tests. The target `@daoyuan/database` owns storage schema/migration and transaction mechanisms through an isolated SQLite entry; Notifications retains business SQL/repositories and value codecs, and App bindings provide the Actor storage resource. Separate browser-safe entries from explicit server/Actor runtime entries; their declared provider dependencies are not a reason to keep the backend business implementation in Wiki. Wiki retains configured Worker/DO registration wrappers, namespaces, deployment configuration and Auth/provider bindings. Workshop retains protected route/page composition and configured cross-Worker bindings. Notifications remains independent of Workshop Client: shared Auth/UI supply neutral mechanisms and the configured management page supplies authorized context. Notification menu/unread facts are inputs to the Workshop shell, not a reverse import from Workshop Client. The current split between `packages/notifications` and App-local notification implementations is migration work, not the target architecture.

Keep ordinary notification reads and topbars free of unrelated Publication execution, Registry mutation, native normalization, editor, Tavern and Worker/WASM closures. Management uses a separate entry for the neutral editing controls without widening the notification center's runtime closure; neither entry introduces an Editor workspace dependency.

Workshop's administration shell and active-admin capability enforcement remain inputs to notification page composition. `@daoyuan/notifications/administration/ui` exports the management page and a host provider; the Workshop page's `_components/WorkshopNotificationAdministration.tsx` supplies Governance's administration frame and return actions, Workshop Client's sign-in, session key, failure details and fact presenter, and Workshop observability's failure ID and reporter. `@daoyuan/notifications/administration/server` is the management HTTP adapter; Workshop's `api/admin/notifications/_lib/handlers.ts` binds its zone flag, identity-error classification, browser JSON encoding and failure reporting, and the route runtime binds Governance's access policy and the cross-Worker backend. Notifications receives the authorized operation context and owns management behavior without granting it to moderators by default.

The notification page checks the existing primary-session and active-admin capability on the server before rendering management controls. Client list loading also withholds actions until the authorized result arrives. The management list reads only the requested page of summaries; editing or confirming deletion reads only the selected owner. It does not enumerate users, verify recipient existence, or prefetch every notification.

The existing `CACHE_METADATA` DO is vinext infrastructure, not business storage. Existing Workshop cleanup queues/outbox are not a notification bus. Neither Neon nor a new account directory is needed for this manually authored initial scope.

## Actors and durable storage

Use `@cloudflare/actors` in Notifications' explicit Actor runtime entry as a thin DO implementation helper over SQLite-backed storage. App wrappers bind configured namespaces and register the deployable classes; voting/read-state rules, SQL/repositories, Alarm/socket lifecycle and their tests stay with Notifications. Pin the published version in the root pnpm catalog and verify the shipped APIs before implementation. Cloudflare identifies the SDK as beta; mutable repository `main` is not a package-version contract.

The published `0.0.1-beta.6` package was checked directly: `this.sockets.message(message, recipients?, exclude?)` broadcasts to the current Actor's connections or sends to selected connections, using DO hibernating WebSockets. This is the push primitive; storage changes do not automatically publish messages and cross-Actor dispatch remains an explicit RPC call. The SDK can send small state projections as well as change signals. This application uses the same small versioned change signal for its three subscriptions; each connection already identifies its data owner, so no signal categories, refresh targets or general pub/sub broker are needed.

Sources: [Actors announcement](https://developers.cloudflare.com/changelog/post/2025-06-25-actors-package-alpha/), [official repository](https://github.com/cloudflare/actors), [published package metadata](https://registry.npmjs.org/@cloudflare/actors).

Verified source: [Sockets at the published package's commit](https://github.com/cloudflare/actors/blob/87ee26d378ec7832ec9626e2dc482dfc15699896/packages/sockets/src/index.ts), [DO WebSocket hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/).

SQLite storage is transactional, strongly consistent and private to each DO instance. It does not create a transaction across multiple DOs or Neon; unrelated external awaits are not part of a local atomic voting operation. Actor operations, durable state and subscriber views follow that ownership boundary.

Sources: [Durable Objects and the Actor model](https://developers.cloudflare.com/durable-objects/concepts/what-are-durable-objects/), [SQLite-backed DO storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

| Owner | Stored data | Responsibility |
| --- | --- | --- |
| `SharedFeedActor` | All-notification metadata for administration; consumer discovery filters to global references | Shared discovery/ordering and change signals to logged-in global-feed subscribers; no account read records or ballots. Personal content remains audience-authorized in its owner. |
| `InboxActor(accountKey)` | Personal references; `lastReadStage` and dismissal IDs for authorized global or personal notifications | Account discovery/read acknowledgement, dismissal and private signals to that account's connected pages. |
| `NotificationActor(notificationId)` | Initial create-intent fingerprint; current content, audience, polls/options, common `closesAt`, `contentRevision` and ballots | Authoritative details/editing/voting, signals to current detail viewers, and an Alarm for deadlines or pending discovery repair. |

A notification contains its own polls; cross-notification poll reuse is not required. Keep those polls in one notification object and submit each independently. This avoids cross-object poll publication and extra reads to render one notice. Do not copy global content or poll tallies into every inbox.

Consumer list summaries contain `id`, `title`, `audience`, `pollCount`, `currentStage`, `unread`, `participatedPolls`, `publishedAt` and `closesAt`. Required timestamps support voting progress and reminder ordering; ordinary notifications carry a null deadline. Read records stay on the server. The list response also carries the account's optional `dismissedIds` snapshot. One `InboxActor.listView()` RPC reads the account's acknowledgement and dismissal records and ranks personal candidates by joining its existing read table on the primary key. One subsequent `SharedFeedActor.discovery()` RPC ranks global candidates using the same read snapshot, request time and candidate limit. Each source applies the three groups before `LIMIT`; the consumer merges by the same groups, reminder time and ID before slicing the requested page and excluding dismissed IDs. The read-state dependency makes these two RPCs sequential without adding calls, nested Actor reads or persisted account-specific global indexes. The global query uses two uncorrelated ID-set lookups; personal queries never serialize their own read table back into SQL, and sorting does not decode notification metadata JSON. Administration keeps its existing reminder-time order without computing consumer groups.

The Wiki consumer constructs every summary from validated discovery metadata, the Inbox read stage and that request time. Ordinary notices have `participatedPolls = 0` and never allocate or read a notification owner. Only page items with polls call `NotificationActor.participation()`: it validates the account and audience, counts that account's current ballot rows by the existing primary key without loading ballot documents, and returns a validated count. It does not reread Inbox state or regenerate title/stage metadata. This preserves personal `k/n` without additional persisted projections or synchronization.

The complete list request performs `2 + P` cross-Actor calls, including nested calls, where `P` is the number of voting notifications on the returned page. Previously it performed `3 + N`, where `N` was every page item:

| Full page | Before | After |
| --- | ---: | ---: |
| 20 ordinary notices | 23 | 2 |
| 19 ordinary notices and 1 voting notice | 23 | 3 |
| 20 voting notices | 23 | 22 |

Pagination still reads up to `offset + pageSize + 1` candidates from each discovery owner before merging; applying the final offset to each source would skip interleaved items. Filtering dismissals and concurrent deletions can leave a page shorter than the requested size; the page offset and `hasMore` follow the bounded discovery snapshot. The browser retains loaded history, gives authoritative homepage rows precedence during deduplication and applies the same three groups to the visible summaries. A committed read or vote also retains its viewed homepage summary in that history, so a row moved onto a later page stays visible and remains a valid Back-focus target. This does not rewrite the homepage cache or cancel a newer snapshot. The mutation invalidates older pending offset pages; the next Load more restarts at page 1 without background history rereads. Publication/edit discovery reconciliation, revision guards and retry behavior are unchanged.

The administration list reads only `id/title/audience` from the shared metadata index. Editing retrieves the complete owner detail separately. This removes the per-row detail fanout from the list while preserving the same edit operation. Workshop binds only the two Actor namespaces its administration uses, `SharedFeedActor` and `NotificationActor`; consumer Inbox access remains in Wiki.

Derive the stable server-only account routing identity from the verified provider and subject using the owning DO naming boundary. Manual recipient input reaches that same account identity. Do not use a login-random session key, rotating Workshop lookup HMAC or public publisher ID, or add an auth/account service.

Workshop profiles store a nullable, unique `discord_account_id` alongside the existing one-way lookup HMAC. Server-side identity lookup prefers Discord ID and falls back to HMAC; new profiles write both, and existing maintenance/write transactions bind legacy profiles from verified sessions. Profile and public publisher IDs remain unchanged. This prepares author identity for future publication notifications; publication notifications are not connected, and historical queued publications do not require a bound Discord ID. Avatar URLs remain presentation data, not an identity resolver. Handle manually entered recipient Discord IDs only at the protected transient admin input/POST boundary; exclude them from URLs, notice bodies and delivery/read DTOs. Failure logs may carry them inside the original exception.

Sources: `packages/database/src/workshop/schema/profiles.ts`, `identity/server/identifiers.ts` and [Discord authentication](./discord-auth-spec.md).

Cloudflare Data Studio queries run through the managed `StudioDurableObject` path (`executeTransaction`), not through these Actors' RPC methods. Cloudflare's internal metadata tables, such as `_cf_METADATA`, can appear in table listings but their contents are not readable through SQL; a Studio query that touches them fails with `SQLITE_AUTH`. Studio lists tables from `sqlite_master`, and opening `_cf_METADATA` in its table browser makes Studio itself send `SELECT * FROM "main"."_cf_METADATA" LIMIT 51 OFFSET 0`. Workers Logs record it as a handled Studio error inside an invocation whose outcome is `ok`. The account audit log records each Studio query's SQL text as a `query executed` and `query completed` pair that shares a `query_id`, and its status can read `STATUS_SUCCESS` for this failure. Use that pair to identify the statement behind a Studio error. It is not a notification failure: open only the Actor's own tables (`notification_*`) and leave Cloudflare's internal tables alone. Do not change application SQL or schemas to suppress it ([#88](https://github.com/1zumIQ/abyss-of-the-dao/issues/88)).

## Voting and ranking

Use one current ballot row identified by account and poll within its notification object. Accept only existing option IDs, reject duplicate selections, require exactly one selection for single choice and at least one for multiple choice. Atomically insert or replace the ballot. A repeated submission does not add another vote; concurrent valid replacements use the last server-accepted submission.

Read any required account acknowledgement before committing a vote. Validate the latest content revision and deadline and save the ballot in the owner's synchronous SQLite transaction. Build the returned detail from the committed owner snapshot, then schedule advisory detail/inbox signals. The submitter uses that response directly. A later Inbox RPC or socket failure cannot convert a saved ballot into a failed voting response; unavailable reads before the transaction leave the ballot unchanged.

The browser sends acknowledgements and different polls independently; only replacements for the same notification/poll pair wait for the previous submission. Responses merge reminder stages and confirmed read state monotonically. A newer content revision becomes the detail baseline. At the same revision, a vote updates only its poll and recomputes participation; acknowledgements preserve ballots, participation and content. Retained summary participation cannot decrease, and mutation responses do not overwrite title or deadline metadata owned by list refreshes. After each POST settles, response application shares one same-notification sequence with conflict recovery. Detail refreshes arriving during that work share one queued read, with one follow-up for invalidations received during a read. These reads join the sequence so competing revalidations or cache mutations cannot discard the recovery snapshot; ordinary refreshes retain their existing scheduling. Each action retains its own result or error; a failed action does not block the next one. Account-scope disposal aborts active requests and prevents queued submissions from being sent or applied. This ordering adds no HTTP read, Actor RPC or persisted revision.

Derive counts from current ballots. A multiple-choice ballot contributes one vote to each selected option. Sort by count descending and published option order for ties; rank is one plus the number of options with a strictly greater count. Show a no-votes state when appropriate, without a winner label. Return aggregates and the requesting account's own ballot, not other accounts' selections.

Normalize and validate selections at command admission. Persisted ballots retain their owning schema checks; their stable option identities and immutable poll structure let read projections count stored selections directly. Ranking is computed once by the domain projection and rendered in that order. Read acknowledgements remain monotonic in the Inbox's SQL update; the notification domain only checks that the displayed stage is not in the future.

No stored tally, ranking, ballot history, receipt ledger, weights, point allocation, conditional question engine or automatic winner action is required.

## Reminder and read state

Read acknowledgement, voting phase and participation remain independent:

| Dimension | Rule |
| --- | --- |
| Current reminder stage | Ordinary notice: 1. Voting notice: invitation 1 before deadline; results 2 at or after deadline. |
| Read acknowledgement | Persist `lastReadStage`; absence means 0. |
| Unread | `lastReadStage < currentStage`, after audience authorization. |
| Participation | Derive submitted/not submitted per poll and the summary `k/n` from current ballots. |
| Ordering | Publication time during invitation; `closesAt` for results. Break equal reminder times consistently by notification ID. |

```text
Invitation unread -> invitation read -> deadline -> results unread -> results read
 current/read 1/0      current/read 1/1              current/read 2/1  current/read 2/2
```

An invitation that was never read remains a single unread item after closure. A user first opening an old ended poll reads results directly and can acknowledge stage 2 without reading stage 1. Historical ordinary notices and ended polls use the same rule as new notices. There is no first-use timestamp, history auto-read or bulk onboarding acknowledgement.

Opening the list alone does not mark details read. Acknowledgement carries the stage actually returned and displayed; validate that it exists and is not in the future. Update monotonically so an older tab cannot undo a result acknowledgement. An invitation fetched before the deadline must not acknowledge unseen results merely because its read request arrives afterward. Voting or editing does not acknowledge another reminder stage.

Closure re-alerts the original audience regardless of participation, using the same item and deadline-derived ordering. Completing every poll does not end voting early, and ending voting does not mark results read.

The unread count reads only the current shared-feed reminder targets and the account Inbox count, so it is the one consumer request whose Actor reads repeat on the server. When either RPC fails with Cloudflare's `retryable` flag and without `overloaded`, the consumer repeats that read through a newly obtained stub, at most three attempts in total with jittered backoff starting at 100 ms. Each repeated failure is a `notification_failure` warning with `outcome: rescheduled` and its original exception. Exhaustion, overload and any other failure return the existing `503 UNAVAILABLE`, whose record keeps the failure ID, the last original exception and `transientRetries` in its workload. List, detail and mutation requests are never replayed; the browser's existing socket, focus and interaction triggers remain their recovery path.

## Per-account dismissal

`POST /api/notifications/:notificationId/dismiss` accepts v1 `{ dismissed: boolean }` and returns v1 `{ id, dismissed }`. Existing session, Origin and visible-reference checks apply. The notification owner authorizes hiding, rejects an open poll with `POLL_OPEN`, then makes one Inbox `dismiss` call that acknowledges the current reminder and saves the dismissal in one SQLite transaction with one account signal, without reading ballots or projecting details. Restore clears the Inbox dismissal directly and preserves read state. A failed Inbox write saves neither, so a retry repeats the whole idempotent change.

Each Inbox initializes `notification_dismissals(notification_id TEXT PRIMARY KEY)` with `CREATE TABLE IF NOT EXISTS`. `dismiss` owns hiding and acknowledgement; `clearDismissed` only restores visibility and preserves the read stage. Both send the existing account invalidation signal. SharedFeed references and administrator deletion stay unchanged; IDs are never reused.

Inbox list-view v1 retains optional `dismissals`, and public list-response v1 retains optional `dismissedIds`; missing arrays normalize to empty. The latest homepage snapshot filters retained browser history, including late read responses and cross-tab changes. Optimistic hide/Undo updates this same mask; the toast owns the summary needed for restoration. Per-ID records exist only while writes are queued, and feed refresh waits for that sequence to settle. Unread counts need only read stages: dismissal acknowledges an ordinary notice at stage 1 or closed results at stage 2, and edit rules cannot introduce a later stage. Restore therefore keeps the count reduced. Existing owner, ballot, read and discovery storage lineages remain unchanged.

The list hides a row immediately and offers a five-second Undo toast. Focus moves to the next row, previous row or list container. Desktop controls appear on hover or keyboard focus; touch layouts keep them visible. There is no dismissed-items view or confirmation dialog.

## Editing and deadline enforcement

Allow notification title/body, question text, option-label and option-image changes. Preserve IDs, order, voting types and existing ballots; label and image corrections retain their existing votes. Do not repurpose a counted option into a different choice. Audience and recipient are fixed after publication.

Use one current `contentRevision` for editable voter-visible content and deadline changes. Return it with details and require a match for ballot submission; stale content must be refreshed and reviewed before submitting again, without changing the existing ballot. Use that same revision for admin edit conflict protection rather than silently overwriting a newer edit. Votes and read acknowledgements do not increment it. No revision-history ledger is needed.

Evaluate deadline changes against the latest stored cutoff and server time in the owning operation. Change the cutoff only if the existing deadline is still in the future, and require the new deadline to be future as well. An unchanged past deadline must not prevent an otherwise allowed text edit. Reject new/replacement ballots whenever server time is at or after the current deadline.

Text/deadline edits preserve read acknowledgements. Since voting cannot reopen and edits do not re-alert, `lastReadStage` 0/1/2 remains sufficient. Refresh discovery metadata after edits so list titles, cutoff-derived unread counts and ordering agree with the owner.

## Deletion and retry

`DELETE /workshop/api/admin/notifications/:notificationId` accepts a v1 delete
command containing `expectedContentRevision` and returns a v1 result containing
`id`. A changed revision returns `CONTENT_REVISION_CONFLICT`; the administrator
reviews the current notification before attempting another deletion. The UI
shows one confirmation with the selected title and preserves a failed command
for retry.

The owner commits an independent v1 deletion record and removes its current
content and ballots in one SQLite transaction. Reads, votes, edits and creation
with the same ID then return `NOT_FOUND`. The deletion record retains only
`id`, audience routing metadata and content revision; a personal audience keeps
its existing opaque Inbox key, never the original Discord ID. Existing owner,
ballot, discovery and HTTP readers retain their v1 contracts.

Cleanup removes the single SharedFeed reference and, for a personal notice,
the single recipient Inbox reference. Each reference owner retains a removed-ID
marker so a delayed create/edit upsert cannot restore it. There is no scan of
all users or historical read records. Existing global read-stage rows can remain:
without a discovery reference they no longer produce list items or unread counts,
and notification IDs are never reused.

A cross-Actor cleanup failure returns `DISCOVERY_UPDATE_FAILED`. Content is
already inaccessible. Before attempting reference cleanup, the owner schedules
its existing Alarm to retry from the deletion record after 30 seconds. Failure
keeps another wakeup scheduled; success cancels it. Repair therefore survives
closing the dialog, page reloads, and Actor reconstruction. The same revision
command can also resume cleanup immediately. Success means both known references
are removed.
A stale reference during a partial failure can temporarily remain visible;
opening it returns `NOT_FOUND`. A concurrent consumer list skips a deleted poll
owner instead of failing the whole page. Deletion signals existing detail
viewers, replaces the voting deadline with a cleanup wakeup, and signals the
audience after reference cleanup. A late Alarm checks deletion state first and
can safely repeat the single-ID cleanup.

Deploy the Wiki deletion-aware owner before the Workshop delete client. After
deletions occur, rollback must retain the removed-ID checks; an older create
implementation that ignores deletion records could otherwise recreate an ID.
Committed create/edit operations use the same Alarm to repair discovery if a
cross-Actor update fails. Successful reconciliation restores the current voting
deadline or cancels the Alarm for ordinary notices. Closing a form cannot strand
a published owner outside the list. Reconciliation always uses the current owner;
a stale operation cannot overwrite a newer revision or cancel deletion repair.

Delete command/result and persisted deletion records are independent v1 lineages
with normal retained-reader obligations across durable storage and independently
deployed Wiki/Workshop clients. This change does not reinterpret stored owner
or ballot bytes.

## Change signals without polling

Use Actors' WebSocket broadcast with three concrete subscription callbacks:

```text
Commit authoritative state -> dispatch to the relevant Actor -> WebSocket changed
                                                               |
                                                               v
                                       authenticated HTTP read -> update SWR/UI
```

The topbar subscribes to the global `SharedFeedActor` and its own `InboxActor`. While a notification detail is open, subscribe to that `NotificationActor` as well and close the detail subscription on exit. Reuse these existing state owners; do not add a broker, another Worker or per-user copies of global announcements. Embed-only Wiki pages have no topbar entry, so `WikiNotificationProvider` withholds the session scope there: shell hooks keep their context, but no sockets or notification reads start.

| Subscription | Fixed HTTP read scope |
| --- | --- |
| Global feed | Refresh `/api/notifications/unread-count`; refresh list page 0 only while the list is visible. |
| Account inbox | Refresh the same private count; refresh list page 0 only while the list is visible. |
| Current notification detail | Refresh only `/api/notifications/:notificationId`. |

The count endpoint aggregates the global discovery index and the requesting account's personal index/read records on the server with two RPCs: `SharedFeedActor.unreadTargets(now)` returns current global IDs and their required read stages, then `InboxActor.countUnread()` joins those targets and its personal references against its local read table by primary key. The feed's v1 target Envelope includes the request time so personal and global stages share one cutoff. HTTP forwards that Envelope unchanged; the Inbox validates it before counting. Historical and personal acknowledgements never leave the Inbox on this path. It does not load dismissals, list pages, notification bodies or ballots. A global signal never carries one supposedly shared personal unread count. A closed notification center keeps only its count query active; list reads begin when the user opens the list.

Feed/inbox changes mark loaded historical pagination as stale without rereading it. Returning from a detail refreshes page 0 while retaining historical rows and marking them stale. The next pagination action discards stale history and reads one requested page from the current homepage onward, avoiding duplicated or skipped rows after timeline changes. Until then, deduplicate overlapping IDs with current page 0 taking precedence. A detail-only signal does not invalidate history. Keep the homepage, count and detail refresh functions concrete; do not introduce a generic signal classification or query invalidation layer.

| Change | Signal destination |
| --- | --- |
| Global publication or content edit | `SharedFeedActor`; the edited notification also signals current detail viewers. |
| Personal publication or content edit | Recipient `InboxActor`; the edited notification also signals its authorized detail viewers. |
| Read acknowledgement | That account's `InboxActor`, so its other tabs and app surfaces refresh. |
| Ballot replacement | Current viewers of the `NotificationActor` and the voter's `InboxActor` for participation state; no feed-wide signal for every vote. Because every viewer rereads details, the owner sends the first ballot signal at once and coalesces later ballots into at most one trailing signal per second. |
| Voting deadline | `NotificationActor` signals its viewers and the original global or personal audience through the relevant feed/inbox Actor. |

Send a small owning, versioned `changed` Envelope on each connection. Each callback reads only its fixed view above; it carries no notification body, ballot, credentials or private unread count. Create/edit/vote/acknowledgement mutations continue through their authenticated HTTP/operation boundaries. Successful vote/read responses merge their operation-owned state into the affected detail and retained historical rows, preserving unrelated poll and content snapshots. They do not write response-derived data into the homepage query, which could discard a newer in-flight read. If the list is currently visible, reread only page 0. That recovery and the count read after an acknowledgement are best effort and do not determine mutation success; a vote cannot change the unread count, so it does not reread it. A stale-content or closed-poll conflict refreshes the affected detail only. Save state and required discovery metadata first, then attempt notification; a failed socket send cannot turn an already committed mutation into a failed vote or erase a durable reminder.

Take each initial HTTP snapshot at once instead of waiting for its advisory subscription. Once the subscription first settles (opened, failed or timed out), read the same fixed view once more after any in-flight read; feeds wait for both the global and account subscriptions. This closes the gap between snapshot and subscription. After successful reconnection, reread that connection's fixed view rather than replaying an event log or all loaded data. Page/list/detail opening and focus/network recovery read the count and currently visible view; historical pagination still waits for user action. Disable periodic SWR refresh: neither delivery nor recovery uses polling.

Handle socket upgrades at exact main-origin endpoints in Wiki's native Worker before vinext, preserving the DO's `101` response directly. The cross-zone HTTP proxy strips Upgrade and is not the relay. Verify canonical Origin and the current session before acceptance; route private/detail subscriptions using the server-verified account and audience. Do not trust client-provided account IDs or put credentials in URLs/attachments. Retain only server-controlled connection identity and absolute session expiry as needed, enforce expiry before sending, and close/discard sockets and caches on logout or account change. Stop reconnecting on an authentication rejection until authentication is restored. The existing cookie model does not imply instant remote logout revocation.

Use hibernating WebSockets so an idle Actor can sleep while connections remain open. Treat change signals as advisory: duplicates cause another read, and disconnects or missed signals recover through authoritative reads. Prune failed connections and isolate send errors so one closed socket does not block other recipients. Receiving a signal or doing a background read does not acknowledge a reminder; only actually displayed details do so.

## Deadline wakeup

A stored cutoff alone does not execute code when time passes. Schedule one DO Alarm for the voting notification's common `closesAt`, and replace that schedule when an active deadline edit succeeds. No recurring Cron job or polling timer is needed.

When the Alarm runs, reread the latest cutoff. If it is still in the future, reschedule instead of announcing closure from an obsolete deadline. Otherwise emit the change signals above so connected pages reread result-unread state and ordering. An Alarm can run late or repeat; repeated signals must not create another notice, increment a read stage or alter ballots. Use the platform's bounded retry behavior for failed deadline dispatch without adding a general delivery ledger.

Server time and the stored cutoff remain authoritative for vote acceptance and stage 1/2 derivation. A delayed Alarm or missed signal cannot extend voting or lose the result reminder: the next read still returns the correct phase. A one-shot client display timer may disable a loaded poll at its known cutoff, but cannot publish or acknowledge a reminder.

Source: [Cloudflare DO Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/).

## Publication, privacy and compatibility

- Create the authoritative notification, then its global or personal discovery reference. Report success after both are readable; do not assume cross-object atomicity.
- Give a create intent a stable notification ID and store its canonical initial-command fingerprint once. The same ID/fingerprint repairs discovery from the current stored notification without duplicate notices, overwritten edits or lost ballots; a different fingerprint returns conflict. Use the existing canonical JSON and maintained hashing primitives. This is one immutable owner field, not a general event/idempotency ledger.
- Edits update authoritative content and discovery metadata. Report a post-commit discovery failure honestly. On retry, if desired editable state already equals current state, repair discovery without incrementing `contentRevision`; if the revision is stale and desired state differs, return conflict and reconcile discovery from current state without overwriting it. Only a matching revision may commit a different edit. Do not add a queue/outbox framework for manual publishing.
- Verify the trusted account and audience on every read, vote and acknowledgement. A feed reference or notification ID grants no access to a personal notice. Administration retains its existing primary-session, origin and active-admin checks.
- Authenticated consumer and administration responses use private/no-store HTTP caching and same-origin credentials. An account-scoped client cache does not authorize shared HTTP/CDN caching of inbox state or ballots.
- Decode HTTP, persisted JSON, WebSocket signals/attachments and cross-Worker commands/results from `unknown` with owning Zod schemas. Emit current versioned Envelopes through one encoder. The schema version, content revision and read stage have different purposes.
- New notification lineages have no invented pre-release readers. Once shipped, storage, cached clients and independent Wiki/Workshop deployments require retained reachable historical readers and reader-first evolution. Follow [schema evolution](./schema-evolution.md).
- Extend the existing declarative Wrangler DO `exports` with new SQLite classes while preserving `CacheMetadata`. The installed Wrangler schema makes these exports mutually exclusive with `migrations`; do not add a second lifecycle mechanism. Isolate preview/production namespaces and configure explicit cross-Worker bindings in the checked-in topology.
- Retain published history with bounded pagination and appropriate input/storage limits. Add cleanup only for an actual retention requirement.

## Implementation and verification

The existing feature includes cross-app commands/views/signals, consumer and administration operations, three SQLite-backed Actors, scoped sockets/deadline Alarms, dialog/client state and safe Markdown/poll presentation. The complete package target keeps these implementations and their behavior tests together in Notifications. Wiki and Workshop supply configured HTTP/socket/DO entries, Auth and namespace bindings, protected pages and topbar composition. Moving this existing behavior must preserve create/edit discovery retry without duplicating notices or ballots and the authenticated publishing-to-topbar-to-vote-to-result flow.

Tests should prove account isolation; Wiki-only eligibility; single/multiple-choice validation; repeated/concurrent replacement; competition ranks; stale-content and stale-admin edits; retained votes after wording corrections; deadline boundaries and allowed edits; invitation/result acknowledgement races; monotonic read state; historical notices using ordinary unread rules; reminder ordering; partial-publication recovery; auth/cache switching; Markdown safety and keyboard/focus behavior. Push verification additionally covers a real Cloudflare `101` upgrade; origin/session/audience rejection; global/private/detail routing; subscription-before-snapshot races; reconnect recovery; expired/closed connections; malformed, duplicate or missed signals; no acknowledgement from background refresh; send failure after a committed mutation; rescheduled, late and repeated Alarms; and deadline correctness without a delivered signal. Client HTTP evidence must show that feed/inbox signals do not reread details or loaded history, detail signals read only one notice, a closed list reads only the count, and pagination refreshes stale history only on user action. Verify polling remains disabled.

Run module/import-closure checks for wiring and exports, relevant type/lint/unit checks, cross-zone browser checks and the Cloudflare build when workspace/runtime boundaries change. Add Vercel build and artifact verification when `DAOYUAN_VERIFY_VERCEL=true` or the task explicitly requires that target, following [project verification policy](./project-structure.md#12-verification-and-invariants). Do not add tests of private class names, import text, markup structure or exact CSS. Actual implementation must read the owning local Next.js documentation and current provider configuration before changing their boundaries.

The complete feature is in `packages/notifications`: `/server` holds the consumer API, rules, projections, contracts, session checks and diagnostics; `/server/actors` holds the SQLite Actors and socket upgrade; `/administration/*` holds management. The deploying Worker supplies Actor namespaces, a failure recorder and its registered Actor subclasses. This inventory records the boundary rather than a permanent ownership exception: the complete feature implementation and tests target Notifications; only the configured delivery and composition adapters remain in the Apps. The backend page is `/workshop/admin/notifications`; consumer APIs are `/api/notifications/unread-count`, `/api/notifications`, its notice detail, `/vote` and `/read` leaves. Each HTTP projection has its own initial v1 Envelope. Native socket paths are `/api/notifications/socket/global`, `/account` and `/detail/:notificationId`. Each app mounts one notification provider that shares cache and connections across the desktop topbar bell and the mobile menu entry; the app root mounts `ToastProvider` once, and the notification provider raises arrival toasts through it. Existing public package entries expose shared contracts, notification-center UI and CSS; private hook/socket and view/surface modules live beside the UI entry. Complete extraction also needs explicit administration and server/Actor entries, without broad browser/server barrels. Voting and view-projection rules execute in the deployed Wiki notification owner for both Apps, while their implementation belongs to Notifications. The keyed account subtree and its SWR Map own cache isolation, so individual query keys do not duplicate the account scope. Authentication rejection closes the account dialog and delegates session expiry to the app; the next unauthenticated bell click uses the app's login entry. Vercel builds remain valid and report notification runtime unavailability rather than inventing non-Cloudflare storage.

The initial notification release reached Preview on 2026-10-15 at Git revision `692409254332b9f45c8c797bfb68179cd64fee6a`, Wiki version `38ba1de4-9390-4744-99ff-e453d50897f2`. Initial projection cleanup and required summary timestamps preceded that release. Preserve its public HTTP, socket, attachment and persisted v1 contracts. The deployed Wiki unit produces and consumes the private Inbox RPC; Workshop binds only SharedFeed and NotificationActor administration methods. Notifications owns those RPC operations and codecs under the accepted target boundary.

The former `InboxActor.unreadState()` and `SharedFeedActor.unreadCount()` RPCs and their v1 Envelopes remain readable for callers from earlier deployments. The bounded count path has its own transient v1 target lineage; it does not reinterpret historical read snapshots or add version negotiation.

The user explicitly authorized an incompatible Preview update for this cleanup. `unreadState()` replaces `readState()` plus Inbox `unreadCount()`, atomic `dismiss()` replaces sequential acknowledgement/hiding, and `clearDismissed()` replaces the boolean setter. The private count query and snapshot carry no dismissal arrays. These projections regenerate from current Inbox state and have no durable bytes or references to migrate. Complete Wiki replacement before accepting Preview verification results; mixed old/new Wiki and Inbox code can return unavailable responses until replacement finishes. Apply the same ordering on rollback. This exception does not authorize a deployment, data clearing, or incompatible Production updates; future published-contract changes follow the ordinary rolling-deployment rules.

Local verification includes the complete `pnpm check`, both `pnpm build:cloudflare` and `pnpm build:vercel`, focused contract/client/administration/API tests and independent security/data-integrity review. A real Miniflare/workerd harness exercised native SQLite, `101` upgrades, Origin/session rejection, publication/vote signals, ballot replacement and competition ranks. Two connected global subscribers both received a signal after native hibernation/eviction and Actor reconstruction (constructor count 1 to 2). A changed deadline remained active past its original cutoff and emitted the result signal at the revised cutoff; subsequent votes were rejected.

The actual Wiki Cloudflare development server also returned an authenticated, private/no-store consumer response and real `101` upgrades for both global and account sockets, using an isolated test session key.

Scoped-refresh verification records client HTTP requests across multiple loaded pages, detail navigation, delayed mutations and reconnections. It checks that historical pages stay visible without background rereads and that newer homepage/detail responses survive older mutation completions. The actual Cloudflare development server also verified the separate count route's anonymous rejection and authenticated private/no-store response. Native SQLite fault injection reproduced the former vote failure after a saved ballot when a later Inbox read became unavailable; the repaired vote and acknowledgement operations return committed details without that later external read, even when advisory dispatch fails.

Tests use the repository's shared Vitest setup and console policy. Envelope framing, generic HTTP body limits, authorization role matrices and rank calculation are checked by their owners; notification UI tests cover controls, read-on-display, account isolation and focus, while the internal hook tests own query scopes and asynchronous pagination/mutation races. List behavior and RPC fanout are checked at the existing consumer boundary; native workerd tracing verifies that the `2 + P` list path has no hidden nested calls. Administration list responses continue to omit bodies/polls. Transport, persisted JSON and RPC codec gates remain at real boundaries; typed local SQL helpers do not encode and immediately decode their own values.

Broadcast authorization uses one owner/audience snapshot per operation, followed by attachment/expiry checks for each connection. Native verification confirmed one snapshot for two hibernating detail connections, authorized personal delivery and pruning at absolute session expiry. Unread counting reads existing SQL identity/cutoff columns rather than decoding full discovery documents. Tests share only concrete DTO and socket/response fixtures in a private non-deployed directory; they do not recreate Actor or ranking behavior.

Initial browser verification used the production shared components with local sample responses: desktop/mobile layout, independent single/multiple submission, result updates, read stages, focus return and preservation of a surrounding page draft. That evidence did not cover live-account publishing, deployed cross-zone behavior or remote namespace provisioning. The Preview release recorded above establishes deployment evidence, but its acceptance checks did not exercise real-account notification publishing/voting, audience/detail visibility or live change-message delivery. Those deployed-flow checks need separate acceptance evidence, as does Production. Release work must deploy the Wiki namespace owner before Workshop's external namespace consumers and requires its own authorization.

The notification-management UI and local proxy updates have a repeatable [development and Preview browser workflow](../development/notification-management-testing.md). Its current validation evidence is recorded there separately from the earlier verification above.
