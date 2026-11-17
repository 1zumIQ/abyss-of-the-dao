# Site notifications and polls

Status: Current design, from the [dedicated Worker decision](../decisions/2026-10-30-dedicated-notification-worker.md). Implemented locally; deployment and acceptance evidence are recorded separately and do not follow from this document.

## Outcome and scope

One notification entry in the Wiki and Workshop topbars. Logged-in users browse notifications and open details without leaving the page. Notifications are ordinary Markdown notices, or notices with several independent single-choice or multiple-choice polls. Voting is topic-independent: acting on results remains the operator's workflow.

| Behavior | Decision |
| --- | --- |
| Audience | A shared site-wide list and a personal inbox; the entire center requires login. |
| Personal sending | Manual backend sending with a transient Discord user ID input. No user directory or existence check. |
| Voting eligibility | Every logged-in recipient, including Wiki users without a Workshop profile. |
| Multiple polls | Independent polls, submitted separately. |
| Selection | Single choice requires one option; multiple choice permits one to all. |
| Option illustrations | Up to eight https or root-relative images per option, with optional alt text and a fullscreen preview with prev/next, arrow-key and swipe navigation across the poll, available after voting ends. |
| Ballot changes | Replace one current ballot per account and poll while voting is active. |
| Deadline | One per notice. Change it only while active and only to a future time. No reopening. |
| Results | Counts and ranks during and after voting. Competition ranks such as 1, 1, 3; ties in published order. Counts refresh when a poll is opened and after your own vote, and do not tick live. |
| Read trigger | Opening and displaying details acknowledges the displayed reminder stage. An acknowledgement sent while the user socket is down is lost and the item stays unread. |
| Result reminder | A poll becomes result-unread at its deadline for every recipient and moves up by deadline time. The browser derives this from a local timer, so it can be late in a throttled tab, and otherwise appears on connect. |
| Badge | Counts unread rows among the newest 100 visible rows. Older rows show as read. |
| List ordering | Open polls first, then other unread, then read, each by reminder time (publication before closure, deadline after) newest first, with an ID tiebreak. History pages append below without re-ranking. |
| Editing | Text, questions, option labels and images can change. IDs, order, voting type and ballots stay. Editing does not reset read state. |
| Dismissal | Each account can hide ordinary notices and closed polls from its list, with a five-second Undo toast. Hiding acknowledges; restoring keeps it read. History rows have no dismiss control. Only the newest 300 marks are kept, so a very old dismissal can reappear in history. |
| Rule enforcement | The rules against dismissing an open poll and acknowledging a future stage are browser-only. A tampered client only affects its own list. |
| Deletion | Administrators delete after confirmation. Content and votes are removed. |
| Arrival toasts | Only for live arrivals: a new row or a deadline passing while connected. Anything missed while disconnected shows only on the badge. Up to two individually, then a summary. |
| Updating | No polling. Focus does not read on a live socket, so a lost frame persists until the next connect. |
| Connectivity failure | If WebSockets are fully blocked, users see the cached badge and an unavailable center. There is no HTTP read fallback. |
| History | An unseen historical notice inside the window is unread. No first-use rule. |

Batch recipients, voter lists, draft persistence, archive controls and automatic business-event integration are out of scope.

## Delivery and ownership

`apps/notification-worker` is routed at `/api/notifications*` on the main origin, ahead of Wiki's Custom Domain. Its bundle has no SSR or UI code, a boundary enforced by a G11 runtime test. Wiki deployments therefore no longer disconnect sockets or restart these objects.

`@daoyuan/notifications` owns the capability:

| Entry | Contents |
| --- | --- |
| `/contracts` | Content, administration and socket frame schemas, reminder stage and ordering |
| `/worker` | Gateway, `NotificationFeed`, `NotificationUser`, `NotificationAdministration`, rules and ticket |
| `/ui/notification-center`, `/notification-center.css` | Provider, bell, menu item and surfaces; internally the channel and store |
| `/administration/server`, `/administration/ui` | Management HTTP adapter, page, form and client |

The App only registers classes and configuration. Wiki and Workshop each mount one `NotificationProvider`. Embed-only Wiki pages withhold the session scope, so no sockets start there.

Workshop keeps its protected admin routes and access policy, and reaches the Worker through a service binding to the `NotificationAdministration` entrypoint, which hides the Durable Object topology. The administration HTTP wire and its Envelopes are unchanged.

## State

```text
NotificationFeed (one instance, "site")      NotificationUser (one per account)
  notifications(id, recipient, title, body,    marks(id, read_stage, dismissed, updated_at)
    polls, poll_count, published_at,
    closes_at, sort_at, revision)
  ballot_selections(notification_id, poll_id,
    account, option_id)
```

- `recipient` is null for global notices. The account key is the `NotificationUser` ID string for `discord:<id>`, so a personal row never stores the Discord ID.
- `polls` is a versioned Envelope, decoded only when a notice is opened. Lists read columns only.
- Option IDs are unique only within a poll, so tallies key on poll and option together.
- Votes and marks live in different objects and never need a shared transaction. Nothing crosses between Durable Objects, so there is no repair, tombstone or retry state.
- **Visibility:** every feed read path goes through one check, `visibleRow`, and list queries select only `recipient IS NULL` or the caller's own rows. Strangers get `NOT_FOUND`. Personal events go only to sockets tagged with that account.

Deadlines need no Alarm. Vote acceptance compares `closes_at` with server time, and the browser derives the reminder stage from `closes_at` and the clock offset in each hello.

## Protocol

Path version: `/api/notifications/v1/feed` and `/v1/user` are hibernating WebSockets. A breaking frame change adds a new path.

```text
Server hello     feed: { type: 'hello', rows, next, now }    user: { type: 'hello', marks, now }
Client request   { id, op, ... }
                 feed ops: snapshot, page, detail, vote      user ops: snapshot, read, dismiss, restore
Server response  { type: 'res', id, ok: true, data } | { type: 'res', id, ok: false, code, failureId? }
Server events    feed: upsert, remove, voted                 user: mark
Heartbeat        literal "ping" / "pong", answered by the platform without waking the object
```

There are no sequence numbers. Each object sends its snapshot in the same synchronous turn that accepts the socket, so nothing can commit in between, and a reconnect gets a fresh hello. Votes are idempotent replacements and marks are monotonic, so a retry after a lost response is safe.

### Authentication

The gateway checks `Origin` against `DAOYUAN_AUTH_ORIGIN`, decrypts the session cookie, derives the account key and forwards the upgrade with internal headers. The socket attachment holds only the account key and absolute session expiry, checked on every message and before every send. An expired socket closes with `4401`. There is no remote revocation. Because the feed object is shared, it refuses frames over 4 KB unread, and an account past 16 sockets has one of them closed; the object may not know which tab is oldest. There is no per-socket request rate limit.

Browsers hide a refused upgrade's status, so after a failed handshake the client sends `POST /api/notifications/v1/ticket`. A 401 means the session ended, so it asks the app to expire the session. A 200 returns a 60-second HMAC ticket, sent as a `Sec-WebSocket-Protocol` value so that it stays out of URLs. This covers WebViews whose handshakes omit partitioned cookies ([#82](https://github.com/1zumIQ/abyss-of-the-dao/issues/82)). A browser that connected this way remembers it for seven days. Whether `fetch` carries the cookie in the affected WebViews has not been verified on a device.

### Client lifecycle

The badge shows from a per-account localStorage value at once. Sockets connect after about 3 seconds, or immediately when the center opens, so a page the visitor leaves at once costs nothing. Reconnection uses jittered backoff up to 30 seconds, resets only after a socket has stayed open for 10 seconds, and pauses while hidden. A visible tab pings every 45 seconds, and once on becoming visible with a 3-second deadline. Hidden tabs keep their sockets, because hibernated sockets are nearly free while reconnecting costs an upgrade. There is no multi-tab sharing; `mark` events keep an account's tabs in step.

## Retirement of the earlier system

Wiki declares deletion tombstones for the retired `SharedFeedActor`, `InboxActor`
and `NotificationActor` classes and no longer exports their inert implementations.
On 2026-11-05 UTC, the Preview tombstone deployment deleted all three namespaces;
Cloudflare readback confirmed their absence. Production still retains the three
namespaces and their unread data until its tombstone is separately deployed.

Run the deployment sequence within the selected environment. Remote writes,
including a merge to its deployed branch, require authorization for that target:

1. Fill `apps/notification-worker/.env.cloudflare.<target>` from [its template](../../apps/notification-worker/.env.cloudflare.example) and deploy the new Worker by hand with `cf:deploy:preview` or `cf:deploy:production`. Like Wiki and Workshop, it holds `DAOYUAN_AUTH_SESSION_SECRET` as a plaintext variable materialized from that file. Rotating the value now spans three Workers and their files. The route attaches here, so clients using the retired HTTP paths receive 404 and their bells stay quiet until the new Wiki client from step 3 is deployed, not merely until the route check in step 2. Old open tabs need a reload; no retired-route response adapter is kept. Workshop administration keeps working on the old Actors.
2. Prove that the route beats the Custom Domain, and that the `101` and subprotocol echo work.
3. Merge the change. Wiki and Workshop builds deploy the new client, the inert classes and the service binding, which needs the Worker from step 1 to exist. Publish a test notice and vote.
4. Connect the Worker's own Workers Builds triggers for later changes, as the [Workers Builds runtime](./cloudflare-workers-builds-runtime.md) describes.
5. After observing retired-URL traffic fall, deploy a tombstone: set `{ "type": "durable-object", "state": "deleted" }` per environment for the three classes. **This permanently deletes the data and needs its own authorization for each environment.** Afterwards only forward recovery exists.
6. Remove tombstone entries only after Cloudflare reports them stale for every
   intended environment.

Before a tombstone, rolling back Wiki and Workshop and removing the route restores the
old system but loses anything written to the new Worker. After deletion, the old
data cannot be restored by a rollback. A lifecycle change requires `wrangler deploy`,
not a version upload; deploy each environment from its own current source baseline.

## Verification

`src/worker/worker.workerd.test.ts` runs the real Worker, Durable Objects, service binding and sockets in workerd through `testing/worker-harness.ts`: admission, tickets, account isolation, ballots and ranks, marks, expiry, administration and delivery after a forced hibernation (Miniflare's eviction control, without waiting for idle eviction). UI and store tests drive a fake socket server. `pnpm test:e2e:notifications:preview` exercises publishing, audience visibility and voting through the local stack on the Preview database, with notification Durable Objects held locally.

Unverified until deployed: real CPU per upgrade, the route precedence above, and behavior on devices.
