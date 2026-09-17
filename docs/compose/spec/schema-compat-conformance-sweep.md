---
feature: schema-compat-conformance-sweep
status: delivered
updated: 2026-09-17
branch: ui
commits: 68545c358..3fa54de9b
---

# Schema 兼容 conformance 补全：每个已发布字节形态的冻结夹具

## Report

**What was built** — 把上一轮建立的冻结字节 conformance 覆盖从 9 条 lineage 补全到登记全集:74 个多版本 codec 文件中 72 个逐 codec 钉住其已登记历史 reader 版本的冻结字节(单版本 codec 钉当前 v1 字节),仅 2 个同进程/同 build 的本地 harness(image-normalizer 测量、浏览器导航 e2e fixture)按理由保持 grandfathered;current-only codec 按决定不纳入(无历史 reader,声明历史版本时切换工厂字面量自动进入门禁)。全部历史分支形状以发布 revision `e693288` 的 writer(或发布后引入 lineage 的引入形状)为基准推导,以内联 JSON 字面量经 `decodeFrozenBytes` 或 `const frozen…` 对象字面量钉住,断言语义归一化片段;路由注册表与 identity key 等私有 codec 经其公开 reader 钉住。门禁扫描修正为兼容 `createVersionedEnvelopeCodec<...>(` 泛型声明(修复了 3 个文件在门外的缺陷),登记表迁移为 72 fixture + 2 grandfathered,并与扫描集精确闭合。

执行为 7 个不相交批次的并行 subagent(wiki 13 文件、auth+manifest 7、catalog+data+character-creator 10、workshop 第一组 14、publication+platform 8、registry 9、review/validation/tooling 8),主控逐批集成。**全部批次零 compatibility 发现**——没有任何 lineage 的 floor 字节被当前 schema 拒绝,即 closure 类缺陷没有第二例。

**Verification** — `pnpm check` 56/56 两次(每波集成后),exit 0。批次级测试:wiki 77/77、auth 90/90 + manifest 10/10、catalog 57/57 + catalog-data 12/12 + chat-draft 23/23、workshop 第一组 105/105、publication 61/61、registry 78、review/validation/tooling 41/41;门禁 3/3。一次 turbo 并发负载下既有 wiki UI 测试(`DomainMigrationImport`)偶发失败,单独与复跑均绿,定性 PRE-EXISTING flake。独立审查:无 critical;9 个夹具跨 6 批对 `e693288` 逐 key 保真抽查全部通过;登记表 74=72+2 独立交叉验证精确闭合;无生产代码改动;复杂度成比例。一条措辞 nit(74→72/74)已随交付修正。

**Journey log**
- 门禁扫描 `createVersionedEnvelopeCodec(` 字面匹配会漏掉泛型声明 `createVersionedEnvelopeCodec<...>(`——扫工厂调用必须用 `[<(]`。
- 并行 subagent 批次按 workspace/目录切分文件集可安全并行(全部只碰测试文件);门禁登记表必须由主控统一改,否则编辑冲突。
- "floor 字节被当前 schema 拒绝"作为 subagent 的停止条件非常有效:7 批零发现即是对 closure 类缺陷的负样本普查。
- 既有 UI 测试在 turbo 并发负载下会偶发 flake(wiki `DomainMigrationImport`):先单独复跑定性,再归类,不急着"修"。
- 私有 codec(模块内不导出)经其公开 reader 钉字节同样成立;对象载体(Tavern extra)用 `const frozen…` 字面量而非 JSON 串。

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

按 workspace/目录切 7 个不相交批次(A wiki 13、B auth+manifest 7、C catalog 10、D workshop 第一组 14、E publication+platform 8、F1 registry 9、F2 review/validation/tooling 8),每批一个 subagent(只碰测试文件,不得触碰门禁与生产代码);主控负责每批集成、跑测试、提交,并在全部批次完成后把登记表迁移为 fixture(72)并保留 2 个有理由的 harness grandfathered。

## [S3] Out of Scope

- 20 个 current-only codec 文件不纳入(用户确认):无历史 reader;加历史版本时切换到多版本工厂字面量自动进入门禁;attempt/cache 类字节可重建或 TTL 自愈,§3 已按不可达证据登记。
- 不改任何 reader 结构(两步解析保留);不做 JSON/storage 别名 AST 扫描(§7 如实标注待实现)。
- 已覆盖的 9 条 lineage 不重做;仅补同文件内其它未钉 codec。
- 夹具不追求覆盖每个版本的每一个可选组合——每个已登记版本一张代表性地板照片。
- 2 个本地 harness 文件(image-normalizer 测量、浏览器导航 e2e fixture)保持 grandfathered:字节不跨 revision 边界,无可测的跨版本 reader/writer 对。

## Tasks

- [x] T1: 门禁扫描修正(generic 调用)+ 3 个遗漏文件登记 — acceptance: `term-index-codec.ts` 等被扫描到;门禁测试通过 (covers: S2.D1)
- [x] T2: Batch A apps/wiki 冻结夹具 — acceptance: 指派 13 文件每个多版本 codec 的已登记历史版本有冻结夹具且测试通过 (covers: S2.D2,D3)
- [x] T3: Batch B auth + script-release-manifest — acceptance: 同上,7 文件 (covers: S2.D2,D3)
- [x] T4: Batch C catalog/catalog-data/character-creator — acceptance: 同上,10 文件 (covers: S2.D2,D3)
- [x] T5: Batch D apps/workshop 第一组 — acceptance: 同上,14 文件 (covers: S2.D2,D3)
- [x] T6: Batch E publication/platform — acceptance: 同上,8 文件 (covers: S2.D2,D3)
- [x] T7: Batch F registry/review/validation/tooling — acceptance: 同上,17 文件 (covers: S2.D2,D3)
- [x] T8: 登记表迁移为 fixture(72)+ 2 harness grandfathered;`pnpm check` 全绿 — acceptance: 门禁与扫描集精确闭合;全仓检查通过 (covers: S2.D1,D3; depends: T1-T7)
