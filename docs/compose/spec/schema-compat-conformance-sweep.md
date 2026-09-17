---
feature: schema-compat-conformance-sweep
status: in-progress
updated: 2026-09-17
branch: ui
---

# Schema 兼容 conformance 补全：每个已发布字节形态的冻结夹具

## Report

## [S1] Problem

上一轮交付的登记门禁(`tooling/verification/tests/schema-frozen-fixtures.test.ts`)把 71 个多版本 codec 文件登记为 fixture/grandfathered,但其中 64 个文件是 grandfathered——**没有冻结字节样本**。这些 lineage 的"新 reader 必须接受旧字节"承诺没有任何执行器:下一个必填键不会红。另外发现门禁扫描缺陷:泛型参数形式的 `createVersionedEnvelopeCodec<...>(` 调用被 `createVersionedEnvelopeCodec(` 字面匹配漏掉,`script-release-manifest.ts`、`term-summary-contract.ts`、`term-index-codec.ts` 三个文件在门外。用户要求:给**每个发布过的字节形态**补冻结字节 conformance 测试。

## [S2] Design

### D1 门禁扫描修正

`FACTORY_CALL` 匹配从 `'createVersionedEnvelopeCodec('` 放宽为正则 `/createVersionedEnvelopeCodec[<(]/`,纳入泛型调用;3 个遗漏文件以 grandfathered 登记入表。

### D2 每 codec 冻结夹具方法论(执行契约)

对登记表中每个文件的每个 `createVersionedEnvelopeCodec` 调用点:

1. **枚举 reader 义务**:读 `persistedSchema` 的版本分支;每个**已登记的历史版本**(persistedSchema 接受的、早于当前 `schemaVersion` 的每个版本号)需要一张照片;单版本 codec(经 versioned 工厂声明的)钉其当前 v1 字节。
2. **定 floor 形状**:codec 存在于发布 revision `e693288`(`git show e693288:<path>`)→ 用发布版 schema;发布后引入 → 用 HEAD 的历史分支 schema。live-aliased 分支的 floor 形状 = 当前 schema 减去发布后新增键。
3. **构造载荷**:满足 floor schema 的最小但代表性载荷(strictObject 键集精确匹配、枚举取真实值、数组尽量空、嵌套用已有测试夹具的值);bytes 级解码路径带 canonical 校验的(如快照)必须是 RFC 8785 canonical 字面量(离线用仓库 `canonicalize` 计算)。
4. **写断言**:`decodeFrozenBytes(codec, 字面量)`(JSON 字符串)或 `const frozen…` 常量对象(Tavern extra 等对象载体)→ 断言 decode 成功 + 关键归一化片段(缺省键填充、迁移结果),不复制整棵输出;未来版本拒绝若邻近已有则不重复。
5. **标记**:同文件测试导入 `@daoyuan/schema/versioned-envelope-testing` 或含 `const frozen[A-Z]` 常量;扩展现有测试文件,不新建重复断言。
6. **发现即停**:夹具解码失败暴露出"当前 schema 拒绝 floor 字节"(closure 类缺陷)时,**不改生产代码**,记录为发现上报,由主控处理。

### D3 分批与并行

按 workspace/目录切 6 个不相交批次,每批一个 subagent(不得触碰门禁文件与生产代码):A=apps/wiki(11);B=packages/auth(6)+`apps/scripts/tooling/script-release-manifest.ts`;C=packages/catalog(7)+packages/catalog-data(2)+character-creator contracts 补差;D=apps/workshop(app/administration/assets/cleanup/content/dymod/identity/moderation,14);E=apps/workshop(publication/platform,8);F=apps/workshop(registry/review/validation/tooling,17)。主控负责每批集成、跑测试、提交,并在全部批次完成后把登记表迁移为 fixture。

## [S3] Out of Scope

- 20 个 current-only codec 文件不纳入:无历史 reader;加历史版本时切换到多版本工厂字面量自动进入门禁;attempt/cache 类字节可重建或 TTL 自愈,§3 已按不可达证据登记。
- 不改任何 reader 结构(两步解析保留);不做 JSON/storage 别名 AST 扫描(§7 如实标注待实现)。
- 已覆盖的 9 条 lineage 不重做;仅补同文件内其它未钉 codec。
- 夹具不追求覆盖每个版本的每一个可选组合——每个已登记版本一张代表性地板照片。

## Tasks

- [ ] T1: 门禁扫描修正(generic 调用)+ 3 个遗漏文件登记 — acceptance: `term-index-codec.ts` 等被扫描到;门禁测试通过 (covers: S2.D1)
- [ ] T2: Batch A apps/wiki 冻结夹具 — acceptance: 指派 11 文件每个多版本 codec 的已登记历史版本有冻结夹具且测试通过 (covers: S2.D2,D3)
- [ ] T3: Batch B auth + script-release-manifest — acceptance: 同上,7 文件 (covers: S2.D2,D3)
- [ ] T4: Batch C catalog/catalog-data/character-creator — acceptance: 同上,10 文件 (covers: S2.D2,D3)
- [ ] T5: Batch D apps/workshop 第一组 — acceptance: 同上,14 文件 (covers: S2.D2,D3)
- [ ] T6: Batch E publication/platform — acceptance: 同上,8 文件 (covers: S2.D2,D3)
- [ ] T7: Batch F registry/review/validation/tooling — acceptance: 同上,17 文件 (covers: S2.D2,D3)
- [ ] T8: 登记表 64+3 文件迁移为 fixture;`pnpm check` 全绿 — acceptance: 门禁无 grandfathered(或仅存有理由残留);全仓检查通过 (covers: S2.D1,D3; depends: T1-T7)
