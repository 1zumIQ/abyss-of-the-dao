# Catalog v5.5

Wiki `v55` selects the complete `data/cards/5.5.5/source.json` extracted from
the user-supplied `v5.5.5_1.png`. The original decoded bytes and card names are
preserved. [Card provenance](../../../cards/README.md) records the attachment
and JSON hashes. `cover.png` retains the original PNG image chunks and pixels,
removing only text metadata.

The registration publishes v55 and selects it for the Wiki default and Term
Widget `latest`. Historical versions remain available.

## 5.5.5 compatibility review

The patch inherits the reviewed identities of 5.5.4. All 351 Worldbook IDs
remain, with 46 changed bodies. The status-bar and battle-judgment Regex UUID
rotations and the renamed phone script retain their stable entry identities
and component membership. The phone loader body is unchanged. The new
prompt-only interface-placeholder filter belongs to the core Regex component;
the new variable-compression script belongs to the MVU protocol component.

- Character-pool slots 5 and 6 remove `岚德`; the eight injection Regexes still
  satisfy the existing contract. Opening-creator data and the Zod schema script
  are unchanged.
- The MVU loader switches to
  `NLKASHEI/MagVarUpdate@daoyuan-experiment/artifact/bundle.js`. The additional
  compression loader imports a fixed `NLKASHEI/114514` commit
  `d074e8cdb2c10e239c596607ef7dccb683764cee`. These are preserved authored script
  inputs; this release does not establish live Tavern execution of those upstreams.
- The authored combat rules distinguish exchanges within one major realm from
  major-realm suppression, adjust DC bands and roll bonuses, and update the
  display output template. Resource rules remove the former blood-burning
  death escape. Character changes primarily add spirit roots and technique
  ranks, with additional characterization changes and corrected realm listings.
- Status-bar and battle displays cap depth at 2 and 3, respectively; action
  options also change their depth setting. Existing Regex execution modes and
  Worldbook projection handle the supplied settings without a repository schema,
  database migration or Tavern transport change.

The cover and ImageIndex inputs are unchanged, so managed images are reused.
Historical exact sources and Manifests retain their bytes. Changed term
summaries are reviewed manually without an external summary-generation service:
44 source hashes are refreshed, with three summary texts revised.

## 5.5.3 compatibility review

The patch inherits the reviewed identities of 5.5.2. All 351 Worldbook source
IDs and all 25 Regex UUIDs/names remain unchanged. The generated Manifest
retains 15 components and 384 entries. Opening data, character pools and all
six source scripts are unchanged; the only changed card extension is the
Worldbook name advancing to `《道渊》v5.5.3`. No repository schema, database
migration or Tavern transport change is required.

- Worldbook IDs 21 (`时间`) and 227 (`[mvu_update]`) set the authored date to
  the twenty-sixth yuanhui, year 3726, April 9. The time summary remains accurate.
- Worldbook ID 336 (`[mvu_plot]天道战斗审查`) caps same-tier item bonuses at 3,
  fixes damage bands to endpoint/midpoint values, clarifies equal-strength
  initiative and draws, and expands attacker interference and follow-up rules.
  The battle template combines equipment into `攻方配置`/`守方配置`, renames
  the roll and final-value labels, and omits separate first-hit damage and
  life-modifier fields. Static inspection shows the unchanged display Regex
  still reads the old labels, so output following the new template leaves those
  detail values empty. Preserve the supplied source bytes; this authored
  template/display mismatch was not repaired or exercised in a live Tavern.
- Worldbook ID 337 (`人物详情：尹熙雯`) changes her age to 145 (apparent age 23),
  cultivation to late Golden Core, family history, techniques and characterization.
  A v55 override preserves her Great Zhou affiliation after that location moves
  from the identity line into a family-location field.
  ID 354 (`人物详情：天铭虚`) expands her phasing, nullification and banishment
  abilities, reduces the five-minute phasing cooldown to one hour, and revises
  her characterization. Both public summaries were updated against the new bodies.
- IDs 21, 227, 337 and 354 replace null sticky/cooldown/delay settings with zero;
  IDs 21 and 227 also enable `selective`. Existing projection handles these settings.

Historical exact sources and Manifests retain their bytes. The metadata-free
cover and `images.json` are unchanged, so this patch reuses managed image inputs
without a CDN sweep or upload. Four summary source hashes were reviewed manually;
three summaries change wording. No external summary-generation service was used.

## 5.5.2 compatibility review

The patch inherits the reviewed identities of 5.5.1. All 351 Worldbook source
IDs and all 25 Regex UUIDs/names remain unchanged. The generated Manifest
retains 15 components and 384 entries. No repository schema, database migration
or Tavern transport change is required; historical exact inputs and Manifest
bytes remain unchanged.

- Worldbook ID 336 (`[mvu_plot]天道战斗审查`) caps fortune bonuses at 15 without
  stacking. Higher-tier items now provide defensive roll adjustments during
  normal use, or a capped DC bonus after explicit life/blood costs and admission
  thresholds. DC difference bands now cover the full ranges. The duplicate,
  incomplete old output template from 5.5.1 is removed, and final roll fields
  no longer count technique bonuses a second time. These remain authored rules
  interpreted by the unchanged combat-display Regex.
- Worldbook ID 43 (`人物详情：白薇`) changes the sect's inheritance history from
  five thousand to one million years. Her existing public summary remains
  accurate and was reviewed against the new body.
- Worldbook IDs 31, 43 and 270 restore zero-valued sticky/cooldown/delay fields
  in place of null; ID 270 also enables `selective`. Existing projection handles
  these settings. The full supplied bytes, including all game mechanics, are
  retained without editorial corrections.
- All Regex bodies, character pools, opening-creator HTML, Zod registration,
  initial variables and MVU loader are byte-identical to 5.5.1. Opening and
  character-pool support remain enabled for the new exact card. No live Tavern
  execution was performed.

The metadata-free cover and upstream ImageIndex v2 Git blob
`9b64fe9c031e2b2a7046480679c69cadaab2b39c` are unchanged. Image discovery inputs
are unchanged, so the preceding 5.5.1 dry run's 756 existing sources are reused.
The two changed summary source hashes were reviewed manually; only the combat
summary wording changes. No external summary-generation service was used.

## 5.5.1 compatibility review

The patch inherits the reviewed identities of 5.5.0. It retains all 351
Worldbook source IDs and all 25 Regex UUIDs/names, with no new repository schema
or transport requirements. The generated Manifest has 15 components and 384
entries, including the eight generated Workshop character-pool Regexes.
Historical exact inputs and Manifest bytes remain unchanged.

- Worldbook ID 336 (`[mvu_plot]天道战斗审查`) adds explicit technique, spirit-root,
  fortune and actively used item DC bonuses. Its battle output adds six
  attacker/defender detail fields. The matching combat-display Regex reads
  those fields and DC totals expressed as equations. These are authored game
  content consumed by the source Regex, not Workshop wire fields.
- Worldbook ID 230 (`[mvu_update]变量输出格式强调`) is now enabled. The export also
  changes 22 `selective` flags, 303 display indices and 121 entries' zero-valued
  sticky/cooldown/delay fields to null. Existing Tavern projection handles
  these settings without a new contract.
- Character bodies, the eight character pools, opening-creator HTML, Zod
  registration, initial variables and MVU loader are unchanged. Opening and
  character-pool support remain enabled for the new exact card.
- The source retains an incomplete old battle-output template before its new
  template. Preserve the supplied bytes; this authored ambiguity does not
  require a repository protocol change. No live Tavern execution was performed.

The metadata-free cover and upstream `images.json` are unchanged. The upstream
file still has Git blob `9b64fe9c031e2b2a7046480679c69cadaab2b39c`, matching the
snapshot below. Existing image assets can be reused. Only the combat-review
term summary needs refreshing; the other reviewed summaries remain applicable.
The image sync dry run checked all 756 sources with zero uploads, failures or
manifest changes. The refreshed summary was reviewed manually without an
external summary-generation service.

## 5.5.0 compatibility review against 5.4.2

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
