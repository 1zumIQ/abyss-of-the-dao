# Scripts zone

- Owns `/scripts/**`, `/scripts/api/**`, and `/scripts-static/**` only.
- The zone is disabled unless `DAOYUAN_SCRIPTS_ZONE_ENABLED=true`.
- Enabled resources are anonymous read-only test assets with `no-store` and `noindex`.
- Vercel builds must never publish, promote, or purge CDN assets.
- CDN writes are allowed only through explicit release CLI commands.
- Keep SillyTavern and JS-Slash-Runner compatibility verified against `third-party/`.
