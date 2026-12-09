# @daoyuan/workshop-observability

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Workshop failure contract and subsystems, sanitization and fingerprints, failure IDs and copyable details, the consented browser failure channel, HTTP failure correlation, server failure classification, LogTape reporting and the request reporter, whose fallback records a failure with an ID when no reporter is installed, and the capturing test reporter (`/testing`, with its Vitest setup `/testing/vitest-setup`); Workshop keeps the Sentry SDK bootstrap and loader, and Workshop Client holds the route error screen's reporting hook, so this package depends on no UI workspace

## Explicit entry examples

`/failure`, `/support`, `/browser-reporter`, `/server`, `/server/reporter`, `/server/failure-phase`, `/testing` (tests only)
