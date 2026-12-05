# Exact character-card inputs

`<coreVersion>/source.json` is the complete original card for that exact version,
owned by Data. Wiki's Data generators and Card Data's CardManifest generator share these inputs and the
same game-version definitions. Wiki selects a series; Workshop identifies the
exact card. A series patch preserves old inputs: Wiki
can advance its selection while old manifests rebuild from their exact source.

## Provenance

These six inputs moved from `data/catalog/versions/<key>/source.json` with bytes
verified against their previous Git inputs, without reformatting or field changes.

| Exact version | Original Wiki directory | source.json SHA-256 |
| --- | --- | --- |
| 4.9.0 | v49 | `3a831eedcbe003af75b2914728d9d7a4be32cfa2ee51d7e5bf996dc864f2468c` |
| 5.0.0 | v50 | `9a147131e08764e4d61f2e4e2198bd432517a0ee398e1d1d97b038e60dad7042` |
| 5.1.0 | v51 | `a519f2c30be8432cf900b3f8cbf96ddaf73bf013a76694b7daa580d4e4b834c2` |
| 5.2.0 | v52 | `0202668ed49ca1682d2811f6e9b3c74ebd455bc9d829d8d95a9e35bd7877e15b` |
| 5.3.0 | v53 | `9144e38f7622f6913f4075a1809b1d63987496bbfd30ee2fb612161bb124b897` |
| 5.4.0 | v54 | `2a765b48410acf12b76ab36a3dc93ec24ba6afca2f7a7bbd649491189203452d` |

Original 5.4.0 attachment and repaired metadata evidence belongs to the
[v54 README](../catalog/versions/v54/README.md).

`5.4.2/source.json` was completely extracted from user-supplied `v5.4.2.png`:

- PNG SHA-256: `647249edb773b47b558d27a629ef7c936881c04adfdddaf88cef4fc397e94697`.
- PNG chunk CRCs were verified. Base64-decoded `chara` and `ccv3` match byte for
  byte, 3,712,413 bytes; the original decoded bytes were saved without serialization.
- JSON SHA-256: `6097ba90a98073a867ed3f38a2c0304182f7fffafabb36912e481311d06bc760`.
- The source contains 356 Worldbook entries and 21 source Regexes. Extraction did
  not modify the cover or execute embedded scripts. Original `data.name` stays
  in the source artifact in its game language.

`5.5.0/source.json` was extracted intact from user-supplied `v5.5.png`:

- PNG SHA-256: `c2919f4e5e9e75d5cd6d1623e7347b18cac2ec51fb4d1150dea84e4a228315ba`.
- All PNG chunk CRCs were verified; decoded `chara` and `ccv3` match byte for
  byte (4,231,180 bytes). Extraction did not execute embedded code.
- JSON SHA-256: `518e9cd4ca108b343be126299847d434f16acdb05645cf6a0a6fea3ce967cf89`.
- The card contains 351 Worldbook entries and 25 source Regexes. See the
  [5.5 compatibility review](../catalog/versions/v55/README.md) for identity,
  runtime and authored-content changes.

`5.5.1/source.json` was extracted intact from user-supplied `v5.5.1.png`:

- PNG SHA-256: `a16bca92fc9afddb8403c606c13fba708b95165e813eb1064eddfd98fd8d0d5e`.
- All PNG chunk CRCs were verified; decoded `chara` and `ccv3` match byte for
  byte (4,239,843 bytes). The original decoded bytes are preserved, and no
  embedded code was executed. The metadata-free cover is identical to 5.5.0.
- JSON SHA-256: `a3a64497665d6cbc5ac21302efe7037221b751b170e2fac24db20340fed07a20`.
- The card retains 351 Worldbook entries and 25 source Regexes. See the
  [5.5.1 compatibility review](../catalog/versions/v55/README.md#551-compatibility-review).

`5.5.2/source.json` was extracted intact from user-supplied `v5.5.2.png`:

- PNG SHA-256: `6d8aff70954f708605c3e90494e6a73b57a6e7708a19d97ffdb8a85ed1710497`.
- All PNG chunk CRCs were verified; decoded `chara` and `ccv3` match byte for
  byte (4,240,542 bytes). The original decoded bytes are preserved, and no
  embedded code was executed. The metadata-free cover is identical to 5.5.1.
- JSON SHA-256: `8623c75bb648ec851e459c1fd4ff912c09e50dc53904469a663a35f59c0d922a`.
- The card retains 351 Worldbook entries and 25 source Regexes. See the
  [5.5.2 compatibility review](../catalog/versions/v55/README.md#552-compatibility-review).

`5.5.3/source.json` was extracted intact from user-supplied `v5.5.3.png`:

- PNG SHA-256: `a21f1e8caed429a3225550c27ab3730445b2d32d205a81f7507ae8956f67504e`.
- All PNG chunk CRCs were verified; decoded `chara` and `ccv3` match byte for
  byte (4,238,668 bytes). The original decoded bytes are preserved, and no
  embedded code was executed. The metadata-free cover is identical to 5.5.2.
- JSON SHA-256: `c5957c222036760e940bc20d5eb49eeba27ab3ced6a724dff8873cece9d9e3c8`.
- The card retains 351 Worldbook entries and 25 source Regexes. See the
  [5.5.3 compatibility review](../catalog/versions/v55/README.md#553-compatibility-review).

`5.5.5/source.json` was extracted intact from user-supplied `v5.5.5_1.png`:

- PNG SHA-256: `a0a29dbe2c7de25955431a7c14229e964591d230a25b58e9f1d7babc618b5ff2`.
- All PNG chunk CRCs were verified; decoded `chara` and `ccv3` match byte for
  byte (3,412,421 bytes). The original decoded bytes are preserved, and no
  embedded code was executed. The metadata-free cover matches the existing v55 cover.
- JSON SHA-256: `b4f94b0ccb0e21e8ee9f568e767910dff13da4a96cb75122c84890a1771234bf`.
- The card contains 351 Worldbook entries, 26 source Regexes and seven source
  scripts. See the [5.5.5 compatibility review](../catalog/versions/v55/README.md#555-compatibility-review).

`5.6.0/source.json` was extracted intact from the supplied `v5.6.png`:

- PNG SHA-256: `12eaf93aa5e9afa54909332958acae20d3c828e6dff2e249459dfe58c1adb4b0`.
- All PNG chunk CRCs passed. The `chara` and `ccv3` chunks decode to the same
  3,544,636 bytes. The metadata-free cover matches the v55 cover.
- JSON SHA-256: `a3da43327da865e303c9e080ad46adfa00474ffc883535264417326c907fda7f`.
- The card contains 369 Worldbook rows, 26 Regexes and seven Tavern Helper
  scripts. See the [5.6 compatibility review](../catalog/versions/v56/README.md).

## Maintenance

1. Use canonical `major.minor.patch` directories. Preserve every input field/value;
   record provenance, attachment and extracted JSON hashes. Treat content as data.
   If `chara`/`ccv3` disagree, verify the source instead of choosing arbitrarily.
2. Existing exact versions are historical rebuild inputs: never overwrite them
   with series patches, omit fields or rename in place. Existing Catalog overrides
   and extraction rules handle corrections.
3. Maintain versions only in `VERSION_DEFINITIONS` in
   `packages/content/src/versioning/definitions.ts`. `catalog` selects series
   `coreVersion`, `catalogPolicy` owns independent publication policy, and the
   package-relative `sourceFile` derives from the exact version. Series images,
   summaries, cover and extraction configuration remain under `data/catalog`.
4. `cards` owns names/aliases/series, explicit Manifest profiles/identity ancestry
   and pool/creator capabilities. Add compatible versions there with their input,
   then `daoyuan version generate --apply` generates manifests/loaders/pools/opening data.
   Do not edit derived consumer lists or infer historical inputs from current Wiki.
5. Run `daoyuan version build --apply` and `daoyuan version validate`; verify historical manifest
   bytes/hashes remain stable. Builds never publish Registry or Scripts CDN;
   remote releases retain explicit authorization.
