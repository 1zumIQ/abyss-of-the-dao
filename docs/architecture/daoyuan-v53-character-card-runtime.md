# DaoYuan v5.3 Card Runtime

This describes static original card mechanics from `packages/catalog-data/data/cards/5.3.0/source.json`, not the generic Tavern host or Workshop installation. Original Chinese game fields/names/tokens inside that audited source are immutable business content; English developer prose does not translate their identities.

## Composition

The chara_card_v3 specification 3.0 card has one first HTML greeting/one alternate greeting, four Tavern Helper scripts, 320 primary-worldbook entries and 17 card Regex scripts. Source defaults: 295 enabled/25 disabled, 54 constant/266 selective, 38 before_char/282 after_char. These cooperate as scripts+worldbook+Regex+per-message variables, not independent records.

HTML greeting explains required Helper/template support and switches message zero to alternate swipe using getChatMessages/setChatMessage, with source-defined slash-command fallback. The exact original alternate token activates the original creator Regex in display layer; worldbook does not directly invoke creator. Current independent replacement creator behavior is [specified separately](./workshop-character-creator-spec.md).

MVU remote pinned runtime `https://testingcf.jsdelivr.net/gh/NLKASHEI/MVU-offline@v1.0.2/mvu_bundle_full.js` parses UpdateVariable JSON Patch, stores message stat_data and exposes getMvuData/replaceMvuData/reprocess/retry/cleanup. Zod script registers real state schema/defaults/normalization; world/protagonist/companions/pets/NPC/opportunities/ranking/messages/dialogue branches remain original keyed data. MVU mutable game state differs from static worldbook rules.

Configuration assistant reads current world/state and switches reviewed lower/upper-world worldbook/Regex profiles. Its fixed source names/entry assumptions and partial host-operation success are existing mechanics, not proof of transactional all-or-nothing change. Lower/upper world linkage, encounter cooldown/realm/location plausibility and ranking source data interact through worldbook activation, template expressions and random injection.

## Prompt and state loop

Worldbook supplies world rules/character facts/hidden reasoning constraints/variable update format and lists. Template getwi, recursive activation and random expressions contribute prompt. Model generates narrative plus logic_check/UpdateVariable; display Regex hides reasoning/variable protocol or renders update/status UI. MVU parses update and writes per-message state for the next turn. Every-turn time/location/cooldown/relation/resource rules are model instructions unless executable schema enforces them; do not claim prompt text itself guarantees correctness.

Variable-update display/no-send Regex, no-thinking filter, creator replacement, eight static random-character injections and status bar have independent enable/placement/display/prompt effects. Source flags/placement/substitution mode control actual host behavior and are not all one semantic toggle. Random pools are source-defined static Regex text, so encounter name and full character details may not activate in the same turn depending on actual template/world-info/Regex scan order.

## Coupling and verification limits

Variable-update chain couples Zod schema, MVU commands, worldbook format and output Regex. Hidden reasoning requires prompt rule and filtering; world switching requires assistant/script names plus primary-book/profile memberships; encounters require cooldown/realm/place and static random pools; opening requires greeting token/Regex/creator/initial MVU/destination worldbook persistence. Source creator may append duplicate instructions and config assistant permits partial success; these are existing limitations, not newly authorized rewrites.

Exact ordering of getwi/world-info Regex/random/recursive activation is host-runtime-dependent and needs Prompt Inspector/target-device observation. Static inspection alone cannot prove external MVU version, Helper/template extension, browser permissions, command completion, active prompt configuration, or model adherence. Preserve original source hashes/field tokens; build extraction and reviewed Manifest projection should verify semantic identity without executing/rewriting source.
