# Catalog v5.4

Wiki `v54` is the evolving 5.4 series, currently selecting
`data/cards/5.4.2/source.json`. Series key, `5.4` label, `/v54`, cover and policy
remain stable. Exact source cards belong to [cards](../../../cards/README.md);
this directory owns only series images, summaries and related Wiki inputs.

## Current 5.4.2 provenance

- User-supplied `v5.4.2.png`; SHA-256:
  `647249edb773b47b558d27a629ef7c936881c04adfdddaf88cef4fc397e94697`.
- Decoded `chara`/`ccv3` bytes match and are saved intact at
  `data/cards/5.4.2/source.json`, with 356 Worldbook entries and 21 source Regexes.
  JSON SHA-256: `6097ba90a98073a867ed3f38a2c0304182f7fffafabb36912e481311d06bc760`.
- Extraction reads PNG metadata only: no embedded execution, image edits or
  rewritten game text. Original card names remain in the source data.

## Historical 5.4.0 and extraction evidence

- Original attachment `Image_1788883210008_274.png` contains matching `chara` and
  `ccv3`, 356 Worldbook entries and 21 Regexes. PNG SHA-256:
  `be01fe299e179ea8c008d5cd81a4129ed9c7b6e9a76dd63c6af2e2396634afed`.
- Repaired metadata came from `v5.4.png`, SHA-256
  `f9d51a9970c10f7d6c1117631c2d8e4aef927bab561885dbe582a610453c6dc4`.
  `data/cards/5.4.0/source.json` matches its embedded JSON and moved without byte
  changes. Only Workshop script import/mobile-helper CDN configuration changed;
  Worldbook and Regex content did not.
- Exact input preserves all embedded fields. `cover.png` preserves cover pixels
  while removing card text metadata.
- `images.json` is pinned to
  [upstream fe3d9fc16e238cbc7517cb95c4c85ec56972ed5f](https://github.com/YttriumCarbide/Daoyuan/blob/fe3d9fc16e238cbc7517cb95c4c85ec56972ed5f/images.json),
  containing 224 entities (200 characters, 24 sects) and 759 character images.
  Local corrections do not rewrite this source snapshot.
- The 2026-09-14 magic-academy snapshot adds 32 images for 28 characters:
  magic ×24, special ×3, default/female/swimsuit/qipao/jk ×1 each. Replaced
  Tanhongyu default and Feiluo special objects remain retained: Feiluo is still
  referenced by v53; Tanhongyu is appended through `$historyImages.v54.default`,
  reusing its managed object with no upload and no cleanup eligibility.
- Fanyuexi's unavailable upstream special image is overridden with the verified
  v53 managed image. Name/realm spelling and unpunctuated heading corrections
  apply only to v54 extraction. Original game names/labels remain source data.
- Summaries follow current bodies; unchanged summaries retain v53 provenance.
  Changed/new summaries were manually reviewed without paid generation.
- Sect membership prefers explicit ownership fields. Identity/job/profession
  parsing uses only the initial membership statement, excluding later cooperation,
  opposition or former affiliations. Muxinxin's verified dual membership remains
  an override. v49–v53 extraction stays unchanged.
- v54 includes the verified Zhanxianmeng organization and Kongraogu filter.
  Yemeiyan's former/captive history and Aiseliya's artifact-spirit profession are
  not current sect membership. Characters without a current sect use the game's
  unaffiliated filter, preserving original source settings.

## Workshop identity and compatibility

5.4.0 inherits exact-source mappings from 5.3.0. Normalized character/place/item/
technique titles retain entry IDs; verified UUID/name changes add four Regex
bindings. Worldbook slot 319 changed from optional prose style to an empty
category separator and receives a new identity, not the old prose-style ID.
Other new entries have independent identities.

CardManifest retains shipped schema v1. Exact versions 5.4.0 and 5.4.2 are separate
v54 registrations. 5.4.2 inherits still-exact source identities from 5.4.0 while
historical manifests/hashes remain unchanged. Each new manifest covers all 356
Worldbook entries, 21 source Regexes and eight derived character-pool Regexes.
Existing Registry coordination publishes new manifests without rewriting historical
Registry objects, databases or signed artifacts.

The 24 changed character bodies in 5.4.2 mainly remove DC values and item thresholds.
Per-entry review confirmed existing summaries omit those values, so their prose
is retained with updated `sourceHash` through the existing hash function and
manual-review evidence.
