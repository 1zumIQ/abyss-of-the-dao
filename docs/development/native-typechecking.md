# Native typechecking

The existing `typecheck` commands use `tsrs` for all 42 TypeScript configurations.
The catalog pins `tsrs@0.18.0-ts7.1.0-dev.20260929`; each workspace running it
declares that development dependency. The JavaScript `typescript` dependency
remains at the existing locked 5.9.3 release for `vue-tsc`, typescript-eslint,
Next.js and repository compiler-API consumers. There is no compiler wrapper or
automatic fallback in the verification path.

The [native lint migration](./native-linting.md) enables `noUnusedLocals` and
`noUnusedParameters` in the shared compiler configuration and adds a separate
Workshop E2E fixture project. The measurements below describe the original
41-project migration; they are not new measurements of the expanded checks.

This implements [#151](https://github.com/1zumIQ/abyss-of-the-dao/issues/151).
Public command names, project selection, strictness, source include/exclude
patterns, route-type preparation, Turbo concurrency, CI stages and Git hooks
are unchanged. Scripts still runs its separate Vue check after its TypeScript
check. Existing shell sequencing and the Wiki/Workshop parallel runner continue
to propagate compiler failures.

## Compatibility choices

- Remove `baseUrl`: every existing `paths` target already starts with `./` or
  `../`, so it resolves relative to the configuration without that option.
- Set `rootDir` to the monorepo root in the shared configuration. Projects
  consume source exports from sibling workspaces; native defaults must not
  restrict them to the directory containing their own configuration.
- Explicitly include Node ambient types in the shared base. Projects with an
  explicit `types` list still override it, including browser-only packages with
  `types: []`. Framework declarations and generated route-type globs remain
  in their existing owners. Comparing the old and new configurations against
  the same filesystem produced identical input sets for all 41 projects.
- Annotate the DPoP adapters' `createKey()` and `read()` return types using their
  existing port contracts. This resolves native inference differences through
  `Object.freeze` without casts, new types or runtime changes.
- Keep Knip's two existing parallel-runner configuration entries and identify
  `tsrs` as the executable used inside those command strings. Other workspaces
  remain subject to normal unused-dependency detection.

tsrs is an experimental compiler based on a TypeScript 7.1 development revision,
not the stable TypeScript 7.0 language implementation. Its packaged upstream pin
is `b85298b6a81f772d080b0455de0ca9d744cd6fd6`. The selected default accepts its
native standard-library definitions, adaptive threading and diagnostic/inference
differences; passing this repository's checks is not a claim of universal
TypeScript conformance. See the [upstream project](https://github.com/oxc-project/tsrs)
and [compatibility notes](https://github.com/oxc-project/tsrs/blob/main/docs/COMPATIBILITY.md).

The pinned package supplies binaries for macOS ARM64 and Linux ARM64/x64
(GNU and musl). It does not supply Windows or Intel macOS binaries. `--init` and
`--showConfig` are unsupported by this release; the retained JavaScript `tsc`
remains available for inspecting configuration. No emitted application code or
Vue compiler integration is delegated to tsrs.

## Measurements

Measured on 2026-10-23 on macOS 26.6.2, on an Apple M5 Pro with 18 logical CPUs
and 48 GiB RAM, using Node 24.15.0 and pnpm 11.6.0. The base commit was
`29453deaa72d0acbc1bdde8d5fd4c653affbb4c8`. All comparisons below used the same
implementation code/configuration/dependency tree
`87b12565b16289fa909313a75ea7f7d4f39b7787`, recorded with a temporary Git index
before this report and the retirement notices. No branch or normal index change
was needed to record it.

Fresh means absent compiler buildinfo with warm OS filesystem caches. Incremental
means a second invocation with unchanged inputs. These are individual local
samples on a shared workstation, not isolated CI benchmarks. Candidates ran
sequentially with their default thread settings; TS7 and tsrs therefore need
not use equal numbers of internal checker threads.

For the Workshop main project, the pinned Node runtime launched each compiler
directly with `-p apps/workshop/tsconfig.json --noEmit` and a separate temporary
`--tsBuildInfoFile`. Peak RSS is from macOS `/usr/bin/time -l`.

| Checker | Fresh | Incremental | Fresh peak RSS | Incremental peak RSS | Exit status |
| --- | ---: | ---: | ---: | ---: | --- |
| TypeScript 5.9.3 | 11.761 s | 1.800 s | 3.078 GiB | 1.110 GiB | 0 / 0 |
| TypeScript 7.0.2 | 2.668 s | 0.345 s | 3.918 GiB | 0.844 GiB | 0 / 0 |
| tsrs 0.18.0 | 0.367 s | 0.145 s | 1.113 GiB | 0.333 GiB | 0 / 0 |

The aggregate measurement ran the real `pnpm typecheck` command with
`TURBO_FORCE=true`, so all 21 tasks ran instead of replaying Turbo cache hits.
Each fresh run removed only the 41 projects' compiler buildinfo. For comparison,
temporary replacements of the ignored workspace executable launchers selected
TS5 or TS7; the package scripts, Vue checker, preparation steps and concurrency
were identical, and all launchers were restored afterward. The tsrs runs used
the installed launchers unchanged.

| Checker | Fresh | Incremental | Fresh peak summed RSS | Incremental peak summed RSS | Exit status |
| --- | ---: | ---: | ---: | ---: | --- |
| TypeScript 5.9.3 | 29.250 s | 6.471 s | 10.854 GiB | 6.155 GiB | 0 / 0 |
| TypeScript 7.0.2 | 9.268 s | 4.169 s | 12.945 GiB | 3.365 GiB | 0 / 0 |
| tsrs 0.18.0 | 5.340 s | 4.141 s | 4.405 GiB | 2.599 GiB | 0 / 0 |

Aggregate memory is the maximum summed RSS of the command's live process tree,
sampled approximately every 100 ms with `ps`. Shared pages can be counted more
than once, and short peaks between samples can be missed; this is not unique
physical-memory usage. The actual concurrent command exercised native internal
threads alongside the existing workspace and per-project concurrency. Its
observed memory did not justify adding thread limits or changing scheduling.

tsrs is the selected default because it had the lowest fresh time and memory
in this workload, with all 41 configurations and Vue passing. Stable TS7 also
passed and remains the documented comparison; the repository does not install
it or maintain a second verification mode.

To repeat a direct tsrs sample from the repository root:

```sh
benchmark_dir="$(mktemp -d)"
node_bin="$(pnpm exec node -p 'process.execPath')"
/usr/bin/time -l "$node_bin" apps/workshop/node_modules/tsrs/bin/tsrs \
  -p apps/workshop/tsconfig.json --noEmit \
  --tsBuildInfoFile "$benchmark_dir/workshop.tsbuildinfo"
# Repeat the same invocation for the unchanged-input incremental sample.
TURBO_FORCE=true /usr/bin/time -l pnpm typecheck
```

The last command bypasses Turbo cache but retains compiler buildinfo. It is an
incremental aggregate sample unless those buildinfo files have first been
removed. Builds and other checks should not run alongside timing comparisons.

## Verification

- `pnpm check`: all 44 static-check tasks and 20 test tasks succeeded. The 21
  typecheck tasks reused the successful forced measurements above; all test
  tasks ran without Turbo cache hits. Existing provider/integration skips
  remain skips.
- `pnpm build:cloudflare`: all five build tasks succeeded; Catalog Data was cached.
- A temporary included Workshop source with a deliberate number-to-string
  assignment made the existing parallel typecheck command report `TS2322` and
  exit with status 2. Removing it restored exit status 0. No test fixture remains
  in the repository.
- Both DPoP adapter files transpile to byte-identical JavaScript before and
  after their annotations. The lockfile only adds tsrs and its platform
  binaries; existing dependency versions are unchanged.

These checks ran locally on macOS ARM64. They do not establish CI execution or
deployment acceptance on another host.
