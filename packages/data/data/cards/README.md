# Exact character-card inputs

`<coreVersion>/source.json` is the complete original card for that exact version,
owned by Data. Wiki's Data generators and Card Data's CardManifest generator share these inputs and the
same game-version definitions. Wiki selects a series; Workshop identifies the
exact card. A series patch preserves old inputs: Wiki
can advance its selection while old manifests rebuild from their exact source.

## Provenance

These six inputs moved from `data/catalog/versions/<key>/source.json` with bytes
verified against their previous Git inputs, without reformatting or field changes.

Their `source.json` SHA-256 digests are in [source-sha256.json](./source-sha256.json), which a Data unit test checks.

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

`5.7.0/source.json` was extracted intact from the supplied PNG.

- PNG SHA-256 `f7d67288b1ce5d6c0084b2e0fe1020f741100928ee7b21288508a268e4f3ac2a`.
- All chunk CRCs passed. Both `chara` and `ccv3` decode to the same 8,098,473 bytes.
- JSON SHA-256 `2818e59f24420ca0ff5423ccabe26c61e6842d1ad84eb3fe138fc4b151c9fbf2`.
- 371 Worldbook rows, 27 Regexes and seven Tavern Helper scripts.
  See the [5.7 compatibility review](../catalog/versions/v57/README.md).

These entries end at 5.7.0 and skip 5.5.4, 5.5.6 and 5.5.7: `daoyuan version
extract` reports a version's provenance in its run artifact, which is not
committed.
