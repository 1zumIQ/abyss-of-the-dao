---
name: daoyuan-preview-acceptance
description: Audit DaoYuan issues in parallel, run Preview and E2E acceptance, and close verified issues when explicitly requested.
---

# Preview acceptance

## Scope

When explicitly invoked, all operations needed for local and Preview acceptance are authorized, including deployments, Preview flags and database changes, test accounts and data, and issue/PR updates and closure. Do not ask for repeated permission. Do not access Production, even read-only, or modify repository application or test code.

## 1. Discover and audit issues

Unless the user narrows the scope, enumerate **all issues**, open and closed, including all pages, and find the active release tracker and linked draft PRs. Prioritize open issues for closure; use closed issues to check existing evidence, related work, and duplicates. For example, from this repository:

```sh
gh api --paginate 'repos/{owner}/{repo}/issues?state=all&per_page=100' \
  --jq '.[] | select(.pull_request == null) | {number, title, state}'
gh pr list --state open --draft --limit 100
```

Start multiple Explorer subagents on non-overlapping batches of the inventory. Have them read each issue, its comments and checkboxes, linked PRs and reviews, and the relevant tests and Preview evidence. For each issue, return its scope, implementation status, E2E and Preview evidence with links and versions, and whether it can be closed or needs a specific check. If subagents are unavailable, perform the same audit directly.

While the audits run, the coordinator starts missing E2E and deployed Preview checks, assigning independent flows to execution-capable subagents where useful. Do not wait for every audit report before testing, or stop at issue review or local component tests when a requested Preview flow can be exercised. Reuse passing E2E and Preview evidence when it covers the issue's behavior and material changes since the tested version; do not rerun it without a reason. Do not ask the user for issue numbers or a commit when they can be discovered from the repository and release records.

## 2. Prepare the candidate

Identify the candidate commit from the active release PR or default branch and fix it in an acceptance record: `pnpm -s daoyuan acceptance start --acceptance <id> --candidate <sha> --target preview [--suite creator-publication|tavern-native]`. Later branch movement is recorded, not adopted; a new candidate gets a new acceptance. Compare the candidate with the active Wiki, Workshop and Notification Worker versions using `pnpm -s daoyuan deploy status --target preview` (or `deploy wait --target preview --commit <sha> [--worker <name>]`), and with the Scripts Preview manifest; build success alone does not prove a version is active, and a version without a source association is unknown, not assumed.

Run every deployment and operation step through the `daoyuan` CLI and follow the [daoyuan-cli skill](../daoyuan-cli/SKILL.md) for its envelope, failure recovery and `--apply` rule. Do not hand-assemble provider commands or write custom fetch or polling scripts.

Update Preview when it is behind, then verify the deployed version or manifest. Before relying on a Worker or database, run `pnpm -s daoyuan deploy check --target preview --worker <wiki|workshop|notifications>` and, for Workshop, `pnpm -s daoyuan db preflight --target preview` and `pnpm -s daoyuan db verify-remote --target preview`; apply pending Preview migrations with `pnpm -s daoyuan db migrate --target preview --apply`. Scripts are released separately from the Workers:

```sh
pnpm -s daoyuan scripts release --channel preview --app-origin https://preview.daoyuan.mayuworld.com
pnpm -s daoyuan scripts release --channel preview --app-origin https://preview.daoyuan.mayuworld.com --apply
```

The first command plans the release; resolve its `data.blockers` before applying. The applied release already verifies the published `latest` bytes; then read `https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/manifest.json` and confirm its `gitSha`. Use the current repository README and deployment configuration for the affected Workers. Record each check in the acceptance (`acceptance record --check <name> --run <runId>`, or `--reused-from/--reused-identity` for evidence reused from CI or an earlier run) and regenerate the report with `pnpm -s daoyuan acceptance report --acceptance <id>` as stages finish; it is read-only and shows completed checks, the current blocker, remaining checks and the next command.

## 3. Run missing E2E and Preview checks

- Use a browser to verify user-facing behavior that no CLI command checks, never as a substitute for an operational step (deploy, migration, release, drift sync or a failed CLI command; see the [daoyuan-cli skill](../daoyuan-cli/SKILL.md)). Use the in-app browser for Workshop embedded in Tavern/iframes when possible; use an external browser if it cannot perform the check. Reuse existing login sessions and sign in yourself. Discord OAuth and other services needed to access Preview are allowed; they are not Production. Ask the user only if their action is necessary.
- Use Preview test data and an isolated local Tavern host when appropriate. Preview flag changes and test-created resources, including Durable Objects, are allowed; do not stop solely because a shared Preview flag must be switched or a test object cannot be individually deleted. Record and restore changed settings when possible, and preserve unrelated user data. Check the host and Helper versions, the character's Worldbook binding, and the Preview Scripts version; repair missing test books or bindings.
- Prevent Production requests from browser processes, builds, iframe children, subresources, and redirects. Parent-tab blocking alone is insufficient; verify the actual isolation. The CDN hostname is shared, so allow only Preview paths. Return only necessary provider fields; never print tokens, cookies, or full Worker binding/configuration objects.
- Use the CLI for operational checks: `daoyuan verify smoke-revalidation --target preview` for Workshop cache refresh, `daoyuan verify image-cache --origin https://preview.daoyuan.mayuworld.com --image-url <url>` for Wiki images, `daoyuan waf plan [--ruleset site|applause|artifact] --check` (every ruleset without `--ruleset`) and `daoyuan storage cors sync --target preview --bucket private|public` for edge and storage drift, `daoyuan creator build --target preview` for a local Character Creator artifact (build only; it proves no saved or published bytes), and `daoyuan creator release --target preview …` (plan, then `--apply` with Preview write authorization) for save → validation → approval → publication → signed `.dymod` readback. When a command fails, run its `debugCommand` before trying anything else.
- For a selected business-chain suite, run `pnpm -s daoyuan verify suite --acceptance <id> --suite <name> --target preview --candidate <sha> …` (plan), then the same with `--apply`; rerunning after an interruption resumes from the record and the authoritative remote state. Native journeys use one fixture from `pnpm -s daoyuan tavern fixture create --port <port> --dependencies <dir> --acceptance <id>`; check `tavern fixture status --fixture <fixture.json> --expect-instance <uuid>` before continuing, and restart with `tavern fixture start` rather than creating a new one.
- Run the checks named by the issues. For repository-wide checks, builds, E2E, and database tasks, use the common slot: `"$(git rev-parse --git-common-dir)/daoyuan-slot" run <name> -- <command>`. Examples include `pnpm test:e2e:auth:dpop-flow`, `pnpm test:e2e:auth:cookie-flow`, and `pnpm test:e2e:notifications:preview`; use the issue's actual commands and Preview target. Never use Queue `preview`, `peek`, or `pull`.
- For publication, follow the required save → validation → approval → build → publication → download/verification → installation path. For the Creator package, `daoyuan creator release` runs save through download/verification (its failing step's `debugCommand` is the granular `creator draft|submission|publication` command); installation is checked in the Tavern host. Read back the resulting state after writes. Normal MOD unpublished content has an 8 MiB per-user quota; administrator DLC, validation snapshots, and artifact sizes have distinct limits. Record the bytes and outcome at the stage tested.

Resolve version, login, and test-environment problems and retry with another permitted browser or setup when needed. Do not treat a test-resource cleanup limitation, a third-party login domain, or a failed approach as the end of acceptance; continue until the requested Preview flow passes, reveals a product failure, or has a concrete blocker that cannot be resolved. Continue independent checks in parallel.

## 4. Update issues and close completed work

Check each passed checkbox and record the tested commit, environment, and result. Update related parent/child issues and PR checkboxes; read back changes. Distinguish local or fault-injected tests from deployed Preview flows, and partial success from a completed flow.

Close an issue when its in-scope development, relevant E2E, and Preview acceptance pass. Do not wait for Production, physical devices, or reproduction on the original reporter's device. For a new or recurring bug, create a linked issue or reopen the original. Keep work open when its requested Preview behavior actually fails or remains untested, and state the specific remaining check.

## 5. Report

Summarize the versions tested, checks passed, issues closed, and remaining failures or blocked Preview checks. Identify any test resources left behind: record what the session created with `acceptance resource` (marking intentional retention and immutable history), plan with `pnpm -s daoyuan acceptance cleanup --acceptance <id>`, and apply only to the named owned resources; the report lists retained and incomplete cleanup. Preserve unrelated work.
