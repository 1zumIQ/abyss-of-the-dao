# Catalog v5.4

Wiki 的 `v54` 是持续更新的 5.4 系列，当前由 Catalog Registry 选择 `data/cards/5.4.2/source.json`。系列键、`5.4` 标签、`/v54` URL、封面与发布策略保持原样；原始卡源按精确版本保存在 [cards](../../../cards/README.md)，本目录仅拥有 Wiki 系列的图片、词条摘要等输入。

## 当前 5.4.2 输入

- 来源为用户提供的 `v5.4.2.png`，PNG SHA-256：`647249edb773b47b558d27a629ef7c936881c04adfdddaf88cef4fc397e94697`。
- `chara` 与 `ccv3` 解码字节完全一致，完整保存为 `data/cards/5.4.2/source.json`，角色卡名为 `《道渊》v5.4.2`，包含 356 条 Worldbook 与 21 条源 Regex。JSON SHA-256：`6097ba90a98073a867ed3f38a2c0304182f7fffafabb36912e481311d06bc760`。
- 提取只读取 PNG 文本元数据，不执行嵌入内容，不修改图片或角色卡正文。

## 历史 5.4.0 来源与 Wiki 提取约定

- 完整输入：用户提供的 `Image_1788883210008_274.png`。PNG 的 `chara` 与 `ccv3` 内容相同，解码后为 `《道渊》v5.4`，含 356 条 Worldbook 和 21 条 Regex。
- 原始 PNG SHA-256：`be01fe299e179ea8c008d5cd81a4129ed9c7b6e9a76dd63c6af2e2396634afed`。
- metadata 更新自用户提供的修复版 `v5.4.png`，SHA-256 为 `f9d51a9970c10f7d6c1117631c2d8e4aef927bab561885dbe582a610453c6dc4`；`data/cards/5.4.0/source.json` 与其内嵌 JSON 完全一致，移出本目录时保持全部字节不变。该修复仅修正道渊工坊脚本导入、启用小手机 CDN 版并移除小手机测试脚本，Worldbook 与 Regex 不变。
- 历史精确卡源保留内嵌 JSON 的全部字段与值；`cover.png` 保留原封面像素，去除角色卡文本元数据。
- `images.json` 固定自 [YttriumCarbide/Daoyuan 的 fe3d9fc16e238cbc7517cb95c4c85ec56972ed5f](https://github.com/YttriumCarbide/Daoyuan/blob/fe3d9fc16e238cbc7517cb95c4c85ec56972ed5f/images.json)，包含 224 个实体（200 人物、24 宗门）与 759 张人物图片。源快照不随本地修正改写。
- 2026-09-14 上游快照（"magic academy portraits"）在 28 个角色上新增 32 张图片（`magic` ×24，`special` ×3，`default`/`female`/`swimsuit`/`qipao`/`jk` 各 1），并替换檀虹羽 `default` 与绯萝 `special` 的上游 URL。两处被替换 URL 的受管对象都留在保留集合：绯萝旧 special 仍被 v53 当前 usage 引用，manifest 条目保留；檀虹羽旧 default 经 `character-overrides.json` 的 `$historyImages.v54.default` 追加为末位 `default` 图，同步零上传复用原受管对象，不进入 `sync:image:clean` 清理集合。
- 樊月汐的上游 special 图片返回 404；通过 `character-overrides.json` 的 v54 图片覆盖沿用 v53 已核实的同图受管资源。名称、“练气”拼写及无冒号段落标题导致的境界串联修正，同样只作用于 v54 提取结果。
- 词条摘要按当前正文核对；未变的摘要保留 v53 来源，新增与变化的摘要在本次 Codex 会话中整理，不调用外部付费生成接口。
- 宗门归属优先读取明确的所属字段；身份、职位与职业仅提取开头的归属陈述，不把后续合作、对抗或过往身份中的势力混入。慕欣心的天庭／云上瑶池双重归属作为已核实覆盖保留，v49–v53 人物结果不变。
- v54 补齐斩仙盟组织归属，并将斩仙盟、空娆谷加入宗门筛选。夜魅魇的过往身份、被俘经历及艾瑟莉雅的器灵职业不作为宗门归属；两位无现属宗门角色在 Wiki 中按“散修”筛选归类，原始设定保持不变。

## Workshop 身份复核

精确版本 5.4.0 继承 5.3.0 的精确来源映射。人物、地点、物品与功法的标题规范化保留原 entryId；四组 Regex 的 UUID/名称变化追加经过核对的 binding。Worldbook 槽位 319 已由可选文风改成空的“生成类”分隔符，使用新的 entryId，不继承旧文风身份。其余新增条目使用独立身份。

CardManifest 延续已发布 schema v1；精确版本 `5.4.0` 与 `5.4.2` 分别登记，均归属 Catalog 系列 `v54`。5.4.2 继承 5.4.0 中仍精确匹配的来源身份，历史发布清单及哈希保持不变。每份新清单完整覆盖 356 条 Worldbook、21 条源 Regex 和 8 条 Workshop 角色池派生 Regex。部署时由现有 Registry 协调流程发布新清单，不修改历史 Registry、数据库或签名工件。

5.4.2 的 24 条人物变化主要清理 DC 数值与器物门槛；已逐条核对，既有摘要未描述这些数值，继续保留摘要正文并使用现有哈希函数更新 sourceHash，标记为人工复核。
