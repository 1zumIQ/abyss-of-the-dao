# Workshop public API errors

## Stable codes

| Code | Meaning | Recovery |
| --- | --- | --- |
| `WORKSHOP_IMAGES_EMPTY` | Trusted current character has no available images | Use caller fallback; avoid tight retries |
| `WORKSHOP_IMAGES_INVALID` | Installed ownership/inventory or image projection is unsafe | Do not use partial/stale data; inspect/reapply configuration |
| `WORKSHOP_IMAGES_READ_FAILED` | Current host read could not complete | Retry after host/character/Workshop state changes |
| `WORKSHOP_API_STALE` | Retained facade was terminated | Discover the current global facade again |

Only `code` is public. Name, message, class identity, stack, cause and internal reasons/stages/IDs are not third-party contracts. `WORKSHOP_IMAGES_UNAVAILABLE` was retired before launch; do not add a parallel umbrella alias. Stable English codes carry meaning independently of localized UI. `getEntry()` uses its entry-specific codes in [the entry contract](./workshop-installed-entry-api-term-widget.md).

## Completion ownership

Host attempt completion contains the frozen successful value or closed empty/invalid/read-failed/superseded/stale outcome. Same-generation callers share completion. Replacement settles the old attempt and transparently follows the current one; supersession is private. Uninstall ends current/future retained calls as stale. Methods never initiate scans, polling or retries themselves, so a boolean retryable flag would not express the actual lifecycle.

Classify at the narrow boundary with complete evidence: trusted absence is empty; failed ownership/ledger/projection is invalid; unsupported capabilities, reads, timeouts or subscription failures are read-failed. Never turn failed classification into empty or expose stale/partial/fabricated indexes. Keep raw exceptions at the existing console owner. Public errors do not reveal host content or mutable metadata.

Verify all public codes, concurrent calls, replacement, mutation-deferred refresh, uninstall/reinstall, stable completion, privacy and the current frozen three-method facade. Third parties narrow codes from `unknown`, without depending on private classes. Shipped future evolution follows [schema evolution](../../architecture/schema-evolution.md).
