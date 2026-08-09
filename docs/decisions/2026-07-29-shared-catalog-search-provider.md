# ADR：Catalog 共享搜索 Provider 与预构建 Orama 索引

> 状态：Accepted / Implemented（冻结架构已实施）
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

后续目标是在 Wiki 浏览器中优先使用预构建 Orama 索引，并在 Orama 资源不可用、
无法恢复或查询失败时回退到现有 substring 搜索。Workshop 只把公开 Registry
目录的现有 substring 查询适配为相同 provider contract，不使用 Orama，也不因此
新增搜索资源。

当前 Gallery、Lore 与 Fortune 的 HTTP 投影在
[`schema-evolution.md`](../architecture/schema-evolution.md) 中登记为三个独立
lineage。新的设计明确要求统一 schema、统一投影和共享索引格式，因此必须以新的
Catalog Search Index contract 取代这组三份 app-local 搜索 contract，而不能只在
页面上增加一个 Orama 调用。

## Decision drivers

- Wiki 与 Workshop 需要共享同一套 provider、结果、排名与取消 contract，但不要求
  使用同一引擎或 provider chain。
- Orama 是首个主搜索引擎，但公共 contract 不应暴露 Orama 内部对象类型。
- 当前 substring 搜索必须保留为可验证、可独立运行的 fallback。
- Gallery、Lore 与 Fortune 使用统一的搜索文档 schema 和索引格式。
- 人物、设定、气运的业务筛选、URL、导航和 UI 状态继续由 owning app/domain 拥有。
- 拼音扩展在确定性构建阶段生成，不能把 `pinyin-pro` 变成搜索页面的首屏依赖。
- 搜索 artifact 必须有明确的版本、内容 identity、大小上限和 fail-closed reader。
- 新设计不能让 Workshop 导入 Wiki 或 Catalog 领域源码，也不能让
  `packages/search` / `packages/catalog` 依赖 Next。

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

独立的 `packages/search` 拥有 provider-neutral contract、fallback 编排、通用
substring/Orama adapter、排名比较器和拼音 query 规范化。`packages/catalog` 拥有
Catalog 搜索文档、manifest 与 artifact codec。Catalog Data 负责从人物、设定和
气运源数据生成统一投影与预构建索引；Wiki 与 Workshop 只拥有各自的数据获取、页面
组合和领域筛选，Workshop 不再为了通用搜索依赖 Catalog 领域 package。

选择该方案。

## Decision

### 1. 共享 package 边界

通用能力进入新的 `@daoyuan/search`，使用显式子路径，不提供根 barrel：

```text
@daoyuan/search/provider
@daoyuan/search/ranking
@daoyuan/search/query
@daoyuan/search/query/pinyin
@daoyuan/search/orama
@daoyuan/search/substring
```

其中：

- `provider` 定义 provider、request、outcome、hit、fallback chain 和取消语义；
- `ranking` 定义 `SearchMatchTier`、`SearchHit` 与共享排名比较器；
- `query` 定义构建端与查询端共用的 raw 文本规范化；
- `query/pinyin` 定义浏览器安全的派生拼音 query 规范化，不导入 `pinyin-pro`；
- `orama` 负责从调用方提供的已验证 artifact 恢复 Orama 并产生 provider；
- `substring` 包装调用方现有 substring 实现，只适配 provider/outcome/hit 形状，不
  新增搜索功能或第二套相关性模型；
- package 内代码不读取环境变量，不依赖 Next、React、SWR 或 app source。

Catalog 专用 `CatalogSearchDocument`、三个 scope、manifest 和 artifact Zod codec
位于 `@daoyuan/catalog/search`。`packages/catalog` 依赖 `packages/search`；
`packages/catalog-data` 沿现有方向依赖 Catalog contract，并拥有投影、`pinyin-pro`
构建、Orama 预构建和提交到 Git 的生成物，不产生反向依赖。

Workshop 必须在本次能力落地时成为真实消费者。仅新增未调用的 import、测试 fixture
或未来占位不算第二个 delivery-unit 消费者。

provider 实例与缓存由 owning app 管理，不由 `@daoyuan/search` 建立跨 app singleton：

- Catalog identity 为 `sourceVersion + searchRevision + scope`；
- 同一 Catalog identity 复用一个加载 Promise 和 ready provider；
- identity 改变时创建新实例，旧实例自然释放；
- 原始 rejected load Promise 不作为独立全局失败永久缓存；provider 的 degraded 状态
  与其 Catalog identity 实例同生命周期，并由 surface 现有 retry 显式替换；
- Workshop provider 由已固定 Index 直接构造，identity 只使用
  `registryGeneration + pinnedIndexIdentity`，没有独立 artifact load cache。

共享资源生命周期与单次查询生命周期分离：

- 同一 identity 共享一个 artifact 加载 Promise，不绑定任何单次 query signal；
- query signal 只取消该调用的等待和结果发布；
- Orama 同步查询无法中途取消，因此在每个 match-tier 查询前后检查 signal 和 stale
  generation；
- 取消、组件卸载和过期 query 都不触发 fallback；
- identity 变化后只丢弃旧 cache 引用，让有界下载自然完成；首版不做引用计数或
  “最后一个消费者离开时中止”；
- 只有 owning app 整体销毁资源边界时，才可选择中止尚未完成的加载。

上述共享加载、降级和中止规则适用于拥有外部 artifact 的 Catalog provider chain。
Workshop 的 `SubstringSearchProvider` 直接查询内存中已固定的 Registry Index，
`preload()` 是 no-op，不引入第二份资源生命周期或 sticky fallback 状态。

### 2. 统一搜索文档

Gallery、Lore 与 Fortune 统一投影为同一种当前文档：

```ts
type CatalogSearchDocument = {
  key: string;
  title: string;
  aliases: string[];
  keywords: string[];
  content: string;
  pinyin: string[];
  pinyinInitials: string;
};
```

`key` 是搜索文档唯一 identity，首版使用
`character:{id}`、`lore:{id}`、`fortune:{id}`。文档不重复保存 scope
discriminator；scope descriptor 的 decoder 必须验证所有 key 都符合该 scope 的规范
前缀。
provider、`expectedKeys` 和 owning surface 的 join 都只使用 canonical key，不保存
或解析第二份数字 `sourceId`。

统一 schema 不要求三个领域伪造不存在的业务字段。可选字段的含义由 schema 固定，
不得引入任意 `Record<string, unknown>` 扩展袋。文档不包含 `href`；provider 只返回
key，owning surface 必须从同版本权威数据解析导航目标。分类名称如需搜索则进入
`keywords`；分类筛选只读取 owning surface 的领域数据，文档不包含 `category`。

### 3. Provider contract

`@daoyuan/search` 的公共 provider runtime 对 key 和 provider 名称使用泛型，不
绑定 Catalog 文档或 Workshop Registry DTO。Catalog Search contract 再把它特化为 Catalog key 与
`orama | substring` provider。provider 返回可组合的搜索排名信息，不返回页面
业务对象：

```ts
type SearchMatchTier = 0 | 1 | 2 | 3 | 4;

type SearchHit<TKey extends string, TProvider extends string> = {
  key: TKey;
  matchTier: SearchMatchTier;
  score: number;
  provider: TProvider;
};

type SearchOutcome<TKey extends string, TProvider extends string> =
  | {
      status: 'success';
      provider: TProvider;
      hits: readonly SearchHit<TKey, TProvider>[];
    }
  | {
      status: 'unavailable';
      reason: 'stale-resource' | 'provider-failed';
    };

type CatalogSearchOutcome = SearchOutcome<
  string,
  'orama' | 'substring'
>;

interface SearchProvider<TKey extends string, TProvider extends string> {
  preload(): void;

  search(
    query: string,
    signal: AbortSignal,
  ): Promise<SearchOutcome<TKey, TProvider>>;
}

function compareSearchRank<
  TKey extends string,
  TProvider extends string,
>(
  left: SearchHit<TKey, TProvider>,
  right: SearchHit<TKey, TProvider>,
): number {
  return left.matchTier - right.matchTier || right.score - left.score;
}
```

`@daoyuan/search/ranking` 只定义 `0 | 1 | 2 | 3 | 4` 的序数 contract 和比较器，
不附带标题、拼音或正文等领域名称。它只保证数值越小相关性越高；provider 产生的
tier 必须是该联合中的有限整数，不能接受负数、浮点数或 `NaN`。

Catalog 在 `@daoyuan/catalog/search` 定义
`titleExact: 0 → important: 1 → pinyin: 2 → content: 3 → pinyinInitials: 4`
的语义映射。Workshop 在自己的 Registry Search contract 中定义独立名称和映射，
不导入 Catalog 常量。tier 行为变化必须更新 `rankingFingerprint` 和对应
`searchRevision`。

`preload()` 只启动当前 identity 的共享、无 query signal artifact 加载 Promise；
`search()` 复用该 Promise，但 query signal 只取消当前调用的等待。preload 不接收
query，因为 artifact identity 与查询文本无关。identity、locator、fetch 和 cache
仍由 owning app 持有或注入。首版不增加公共 loader、引用计数或 `dispose()`
contract；app 整体销毁时可在自己的资源边界处理中止。

Catalog provider chain 的以下语义已经冻结：

```text
SearchProvider
├─ primary: OramaSearchProvider
└─ fallback: SubstringSearchProvider
```

- Orama 成功返回零命中仍是成功，不能因为零命中调用 fallback；
- 只有 Orama 初始化、artifact 验证/恢复或查询失败时才尝试 substring provider；
- 查询取消和已过期结果直接丢弃，不触发 fallback；
- fallback 成功后结果显式标记来自 substring provider；
- success outcome 内每个 hit 的 `provider` 必须与 outcome 的 `provider` 一致；
- primary 首次发生可降级失败后，当前 identity 的 provider 实例保持 sticky
  degraded；后续查询直接使用 substring，并共享一个按需 legacy artifact 加载
  Promise，不重复尝试 Orama；
- 不设计自动熔断恢复、退避或定时重试；只有 surface 的显式 retry 才丢弃当前
  cache entry，并可为相同 identity 创建新实例重新尝试 primary；
- 取消、组件卸载和 stale generation 不改变 provider 状态；
- signal 取消时 `search()` reject 并原样传播 `signal.reason`，不产生
  `cancelled` outcome；owning query coordinator 在 generation 变化时 abort 旧
  调用，provider 在每个 tier 查询前后检查 signal，composition layer 在发布前
  再次检查 generation；
- 取消 rejection 不记录为 provider error、不触发 fallback、不进入 sticky
  degraded，也不取消或污染共享 artifact 加载 Promise；
- `stale-resource` 表示当前 deployment 已不服务请求 identity，禁止 fallback 并由
  owning surface 提供 hard reload；`provider-failed` 只在 primary 与 fallback 都
  不可用时返回，并沿用 surface 现有 retry；
- unavailable outcome 不暴露失败 provider、`recoverable` 布尔值、内部 stage 或
  原始 exception；adapter 只在自己的日志边界记录详细诊断；
- provider 负责完整召回以及 `matchTier → score` 搜索相关性，不提前应用领域顺序、
  用户态筛选或分页；
- owning surface 从同版本权威数据建立 `sourceOrder`，在共享排名之后依次应用领域
  稳定顺序与 canonical key，完成 tie-break 后才允许分页；
- 人物筛选、Lore 分组、Fortune 分类和收藏等用户态条件继续在领域层处理；
- 两个 provider 都不可用时，页面沿用 owning surface 的 loading/error/retry
  呈现，不由共享 package 渲染 UI。

### 4. 预构建 Orama 与拼音

Orama 索引在确定性数据构建阶段生成。运行时只获取、验证并恢复索引，不在页面首次
查询时重新遍历完整正文建立索引。

`pinyin-pro` 同样只在生成阶段运行：`title`、`aliases` 和 `keywords` 产生无声调
全拼，但首字母只从 `title` 产生。完整 `content` 继续参与汉字全文搜索，但不生成
拼音副本；正文中需要通过拼音发现的专有词必须进入显式 `keywords`。这避免长正文
拼音显著扩大 artifact，并防止普通正文词或别名缩写的偶然命中稀释名称相关性。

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

`pinyinInitials` 只有在规范化后的 query 至少包含两个拉丁字母时参与召回。单字母
query 仍搜索原始字段和全拼字段，但不启用噪声较高的首字母字段。

`pinyin` 按 `title → aliases → keywords` 逐项生成字符串数组，并以首次出现顺序
稳定去重，不把多个源词条拼接成一段文本。`pinyinInitials` 仍是只从 title 生成的
单个首字母串。

原始搜索文本与 raw query 共用 `NFKC → trim → Unicode lowercase` 规范化。该分支
不删除标点、不去除变音符号，也不改写内部空白；输入框仍保留用户原文。`aliases`
和 `keywords` 规范化后移除空值，并以首次出现顺序稳定去重。

Orama primary 使用以下硬层级，Orama 分数只能在同一层级内排序：

1. 原始 query 精确匹配 `title`；
2. 原始 query 匹配 `title`、`aliases` 或 `keywords`；
3. 全拼匹配上述重要字段；
4. 原始 query 匹配 `content`；
5. 标题拼音首字母匹配。

SubstringSearchProvider 完全复用各 surface 现有 substring 逻辑和目标：
Catalog 继续使用现有 normalize/match/priority primitive，Workshop 继续使用现有
Registry 查询语义。wrapper 只把现有命中、优先级和顺序机械适配为 `SearchHit`，
不增加拼音、BM25、boost、typo tolerance 或新的相关性规则。它不需要覆盖 Orama 的
全部 match tier；Orama boost 也不是持久化 contract。

首版 Orama 查询关闭编辑距离 typo tolerance。原文、全拼和标题首字母提供确定性
召回；只有积累真实漏搜样例和固定评测集后，才能另行引入有限模糊纠错。

中文字段使用 Orama 官方 Mandarin tokenizer。首版采用 token/前缀召回，不额外生成
任意 infix/ngram 字段；中间片段命中不是 Orama primary 的保证。legacy fallback
继续使用 substring，但只在 primary 可降级失败时启用，不能因 Orama 零命中启动。
每个分层查询显式使用 `threshold: 0`，只召回 tokenizer 产生的全部 query token
在至少一个当前查询字段中共同命中的文档，不继承允许部分 token 命中的默认值。

Orama adapter 必须显式把 query limit 设为当前 scope 的 `documentCount`，不能继承
默认 top-10；完整召回后才执行领域 tie-break、筛选和分页。

adapter 按 `matchTier` 分组执行字段限定查询并按 key 合并：

1. raw query 查询 `title | aliases | keywords`，召回后将完整 title 相等者提升为
   `titleExact`；
2. 派生全拼 query 查询 `pinyin`；
3. raw query 查询 `content`；
4. 满足长度门槛的首字母 query 查询 `pinyinInitials`。

每个 key 只保留最优 tier。跨 tier 只比较 `matchTier`；同一 tier 内保留 Orama 原生
score，并可使用字段 boost，例如 raw 重要字段满足 `title > aliases > keywords`。
boost 不能把低 tier 命中提升到高 tier。

首版 raw 重要字段 boost 固定为 `title: 3`、`aliases: 2`、`keywords: 1`。公开
contract 只保证严格顺序，不承诺具体数值；数值进入 `rankingFingerprint` 与
`searchRevision`，以后可基于评测集调整而无需升级文档 schema。

首版使用 Orama 默认 BM25，不引入 QPS/PT15 插件。`matchTier` 是跨 provider 的主
排序，BM25 只产生同层级 score；更换算法必须基于固定查询评测集，并进入 engine
fingerprint 与新的 `searchRevision`。

Mandarin tokenizer 通过一个字段感知的薄 wrapper 使用 `prop` 参数选择策略：

- `content` 使用官方 Mandarin stopwords；
- `title`、`aliases`、`keywords` 使用 Mandarin tokenizer，但不移除 stopwords；
- `pinyin`、`pinyinInitials` 不应用中文 stopwords。

首版直接使用固定版本的 `@orama/stopwords/mandarin`，不复制官方列表，也不维护
仓库自定义增删。字段策略、停用词集合及依赖版本必须进入 tokenizer/schema
fingerprint 和 `searchRevision`，不能因依赖升级静默改变索引。

Orama 完成召回后，adapter 用规范化 raw query 与命中文档的完整 `title` 做相等
比较，相等者提升为 `titleExact` tier。该流程不建立第二份 exact-title map，也不
依赖 Orama document-store 内部结构。SubstringSearchProvider 不复用该提升流程，
仍只执行 owning surface 的现有逻辑。

完整排序分两阶段执行：

```text
provider: matchTier → provider score
surface:  sourceOrder → canonical key
```

`sourceOrder` 必须来自与搜索 artifact 相同版本的数据闭包；Workshop 使用同一个
pinned Registry Index。首版 provider 返回闭包内全部匹配 key，不能让 Orama 先
任意截取固定 top-k 后再做领域 tie-break、筛选或分页。未来只有数据规模指标证明
必须截断时，才可在 contract 中增加不透明 `sourceOrdinal`，不能让 provider 理解
它的领域含义。

### 5. Contract 与 artifact

Catalog Search Index 是新的共享 contract。现有 Wiki Gallery 搜索、Lore 搜索与
Fortune 描述接口在迁移期间继续保持当前行为；切换完成后，搜索消费者不再把这三份
app-local contract 作为主搜索事实源。

项目拥有的 `CatalogSearchManifest` Envelope v1 至少绑定：

- schema version；
- Catalog source version；
- source `generatedAt`；
- scope/collection identity；
- Orama engine version；
- Orama persistence format version；
- 搜索 schema fingerprint；
- document count 与 `documentSetHash`；
- artifact SHA-256；
- 整套资源闭包的 `searchRevision`。

项目拥有的 descriptor 和 document projection 必须从 `unknown` 进入 Zod decoder。
第三方 Orama snapshot 不能以 TypeScript 断言代替边界验证；它作为受版本、hash、
硬上限与恢复后闭包约束的第三方格式处理。

三份 `.legacy.json` 共用项目拥有的 `CatalogSearchDocuments` Envelope v1。
`.orama.json` 保持 Orama 原生 persistence JSON，不再外套项目 Envelope，也不把
第三方 persistence version 冒充项目 `schemaVersion`。两个项目 lineage 的首版
reader 都只接受 v1，不迁移无版本或历史输入；未知未来 schema version 失败关闭。

`CatalogSearchDocuments` v1 的 data 固定为
`sourceVersion + generatedAt + scope + documentSetHash + documents`，不包含
`searchRevision`。该 revision 由包括 legacy payload 自身 hash 在内的 descriptor
计算，写回 payload 会产生自引用。Orama 原生 snapshot 同样不保存项目 metadata。

领域 contract 始终使用 `key`。Orama adapter 在构建边界机械地把 canonical key
改名为 Orama 原生 `id`，不注册自定义 `getDocumentIndexId`，artifact 内也不同时
保存 `key` 与 `id`。恢复时要求 hit ID 与原始 document `id` 相同且唯一，再移除
engine-specific `id`，以 `key: hit.id` 重建 `CatalogSearchDocument`；只有该领域
文档进入 Zod、scope 前缀、expected keys 与 `documentSetHash` 校验。Orama `id`
只是 adapter wire name，不构成第二套领域 identity；映射规则进入 schema/engine
fingerprint。

`@daoyuan/catalog/search` 导出唯一编译期 `CATALOG_SEARCH_FORMAT`，Catalog Data
writer 与 browser reader 共用。manifest 的 `schemaFingerprint` 明确命名为
`oramaSchemaFingerprint`。reader 在恢复 primary 前逐项精确比较 engine version、
persistence format version、Orama schema、tokenizer 与 ranking fingerprint；
任一 Orama-specific 字段不匹配都是 primary 可降级失败，可以继续读取同 revision
legacy。`documentSchemaVersion` 不兼容则 legacy 也不能安全解码，最终返回
`provider-failed`。首版不做运行时版本协商或“尽量恢复”。

manifest 不保存完整 `documentKeys`。provider loader 必须接收 owning surface 从同版本
权威数据得到的 `expectedKeys`；恢复后的 Orama keys 和解码后的 legacy keys 都必须
与其构成无重复、无缺失、无额外成员的精确闭包。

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

这些是仓库内的逻辑生成路径。Wiki 对浏览器公开时使用 deployment-local 的统一
搜索闭包 revision：

```text
/api/v1/catalog/{version}/search/manifest.{searchRevision}.json
/api/v1/catalog/{version}/search/characters.orama.{searchRevision}.json
/api/v1/catalog/{version}/search/characters.legacy.{searchRevision}.json
/api/v1/catalog/{version}/search/lore.orama.{searchRevision}.json
/api/v1/catalog/{version}/search/lore.legacy.{searchRevision}.json
/api/v1/catalog/{version}/search/fortunes.orama.{searchRevision}.json
/api/v1/catalog/{version}/search/fortunes.legacy.{searchRevision}.json
```

Catalog Data 同时生成 client-safe 的 `sourceVersion → searchRevision` deployment
metadata，由 Wiki 客户端 bundle 直接携带。owning surface 已知当前
`sourceVersion` 和静态 scope，据此构造 manifest locator；不扩张 RSC props，也不
提供 `/latest` 或运行时 revision discovery。manifest reader 仍须反向核对
`sourceVersion + searchRevision`。

该映射、页面消费者、routes 与七份资源同部署原子切换。旧客户端 bundle 自然携带
旧 revision：命中 immutable 缓存时继续使用完整旧闭包，缓存未命中并到达当前
deployment 时收到 `410`。

七个 URL 使用同一个 `searchRevision`。它是整套 manifest 加六份 artifact 搜索资源
闭包的统一 SHA-256 identity，不表示任一单独文件的字节 hash。URL 中使用完整 64 位
小写十六进制，不带算法前缀且不截断；manifest 内使用
`searchRevision: "sha256:<hex>"`。

manifest 仍分别记录六个 payload 的字节 SHA-256。每个响应的强 ETag 使用该文件
自身的 `"sha256:<payloadHex>"`，不能复用闭包 revision 冒充文件 ETag。reader 在
有界读取与 payload hash 验证完成前不能解码 legacy `CatalogSearchDocuments`
Envelope 或恢复 Orama 原生 snapshot；搜索 reader 不读取或比较
`Content-Length`。

七个成功响应统一使用一年 browser/CDN `immutable, no-transform` 缓存，并保留各自
payload hash 的强 ETag；同一 locator 不使用 `stale-while-revalidate`。已缓存的旧
revision 可以继续服务旧页面的完整旧闭包，不算跨版本混用；缓存未命中并到达当前
deployment 时才返回 stale-revision `410`。`410` 与 `404` 都使用
`Cache-Control: no-store`。

`SearchRevisionDescriptor` 精确等于 `CatalogSearchManifest` Envelope v1 去掉
`data.searchRevision`，不维护第二套 descriptor 字段或 payload 名称数组。固定的
`scopes.characters/lore/fortunes` 与 `artifacts.orama/legacy` object key 就是规范
payload slot。writer 与 reader 必须复用同一个 Zod codec 和 descriptor 构造函数。

`searchRevision` 按以下无自引用流程确定性计算：

1. 确定性序列化六份 payload，并计算各自 SHA-256；
2. 构造上述不含 `searchRevision` 的 `SearchRevisionDescriptor`；
3. 对 descriptor 执行 RFC 8785 JCS canonicalization，再计算 SHA-256；
4. 将结果写入最终 manifest 的 `data.searchRevision`；
5. 用所得 `searchRevision` 确定性生成最终 manifest；Wiki loader 通过固定纯函数
   派生七个公开 locator。

相同 descriptor 必须产生相同 manifest 字节；任一 payload 或 manifest 语义变化都
必须改变 `searchRevision`。最终 manifest 自身及由 revision 派生的 locator 不回填
参与 revision 计算。

旧页面请求格式合法但不属于当前 deployment 的 `searchRevision` 时，route 返回
`410 Gone` 与 `Cache-Control: no-store`。loader 将其分类为 stale deployment，
不再请求同一 revision 的 legacy fallback；owning surface 显示“内容已更新，请刷新
页面”的可恢复状态，由用户触发普通 hard reload。首版不增加自动刷新、当前 revision
响应头或跨 reload 防循环状态。格式非法的 revision 和不存在的 Catalog version
仍返回 `404`。

manifest 是当前版本搜索资源集合的唯一入口，至少列出统一 `searchRevision`、三个
固定 scope、各自的文档数和 `documentSetHash`，以及 `.orama.json`、`.legacy.json`
各自的 SHA-256。每个 scope 的同一个 `documentSetHash` 只绑定该
scope 的两份 payload。三个 scope 使用同一个文档 codec 和 Orama schema，但各自
拥有独立的内容 identity、缓存与闭包验证；一个 scope 的更新不伪装成另一个 scope
的 `documentSetHash`，同时会改变整套 `searchRevision`。

source identity、`searchRevision`、document schema version、engine/persistence
version，以及 schema/tokenizer/ranking fingerprint 只在 manifest 根部保存一次。
每个 scope 只保存 document count、`documentSetHash`，以及 Orama/legacy 两份
payload 各自的 SHA-256，不重复共同格式字段。

manifest 同时保留 `sourceVersion` 与 Catalog 权威数据已有的 `generatedAt`。前者是
路由和用户选择使用的语义版本，后者用于核对同一版本内的生成数据闭包。loader 必须
与 owning surface 已有的两项 identity 同时比对；不新增 RSC 字段。`generatedAt`
继续来自确定性 source timestamp / `SOURCE_DATE_EPOCH`，不能使用搜索构建时的当前
时间。

manifest 不保存完整 pathname、相对 locator 或 artifact filename。固定
`sourceVersion + scope + kind + searchRevision` 已能唯一派生 payload URL；route
base 与 URL builder 由 Wiki app 拥有。`SearchRevisionDescriptor` 的规范 payload
slot 名只参与闭包 hash，不作为网络输入。

目录内搜索只加载自己拥有的 scope。未来的跨集合搜索先读取同一 manifest，再并行加载
需要的多个 scope；首版不额外生成第四份聚合 Orama snapshot，也不让 Gallery 为了搜索
人物而下载 Lore 正文或 Fortune 效果。

每个 scope 的两个 payload 具有固定职责：

- `xxx.orama.json` 是正常路径使用的预构建 Orama JSON persistence snapshot；
- `xxx.legacy.json` 是 substring fallback 使用的当前统一文档投影，只在 Orama
  artifact 验证、恢复或查询失败后按需加载；
- 两者由 manifest 中相同的 `documentSetHash` 原子绑定，且分别验证自身内容
  SHA-256；reader 另对 decoded body 执行固定硬上限；
- 任一 payload 不能与另一版本、另一 scope 或另一 `documentSetHash` 组合；
- `legacy` 只表示当前旧式 substring 算法，不表示该文件允许历史或无版本 schema；
  writer 只写 `CatalogSearchDocuments` Envelope v1，未知未来版本仍失败关闭。

`documentSetHash` 对规范化后的 `CatalogSearchDocument[]` 计算：先完成字段规范化、
空值移除和数组稳定去重，拒绝重复 canonical key，再按 canonical key 的 ASCII
升序排列文档；`aliases`、`keywords` 与 `pinyin` 保留各自首次出现顺序。对整个
数组执行 RFC 8785 JCS 后计算 SHA-256，并写为 `sha256:<hex>`。同一份数组同时生成
Orama 与 legacy payload。该 hash 不重复 scope、source identity、Envelope metadata
或 `sourceOrder`；canonical-key 排序只服务 artifact 确定性。

reader 先有界解码 manifest，从其字段重建 `SearchRevisionDescriptor`，并核对所得
SHA-256 与客户端携带及 manifest URL 中的 revision 完全一致；再核对 owning
surface 的 `sourceVersion/generatedAt`。目标 payload 按对应 decoded-body 硬上限
有界读取并验证 SHA-256，不读取或比较 `Content-Length`。legacy reader 继续核对其
`sourceVersion/generatedAt/scope/documentSetHash`；Orama reader 恢复原生
snapshot 后，通过公开 search API 以 `limit: documentCount` 有界枚举全部原始
document，执行当前 Zod schema、count、key 唯一性、scope key 前缀、
`documentSetHash` 与 owning surface expected keys 精确闭包验证。reader 不读取
Orama 内部 document-store 结构。

Orama 成功返回零结果时不加载 `.legacy.json`。取消或过期查询同样不加载 fallback。
正常路径不把两个 payload 合并下载，从而避免再传输一份只为降级准备的完整正文。

首版使用以下序列化 UTF-8 硬上限：

- manifest：256 KiB；
- 每份 `.legacy.json`：2 MiB；
- 每份 `.orama.json`：8 MiB；
- 每个 scope：4,096 documents。

writer 超限时构建失败，reader 超限时拒绝整份资源。普通目录只加载当前 scope，不
预加载三份索引。恢复耗时与 JS heap 在首份真实 Orama artifact 生成后记录 Chromium
基线，再以实测值和明确余量冻结性能门槛；首版规格不写入无测量依据的时间或内存数字。

### 7. Workshop 消费边界

Workshop 只复用 `@daoyuan/search` 的泛型 provider contract、排名比较器与
substring adapter，不导入 Orama adapter，也不直接消费按 Catalog 版本生成的
character/lore/fortune manifest。

Workshop 不新增搜索 contract/index lineage：

- `SubstringSearchProvider` 完全包装公开目录当前的 Registry query 逻辑；
- 输入继续来自浏览器已经验签并固定的同一 Registry Index；
- identity 只绑定 Registry generation 和 Index identity，不使用 Catalog
  `sourceVersion` 或 `searchRevision`；
- withdrawn package 和不允许进入搜索的 release 继续由现有 Registry contract
  排除；
- provider hit 必须属于同一 pinned Registry Index 当前可发现的 package 集合；
- 不生成 Workshop 搜索 artifact、locator 或 manifest，不修改 RegistrySnapshot
  descriptor、Index wire 或 publication。

首个真实 Workshop consumer 是公开 Registry 目录。它保留现有 SSR 首屏、URL query、
类型筛选、分页和无 JavaScript form；浏览器固定 Registry generation 后，只通过
共享 contract 调用同一现有 substring 搜索。authoring relation target 搜索仍保留
当前数据库/权限边界，不在首个切片迁移。

## Consequences

- 新增 `@daoyuan/search`，由 Wiki 与 Workshop 真实消费同一套浏览器安全搜索能力。
- `@daoyuan/catalog` 只拥有 Catalog 专用搜索 contract，不成为 Workshop Registry
  Search 的基础设施依赖。
- Gallery、Lore 与 Fortune 不再维护三份 app-local 搜索 schema。
- Catalog Data 增加确定性的搜索文档、拼音和 Orama artifact 生成步骤。
- Orama 与拼音依赖只声明在实际消费/生成 workspace；版本进入根 pnpm catalog。
- Wiki 页面仍保留自己的 URL、筛选、排序、loading/error UI 和 modal 行为。
- Workshop 可以复用 provider contract，但不会因此复用 Wiki SWR、route 或页面代码。
- 搜索 artifact 格式演进必须走版本化 codec；未知未来版本失败关闭。
- Gallery/Lore 旧搜索接口与新资源在同一 deployment 原子切换，不保留跨 deployment
  兼容窗口；Fortune descriptions 因详情展示继续保留。

## Decision log

| ID | 状态 | 决定 |
| --- | --- | --- |
| D-001 | Accepted (Revised) | 通用 provider、fallback 与 adapter 进入 `packages/search`；Catalog 专用 contract 留在 `packages/catalog` |
| D-002 | Accepted | Wiki 与 Workshop 都必须成为真实生产 consumer |
| D-003 | Accepted | Gallery、Lore、Fortune 使用统一搜索文档 schema、统一投影和共享索引 contract |
| D-004 | Accepted | 每版本一份统一 manifest，并按 characters、lore、fortunes 三个集合生成同格式 scope 索引 |
| D-005 | Accepted | 每个 scope 使用 `xxx.orama.json` 主 snapshot 与按需 `xxx.legacy.json` fallback 文档，并由 manifest 的共同文档集合 identity 原子绑定 |
| D-006 | Accepted (Revised) | provider runtime 使用泛型；Catalog 拥有 artifact lineage，Workshop 公开目录只适配现有 Registry substring 搜索 |
| D-007 | Accepted (Refined) | 全拼覆盖 title/aliases/keywords，首字母只覆盖 title；完整 content 不转写拼音 |
| D-008 | Accepted | 每个词只生成一个规范读音；专有读音由仓库词典、aliases 或 keywords 显式补充，不自动展开全部多音字 |
| D-009 | Accepted | ASCII `'` 在拉丁拼音音节之间是可选查询分隔符，只从派生拼音 query 中移除 |
| D-010 | Accepted | 纯拼音形态中的 ASCII 空格与 `'` 等价；保留原始 query 并派生紧凑拼音 query |
| D-011 | Accepted | artifact 使用 `v` 编码 `ü`；派生拼音 query 兼容 `ü`、`v`、`u:`，不转换普通 `u` |
| D-012 | Accepted | 派生拼音 query 兼容带调字符和每音节尾部的 `1`–`5` 声调数字，仅对完整拼音形态去调 |
| D-013 | Accepted | 派生拼音 query 执行 Unicode NFKC 和小写化，并将字母间的 `’` 作为 `'` 的等价分隔符 |
| D-014 | Accepted (Refined) | Orama 相关性硬层级依次为原文 title 精确、原文重要字段、全拼重要字段、原文 content、标题拼音首字母 |
| D-015 | Accepted | 采用两阶段排序；hit 暴露 matchTier/score/provider，surface 用同版本 sourceOrder 与 canonical key 完成 tie-break 后再分页 |
| D-016 | Accepted | 新增 `@daoyuan/search` 通用包；Catalog Data 继续拥有 Catalog artifact producer 与 build-only `pinyin-pro` |
| D-017 | Accepted (Revised) | 七个公开 locator 使用相同的 deployment-local `searchRevision` 扁平文件名，不提供 latest |
| D-018 | Accepted (Revised) | `searchRevision` 使用完整 64 位小写 SHA-256 hex；各响应 ETag 仍使用各文件自身字节 hash |
| D-019 | Accepted | manifest、六份 artifact、routes 与消费者同部署原子切换；不跨 Production deployment 兼容旧搜索接口 |
| D-020 | Accepted | `searchRevision` 是六份 payload identity 与 manifest 语义组成的 JCS descriptor SHA-256；排除自身和派生 locator |
| D-021 | Accepted | 非当前 deployment 的合法 revision 返回 410/no-store，不走 legacy fallback；surface 只提供手动 hard reload |
| D-022 | Accepted | manifest 256 KiB、legacy 2 MiB、Orama 8 MiB、每 scope 4,096 documents；实测后再冻结耗时与 heap 预算 |
| D-023 | Accepted | Catalog Search Document 不包含 `href`；owning surface 从同版本权威数据解析导航 |
| D-024 | Accepted | manifest 不保存 documentKeys；loader 用同版本权威数据的 expectedKeys 精确验证恢复闭包 |
| D-025 | Accepted | Catalog Search Document 不包含 category；可搜索分类进入 keywords，领域筛选读取权威数据 |
| D-026 | Accepted | canonical key 是搜索文档唯一 identity，不重复保存数字 sourceId |
| D-027 | Accepted | 文档不保存 kind；scope descriptor 校验 canonical key 前缀 |
| D-028 | Accepted | pinyinInitials 只对至少两个规范化拉丁字母的 query 参与召回 |
| D-029 | Accepted | pinyinInitials 只从 title 生成；aliases 与 keywords 不生成首字母 |
| D-030 | Accepted | pinyin 是按 title、aliases、keywords 逐项生成并稳定去重的字符串数组 |
| D-031 | Accepted | raw 文本与 query 共用 NFKC、trim、Unicode lowercase；保留标点、变音符号与内部空白 |
| D-032 | Accepted | 首版 Orama 关闭 typo tolerance；以后只能基于真实漏搜评测集启用 |
| D-033 | Accepted | 使用官方 Mandarin tokenizer 与 token/前缀召回；首版不构建任意 infix/ngram |
| D-034 | Accepted | 首版使用 Orama 默认 BM25，不引入 QPS/PT15 插件 |
| D-035 | Accepted (Refined) | 只对 content 应用官方 Mandarin stopwords；重要字段保留停用词，拼音字段不应用中文 stopwords |
| D-036 | Accepted | 首版使用固定版本的官方 Mandarin stopwords，不复制列表或维护自定义增删 |
| D-037 | Accepted | tokenizer 按 prop 选择停用词策略；召回后比较完整 normalized title 并提升 titleExact，不建额外 map |
| D-038 | Accepted | 按 matchTier 分组执行字段查询并按 key 合并；tier 内使用 Orama score 与字段 boost |
| D-039 | Accepted | 首版 raw boost 为 title 3、aliases 2、keywords 1；contract 只保证严格顺序 |
| D-040 | Accepted | SubstringSearchProvider 完全复用现有 surface 逻辑，只机械适配 SearchHit，不新增功能或相关性设计 |
| D-041 | Accepted | provider cache 由 owning app 按精确资源 identity 管理；复用 in-flight/ready，失败可重试，无全局 singleton |
| D-042 | Accepted | shared resource lifecycle 与 individual query lifecycle 分离；query signal 不取消共享加载 |
| D-043 | Accepted | primary 首次可降级失败后，同一 identity 实例保持 sticky degraded；显式 surface retry 才替换实例并重试 primary |
| D-044 | Accepted | unavailable 只区分 stale-resource 与 provider-failed；删除 provider/recoverable，详细异常只进 adapter 日志 |
| D-045 | Accepted | 共享 SearchMatchTier 只定义 0–4 序数；Catalog 与 Workshop 各自在 owning contract 定义语义映射 |
| D-046 | Accepted | query 取消 reject 并传播 signal.reason，不产生 cancelled outcome；generation 变化 abort 旧调用并在发布前复核 |
| D-047 | Accepted | SearchProvider 只提供无参数 preload() 启动 signal-free 共享加载；不新增公共 loader/dispose abstraction |
| D-048 | Accepted | manifest 与统一 legacy documents 分别使用项目 Envelope v1；Orama 保持受 manifest 约束的原生 persistence JSON |
| D-049 | Accepted | 七个 revisioned 成功响应使用一年 browser/CDN immutable + no-transform 与 payload ETag；410/404 no-store |
| D-050 | Accepted (Refined) | Catalog Data 生成 sourceVersion→searchRevision deployment metadata 并由 Wiki 客户端携带；不扩张 RSC 或增加 latest discovery |
| D-051 | Accepted (Correction) | Workshop 只保留现有 Registry substring 搜索；不使用 Orama，不新增搜索 artifact/manifest/searchRevision 或 Registry wire |
| D-052 | Accepted | manifest 不保存 locator 或 filename；Wiki loader 从固定 version/scope/kind/revision 纯函数派生 URL |
| D-053 | Accepted | 共同 format/source/searchRevision 只存 manifest 根部；scope 仅保存文档闭包与两份 payload identity |
| D-054 | Accepted | documentSetHash 是规范化文档数组按 canonical key ASCII 排序后的 JCS SHA-256；不纳入 sourceOrder 或重复元数据 |
| D-055 | Accepted | manifest 同时保留 sourceVersion 与确定性 generatedAt，并与 owning surface 已有数据闭包 identity 一致 |
| D-056 | Accepted | payload 不包含 searchRevision；reader 从 manifest 重建 descriptor 验 revision，并从 Orama 公开 hits 复验完整文档闭包 |
| D-057 | Accepted (Refined) | 领域 key 在 Orama adapter 边界机械映射为原生 id；artifact 不重复 key，不使用自定义 identity component |
| D-058 | Accepted | SearchRevisionDescriptor 精确等于 manifest Envelope v1 去掉 data.searchRevision；writer/reader 复用同一 codec |
| D-059 | Accepted | writer/reader 共用 CATALOG_SEARCH_FORMAT；Orama format 不匹配可降级，document schema 不兼容则整体失败 |
| D-060 | Accepted (Simplified) | manifest 不保存 payload byteLength，reader 不比较 Content-Length；仅执行 decoded-body 硬上限与 SHA-256 校验 |
