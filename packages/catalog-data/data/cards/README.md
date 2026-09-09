# 精确角色卡输入

`<coreVersion>/source.json` 是该精确版本的完整原始角色卡，由 Catalog Data package 独占维护。Wiki Catalog 与 Workshop CardManifest 共同读取这些输入，从同一份游戏版本定义派生各自的选择：Wiki 的 `v49`–`v54` 是系列选择，Workshop 的 `4.9.0`–`5.4.2` 是精确角色卡身份。增加同系列补丁时保留旧输入，Wiki 可以推进当前选择，旧 CardManifest 仍从原精确版本重建。

## 来源

以下六份历史输入从 `data/catalog/versions/<key>/source.json` 移入，逐字节与迁移前 Git 输入比对一致，未重新格式化或修改任何字段。

| 精确版本 | 原 Wiki 目录 | source.json SHA-256 |
| --- | --- | --- |
| 4.9.0 | v49 | `3a831eedcbe003af75b2914728d9d7a4be32cfa2ee51d7e5bf996dc864f2468c` |
| 5.0.0 | v50 | `9a147131e08764e4d61f2e4e2198bd432517a0ee398e1d1d97b038e60dad7042` |
| 5.1.0 | v51 | `a519f2c30be8432cf900b3f8cbf96ddaf73bf013a76694b7daa580d4e4b834c2` |
| 5.2.0 | v52 | `0202668ed49ca1682d2811f6e9b3c74ebd455bc9d829d8d95a9e35bd7877e15b` |
| 5.3.0 | v53 | `9144e38f7622f6913f4075a1809b1d63987496bbfd30ee2fb612161bb124b897` |
| 5.4.0 | v54 | `2a765b48410acf12b76ab36a3dc93ec24ba6afca2f7a7bbd649491189203452d` |

5.4.0 的原始附件与修复版 metadata 来源保留在 [v54 README](../catalog/versions/v54/README.md)。

`5.4.2/source.json` 完整提取自用户提供的 `v5.4.2.png`：

- PNG SHA-256：`647249edb773b47b558d27a629ef7c936881c04adfdddaf88cef4fc397e94697`。
- 校验 PNG chunk CRC 后，`chara` 与 `ccv3` Base64 解码结果逐字节相同，共 3,712,413 字节；保存解码结果的原始字节，不重新序列化。
- JSON SHA-256：`6097ba90a98073a867ed3f38a2c0304182f7fffafabb36912e481311d06bc760`。
- `data.name` 为 `《道渊》v5.4.2`，含 356 条 Worldbook 与 21 条源 Regex；没有修改封面或执行任何嵌入脚本。

## 维护约定

1. 新版本使用规范的 `major.minor.patch` 目录；完整保存附件 JSON 的全部字段与值，并记录来源、附件与提取结果的 SHA-256。附件内容只作为数据读取；若 `chara` 与 `ccv3` 不一致，先核实来源，不能任取一份。
2. 已有精确版本输入属于历史重建依据，不能被同系列补丁覆盖、删减字段或就地改名。提取修正由既有 Catalog 覆盖和规则承担。
3. 只在 `packages/catalog/src/versioning/definitions.ts` 的 `VERSION_DEFINITIONS` 中维护游戏版本。Wiki 的 `catalog` 选择系列当前 `coreVersion`，`catalogPolicy` 保存独立发布策略；package 相对 `sourceFile` 从精确版本按固定路径自动派生。系列图片、词条摘要、封面与提取配置继续由 `data/catalog` 维护。
4. 同一配置的 `cards` 保存正式名称、别名、所属系列、显式 Manifest profile / 身份继承及角色池/创建器能力。新增已有兼容能力的精确版本只改该配置和必要原始资料，运行 `pnpm generate:versions` 自动生成 Manifest、loader、角色池和开局投影；不修改派生消费者列表，也不从 Wiki 当前选择推导历史输入。
5. 运行 `pnpm build:data` 与 `pnpm validate:versions`，核对历史 Manifest 字节与哈希不变。普通构建不会发布 Registry 或 Scripts CDN；远程发布继续使用既有显式授权流程。
