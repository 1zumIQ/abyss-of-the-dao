# Scripts boundaries

- Scripts is a delivery unit: configured entrypoints, module and asset URLs, build and release identity, artifact assembly, fixtures and CDN release tooling. Tavern Runtime, Character Creator, Terms Widget and Applause keep their implementation, lifecycle and behavior tests in their packages ([capability boundaries](../../docs/architecture/capability-package-boundaries.md)); a file named `entrypoint` or `bootstrap` is not thereby delivery configuration.
- Own only `/scripts/**`, `/scripts/api/**` and `/scripts-static/**`. Fail closed unless `DAOYUAN_SCRIPTS_ZONE_ENABLED` is exactly `true`; when enabled, expose only anonymous read-only test assets with `no-store` and `noindex`.
- Builds and deployments never publish, promote or purge CDN assets; only the explicit `daoyuan scripts release` and `daoyuan scripts publish` commands with `--apply` do ([releases](../../README.md#contributions-and-releases)).
- The character creator is not part of the Scripts CDN release: read [its runbook](../../docs/operations/character-creator-release.md) before building or delivering it.
- Keep Widget behavior compatible with the SillyTavern and JS-Slash-Runner fixtures under `third-party/`.
- Scripts CDN releases and Workshop deployments ship independently. Cross-realm messages, Tavern durable state, installation ledgers and shared codecs tolerate old/new skew before a new writer is promoted, per [data and production compatibility](../../CONTRIBUTING.md#data-and-production-compatibility).
