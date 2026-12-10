# Workshop boundaries

- Own only `/workshop`, `/workshop/**`, `/workshop/api/**` and `/workshop-static/**`; add no Discord OAuth routes and no global `/api/**` handlers.
- Every entry point fails closed unless `DAOYUAN_WORKSHOP_ZONE_ENABLED` is exactly `true`, including requests made directly to the upstream origin.
- Cross-zone navigation uses plain anchors. User-facing and canonical URLs use the Wiki origin, never the Workshop upstream origin.
- Workshop is released: its database, persisted JSON, Registry and release artifacts, signed `.dymod`, browser state, public APIs and cross-realm protocols follow [data and production compatibility](../../CONTRIBUTING.md#data-and-production-compatibility).
