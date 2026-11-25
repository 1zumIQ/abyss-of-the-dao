# Upload reservation presentation

Under the [target package boundaries](../../architecture/capability-package-boundaries.md), Assets owns quota/read-model and upload lifecycle implementation and repositories; Editor composes author-facing quota presentation, and Workshop Administration owns administrative views. The App binds pages/routes and configured providers. These source moves are not claimed as implemented.

The supported upload flow is the [server-owned bounded upload](./workshop-immediate-cleanup-rebaseline.md). Browser presigned grants, provider callbacks, Raw reconciliation and their former endpoints are retired; they are not current compatibility or recovery paths.

Dashboard quota pressure remains `privateBlobBytes + privateBlobReservedBytes`. Show actual storage and temporary upload reservation as separate accessible labeled values in compact desktop and mobile views, retaining the total 128 MiB meter. Do not equate a reservation with persisted image data. Owning read models and quota enforcement retain their contracts.

PostgreSQL, HTTP and object storage do not form a distributed transaction. Preserve explicit commit outcomes, owner-scoped idempotency, cancellation, deadline cleanup and exact object-byte settlement. Report unexpected provider failures through safe stable categories without tokens, signed URLs, private paths, credentials or raw provider payloads. Shipped evolution follows [schema evolution](../../architecture/schema-evolution.md).
