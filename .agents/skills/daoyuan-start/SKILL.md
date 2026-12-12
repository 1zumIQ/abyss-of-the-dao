---
name: daoyuan-start
description: Start DaoYuan development services, wait for readiness and inspect logs. Use as the Codex Cloud Start Skill or whenever an agent needs to run the project.
---

# Start DaoYuan

Run from the repository root. Follow the
[local development guide](../../../README.md#local-development); in a cloud task,
also follow the [cloud runbook](../../../docs/operations/cloud-development.md).

1. Synchronize the checkout after a repository refresh or dependency change:

   ```bash
   pnpm bootstrap:cloud  # Cloud Core snapshot
   pnpm bootstrap        # Local checkout
   ```

   For solver work add `--with-rust` to cloud bootstrap. For browser tests add
   `--with-browsers`, and for Tavern host fixtures add `--with-fixtures`.
   The flags combine. Local checkouts can also use `pnpm setup:solver` or
   `pnpm setup:e2e`. See [Core and optional toolchains](../../../docs/operations/cloud-development.md#core-and-optional-toolchains).

2. Start the existing launcher and wait for readiness:

   ```bash
   pnpm start
   # Or select zones with: pnpm start -- --zone=wiki
   ```

3. Confirm readiness:

   ```bash
   pnpm services status
   ```

4. On failure, inspect logs without reading or printing environment files:

   ```bash
   pnpm services logs
   ```

   Missing provider configuration is a limitation to report, not a reason to
   claim readiness or substitute Production credentials. In a cloud task,
   `pnpm bootstrap:cloud` writes the ignored `.env*` files from the
   environment's Preview variables, and the zones read those variables directly
   when a file is missing. Report a missing variable; never print or commit an
   environment file.

5. When finished, stop only this checkout's managed launcher:

   ```bash
   pnpm services stop
   ```

Use the README's checks-by-change table for change acceptance. The cloud runbook
defines the additional cloud smoke test.
