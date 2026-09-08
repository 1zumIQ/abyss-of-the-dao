# Catalog v5.4

- 完整输入：用户提供的 `Image_1788883210008_274.png`。PNG 的 `chara` 与 `ccv3` 内容相同，解码后为 `《道渊》v5.4`，含 356 条 Worldbook 和 21 条 Regex。
- 原始 PNG SHA-256：`be01fe299e179ea8c008d5cd81a4129ed9c7b6e9a76dd63c6af2e2396634afed`。
- metadata 更新自用户提供的修复版 `v5.4.png`，SHA-256 为 `f9d51a9970c10f7d6c1117631c2d8e4aef927bab561885dbe582a610453c6dc4`；当前 `source.json` 与其内嵌 JSON 完全一致。该修复仅修正道渊工坊脚本导入、启用小手机 CDN 版并移除小手机测试脚本，Worldbook 与 Regex 不变。
- `source.json` 保留内嵌 JSON 的全部字段与值；`cover.png` 保留原封面像素，去除角色卡文本元数据。
- `images.json` 固定自 [YttriumCarbide/Daoyuan 的 4825f17719da1e11f4d8d254e08a13a24022478c](https://github.com/YttriumCarbide/Daoyuan/blob/4825f17719da1e11f4d8d254e08a13a24022478c/images.json)，包含 224 个实体。源快照不随本地修正改写。
- 樊月汐的上游 special 图片返回 404；通过 `character-overrides.json` 的 v54 图片覆盖沿用 v53 已核实的同图受管资源。名称、“练气”拼写及无冒号段落标题导致的境界串联修正，同样只作用于 v54 提取结果。
- 词条摘要按当前正文核对；未变的摘要保留 v53 来源，新增与变化的摘要在本次 Codex 会话中整理，不调用外部付费生成接口。
- 宗门归属优先读取明确的所属字段；身份、职位与职业仅提取开头的归属陈述，不把后续合作、对抗或过往身份中的势力混入。慕欣心的天庭／云上瑶池双重归属作为已核实覆盖保留，v49–v53 人物结果不变。
- v54 补齐斩仙盟组织归属，并将斩仙盟、空娆谷加入宗门筛选。夜魅魇的过往身份、被俘经历及艾瑟莉雅的器灵职业不作为宗门归属；两位无现属宗门角色在 Wiki 中按“散修”筛选归类，原始设定保持不变。

## Workshop 身份复核

v54 继承 v53 的精确来源映射。人物、地点、物品与功法的标题规范化保留原 entryId；四组 Regex 的 UUID/名称变化追加经过核对的 binding。Worldbook 槽位 319 已由可选文风改成空的“生成类”分隔符，使用新的 entryId，不继承旧文风身份。其余新增条目使用独立身份。

CardManifest 延续已发布 schema v1，新增精确 core version `5.4.0`，保留 v49–v53 的发布清单及哈希；新版本完整覆盖 356 条 Worldbook、21 条源 Regex 和 8 条 Workshop 角色池派生 Regex。部署时由现有 Registry 协调流程发布新清单，不修改历史 Registry、数据库或签名工件。
