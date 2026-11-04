# Nondeployed tooling ownership

## Shared capabilities

`@daoyuan/cloudflare-waf` has explicit `fingerprint`, `waf-client`, `rules` and synchronization leaves consumed by Wiki, Workshop and Scripts. Shared code owns canonical serialization, field whitelists, fingerprints, transport decoding and translation/planning. Apps retain rule data, limits, emergency controls, path strategies and divergent recovery behavior. Preserve dry-run/apply/readback and unmanaged-rule fingerprints; transient same-version fingerprints are not durable history.

Workshop migration tooling shares identity preflight, journal decoding/verification, catalog/server-version reads and PostgreSQL apply-script generation in its internal plumbing owner. The production runner retains parameterized node-postgres operations and advisory-lock session semantics; psql verifiers share a script builder and configured migration timeouts. Catalog pinning, concurrency/draft evidence gates and schema-evolution behavior remain intact.

Operator commands parse flags through the `daoyuan` CLI kernel from their Zod contracts; the few remaining build-time generators use `node:util` `parseArgs`. The earlier `cac` parsers were removed with the last legacy entrypoints.

## Test infrastructure

Workflow/Worker tests share existing step-service doubles and actual public behavior. Relative step imports require their existing resolution hook; Workflow's independent esbuild does not consume Vite aliases, so preserve the required source snapshot rather than assume a symlink or alias is sufficient. Wiki navigation/provider/Redis helpers share repeatable setup while retaining suite-specific scenarios and isolated cleanup. Discover provider tests rather than maintaining a second file list.

Mock I/O boundaries instead of reimplementing production search/scoring/quota algorithms. Keep source-plan and independently pinned encoded-manifest fixtures separate where their roles and strict module boundaries differ; deriving golden bytes from the current builder would hide integrity regressions.

## Evidence and boundaries

App-wrapper tests prove shared fingerprint/planning behavior without duplicating suites for the same contract. Migration checks prove fresh application, second application, journal/catalog equivalence and PostgreSQL concurrency. Workspace exports and dependency graphs establish ownership. Preserve public commands, production rules, schema envelopes, migration policy and evidence-gate behavior; avoid a generic framework for each repeated helper.
