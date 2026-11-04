# Scripts boundaries

- Scripts is a delivery unit: keep configured entrypoints, module/asset URLs,
  build/release identity, artifact assembly, fixtures and CDN release tooling here.
  Tavern Runtime, Character Creator, Terms Widget and Applause own their complete
  feature implementations, state/persistence, UI, diagnostics, startup/retry/teardown
  lifecycle and behavior tests in their packages. The name `entrypoint` or
  `bootstrap` does not make lifecycle code delivery configuration. Follow the
  [capability boundaries](../../docs/architecture/capability-package-boundaries.md);
  keep these established capability boundaries cohesive. Dedicated App features
  may own their complete implementation and tests; other package boundaries need
  shared use or concrete dependency, runtime, verification or maintenance benefits.
  Do not mechanically package directories, duplicate shared behavior, or let a
  package depend on App source.
- Own only `/scripts/**`, `/scripts/api/**`, and `/scripts-static/**`.
- Fail closed unless `DAOYUAN_SCRIPTS_ZONE_ENABLED=true`.
- When enabled, expose only anonymous read-only test assets with `no-store` and `noindex`; do not add secrets, write APIs, or operational entry points.
- Builds and Vercel deployments must not publish, promote, or purge CDN assets. External CDN writes belong only to the explicit release CLI commands: `pnpm -s daoyuan scripts release --channel <preview|prod> --apply` (Preview also needs `--app-origin https://preview.daoyuan.mayuworld.com`) and `pnpm -s daoyuan scripts publish --channel <preview|prod> --apply` for a built package or `--promote <release-id>`. The `publish:script` package script is retired.
- The character creator is not part of the Scripts CDN release. Scripts only assembles its Regex artifact (`daoyuan creator build`, local); the artifact is delivered by importing it into a Workshop package and publishing that package. Before building or delivering it, read [its runbook](../../docs/operations/character-creator-release.md); historical zone hostnames are not browser origins.
- Keep Widget behavior compatible with the SillyTavern and JS-Slash-Runner fixtures under `third-party/`.
- Workshop is released, and Scripts CDN releases have an independent lifecycle from Workshop deployments. Cross-realm messages, Tavern durable state, installation ledgers, controller capabilities, and shared codecs must tolerate the supported old/new deployment skew before a new writer is promoted.
- Publish only the current writer shape, but retain and test historical readers while released Workshop pages, cached Scripts bundles, Tavern storage, or immutable release URLs can still supply those bytes. Removing a reader requires documented expiry/cleanup and rollout evidence, not merely a same-commit producer update.
