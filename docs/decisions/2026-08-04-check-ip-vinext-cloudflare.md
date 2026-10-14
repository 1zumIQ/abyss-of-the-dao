# ADR: Migrate Check IP to vinext and Workers Builds

> Status: Implemented. Date: 2026-08-04.
>
> Specifications: [project structure](../architecture/project-structure.md), [Workers Builds runtime](../architecture/cloudflare-workers-builds-runtime.md).
>
> Prerequisites: [independent Check IP](./2026-07-31-independent-check-ip-app.md), [Workers Builds/GitHub](./2026-08-01-cloudflare-workers-builds-github.md).

## Context

Check IP originally used Next/Vercel with Production `check-ip.mayuworld.com`. Wiki/Workshop already used vinext/Workers and `dev-cf` Preview/`main-cf` Production Git builds. Check IP should join that release control plane and transfer the Production domain to Workers.

## Decision

1. Add a Cloudflare line using vinext/`@cloudflare/vite-plugin`, Worker `src/app/cloudflare-worker.ts`, `wrangler.jsonc` Worker `daoyuan-check-ip`, Production custom domain `check-ip.mayuworld.com`, and `cloudflare-builds:{prepare,deploy}` entry commands.
2. Retain Vercel `vercel.json`, `next build`, `dev:vercel`, and Project `check-ip`; after domain cutover, remove that domain from Vercel and leave the project idle without Production traffic.
3. Add a fifth connected project, Production-only `daoyuan-check-ip` on `main-cf`. The lightweight diagnostic service has no Preview Worker/nonproduction branch builds. Other branch/trigger/command boundaries follow the August 1 decision/specification.
4. Wrangler Custom Domain deployment takes over DNS, replacing the old Vercel CNAME; after cutover verification remove the domain from Vercel. First deployment/DNS writes are separately authorized and auditable.
5. Preserve badge behavior: Cloudflare uses `CF-Connecting-IP`/`CF-Connecting-IPv6`/`CF-IPCountry`, Vercel uses `@vercel/functions`. Diagnostic display is not a security boundary. No runtime secrets/bindings; only shared NODE_VERSION/PNPM_VERSION/DAOYUAN_ENVIRONMENT build variables.

## Consequences

Check IP gains commit/build/deployment traceability and stays within Cloudflare with direct visitor headers rather than a Vercel origin hop. Vercel remains idle; deleting its line/fallback requires a separate decision. Five projects permit up to three independent `main-cf` builds (Wiki/Workshop/Check IP), with isolated watch paths. Local `deploy:check-ip:check` dry run owns candidate verification.
