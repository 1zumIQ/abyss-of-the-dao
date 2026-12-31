# Releases

Follow the [contribution guide](../../CONTRIBUTING.md) for engineering rules,
Conventional Commits, PR descriptions and issue closure. Keep the originating
issue linked in issue-driven commits and release PRs.

> [!IMPORTANT]
> Get explicit authorization before pushing, releasing, deploying, using `--apply`,
> writing to remote services or running paid operations. A code change grants
> none of these permissions. Dry runs and plans are read-only.

## Choose the target

| Target | Branch workflow | Automatic builds |
| --- | --- | --- |
| Preview | Open task PRs against `dev-cf`, the default branch. | Matching Wiki, Workshop, Notification and OG Worker changes |
| Production | Open a release PR from `dev-cf` to `main-cf`. Merge only after checks and explicit Production authorization. | Matching Wiki, Workshop, Notification Worker, OG Worker and Check IP changes |

Preview and Production are independent. Production does not require a Preview
release or Preview acceptance.

- Scope migrations, deployments, Scripts releases, flags and acceptance to the
  requested target. Respect migration and reader/writer ordering.
- Reuse relevant checks, verify the target configuration and confirm the deployed
  result. Report any verification limits.
- Check live provider settings against the repository. GitHub's default branch
  and Cloudflare deployment branches are independent.

Scripts' Vercel configuration allows automatic Preview builds only on `dev` and
disables automatic Production deploys on `main`. Verify live settings before acting.

## Worker deployments

See [Workers Builds](../architecture/cloudflare-workers-builds-runtime.md)
for each app's build and deployment settings. For Script Review, follow the
[deployment order](../compose/spec/workshop-script-security-review.md#deployment-order-and-rollback)
for Queues, migrations, the Flagship key, AI Gateways, Agent settings, the
reference snapshot and the lifecycle rule.

**Apply database migrations before you merge.** Merging into a target's branch
deploys its Workers automatically, but no build applies a migration. Workshop's
deployment stops while its database lacks a table or column the new version
reads, and names what is missing; the running version keeps serving. Apply the
migration, then retry that build. The check covers no other kind of migration.
From the pull request's checkout, review the dry run, then add `--apply` with
explicit authorization. The deployed version must keep working on the new schema.

```bash
pnpm -s daoyuan db migrate --target <preview|production>
```

After checks and release authorization, dry-run the selected Worker first.
Omitting `--worker` checks every Worker in the target.

```bash
pnpm -s daoyuan deploy check --target <preview|production> --worker <worker>
```

| Application | Dry run | Preview deploy | Production deploy |
| --- | --- | --- | --- |
| Wiki | `daoyuan deploy check --worker wiki` | `pnpm deploy:wiki:preview` | `pnpm deploy:wiki:production` |
| Workshop | `daoyuan deploy check --worker workshop` | `pnpm workshop:deploy:cloudflare:preview` | `pnpm workshop:deploy:cloudflare:production` |
| Check IP | `daoyuan deploy check --target production --worker check-ip` | No Preview environment | `pnpm deploy:check-ip` |
| Notifications | `daoyuan deploy check --worker notifications` | `pnpm deploy:notifications:preview` | `pnpm deploy:notifications:production` |
| OG images | `daoyuan deploy check --worker og` | `pnpm deploy:og:preview` | `pnpm deploy:og:production` |

The OG Worker's [first deployment](../architecture/og-image-worker.md#deployment-order)
to Production follows Wiki's and its build may need one retry. Leave
`workshop-personalized-shares` off in Production until the
[three readers and rollback builds](../architecture/og-image-worker.md#deployment-order)
are ready. The operator opens it in Flagship without another release.

**Verify active traffic** even after a successful build. Use `status` to see
version UUIDs, traffic shares and the build behind each version. Use `wait` to
watch for a specific commit. Both commands are read-only.

```bash
pnpm -s daoyuan deploy status --target <target> [--worker <worker>]
pnpm -s daoyuan deploy wait --target <target> --commit <sha> [--worker <worker>]
```

**Plan a rollback.** Review the plan before using `--apply` with explicit authorization.

```bash
pnpm -s daoyuan deploy rollback --target <target> --worker <worker> --version <uuid>
```

<details>
<summary>Workshop Preview promotion and retry safety</summary>

The Preview dry run checks upload packaging and trigger configuration.
Apply pending legacy Durable Object migrations separately before version upload.

1. The script builds the Worker and uploads it with `wrangler versions upload`.
2. It sends 100% of traffic to the returned version ID with `wrangler versions deploy`.
3. It applies configured triggers and enqueues Registry metadata reconciliation.

If promotion or a later step fails, check active traffic before retrying.
The new version may already be serving when a trigger or Registry step fails.

</details>

## Scripts CDN

Application builds and deployments leave Scripts CDN assets unchanged.
See the [character creator runbook](./character-creator-release.md)
for creator publication.

1. Select one channel and complete its validation.
2. Run the matching command **without** `--apply` first. Resolve any blockers,
   such as a dirty working tree for `prod`.
3. With explicit authorization, run only the selected command below to publish.

**Production**

```bash
pnpm -s daoyuan scripts release --channel prod --apply
```

**Preview**

```bash
pnpm -s daoyuan scripts release --channel preview --app-origin "${DAOYUAN_PREVIEW_ORIGIN:?}" --apply
```

## Operations CLI

The [`daoyuan` CLI](../compose/spec/workshop-cli-operator-authority.md)
is the [single entry point](../decisions/2026-11-03-daoyuan-cli-single-entry.md)
for development and agent operations. Agents follow the
[`daoyuan-cli` skill](../../.agents/skills/daoyuan-cli/SKILL.md) for command selection
and failure recovery.

```bash
pnpm -s daoyuan                               # List commands
pnpm -s daoyuan schema db migrate             # Inspect flags as JSON Schema
pnpm -s daoyuan waf plan --check              # Check every ruleset for drift
pnpm -s daoyuan db migrate --target preview   # Dry run
```

Agents and CD use `pnpm -s daoyuan <command>` to keep pnpm failure messages
out of stdout. Runs log to `.daoyuan/runs/<id>/` and print one JSON envelope.
`dev start` streams server output instead.

| Exit code | Meaning |
| --- | --- |
| `0` | Passed |
| `1` | Failed |
| `2` | Blocked by missing credentials or environment |
| `3` | Manual decision required |

<details>
<summary>Where CLI commands and app bindings live</summary>

- **CLI.** `tooling/daoyuan-ops-cli/src` owns the kernel, contracts and one
  implementation per command. See the [CLI design](../decisions/2026-11-03-daoyuan-cli-capabilities.md).
- **Apps.** Each `daoyuan.config.ts` uses `@daoyuan/app-manifest`
  (`tooling/app-manifest`). Apps keep their libraries and depend only on the
  manifest for command declarations. The CLI loads these from disk.
- **Discovery.** The CLI reads declarations only at workspace roots under
  `apps/*` and `tooling/*`. Packages declare no commands and depend on neither
  the CLI nor the manifest.
- **Data.** `tooling/data-operations` binds `daoyuan version` and
  `daoyuan assets images` through the package entries of `@daoyuan/data` and
  `@daoyuan/card-data`.

As the CLI takes over operations and development commands, it replaces the
corresponding package scripts. Builds, Worker deploy writes and operations
outside CLI coverage retain their package scripts.

</details>

## Agent-friendly Markdown

`DAOYUAN_ENABLE_AGENT_FRIENDLY` controls the Wiki's
[Markdown documents](../architecture/wiki-cloudflare-runtime.md#markdown-documents),
content negotiation, the links pages give to their documents and agent
discovery at build time. This public flag accepts lowercase
`true` or `false` and defaults to `true`.

| Environment | Set explicitly | Result |
| --- | --- | --- |
| Preview | `false` | `/md/...`, `/sitemap.md` and `/llms.txt` return `404`. Pages stop negotiating Markdown and linking to it. |
| Production | `true` | Markdown and agent discovery are enabled. |
