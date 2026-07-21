# Workshop resolver WASM

This workspace is the minimal browser bridge selected by the Workshop Route A
ADR. TypeScript owns strict SemVer parsing and the Registry domain mapping. The
Rust crate receives only bounded discrete candidates and delegates propagation,
incompatibility learning, and backjumping to `pubgrub`.

## Reproducible build

- Rust toolchain: `1.92.0`, including `wasm32-unknown-unknown`
- PubGrub: `pubgrub = 0.4.0`
- Browser bindings: `wasm-bindgen = 0.2.126`
- All transitive Rust dependencies and registry checksums: `Cargo.lock`

Run `pnpm --filter @daoyuan/workshop build:resolver-wasm` from the repository
root to regenerate `apps/workshop/generated/resolver`. The generated browser
artifact is committed so a regular Next.js/Vercel build does not install a Rust
toolchain. `verify:resolver-wasm` rebuilds it and fails on source/artifact drift.

## License and provenance

The bridge consumes the unmodified
[`pubgrub` 0.4.0 crate](https://crates.io/crates/pubgrub/0.4.0), built from the
[`v0.4.0` upstream source](https://github.com/pubgrub-rs/pubgrub/tree/v0.4.0)
under MPL-2.0. The exact crate source remains available from crates.io and the
upstream repository; this workspace does not vendor or patch it. Dependency
upgrades require an ADR audit refresh, the differential/property suite, a
reproducible artifact rebuild, and real Worker/production-build verification.
