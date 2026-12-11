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

Run `pnpm --filter @daoyuan/previewer build:resolver-wasm` from the repository
root to regenerate `packages/previewer/generated/resolver`. The generated browser
artifact is committed so a regular application build does not install a Rust
toolchain. `verify:resolver-wasm` rebuilds it and fails on source/artifact drift
(including uncommitted generated changes).

The existing `workshop-resolver-bindgen` executable owns both the WASM build and
binding generation. It resolves dependency source directories with locked Cargo
metadata and remaps their compiler-generated paths to `/cargo/<name>-<version>`;
workspace paths become `/resolver`. This also normalizes panic locations, which
`strip = true` does not remove. The WASM target uses an explicit
`CARGO_ENCODED_RUSTFLAGS` set so ambient `RUSTFLAGS` or Cargo configuration cannot
silently override the remapping. Host tools retain their normal build settings.
The target output stays under `solver/target`, independently of `CARGO_TARGET_DIR`.
No separately installed `wasm-bindgen-cli` is used.

The executable is also the WASM build's `RUSTC_WRAPPER`. Cargo's `-C metadata`
for a crate mixes in the `rustc -vV` (including `host:`) of the proc macros and
build scripts beneath it, so the same sources built on macOS and on Linux got
different symbol hashes, a different code order and a different optimized WASM.
For WASM target units the wrapper replaces that value with one derived only from
the crate's name, version, crate types and features; host tools pass through.
The `-Cmetadata=workshop-resolver-normalized-v1` flag names this scheme, so
changing it rebuilds dependencies left in `solver/target` by an earlier one.

To check location independence after changing the build pipeline, copy this
workspace without `target` to a different absolute directory, set `CARGO_HOME` to
a separate cache directory, run `cargo run --locked -p workshop-resolver-bindgen`
there, and compare **every** file in the two `generated/resolver` directories.
Repeat the copy's build with `__CARGO_DEFAULT_LIB_METADATA=<any value>`, which
changes every Cargo metadata hash as another host does: the files must not change.
Use the same pinned toolchain and lockfile; no artifact or integrity file should
be edited by hand.

## License and provenance

The bridge consumes the unmodified
[`pubgrub` 0.4.0 crate](https://crates.io/crates/pubgrub/0.4.0), built from the
[`v0.4.0` upstream source](https://github.com/pubgrub-rs/pubgrub/tree/v0.4.0)
under MPL-2.0. The exact crate source remains available from crates.io and the
upstream repository; this workspace does not vendor or patch it. Dependency
upgrades require an ADR audit refresh, the differential/property suite, a
reproducible artifact rebuild, and real Worker/production-build verification.
