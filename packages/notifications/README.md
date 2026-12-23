# @daoyuan/notifications

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Site notification socket frames | path-versioned `/api/notifications/v1/*` | New lineage from the [dedicated Worker decision](../../docs/decisions/2026-10-30-dedicated-notification-worker.md). A breaking frame change adds a new path, because open tabs keep their build. `@daoyuan/notifications/contracts` |
| Site notification stored polls | Envelope v1 | `NotificationFeed.polls` lives in durable storage, so retain readers once shipped. Other Feed and User columns are relational. `packages/notifications/src/worker/feed.ts` |
| Site notification Feed rows and senders | additive SQLite columns | `sender`, `batch_id`, `recipient_discord_id`, `read_stage` and `dismissed` were added to shipped rows with NULL defaults; readers show NULL as an unknown sender, recipient or read state. The `senders` table is new; its `paused` flag is checked on every send. A User object forwards each mark to the Feed after answering, so read state reaches only rows written or marked since. `packages/notifications/src/worker/feed.ts` |
| Site notification administration RPC | v1 per lineage | Commands and results cross independently deployed Workshop and Worker units. The page-numbered `list` and the single-notice `create` are retired: `main-cf` f953c258d (2026-11-10) was the last Production Workshop that called them, ee130f1e8 (2026-11-17) replaced it, and a straggler now gets a missing-method RPC error. The lists, send, retraction and sender reads and pauses are new v1 lineages that a Workshop reaching an older Worker fails closed on until the Worker deploys. The shared error codes gained `SENDER_PAUSED`, which only those new methods return. `@daoyuan/notifications/contracts` |
| Site notification administration HTTP | v1 per lineage | List responses are first-party page reads and change in place under the page refresh policy; the shipped page-numbered list response is gone. Mutation commands and results keep their shipped v1 bytes; the single-notice publish at the base path is retired: f953c258d was the last page that posted there, the 30-day session bound from ee130f1e8 (2026-11-17) has passed, and a straggler gets 405. The form's send command, the recipient directory and retraction are new v1 lineages. `@daoyuan/notifications/contracts` |
| Earlier site notification HTTP, socket, RPC and Actor storage | retired | Removed under the owner's start-empty decision, with reachability evidence in the [decision](../../docs/decisions/2026-10-30-dedicated-notification-worker.md#reachability-evidence-for-removed-readers). Old tabs receive 404. Clearing the stored data still needs separately authorized tombstones. |
