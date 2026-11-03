# Workshop boundaries

- Own only `/workshop`, `/workshop/**`, `/workshop/api/**`, and `/workshop-static/**`.
- Fail closed unless `DAOYUAN_WORKSHOP_ZONE_ENABLED=true`, including requests made directly to the upstream origin.
- Do not add Discord OAuth routes or global `/api/**` handlers.
- Use plain anchors for cross-zone navigation. User-facing and canonical URLs must use the Wiki origin, never the Workshop upstream origin.
- Workshop is released. Treat Production database migrations, persisted JSON, Registry/ReleaseDocument/CardManifest artifacts, signed `.dymod`, browser state, public APIs, and cross-realm protocols as shipped compatibility surfaces.
- For breaking contract changes, add a new version and a boundary migration/normalizer before emitting it. Keep the old reader while shipped bytes or independently deployed Workshop/Scripts clients can still reach the boundary; do not rebaseline, alias, dual-write, or mutate a shipped version in place.
- Run remote database, WAF, storage and deploy maintenance through `pnpm -s daoyuan db|waf|storage|deploy …` (dry run unless `--apply`); the operations live in `tooling/ops`. Only `env:run:*` for `db:rebaseline:*` and `registry:adopt-current:*` remains a package script.
- Keep applied SQL and migration metadata immutable. Use append-only forward migrations, explicit backfill/validation where needed, and remove old shapes only after documented reachability and retention evidence.
