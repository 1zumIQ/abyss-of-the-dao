# ADR：Catalog 共享搜索 Provider 与预构建 Orama 索引

> 状态：Proposed（设计访谈进行中，尚未实施）
>
> 日期：2026-07-29
>
> 规格：
> [`../architecture/catalog-search-provider-spec.md`](../architecture/catalog-search-provider-spec.md)

## Context

Wiki 当前有三条相互独立的目录搜索链路：

- Gallery 在查询非空时按需读取 `{ id, searchText }[]` 静态投影，完成版本、
  revision 与人物 ID 闭包验证后，用 substring 裁剪人物并按名称、重要字段和
  全文匹配层级排序；
- Lore 在查询非空时按需读取另一份 `{ id, searchText }[]` 静态投影，合并回目录
  entry 后完成全文过滤与排序；
- Fortune 按需读取效果描述，在 Wiki composition 中通过同步
  `FortuneSearchAdapter` 拼出搜索文本并过滤。

三条链路已经共享 `@daoyuan/catalog/search` 的文本规范化和 substring primitive，
但索引加载、查询结果、相关性、状态与恢复策略仍由各页面分别组合。当前实现也没有
可以让 Workshop 复用的稳定搜索 provider contract。

后续目标是在浏览器中优先使用预构建 Orama 索引，并在 Orama 资源不可用、无法恢复
或查询失败时回退到现有 substring 搜索。同时，Workshop 也需要消费相同的 provider
contract，因此搜索能力不再只属于 Wiki app。

当前 Gallery、Lore 与 Fortune 的 HTTP 投影在
[`schema-evolution.md`](../architecture/schema-evolution.md) 中登记为三个独立
lineage。新的设计明确要求统一 schema、统一投影和共享索引格式，因此必须以新的
Catalog Search Index contract 取代这组三份 app-local 搜索 contract，而不能只在
页面上增加一个 Orama 调用。

## Decision drivers

- Wiki 与 Workshop 需要共享同一套 provider 语义，而不是复制搜索状态机。
- Orama 是首个主搜索引擎，但公共 contract 不应暴露 Orama 内部对象类型。
- 当前 substring 搜索必须保留为可验证、可独立运行的 fallback。
- Gallery、Lore 与 Fortune 使用统一的搜索文档 schema 和索引格式。
- 人物、设定、气运的业务筛选、URL、导航和 UI 状态继续由 owning app/domain 拥有。
- 拼音扩展在确定性构建阶段生成，不能把 `pinyin-pro` 变成搜索页面的首屏依赖。
- 搜索 artifact 必须有明确的版本、内容 identity、大小上限和 fail-closed reader。
- 新设计不能让 Workshop 导入 Wiki 源码，也不能让 `packages/catalog` 依赖 Next。

## Options

### A. 保持三条搜索实现，只在各页面接入 Orama

每个 Wiki 页面各自构建、加载和查询 Orama；Workshop 另写一套搜索逻辑。

改动局部，但会复制 provider 生命周期、fallback、取消、错误分类和索引恢复语义，
也无法形成共享 contract，因此不采用。

### B. 共享 provider contract，但保留三套 wire schema

把 provider 放入 `packages/catalog`，Gallery、Lore 与 Fortune 继续拥有各自 codec，
只把解码后的数据适配成共同输入。

这能共享运行时，但仍保留三个几乎同形的投影与 schema。它不满足统一 schema、统一
投影和合并 contract 的目标，因此不采用。

### C. 建立共享 Catalog Search Index contract 与 provider pipeline

`packages/catalog` 拥有 provider-neutral contract、当前 substring fallback、Orama
adapter 和统一搜索文档 schema。Catalog Data 负责从人物、设定和气运源数据生成统一
投影与预构建索引；Wiki 与 Workshop 只拥有各自的数据获取、页面组合和领域筛选。

选择该方案。

## Decision

### 1. 共享 package 边界

共享能力进入现有 `@daoyuan/catalog`，使用显式子路径，不提供根 barrel：

```text
@daoyuan/catalog/search
@daoyuan/catalog/search/provider
@daoyuan/catalog/search/orama
```

其中：

- `search` 保留纯文本规范化与现有 substring primitive；
- `search/provider` 定义 provider、request、outcome、hit、fallback chain 和取消语义；
- `search/orama` 负责从已验证的预构建 artifact 恢复 Orama 并产生 provider；
- package 内代码不读取环境变量，不依赖 Next、React、SWR 或 app source。

Workshop 必须在本次能力落地时成为真实消费者。仅新增未调用的 import、测试 fixture
或未来占位不算第二个 delivery-unit 消费者。

### 2. 统一搜索文档

Gallery、Lore 与 Fortune 统一投影为同一种当前文档：

```ts
type CatalogSearchDocument = {
  key: string;
  kind: 'character' | 'lore' | 'fortune';
  sourceId: number;
  title: string;
  aliases: string[];
  keywords: string[];
  content: string;
  pinyin: string;
  pinyinInitials: string;
  category?: string;
  href?: string;
};
```

`key` 是全索引唯一 identity，首版使用
`character:{id}`、`lore:{id}`、`fortune:{id}`。数字 `sourceId` 只在 `kind`
内部解释，不能单独充当跨 scope identity。

统一 schema 不要求三个领域伪造不存在的业务字段。可选字段的含义由 schema 固定，
不得引入任意 `Record<string, unknown>` 扩展袋。

### 3. Provider contract

公共 provider runtime 对 key 和 provider 名称使用泛型，不绑定 Catalog 文档或
Workshop Registry DTO。Catalog Search contract 再把它特化为 Catalog key 与
`orama | substring` provider。provider 返回有序命中，不返回页面业务对象：

```ts
type CatalogSearchHit = {
  key: string;
  score: number;
};

type CatalogSearchOutcome =
  | {
      status: 'success';
      provider: 'orama' | 'substring';
      hits: readonly CatalogSearchHit[];
    }
  | {
      status: 'unavailable';
      provider: 'orama' | 'substring';
      recoverable: boolean;
    };

interface SearchProvider<TKey extends string, TProvider extends string> {
  preload(query?: string): void;
  search(
    query: string,
    signal: AbortSignal,
  ): Promise<SearchOutcome<TKey, TProvider>>;
}
```

最终字段名和错误诊断结构仍在规格访谈中确认；以下语义已经冻结：

- Orama 成功返回零命中仍是成功，不能因为零命中调用 fallback；
- 只有 Orama 初始化、artifact 验证/恢复或查询失败时才尝试 substring provider；
- 查询取消和已过期结果直接丢弃，不触发 fallback；
- fallback 成功后结果显式标记来自 substring provider；
- provider 只产生有序 key/score，人物筛选、Lore 分组、Fortune 分类和收藏等用户态
  条件继续在领域层处理；
- 两个 provider 都不可用时，页面沿用 owning surface 的 loading/error/retry
  呈现，不由共享 package 渲染 UI。

### 4. 预构建 Orama 与拼音

Orama 索引在确定性数据构建阶段生成。运行时只获取、验证并恢复索引，不在页面首次
查询时重新遍历完整正文建立索引。

`pinyin-pro` 同样只在生成阶段运行，只为 `title`、`aliases` 和 `keywords` 产生
无声调全拼与首字母字段。完整 `content` 继续参与汉字全文搜索，但不生成拼音副本；
正文中需要通过拼音发现的专有词必须进入显式 `keywords`。这避免长正文拼音显著扩大
artifact，并防止普通正文词的拼音偶然命中稀释名称相关性。

专有名词和人名读音使用仓库维护的显式自定义词典；词典、生成参数和 Orama schema
共同进入构建 fingerprint。每个词只生成一个确定性的规范读音，不自动展开全部多音字
候选；额外读音必须通过自定义词典、`aliases` 或 `keywords` 显式声明。浏览器
provider 不导入 `pinyin-pro`。

查询规范化保留原始 query 用于汉字和普通全文检索，并额外生成拼音查询形态。ASCII
单引号 `'` 在两个拉丁字母之间时视为可选拼音音节分隔符；拼音查询形态会移除该
分隔符。ASCII 空格采用相同规则，但只有整个 query 均由拼音兼容拉丁字符、空格和
`'` 构成时才生成移除分隔符的紧凑拼音形态。因此 `xi an`、`xi'an` 和 `xian`
可以命中同一拼音字段。分隔符不写入索引，也不改变原始 query 的搜索语义。

拼音 artifact 使用小写 ASCII `v` 作为 `ü` 的唯一规范编码。派生拼音 query 将
`ü`、`v` 和 `u:` 统一为 `v`，因此 `lü`、`lv`、`lu:` 等价；普通 `u` 不转换，
避免混淆 `lu` 与 `lü`。

派生拼音 query 还接受带调字符和每音节尾部的 `1`–`5` 声调数字，例如 `lǜ`、
`lv4`、`lu:4` 都规范化为 `lv`。只有完整 query 符合拼音输入形态时才生成去声调
变体，且原始 query 始终保留；不得对普通混合文本任意删除数字。

生成派生拼音 query 前先执行 Unicode `NFKC` 和小写化，以兼容全角拉丁输入。
弯引号 `’` 与 ASCII `'` 等价，但仍只有位于两个拉丁字母之间时才作为音节分隔符。
例如 `ＸＩ’ＡＮ`、`xi'an`、`xi an` 和 `xian` 可以命中同一拼音字段。

### 5. Contract 与 artifact

Catalog Search Index 是新的共享 contract。现有 Wiki Gallery 搜索、Lore 搜索与
Fortune 描述接口在迁移期间继续保持当前行为；切换完成后，搜索消费者不再把这三份
app-local contract 作为主搜索事实源。

统一 Envelope 至少绑定：

- schema version；
- Catalog source version；
- source `generatedAt`；
- scope/collection identity；
- Orama engine version；
- Orama persistence format version；
- 搜索 schema fingerprint；
- document count、key 闭包；
- artifact byte length 与 SHA-256；
- 当前内容 revision。

项目拥有的 descriptor 和 document projection 必须从 `unknown` 进入 Zod decoder。
第三方 Orama snapshot 不能以 TypeScript 断言代替边界验证；它作为受版本、hash、
长度与恢复后闭包约束的第三方格式处理。

### 6. 物理索引拓扑

每个 Catalog 版本生成一份统一 manifest，并按集合生成三份使用同一 schema 的 scope
索引：

```text
generated/catalog/{version}/search/manifest.*
generated/catalog/{version}/search/characters.orama.json
generated/catalog/{version}/search/characters.legacy.json
generated/catalog/{version}/search/lore.orama.json
generated/catalog/{version}/search/lore.legacy.json
generated/catalog/{version}/search/fortunes.orama.json
generated/catalog/{version}/search/fortunes.legacy.json
```

manifest 是当前版本搜索资源集合的唯一入口，至少列出三个固定 scope、各自的文档数、
内容 revision、共享 `documentSetHash`，以及 `.orama.json`、`.legacy.json`
各自的 byte length 与 SHA-256。Orama descriptor 另绑定 engine/persistence format
与 schema fingerprint。三个 scope 使用同一个文档 codec 和 Orama schema，但各自
拥有独立的内容 identity、缓存与闭包验证；一个 scope 的更新不伪装成另一个 scope
的 revision。

目录内搜索只加载自己拥有的 scope。未来的跨集合搜索先读取同一 manifest，再并行加载
需要的多个 scope；首版不额外生成第四份聚合 Orama snapshot，也不让 Gallery 为了搜索
人物而下载 Lore 正文或 Fortune 效果。

每个 scope 的两个 payload 具有固定职责：

- `xxx.orama.json` 是正常路径使用的预构建 Orama JSON persistence snapshot；
- `xxx.legacy.json` 是 substring fallback 使用的当前统一文档投影，只在 Orama
  artifact 验证、恢复或查询失败后按需加载；
- 两者由 manifest 中相同的 `documentSetHash` 原子绑定，且分别验证自身内容 hash
  与长度；
- 任一 payload 不能与另一版本、另一 scope 或另一 `documentSetHash` 组合；
- `legacy` 只表示当前旧式 substring 算法，不表示该文件允许历史或无版本 schema；
  writer 只写当前 Envelope，未知未来版本仍失败关闭。

Orama 成功返回零结果时不加载 `.legacy.json`。取消或过期查询同样不加载 fallback。
正常路径不把两个 payload 合并下载，从而避免再传输一份只为降级准备的完整正文。

### 7. Workshop 消费边界

Workshop 只复用 `@daoyuan/catalog/search/provider` 的泛型 runtime、Orama adapter 与
fallback 语义，不直接消费按 Catalog 版本生成的 character/lore/fortune manifest。

Workshop Registry Search 是独立 contract/index lineage：

- identity 绑定 Workshop 固定的 Registry generation 和 Index identity，不使用
  Catalog `sourceVersion`；
- 文档只投影当前 generation 中允许公开发现的 package/release 展示事实；
- withdrawn package 和不允许进入搜索的 release 不能因 Orama 或 legacy payload
  重新出现；
- reader 必须把所有 hit 交叉验证回同一 pinned Registry Index；
- Registry Search artifact 的发布、locator、freshness 与缓存策略由 Workshop
  publication 拥有，不进入 Catalog Data manifest。

首个真实 Workshop consumer 是公开 Registry 目录。它保留现有 SSR 首屏、URL query、
类型筛选、分页和无 JavaScript form；浏览器固定 Registry generation 后，使用共享
provider 增强查询。authoring relation target 搜索仍保留当前数据库/权限边界，不在
首个切片迁移。

## Consequences

- `@daoyuan/catalog` 增加一个由 Wiki 与 Workshop 真实消费的浏览器安全搜索能力。
- Gallery、Lore 与 Fortune 不再维护三份 app-local 搜索 schema。
- Catalog Data 增加确定性的搜索文档、拼音和 Orama artifact 生成步骤。
- Orama 与拼音依赖只声明在实际消费/生成 workspace；版本进入根 pnpm catalog。
- Wiki 页面仍保留自己的 URL、筛选、排序、loading/error UI 和 modal 行为。
- Workshop 可以复用 provider contract，但不会因此复用 Wiki SWR、route 或页面代码。
- 搜索 artifact 格式演进必须走版本化 codec；未知未来版本失败关闭。
- 当前搜索索引接口的退役与兼容窗口需要在实施切片中单独确认。

## Decision log

| ID | 状态 | 决定 |
| --- | --- | --- |
| D-001 | Accepted | provider、substring fallback 与 Orama adapter 进入 `packages/catalog` |
| D-002 | Accepted | Wiki 与 Workshop 都必须成为真实生产 consumer |
| D-003 | Accepted | Gallery、Lore、Fortune 使用统一搜索文档 schema、统一投影和共享索引 contract |
| D-004 | Accepted | 每版本一份统一 manifest，并按 characters、lore、fortunes 三个集合生成同格式 scope 索引 |
| D-005 | Accepted | 每个 scope 使用 `xxx.orama.json` 主 snapshot 与按需 `xxx.legacy.json` fallback 文档，并由 manifest 的共同文档集合 identity 原子绑定 |
| D-006 | Accepted | provider runtime 使用泛型；Catalog Search 与 Workshop Registry Search 各自拥有 contract/index lineage，首个 Workshop consumer 是公开目录 |
| D-007 | Accepted | 拼音只覆盖 `title`、`aliases`、`keywords`；完整 `content` 不转写拼音 |
| D-008 | Accepted | 每个词只生成一个规范读音；专有读音由仓库词典、aliases 或 keywords 显式补充，不自动展开全部多音字 |
| D-009 | Accepted | ASCII `'` 在拉丁拼音音节之间是可选查询分隔符，只从派生拼音 query 中移除 |
| D-010 | Accepted | 纯拼音形态中的 ASCII 空格与 `'` 等价；保留原始 query 并派生紧凑拼音 query |
| D-011 | Accepted | artifact 使用 `v` 编码 `ü`；派生拼音 query 兼容 `ü`、`v`、`u:`，不转换普通 `u` |
| D-012 | Accepted | 派生拼音 query 兼容带调字符和每音节尾部的 `1`–`5` 声调数字，仅对完整拼音形态去调 |
| D-013 | Accepted | 派生拼音 query 执行 Unicode NFKC 和小写化，并将字母间的 `’` 作为 `'` 的等价分隔符 |
