# Wiki vinext and Cloudflare Migration Contract

The implemented target is independent Wiki vinext/Workers, Cloudflare assets/cache/Images/Web Analytics, and existing Upstash/Discord authority. [Wiki runtime](./wiki-cloudflare-runtime.md) is current composition source; [project structure](./project-structure.md) owns topology and [Workers Builds](./cloudflare-workers-builds-runtime.md) owns Git control plane.

Maintain a temporary build-selected historical Vercel adapter alongside Cloudflare. Explicit DAOYUAN_WIKI_PLATFORM_PROVIDER selects exactly one runtime; no provider probing, read fallback, dual-write or shared service Worker is introduced. The migration preserves URLs/route params/metadata/RSC/static generation, Auth/session/attestation, Redis keys/TTL/Lua/atomicity, data/schema/Widget/API contracts, BEM/DOM/visual/focus/gesture/responsive behavior, pnpm commands and CDN release ownership.

Cloudflare production uses daoyuan.mayuworld.com; Preview uses preview.example.com. Workshop remains independent path-routed Worker; Scripts stays Vercel-only with optional explicitly enabled anonymous GET/HEAD proxy and fail-closed default. Source apps do not import/proxy one another into runtime/readiness graphs. Old domain/browser-data migration is separate scope.

Platform acceptance covers build-exclusive dependencies, Next/vinext SSR/RSC/SSG/notFound/redirect/parallel-intercepted route/history semantics, actual headers/query/Accept negotiation, static ASSETS data/search identity, responsive optimized Images with safe source admission/cache, Auth Cookie/OAuth, Upstash state and safe analytics/readiness. Current framework patches and exit criteria are in patches/README; do not preserve obsolete pkg.pr.new workaround as current dependency requirement.

Wiki does not connect Neon or Hyperdrive. Workshop retains Neon provider/data/migrations unchanged for this platform migration; no provider discriminator/schema/table/migration is added. Future CF-native state migration requires independent lifecycle/cost/recovery design.

Deployment input explicitly validates target/config and separates runtime variables from build authentication. No automatic migration/CDN publish, secret logging or Vercel alteration. Accepted Workers Builds targets are not proof of configured production triggers. Rollback retains compatible Auth/Redis/artifact readers and correct domain/config; it cannot undo durable writes. Run narrow tests then complete local checks and both builds, followed by independently authorized remote readback/browser acceptance before changing active origin.
