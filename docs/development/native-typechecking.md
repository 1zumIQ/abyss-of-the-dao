# Native typechecking

The existing `typecheck` commands use `tsrs` for all 42 TypeScript configurations.
The catalog pins `tsrs@0.18.0-ts7.1.0-dev.20260929`; each workspace running it
declares that development dependency. The JavaScript `typescript` dependency
remains at the existing locked 5.9.3 release for `vue-tsc`, typescript-eslint,
Next.js and repository compiler-API consumers. There is no compiler wrapper or
automatic fallback in the verification path.

The [native lint migration](./native-linting.md) enables `noUnusedLocals` and
`noUnusedParameters` in the shared compiler configuration and adds a separate
Workshop E2E fixture project.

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
