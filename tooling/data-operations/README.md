# @daoyuan/data-operations

The data packages' bindings to the [`daoyuan` CLI](../../README.md#operations-cli).
`@daoyuan/data` and `@daoyuan/card-data` depend on neither the App manifest
(`@daoyuan/app-manifest`) nor the CLI; this workspace declares their provisions
for them, so a change to the manifest contract does not rerun the data closure.

## Provisions

`daoyuan.config.ts` declares three provisions. The CLI kernel discovers the
declaration by path and forks each operation's worker in this workspace, with
the provision's import conditions.

| Provision | Module | Commands | Conditions |
| --- | --- | --- | --- |
| `images` | `src/catalog-images.ts` | `daoyuan assets images sync\|verify\|clean` | `react-server` |
| `catalogVersions` | `src/catalog-versions.ts` | `daoyuan version inspect\|extract\|diff\|register\|images refresh\|summaries`, and the build's timestamp inputs | `react-server` |
| `cardVersions` | `src/card-versions.ts` | `daoyuan version compatibility check\|generate\|validate` | none |

## Rules

- A binding adapts a provision contract to the data packages' libraries. It
  holds no catalog, image or CardManifest logic; that stays in the owning
  package, behind an explicit `@daoyuan/data/*` or `@daoyuan/card-data/*`
  entry.
- Nothing here depends on the worker's working directory. Paths come from
  `@daoyuan/data/paths` or the provision context's `repositoryRoot`, and the
  packages resolve their own files and subprocess directories.
- The workspace has no public entry: nothing imports it, and only its own
  tests import the bindings.
