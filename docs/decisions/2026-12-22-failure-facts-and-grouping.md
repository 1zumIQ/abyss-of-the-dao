# ADR: Failures state their own facts, and one policy groups them

> Status: Accepted.
>
> Date: 2026-12-22
>
> Amends: [one failure reporting contract](./2026-12-08-failure-reporting-contract.md)
> and [application and platform observability](../operations/observability.md).

## Context

The [reporting contract](./2026-12-08-failure-reporting-contract.md) gave every
runtime one failure ID, one tag vocabulary and surviving causes. Triage of
December 14–22 ([#1284](https://github.com/1zumIQ/abyss-of-the-dao/issues/1284),
[#1400](https://github.com/1zumIQ/abyss-of-the-dao/issues/1400): 606 reports in
45 groups) still needed manual reading of exception chains. Comparing the live
events with the code that raised them showed why:

- **Facts were dropped at the reporter.** Errors held a typed reason, such as
  `INDEX_SOURCE_UNAVAILABLE` or `REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE`, but
  only a hand-built projection reached the record. Without one the record said
  `UnknownFailure`.
- **Transports named the operation.** Every shared read was `request_data` and
  every authoring request `authoring_request`. Group 7Y held a review listing
  and a download count.
- **Groups followed the caller.** One browser chunk that failed to load opened a
  group per action (8J, 8K, 8M). One Registry failure had two fingerprints,
  depending on when the consented SDK finished loading (45 and 8H, 8R and 8T).
- **The same failure was read more than once.** Copied reports derived their
  own operation, stage and outcome, and often disagreed with the event. The
  Tavern host derived one reason for the event and another for the wire.
- **An interrupted transfer read as invalid content** (8R, 8T).
- **Retries looked like new failures.** 461 Preview events had no work item and
  no sign of which delivery was the last.

## Decision

1. **An error states its facts.** Its class declares `_tag`, a single-token
   `reason` and, where known, `code` and `stage`. `readFailureFacts`
   (`@daoyuan/monitoring/failure-facts`) is the only reader. A reporter never
   interprets a name, message or stack, and an owner projects by hand only
   facts its error cannot hold.
2. **A shared dependency names itself.** An error that many operations meet also
   states its `component`. The deepest one in the cause chain is the failure's
   `fault`: component, reason and stage, so a store that could not reach the
   database is a database fault. It is recorded beside the operation
   (`daoyuan.component`) and never replaces it.
3. **One grouping policy.** `failureFingerprint`
   (`@daoyuan/monitoring/failure-grouping`) serves Workshop, Wiki and Tavern:
   by fault, else by the owner's classification of its operation, else by the
   SDK's exception grouping within that operation. A reason that says the owner
   did not recognise the failure (`unexpected-error`) never groups. Only fixed
   labels take part.
4. **The caller names the operation.** Every Workshop request client requires
   `{ subsystem, operation }`, which equals the server handler's name for the
   same request, so both events of one request read alike.
5. **One description per browser error.** `createBrowserFailureReports` keeps
   the failure ID, operation and facts of the first report. The Console line,
   the event, the copied report and a later send all read it.
6. **One outcome vocabulary.** `FAILURE_OUTCOMES`: `not_submitted`, `rejected`,
   `committed`, `partial`, `unknown`. Records, tags and copied reports use it;
   richer domain evidence, such as each Tavern write, stays with its domain.
7. **The layer that retries says whether it will.** Background records carry
   `attempt`, `terminal` and a work item. Queue consumers report the first
   delivery and the last one as errors and those between as warnings. The
   warning of a repeated attempt never stands in for the failure that ends the
   work: a record is superseded only by a higher level.
8. **One record per error object.** `@daoyuan/monitoring/recorded-failures`
   replaces the separate Workshop and Monitoring registries.

Rejected: a shared error superclass or a global reason enum, which would move
domain meaning into Monitoring; and suppressing retries by rate or sampling,
which would hide a defect that starts mid-retry.

## Consequences

- Adding a failure means adding facts to its error class. No reporter, tag or
  grouping rule changes.
- Some Sentry issues regroup once. Old issues remain as history; resolve them
  against the release that contains this change rather than waiting for a
  matching new event.

  | Before | After |
  | --- | --- |
  | `observability/request_data`, `authoring/authoring_request`, `administration/notification_request` | One group per operation and reason |
  | `load_consumer_snapshot` and `local_preview_start` for one Registry failure (45, 8H, 8R, 8T) | `component/registry_snapshot` by reason and stage |
  | One group per Preview action for a chunk that did not load (8J, 8K, 8M) | `component/<page part>` |
  | A database connection failure per route, named by the driver's last socket message (8V) | `component/database` |
  | A missing column met by Registry maintenance and package deletion (PREVIEW-29, PREVIEW-2A) | `component/registry_persistence` |
  | Drift, catalog and other failures in `consume_registry_metadata_maintenance` (PREVIEW-26, PREVIEW-28) | One group per maintenance reason |
  | One missing Wiki Dataset per page (8W, PREVIEW-24, PREVIEW-25) | `component/wiki_dataset` by reason and resource kind |
  | Wiki browser failures by browser wording (85, T) | By operation, reason and stage |
  | Bootstrap and runtime Tavern failures as `unexpected-error` | By their stated reason |

- Classified Workshop and Tavern fingerprints that already named a reason are
  unchanged.
- A shared component merges separate causes with one reason, such as two
  missing columns. The events keep their own exception and SQLSTATE.

- An unknown Local Preview failure is sent as its original exception, redacted
  like any other, instead of a constant message without a cause.
- A read whose body stops is retried as a lost connection in the editor, as the
  shared client already did. Interrupted Registry transfers show the
  connectivity message rather than invalid content.
- A page still on host message v12 rejects a failure that carries v13 `readback`
  evidence, as it does a v13 refusal origin. Deploy the Workshop page before
  Scripts.
- Outcome words in copied reports changed: `not_sent` is now `not_submitted` and
  `unconfirmed` is `unknown`.
