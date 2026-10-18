# Workshop boundaries

- Own only `/workshop`, `/workshop/**`, `/workshop/api/**`, and `/workshop-static/**`.
- Fail closed unless `DAOYUAN_WORKSHOP_ZONE_ENABLED=true`, including requests made directly to the upstream origin.
- Do not add Discord OAuth routes or global `/api/**` handlers.
- Use plain anchors for cross-zone navigation. User-facing and canonical URLs must use the Wiki origin, never the Workshop upstream origin.
