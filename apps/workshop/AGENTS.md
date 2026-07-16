# Workshop zone

- Owns `/workshop/**`, `/workshop/api/**`, and `/workshop-static/**` only.
- Keep cross-zone navigation as plain anchors.
- Do not add Discord OAuth routes or global `/api/**` handlers.
- The zone is disabled unless `DAOYUAN_WORKSHOP_ZONE_ENABLED=true`.
- Canonical URLs use the Wiki user-facing origin, never the Workshop upstream origin.
