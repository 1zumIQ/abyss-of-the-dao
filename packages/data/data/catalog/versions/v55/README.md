# Catalog v5.5

Wiki `v55` selects the complete `data/cards/5.5.0/source.json` extracted from
the user-supplied `v5.5.png`. The original decoded bytes and card names are
preserved. [Card provenance](../../../cards/README.md) records the attachment
and JSON hashes. `cover.png` retains the original PNG image chunks and pixels,
removing only text metadata.

The registration publishes v55 and selects it for the Wiki default and Term
Widget `latest`. Historical versions remain available.

## Compatibility review against 5.4.2

No database, CardManifest, MOD, opening-preset, or Tavern transport schema
change is required by the extracted data. This is a new exact card, not an
in-place replacement of 5.4.2. Historical card inputs and Manifest bytes remain
unchanged.

- Worldbook entries decrease from 356 to 351. Removed source IDs are 13
  (`战斗`), 76 (`玄天界前期保护机制`, already disabled), 107 (`渡劫期`),
  307 (`详细：万祀尸皇经`), and 308 (`详细：幽悦神通`). The latter material is
  now included in broader realm/character entries. The realm-control template
  no longer references the removed early-protection entry. MODs replacing or
  requiring removed built-ins need an explicit 5.5 content review; missing
  entries must not be recreated merely to satisfy an old target range.
- Source IDs 22, 110, 285, 286, and 336 acquire `[mvu_plot]` prefixes. Source
  ID 151 corrects `候小妹` to `侯小妹`. Reviewed bindings preserve their stable
  entry IDs and component membership. Wiki extraction recognizes the prefix
  while retaining readable titles and existing categories.
- Regex count increases from 21 to 25. The four new combat-roll Regexes use
  existing World Info placement 5 and prompt-only execution. Both status bars
  rotate UUIDs; the alternate bar becomes `【吃鱼】道渊状态栏 V1.9.6`.
  Their reviewed identities remain stable. The eight character-pool Regexes
  are unchanged. Opening source data still parses with the current contract;
  its only creator-HTML changes replace `练气` with `炼气` in two UI strings.
- The card's Zod script, initial variables, and variable-output formats are
  byte-identical to 5.4.2. `[mvu_update]` adds a prose rule allowing additional
  companion-like entities in the existing character record; it adds no fields.
- The MVU loader changes from `NLKASHEI/MVU-offline@v1.0.2` to
  `MagicalAstrogy/MagVarUpdate@beta/artifact/bundle.js`. Static upstream review
  at [d03b7dc8a6ebf9bd611c7e2dc91f3b35462deebc](https://github.com/MagicalAstrogy/MagVarUpdate/tree/d03b7dc8a6ebf9bd611c7e2dc91f3b35462deebc)
  confirms the parent-window `Mvu` API, `stat_data`/`schema` detection, and
  plot/update prefix handling remain available. The card still imports the
  same external Zod registration utility. The loader follows a mutable beta
  branch; this static review does not establish live Tavern acceptance or
  future upstream behavior.

Authored combat behavior changes substantially, including two-stage random
rolls, revised DC output labels and immediate lethal outcomes. One source
contradiction remains: `具体数值` permits burning blood to preserve life, while
the new combat rules prohibit that escape. Preserve these authored bytes;
this is a game-content concern rather than a repository schema migration.

## Catalog inputs

`images.json` preserves the complete upstream ImageIndex v2 snapshot at
[7c0dadde703dbe2c6eb19ae01ad40dfcfe44863b](https://github.com/YttriumCarbide/Daoyuan/blob/7c0dadde703dbe2c6eb19ae01ad40dfcfe44863b/images.json).
It contains 224 entities. Many external URLs now point to already-managed CDN
images. Existing v54 spelling, identity, realm, source-image fallback and
retained-image corrections still apply to v55; an additional realm override
keeps Ji Haotian's new explanatory sentence out of the realm filter label.

The catalog extracts 197 characters and 134 Lore entries. All 311 enabled term
summaries reuse existing reviewed content where still accurate. The 72 changed
source hashes were checked against the new bodies; seven summaries were revised
for changed characterization or mechanics, including Dayan's apparent age,
Xuanli's personality, the combat rules, and the merged tribulation stage. No paid
summary-generation service was used.

The image sync plan and index update passed with zero object uploads. The final
index includes 756 source URLs, reusing existing managed image objects.
