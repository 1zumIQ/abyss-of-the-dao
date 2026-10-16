# DaoYuan MVU field reference

Field names and literal state values below preserve the original Chinese used by the character card and MVU schema. Use them exactly as written when reading or updating state; the English descriptions explain their meaning.

These paths read the current story state. Each table begins with its complete prefix; append a table field to that prefix. For example, prefix `stat_data.人物.<name>` plus field `好感` gives `stat_data.人物.<name>.好感`. `<name>`, `<itemName>` and similar placeholders are dynamic keys: replace them with actual names rather than writing the placeholders literally.

Use the actual name key in the state record. Do not treat a Worldbook installation title or its prefix as the character's name.

A record is an object indexed by name or identifier, rather than an array. Character and Dao-companion names are record keys; there is no separate `姓名` child field. Records can be empty, uninitialized or removed. Supply appropriate output when a record is absent; do not automatically create a character for display or treat absence as zero affection. Table defaults describe initial field values, rather than facts from the original setting.

## Paths and reading methods

EJS `getvar` paths include `stat_data`. DaoYuan MVU JSON Patch starts directly inside that state: paths begin with `/` and omit `/stat_data`.

| EJS read path | MVU JSON Patch path |
| --- | --- |
| `stat_data.世界.当前地点` | `/世界/当前地点` |
| `stat_data.人物.<name>.好感` | `/人物/<name>/好感` |
| `stat_data.玉简.<friendName>.好感度` | `/玉简/<friendName>/好感度` |
| `stat_data.$器灵台词[0]` | `/$器灵台词/0` |

For example, `getvar('stat_data.世界.当前地点', { defaults: 'unknown' })` returns `unknown` when absent, without writing an initial value. See the [ST-Prompt-Template API](https://github.com/zonde306/ST-Prompt-Template/blob/main/docs/reference.md) for reads, scopes and special-key syntax. Numeric fields contain bare numbers without a percent sign or a count suffix such as `次` (times). Preserve sibling content when updating a specific child field.

## World

Prefix: `stat_data.世界`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `当前时间` | Text | Current story time; changes after events, rest or travel. Default: `未知` (unknown). |
| `当前地点` | Text | Current scene location and environment; may include region, direction, faction territory and specific place hierarchies. Default: `未知`. |
| `危机程度` | Text | Current danger level. Rules use `无` (none), `低` (low), `中` (moderate), `高` (high) or `致命` (fatal). Default: `无`. |
| `遭遇冷却` | Number | Remaining dynamic-encounter cooldown, 0–15; default 0. Turn rules decrement positive values and set it to 15 after a dynamic encounter. |
| `动向` | Record | World events keyed by `<eventTitle>`, with the structure below. |

Prefix: `stat_data.世界.动向.<eventTitle>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `阶段` | Text | Event stage: `起`, `承`, `转` or `合` (introduction, development, turn, resolution). Default: `起`. |
| `类型` | Text | Event category. |
| `地点` | Text | This event's location, which is distinct from the current scene. |
| `描述` | Text | Event content and effects at its current stage. |

`世界.当前地点` identifies the current scene, rather than any character's position. Character records have no independent location field; do not infer an NPC's whereabouts from this value.

## Protagonist

Prefix: `stat_data.主角`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `姓名` | Text | Protagonist's name. |
| `性别` | Text | Protagonist's gender. |
| `容貌` | Text | Facial features and appearance details. |
| `身形` | Text | Build and body details. |
| `衣着` | Text | Current clothing and its changes. |
| `境界` | Text | Cultivation realm, including major/minor stages and DC. Default: `凡人（DC:0）`. |
| `宗门` | Text | Sect affiliation and role. Default: `无` (none); narrative rules use `散修` (unaffiliated cultivator) when there is no sect. |
| `宗门贡献` | Number | Sect contribution points; default 0. |
| `所在界` | Text | `玄天界` or `仙界`; default `玄天界`. Identifies the world, rather than a specific location. |
| `生命` | Number | Life state, 0–100; default 100. |
| `精血` | Number | Remaining vital blood, 0–100; default 100. |
| `灵力` | Number | Remaining spiritual energy, 0–100; default 100. |
| `修为` | Number | Progress within the current cultivation realm, 0–100; default 0. Stored separately from the realm text. |
| `神识` | Number | Spiritual-consciousness state, 0–100; default 100. |
| `道心` | Number | Dao-heart state, 0–100; default 50. |
| `神念` | Text | Spiritual-perception range, findings or limitations. Default: `无`. |
| `灵根` | Text | Spiritual-root aptitude. |
| `状态` | Text | Current abnormal states; separate multiple states with the ideographic comma `、`. Default: `无异常` (no abnormality). |
| `气运` | Record | Fortunes keyed by `<fortuneName>`. |
| `炼丹` | Object | Alchemy ability and crafting record. |
| `炼器` | Object | Artifact-forging ability and crafting record. |
| `储物袋` | Record | Inventory items keyed by `<itemName>`. |
| `功法` | Record | Cultivation techniques keyed by `<techniqueName>`. |
| `器物` | Record | Magical implements/artifacts keyed by `<artifactName>`. |

### Fortunes

Prefix: `stat_data.主角.气运.<fortuneName>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `类型` | Text | Active `主动` or passive `被动` fortune. Default: `被动`. |
| `效果` | Text | Fortune abilities and effects. |
| `使用状态` | Text | Usage state such as constant `常驻`, available `可用`, cooling down `冷却中` or exhausted `已耗尽`. Default: `常驻`. |
| `压制状态` | Text | Whether the fortune is suppressed. Default: `正常` (normal). |

### Alchemy and artifact forging

The following four fields exist independently under both `stat_data.主角.炼丹` and `stat_data.主角.炼器`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `阶级` | Text | Grade of the corresponding craft. Default: `未入门` (uninitiated). |
| `熟练度` | Number | Proficiency at the current grade, 0–100; default 0. |
| `成功率` | Number | Success probability for this crafting attempt, 0–100; default 0. |
| `次数` | Number | Cumulative count of the corresponding crafting action; default 0. |

Update a specific child, such as `/主角/炼丹/熟练度`. Do not replace the entire alchemy or artifact-forging object with a number. Advancing the grade after full proficiency and resetting proficiency to zero are two separate field changes.

### Inventory

Prefix: `stat_data.主角.储物袋.<itemName>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `描述` | Text | Item purpose, traits and other details. |
| `数量` | Number | Quantity held; default 1. Items with quantity less than or equal to 0 are removed. |

Artifacts belong in `主角.器物` and sect contribution points in `主角.宗门贡献`; do not mix them into inventory.

### Cultivation techniques

Prefix: `stat_data.主角.功法.<techniqueName>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `类型` | Text | Technique grade, attributes and purpose. |
| `境界` | Text | This technique's own cultivation stage. Default: `未入门`; distinct from the protagonist's cultivation realm. |
| `熟练度` | Number | Proficiency at the current technique stage, 0–100; default 0. |
| `描述` | Text | Technique origin, power and effects. |

### Artifacts

Prefix: `stat_data.主角.器物.<artifactName>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `等级` | Text | Grade of a magical implement or artifact. |
| `类型` | Text | Purpose category, such as attack or defense. |
| `损耗度` | Number | Wear, 0–100; default 0. Higher values mean more severe wear. |
| `状态` | Text | Current state such as normal `正常`, unavailable `不可用` or destroyed `已损毁`. Default: `正常`. |
| `描述` | Text | Origin, power, effects and damage/repair details. |

## Characters

`stat_data.人物` is a record keyed by NPC name. Prefix: `stat_data.人物.<name>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `性别` | Text | Character's gender. |
| `头衔` | Text | Character's designation or identity title. |
| `境界` | Text | Current cultivation realm. |
| `好感` | Number | Affection toward the protagonist, 0–100; default 0. The field name has no `度` suffix. |
| `关系阶段` | Text | Current relationship stage. Default: `陌生` (stranger). |
| `生命` | Number | Life state, 0–100; default 100. |
| `灵力` | Number | Remaining spiritual energy, 0–100; default 100. |
| `修为` | Number | Progress within the current realm, 0–100; default 0. |
| `道心` | Number | Dao-heart state, 0–100; default 50. |
| `性格` | Text | Personality traits. |
| `描述` | Text | Current goals, attitude toward the protagonist and actual actions. |

Narrative-update rules map affection 0–40, 41–70, 71–99 and 100 to `试探期` (probing), `松动期` (warming), `信任期` (trust) and `至诚羁绊` (sincere bond), respectively. Distinguish these stages from default `陌生` before interaction. Rules require removal after a character dies or leaves the current location, and migration from `人物` to `道侣` when becoming a Dao companion. These changes require actual updates: affection changes alone do not perform migration, and a missing character record does not prove that character does not exist.

## Dao companions

`stat_data.道侣` is a record keyed by companion name. Prefix: `stat_data.道侣.<name>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `性别` | Text | Companion's gender. |
| `种族` | Text | Species. Default: `人族` (human). |
| `状态` | Text | Current state. Default: `正常`. |
| `境界` | Text | Current cultivation realm. |
| `亲密` | Number | Intimacy with the protagonist, 0–100; default 100. The field name is `亲密`. |
| `生命` | Number | Life state, 0–100; default 100. |
| `灵力` | Number | Remaining spiritual energy, 0–100; default 100. |
| `修为` | Number | Progress within the current realm, 0–100; default 0. |
| `道心` | Number | Dao-heart state, 0–100; default 50. |
| `性格` | Text | Personality traits. |
| `外观` | Text | Current clothing, build and expression. |
| `身高` | Text | Height description, stored as text. |
| `背景` | Text | Current circumstances and changes of position. |
| `神通` | Text | Known supernatural abilities. Default: `无`. |
| `心声` | Text | Unspoken true thoughts. Default: `无`. |

## Spirit pets

`stat_data.灵宠` is a record keyed by spirit-pet name. Prefix: `stat_data.灵宠.<name>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `性别` | Text | Spirit pet's gender. |
| `种族` | Text | Spirit pet's species. |
| `境界` | Text | Current cultivation realm. |
| `生命` | Number | Life state, 0–100; default 100. |
| `灵力` | Number | Remaining spiritual energy, 0–100; default 100. |
| `修为` | Number | Progress within the current realm, 0–100; default 0. |
| `亲密度` | Number | Intimacy with the protagonist, 0–100; default 50. Different from a Dao companion's `亲密`. |
| `性格` | Text | Personality traits. |
| `容貌外观` | Text | Species traits, growth form and appearance. |
| `神通` | Text | Known supernatural abilities. Default: `无`. |
| `状态` | Text | Current abnormalities or injuries. Default: `正常`. |
| `心声` | Text | Unexpressed intentions and emotions. Default: `无`. |

## Opportunities

`stat_data.机遇` is a record keyed by quest name, retaining at most 20 entries. Prefix: `stat_data.机遇.<questName>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `难度` | Text | Quest/opportunity difficulty. |
| `目标` | Text | Objective to achieve. |
| `机缘` | Text | Opportunity or reward obtainable. |
| `引言` | Text | Trigger or crisis introducing the opportunity. |

Remove opportunities after completion, failure, abandonment or invalidation; this record is not a quest-history archive.

## Beauty rankings

`stat_data.绝色榜` is a record keyed by immortal maiden name. Prefix: `stat_data.绝色榜.<name>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `排名` | Text | Rank. Rules use Chinese numerals; store as text. |
| `头衔` | Text | Character's title. |
| `仙姿` | Text | Appearance and figure. |
| `群芳谱` | Text | Local rumors about the character and recent events; do not treat them as verified facts. |

## Jade slip contacts

`stat_data.玉简` is a messaging-contact record keyed by friend name. Prefix: `stat_data.玉简.<friendName>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `性别` | Text | Friend's gender. |
| `境界` | Text | Friend's current realm. |
| `关系` | Text | Friend's relationship to the protagonist. Default: `陌生`; the field is not `关系阶段`. |
| `好感度` | Number | Friend's affection toward the protagonist, 0–100; default 0. The field name includes the `度` suffix. |
| `历史记录` | Record | Messages keyed by `<messageId>`, retaining at most 100 per friend. |

Prefix: `stat_data.玉简.<friendName>.历史记录.<messageId>`.

| Field | Type | Meaning and usage |
| --- | --- | --- |
| `发送者` | Text | Sender of the message. |
| `时间` | Text | Time the message was sent. |
| `内容` | Text | Message body. |

Jade slip friend information must stay consistent with the corresponding character/Dao-companion state, but lives at separate paths. `人物.<name>.好感` and `玉简.<friendName>.好感度` are not interchangeable. Reading one does not automatically synchronize the other.

## Artifact spirit dialogue

| Complete path | Type | Meaning and usage |
| --- | --- | --- |
| `stat_data.$器灵台词` | Text array | Current artifact-spirit dialogue; default empty array. Update for this round's scene without accumulating a history. |
| `stat_data.$器灵台词[<index>]` | Text | A single line of dialogue, indexed from 0. |

`$` is part of the field name and must survive both reads and updates. The MVU JSON Patch path for replacing the complete array is `/$器灵台词`.
