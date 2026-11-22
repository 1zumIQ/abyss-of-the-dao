# @daoyuan/review

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

review contracts and feedback, the review diff and content-diff baseline reads; server queue and submission reads, reviewer presence, asset previews, the atomic decision and publication admission and reviewer publication reads; queue, submission, decision and publication views with their route builders

## Explicit entry examples

`/domain`, `/domain/*`, `/content-diff`, `/content-diff/*`, `/server/*`, `/ui/*`, `/ui/client/*`, `/ui/data/*`, `/ui/routes`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Review decision response | current-only v2 with role-only reviewer identity | Every server writes v2 since `3e16ff9a9` (2026-10-13), Production `main-cf` (`d1545e705`) included, and this POST mutation response is never persisted, so no v1 bytes can arrive: the v1 reader is retired, a stale response fails closed and the page refreshes. UI derives English/Chinese labels from the role. Database decisions stay unchanged; the v1 request command gained only the optional opaque `analysisViewToken` (an earlier server strips it, an earlier page omits it), which Script Review's decision record reads |
| Review detail | current-only v4 with script-capable bundled sections | Read current detail responses, including required summary, tags, relations, the MOD owner's `publisher` (name and @username, null for DLC; added in place) and role-only decision identity. Older HTTP shapes require refresh; stored Submission and decision history retain their owning decoders. |
| Review sections | current-only v3 | Read current section responses with explicit entry metadata and tagged entry-content previews, including scripts. Older HTTP shapes require refresh. Request commands are unchanged; the queue command gained an optional lane. |
| Review diff and raw entry | current-only v2 each | Bounded diff and raw entry responses keep their entry-content tags, including script kinds at EC 2; obsolete outer v1 responses require refresh. The full content diff stays a per-request server value. |
| Review desk queue and decisions | current v1 | The desk reads both as current-only first-party page projections (schema evolution §2.1). The queue response of `/workshop/api/review/submissions` changed in place: oldest-first rows with the publisher by name, base version, submission-time checks and resource counts, plus triage lane counts; the desk rejects shipped bytes and refreshes. The operator CLI (`daoyuan workshop submission list`) also reads the queue, from Workshops deployed before or after its checkout, so within v1 the request keeps `packageType`, `limit` and `cursor`, and the response keeps `nextCursor` and the `submissionId`, `packageId`, `version`, `packageType`, `displayName` and `submittedAt` of each `items[].submission`; any other change to them takes a new envelope version. The CLI's reader of flat rows is retired: Production `main-cf` last wrote them at `d1545e705` (2026-11-10) and writes desk rows since `04a7cd8f5` (2026-11-17), the response is sent `no-store` and never persisted, and a Workshop still sending flat rows would fail the CLI closed with a decode error. `/workshop/api/review/decisions` is new at v1. The queue request gained an optional `lane` that defaults to all; its cursor keeps its shape but now pages oldest first; domain/contracts, domain/transport and domain/desk |
| Review presence | current v1 | Current-only first-party page projection (schema evolution §2.1). `PUT /workshop/api/review/submissions/{submissionId}/presence` (no body) renews the viewer's presence on a waiting submission and answers the other reviewers who have it open; `DELETE` leaves it. Queue rows gained the reviewers who have each submission open, the viewer marked, in place. Rows live in `workshop_review_presence` and expire after two minutes; domain/presence, domain/desk, server/presence |
| Review desk publication tasks | current v1 | Current-only first-party page projection (schema evolution §2.1): each publication operation with the approval that started it (work title, publisher and approver by name). It replaced the bare operations response of `/workshop/api/review/publications` in place, keeping the publication HTTP envelope version; shipped bytes are rejected and an open desk refreshes; domain/desk |
| Other review/validation/publication | each shipped v1 | WorkItem remains draft/awaiting_review/rejected/approved/published; review action approve/reject; Report v1 uses rulesetVersion. Does not override separately registered changed lineages |

Review detail optional `initialSections` is emitted only when the page explicitly queries it, reuses section pagination, and is not persisted. Metadata refreshes omit it and use existing section reads. Unsupported queries surface their errors without retrying a legacy URL. See [HTTP lifecycle](../../docs/compose/spec/workshop-hot-path-performance.md#review-http-lifecycle-and-compatibility).

Decision v2 and current detail v4 responses carry only reviewer role; display labels belong to UI I18N. Detail and section reads follow the first-party page refresh policy and retain no older HTTP readers. The decision mutation response reads only v2; stored decisions and immutable Submission content retain their own decoders. Database role codes and section commands are unchanged, the queue command gained only its optional lane; the decision request gained only an optional analysis view token in the same version.
