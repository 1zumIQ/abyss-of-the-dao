---
name: daoyuan-preview-acceptance
description: Run scoped DaoYuan Preview and E2E acceptance, audit related issues, and record evidence when explicitly invoked.
---

# Preview acceptance

## Scope

Explicit invocation for acceptance authorizes the local and Preview operations needed within the requested scope, including deployments, Preview flags and database changes, test accounts and data, and issue/PR updates and closure under the contribution guide. Do not ask for repeated permission. Do not access Production, even read-only, or modify repository application or test code.

Follow the [daoyuan-cli skill](../daoyuan-cli/SKILL.md) for command discovery, plans, failure recovery and documented fallbacks. For Preview flag changes not covered by the CLI, use the provider Dashboard under this authorization; record and restore changed settings when possible.

Prevent Production requests from browser processes, builds, iframe children, subresources and redirects; parent-tab blocking alone is insufficient. The CDN hostname is shared, so allow only Preview paths. Return only necessary provider fields; never print tokens, cookies or full Worker binding/configuration objects.

## 1. Establish scope and evidence

Find the related issues, release tracker and PRs from the request and candidate changes. Read their acceptance criteria, comments, implementation and existing evidence; consult closed issues for relevant history and duplicates. Enumerate all issues only for a requested repository-wide audit. Discover issue numbers and candidate commits from repository and release records when available.

Reuse passing E2E and Preview evidence when it covers the requested behavior and material changes since the tested version. Identify the missing checks and affected delivery units. For broad audits, parallelize independent issue batches and checks where useful; known checks need not wait for every audit result.

## 2. Prepare the candidate

Fix the candidate commit and Preview target in an [acceptance record](../../../docs/compose/spec/workshop-cli-operator-authority.md#414-acceptance-domain-acceptance--implemented). Record later branch movement as drift; a new candidate gets a new acceptance. Link executed checks and reused evidence to their original runs and identities, and refresh the report as work progresses.

Follow the [README's deployment guidance](../../../README.md#contributions-and-releases) and [database procedures](../../../docs/compose/spec/workshop-cli-operator-authority.md#42-database-domain-db--implemented) for affected units, updating Preview deployments, migrations or Scripts releases when needed. Verify active Worker source identities and the Scripts Preview manifest for the flows tested. Build success alone does not prove a version is active; a version without a source association remains unknown. Unaffected units need not be redeployed merely to share the candidate SHA.

## 3. Run missing checks

Use the relevant [verification commands and suites](../../../docs/compose/spec/workshop-cli-operator-authority.md#412-verification-domain-verify), issue-specific checks and [README validation/shared-slot guidance](../../../README.md#builds-and-validation). Follow the [Creator release runbook](../../../docs/operations/character-creator-release.md) for publication and host prerequisites, and the [Regex/script resource specification](../../../docs/compose/spec/workshop-regex-script-assets.md) for its storage and quota rules. A local artifact build or Scripts CDN release alone does not establish installed Creator delivery.

- Exercise user-facing behavior in a browser when CLI checks do not cover it. Prefer the in-app browser for Tavern/iframe flows when capable; reuse login sessions and sign in yourself. Discord OAuth and other services needed to access Preview are allowed. Ask the user only when their action is necessary.
- Use Preview test data and an isolated [Tavern fixture](../../../docs/compose/spec/workshop-cli-operator-authority.md#415-tavern-fixture-domain-tavern--implemented) for native journeys. Check relevant host, Helper, Worldbook binding and Scripts versions; repair missing books or bindings only in the isolated test setup. Preserve unrelated user data.
- Read back resulting state after writes, including published artifact bytes and native installation where the requested flow requires them. Distinguish local or fault-injected tests from deployed Preview behavior and device-specific evidence; leave untested requirements explicit.
- Never use Queue `preview`, `peek` or `pull`; follow the [Queue diagnosis guidance](../../../docs/operations/observability.md).

Resolve version, login and test-environment problems, trying another permitted browser or setup when needed. Continue until the requested flow passes, reveals a product failure or has a concrete blocker that cannot be resolved; continue independent checks. A test-resource cleanup limitation alone does not end acceptance.

## 4. Update issues and report

Follow the [contribution guide's issue closure rules](../../../CONTRIBUTING.md#commits-issues-and-pull-requests). Record integration status separately from deployment acceptance; Preview success is not a universal prerequisite for closing an integrated fix. Acceptance tasks remain incomplete while their own required checks fail or remain untested. Update only supported checkboxes in related issues and PRs, link the tested commit, environment and evidence, and read back changes. Reopen the original issue when the same problem persists; create a linked issue for a distinct new bug.

Track session-created resources in the acceptance record and follow its cleanup procedure for owned disposable resources only; retain shared resources and immutable publication history. Report the tested versions, evidence, issue updates, failures, untested requirements, concrete blockers and resources left behind.
