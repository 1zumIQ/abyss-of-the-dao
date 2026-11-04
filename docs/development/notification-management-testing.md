# Notification management local testing

Use `http://127.0.0.1:3000/workshop/admin/notifications`. Wiki at port 3000
proxies Workshop at port 3001; browser authentication and mutations use the
Wiki origin. The notification Worker at port 3004 must also run, so that Workshop
can reach it through its service binding and Wiki can proxy browser sockets to it.

## Start or reuse the development servers

Check existing listeners before starting another process:

```sh
curl -I http://127.0.0.1:3000/workshop
curl -I http://127.0.0.1:3001/workshop
```

Both should return `X-Daoyuan-Zone: workshop`. Reuse healthy servers; otherwise
run `pnpm dev`. For separate terminals, use `pnpm dev:wiki` and
`pnpm dev:workshop:cloudflare`. The separate Wiki command needs
`DAOYUAN_WORKSHOP_ZONE_ENABLED=true` and
`WORKSHOP_ZONE_ORIGIN=http://127.0.0.1:3001` in its local environment;
`pnpm dev` supplies these automatically.

Workshop reads Preview credentials from `.env.cloudflare.preview` and local
origins from `.env.cloudflare.development`. Use the checked-in
`.env.cloudflare.development.example` for the latter: both `DAOYUAN_AUTH_ORIGIN`
and `PUBLIC_SITE_ORIGIN` must be `http://127.0.0.1:3000`. Restart Workshop after
changing the file so its temporary `.dev.vars` is regenerated.

The normal development configuration uses Preview Neon and remote resources
such as R2. Notification Durable Objects run locally in `apps/notification-worker`,
which reads the session secret from Wiki's `.env.local`. Workshop development assets
and HMR use `/workshop-static/`; application URLs stay under `/workshop/`, and
notification sockets use `/api/notifications/v1/*`, which Wiki proxies when `pnpm dev`
sets `NOTIFICATIONS_ZONE_ORIGIN`.

## Browser regression

With the servers running:

```sh
pnpm test:e2e:notifications:preview
```

The suite exercises the real UI, session verification, identity lookup, HTTP
handlers and Durable Objects at desktop and mobile Chromium sizes. It covers permission
gates, Markdown preview, publication, reload, editing, deletion, audience
visibility, poll preview and voting. Screenshots and failure traces go to
`/tmp/daoyuan-notifications-preview-results`. Discord OAuth interaction is
outside this suite; it signs test cookies with the existing session code.

The command activates two fixed synthetic Preview profiles, creating them and
the operator admin grant only if missing. `afterEach` deletes any remaining
notification IDs created by this run through the regular API. Shipped database triggers make
profile identity and role history permanent, so `afterAll` bans those exact
profiles, advances their security revisions and writes typed status audits.
The next run reuses their profiles, usage rows and grant. Existing users and
notifications are never enumerated for cleanup. Let Playwright finish its hooks
and do not run this suite concurrently against the same Preview database.

## Focused transport checks

These commands do not need Preview credentials:

```sh
pnpm --filter @daoyuan/wiki exec vitest run tooling/build/platform/workshop-development-proxy.test.ts tooling/build/platform/notification-development-proxy.test.ts tooling/build/platform/zone-rewrites-build-config.test.ts
pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts tooling/environment/cloudflare-development-base.test.ts
```

They cover HTTP/WebSocket proxying, credential/Origin/body/RSC preservation,
loopback enablement, and namespaced assets. If HTML loads but the page stays
noninteractive, inspect the first failed `/workshop-static/` module request.
A 401/403 administration response indicates an identity or permission result;
a 503 after access succeeds calls for checking Workshop's service binding and
that the notification Worker is running. For manual UI checks, use normal Discord login with a Preview admin
and inspect keyboard focus, long Markdown/polls, and the mobile editor.
