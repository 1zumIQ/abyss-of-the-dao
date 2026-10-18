# Cloudflare Git Build and Deployment

The accepted target uses Cloudflare Workers Builds with GitHub for independent Wiki, Workshop, and Check IP deliveries. [Workers Builds runtime](./cloudflare-workers-builds-runtime.md) owns exact trigger/control-plane configuration; [project structure](./project-structure.md) owns public topology.

Follow the [contribution guide](../../CONTRIBUTING.md#commits-issues-and-pull-requests) for issue-linked commits, release PR summaries and automatic issue closure, and the [README](../../README.md#contributions-and-releases) for release commands.

Preview projects for Wiki/Workshop are connected to dev-cf. Their configured production branch updates active Preview; other branches upload isolated preview versions without changing an active environment. Production projects target main-cf and disable nonproduction builds. Production projects/triggers remain unconfigured in the recorded baseline; accepted design is not evidence that they exist. Check IP has only Production, with no Preview Worker. Scripts remains independently deployed and explicit CDN release is never part of a Git build.

A permitted Git push can trigger configured remote build/deploy; push requires separate authorization. PR/version builds cannot publish Production or modify Vercel state. Builds API manual preview selects exact branch/commit and produces version only. Manual Production selects one app and defaults to main-cf HEAD or an explicit commit; no other app is implicitly deployed. Dashboard retry preserves that build's trigger semantics.

Source ownership, root directory, build/deploy/upload commands, dependency-aware watch paths and versions are checked in. Build authentication token is separate from runtime variables/bindings, narrowly scoped to intended account/Worker resources. Nonproduction builds never receive production configuration or credentials. Runtime state remains owned by Neon/Upstash/R2/domain ledgers, not by Git/build metadata. Secrets/keyring values never enter Git, build output, comments or logs.

Preserve URLs, auth, domain/zone behavior, data/schema/migrations, cache, runtime provider boundaries and CDN ownership. Build validates exact provider/target artifact before deployment; no incidental resource creation, migration, destructive reset, or CDN publish. Independent rollback selects retained compatible Worker versions and must respect shipped reader/migration floors. Cloudflare deployment does not restore disabled GitHub Quality or Vercel automatic release.

Verify project-to-app identity, branch/trigger matrix, isolated version vs active-deploy behavior, source/watch closure, build configuration and remote readback separately. Existing local Vercel/Cloudflare build/test gates remain necessary. Never infer remote state or release authorization from a successful local build.
