---
name: daoyuan-start
description: Start DaoYuan development services, synchronize a cloud or local checkout, wait for readiness, and inspect logs. Use as the Codex Cloud Start Skill or whenever an agent needs to run the project.
---

# Start DaoYuan

Work from the repository root. Read `AGENTS.md` and
`docs/operations/cloud-development.md` when configuration is missing.

1. Synchronize the current checkout. This is required in a new Codex Cloud task
   because repository refresh preserves caches without rerunning installation:

   ```bash
   pnpm bootstrap:cloud  # Cloud task
   pnpm bootstrap        # Local checkout
   ```

2. Start the existing development launcher in the background and wait for every
   selected zone:

   ```bash
   pnpm start
   # Or one zone:
   pnpm start -- --zone=wiki
   ```

   `pnpm dev` is the foreground equivalent; do not start a second launcher over
   the same configured ports.

3. Confirm readiness and report the selected loopback origins:

   ```bash
   pnpm services status
   ```

   Wiki defaults to `http://127.0.0.1:3000`, Workshop to `3001`, Scripts to
   `3002`, Check IP to `3003`, and Notifications to `3004`. A configured
   `DAOYUAN_DEV_PORT_OFFSET` shifts every port.

4. On failure, inspect without printing environment files or secrets:

   ```bash
   pnpm services logs
   ```

   Workshop development needs isolated Preview configuration and a non-Production
   database. Do not substitute Production values. Missing provider access is a
   configuration limitation, not a reason to claim readiness or skip required
   tests.

5. Stop only the launcher owned by this checkout when finished:

   ```bash
   pnpm services stop
   ```

For the minimal cloud acceptance check, run `pnpm smoke:cloud`. For change
acceptance, use the README's checks-by-change table and `pnpm verify` when the
full gate is required.
