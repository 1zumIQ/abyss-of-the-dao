# Workshop public API errors

The stable public codes and their handling are in the [third-party API guide](../../guides/daoyuan-workshop-api.md#typescript-and-supported-surface).

## Completion ownership

Host attempt completion contains the frozen successful value or closed empty/invalid/read-failed/superseded/stale outcome. Same-generation callers share completion. Replacement settles the old attempt and transparently follows the current one; supersession is private. Uninstall ends current/future retained calls as stale. Methods never initiate scans, polling or retries themselves, so a boolean retryable flag would not express the actual lifecycle.

Classify at the narrow boundary with complete evidence: trusted absence is empty; failed ownership/ledger/projection is invalid; unsupported capabilities, reads, timeouts or subscription failures are read-failed. Never turn failed classification into empty or expose stale/partial/fabricated indexes. Keep raw exceptions at the existing console owner. Public errors do not reveal host content or mutable metadata.

Verify all public codes, concurrent calls, replacement, mutation-deferred refresh, uninstall/reinstall, stable completion, privacy and the current frozen three-method facade. Third parties narrow codes from `unknown`, without depending on private classes. Shipped future evolution follows [schema evolution](../../architecture/schema-evolution.md).
