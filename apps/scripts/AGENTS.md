# Scripts boundaries

- Own only `/scripts/**`, `/scripts/api/**`, and `/scripts-static/**`.
- Fail closed unless `DAOYUAN_SCRIPTS_ZONE_ENABLED=true`.
- When enabled, expose only anonymous read-only test assets with `no-store` and `noindex`; do not add secrets, write APIs, or operational entry points.
- Builds and Vercel deployments must not publish, promote, or purge CDN assets. External CDN writes belong only to explicit release CLI commands.
- Keep Widget behavior compatible with the SillyTavern and JS-Slash-Runner fixtures under `third-party/`.
