# @daoyuan/card-data

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

CardManifest data, character pools and opening data derived from Data's base-card exports, with their generators and loaders

## Explicit entry examples

`/manifests`, `/character-pools`, `/opening`, `/opening/build`

## Operator bindings

This package depends on neither the App manifest (`tooling/app-manifest`) nor the CLI kit (`tooling/cli`), and holds no `daoyuan.config.ts`. [`tooling/data-operations`](../../tooling/data-operations/README.md) declares the `cardVersions` provision behind `daoyuan version compatibility check`, `generate` and `validate`, and reaches the libraries here through the build entries `/version-compatibility` and `/version-artifacts`, beside the loaders above.
