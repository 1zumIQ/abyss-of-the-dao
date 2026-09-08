# Catalog 共享搜索 Provider 与 Orama 索引规格

> 状态：Implemented（冻结架构已实施并作为当前生产基线）
>
> 日期：2026-07-29
>
> 范围：`@daoyuan/search` 通用 provider、`@daoyuan/catalog/search` 的
> Catalog Search Index contract、Catalog Data 预构建、Wiki Gallery/Lore/Fortune
> 搜索与 Workshop 首个消费者
>
> 关联决策：
> [`2026-07-29-shared-catalog-search-provider.md`](../decisions/2026-07-29-shared-catalog-search-provider.md)

> 搜索修订（2026-09-06）：下文首版的 Orama-only 正常召回与文本前缀策略由
> [Catalog 搜索融合规格](../compose/spec/catalog-search-fusion.md) 的 S2 取代。
> 正常路径在同一已验证文档集上合并既有 legacy 完整匹配与 Orama 全文/拼音结果；
> 文本使用精确 token，拼音保留前缀，查询计数按不同 query token 覆盖计算。
> 同一 key 保留最佳 tier，同 tier 保留已有 Orama 分数，legacy-only 非标题命中
> 使用零分。原资源、取消、sticky fallback 与 stale-resource 契约保持有效。
> 此次只修订查询行为与 ranking fingerprint，不改变文档或索引持久化格式。

## 1. 背景

Wiki 当前有三种目录内搜索：

| Surface | 延迟数据 | 当前匹配 | 当前排序 |
| --- | --- | --- | --- |
| Gallery | 人物 `{ id, searchText }[]` | 规范化后 substring | 姓名精确、姓名包含、重要字段、全文 |
| Lore | 设定 `{ id, searchText }[]` | 规范化后 substring | 标题、分类/关键词、全文、源顺序 |
| Fortune | 效果描述 Map | 规范化后 substring | 原列表/分类顺序 |

三者都由 Wiki 客户端在查询非空时才加载较重文本，完整数据未验证前不发布部分搜索
结果。Gallery 还要求全文投影 ID 与轻量人物闭包完全一致。

Workshop 已经拥有公开 Registry 目录、作者工作台、条目和关系目标等搜索入口，但其
数据来源和业务语义与 Wiki 不同。共享 package 只统一 provider contract、结果、
排名与取消语义，不强迫两边使用相同引擎、provider chain、数据 authority 或 read
model。

## 2. 目标

- 在独立 `packages/search` 建立 Wiki 与 Workshop 可用的稳定搜索 provider
  contract。
- Catalog 用预构建 Orama 索引作为主 provider，并用当前 deterministic substring
  逻辑作为 fallback。
- Workshop 公开 Registry 目录只把现有 substring 搜索适配为共享 provider contract。
- 为 character、lore、fortune 建立统一搜索文档 schema 和投影。
- 在构建阶段生成全拼、无声调拼音和首字母搜索字段。
- 保持现有页面 URL、筛选、导航、loading/error/retry 和可访问性语义。
- 让索引 artifact 具有版本化 schema、内容 identity、大小预算和 fail-closed reader。

## 3. 非目标

- 不用共享 provider 统一 Wiki 与 Workshop 的 SWR/cache/provider tree。
- 不把页面业务对象、React state、Next route 或 UI 组件放进搜索 contract。
- 不把收藏、当前登录者权限或其它用户态数据写进静态索引。
- 不在首版引入远程搜索服务、向量搜索、搜索分析上报或个性化排序。
- 不让 Pagefind 与 Orama 同时成为首版主引擎。
- 不因为共享索引格式就允许 character、lore、fortune 的 numeric ID 互相解释。
- 不在浏览器运行 `pinyin-pro` 或从可变远程词典生成拼音。
- 不为 Workshop 新增 Orama、搜索 artifact/manifest、`searchRevision` 或
  RegistrySnapshot wire 版本。

## 4. 模块边界

目标依赖方向：

```text
catalog-data build
  -> @daoyuan/catalog/search contract
  -> deterministic documents + pinyin fields + Orama artifact

wiki
  -> Wiki-owned fetch/SWR + route composition
  -> @daoyuan/catalog/search
  -> @daoyuan/search provider/adapters
  -> domain filters/order/UI

workshop
  -> Workshop-owned pinned Registry/read model
  -> @daoyuan/search provider/adapters
  -> Workshop domain filters/order/UI
```

`@daoyuan/search` 是对 key、文档输入和 provider 名称使用泛型的 runtime；
Catalog contract 与 Workshop Registry contract 各自在 owning domain 完成特化。
它的显式 `provider`、`ranking`、`query`、`query/pinyin`、`orama` 与
`substring` 子路径
必须保持 browser-safe：

- 不导入 Next、React、SWR、Node builtin、环境变量或 app source；
- 不拥有 HTTP URL、fetch policy、toast、retry button 或页面状态文案；
- 接收调用者提供的已验证 artifact 或受约束 loader port；
- 支持 `AbortSignal`，并确保过期查询结果不会被发布。

Catalog Data 拥有生成器、生成参数和提交到 Git 的确定性 artifact。普通
`build:data` 不访问网络，也不发布外部对象。Catalog 专用文档、scope、manifest
和 artifact Zod codec 位于 `@daoyuan/catalog/search`；Catalog Data 复用这些 codec
写入当前版本。`pinyin-pro` 只声明为 Catalog Data 的构建依赖。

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

## 5. 统一文档模型

固定模型：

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

### 5.1 Identity

- `key` 是索引和 provider hit 的唯一 identity。
- 首版格式固定为 `character:{id}`、`lore:{id}` 或 `fortune:{id}`。
- 文档不保存 `kind`；scope descriptor 的 decoder 必须验证所有 key 都符合当前
  scope 的规范前缀。
- 同一 artifact 内 `key` 不能重复。
- provider、`expectedKeys` 和 owning surface 的 join 都只使用 canonical key，不
  保存或解析第二份数字 ID。
- reader 不能接受 caller 自报但未出现在验证文档闭包中的 hit。

### 5.2 字段语义

- `title`：主要显示名，承担最高搜索权重。
- `aliases`：别名或等价名称，不包含正文关键词的复制。
- `keywords`：领域拥有的重要搜索词。
- `content`：可全文搜索的正文；不包含为了排序而重复拼接的 title。
- `pinyin`：从 `title`、`aliases`、`keywords` 逐项产生的无声调全拼数组。
- `pinyinInitials`：只从 `title` 产生的首字母搜索文本。

`content` 不转写拼音；正文中需要通过拼音发现的专有词必须显式进入 `keywords`。
`pinyin` 按 `title → aliases → keywords` 以首次出现顺序稳定去重，保留每个源词条
边界；`pinyinInitials` 是单个 title-derived 字段，aliases 与 keywords 不生成
首字母。相关性由第 6.1 节的硬层级表达。文档不包含 `href`，provider 只返回 key，
owning surface 从同版本权威数据解析导航目标。不得用开放 metadata map 代替明确
字段。文档也不包含 `category`；可搜索分类名称进入 `keywords`，领域筛选只读取
owning surface 的权威数据。

原始 `title`、`aliases`、`keywords`、`content` 与 raw query 共用
`NFKC → trim → Unicode lowercase` 规范化。该分支不删除标点、不去除变音符号，也
不改写内部空白；输入框仍保留用户原文。`aliases` 和 `keywords` 规范化后移除空值，
并以首次出现顺序稳定去重。构建端和查询端必须复用 `@daoyuan/search/query` 的同一
纯函数。

### 5.3 领域投影

目标投影基线：

| kind | title | aliases | keywords | content |
| --- | --- | --- | --- | --- |
| character | 人物名 | 人物 aliases | 势力、境界、世界等 | 人物 rawText |
| lore | 词条标题 | 空或明确 alias | keys 与 category label | 词条 rawText |
| fortune | 气运名 | 空或明确 alias | category label | 效果描述 |

投影必须从各领域已解码数据产生，不能重新解析页面 HTML。

## 6. Provider 状态与 fallback

泛型 provider runtime 输出可组合的搜索排名信息；Catalog Search 将其特化为：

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

Catalog 在 `@daoyuan/catalog/search` 中定义自己的语义映射：

```ts
const CATALOG_SEARCH_MATCH_TIER = {
  titleExact: 0,
  important: 1,
  pinyin: 2,
  content: 3,
  pinyinInitials: 4,
} as const satisfies Record<string, SearchMatchTier>;
```

Workshop 在自己的 Registry Search contract 中定义独立名称和映射，不导入 Catalog
常量。任何 tier 行为变化都必须更新 `rankingFingerprint` 和对应的
`searchRevision`。

`preload()` 只启动当前 identity 的共享、无 query signal artifact 加载 Promise；
`search()` 复用该 Promise，但 query signal 只取消当前调用的等待。preload 不接收
query，因为 artifact identity 与查询文本无关。identity、locator、fetch 和 cache
仍由 owning app 持有或注入。首版不再增加公共 `SearchResourceLoader`、引用计数或
`dispose()` contract；owning app 整体销毁资源边界时可在自己的 adapter 中处理中止。

Catalog provider chain 的状态规则：

```text
SearchProvider
├─ primary: OramaSearchProvider
└─ fallback: SubstringSearchProvider
```

1. 空查询由调用者视为搜索未启用；provider 不负责返回完整目录。
2. Orama 成功的空 hits 是最终成功结果。
3. Orama artifact 缺失、验证失败、版本不兼容、恢复失败或查询失败时才进入 fallback。
4. `AbortSignal` 取消、query generation 过期或组件卸载不进入 fallback。
5. substring provider 只读取同一已验证 document projection，不读取未经解码响应。
6. substring 也不可用时返回 `unavailable`；共享 package 不产生用户文案。
7. fallback 不能把部分 Orama hits 与 substring hits 混合成未定义的相关性序列。
8. success outcome 内每个 hit 的 `provider` 必须等于 outcome 的 `provider`。
9. `matchTier` 越小相关性越高；`score` 越大相关性越高，且只在同一 tier 内比较。
10. 首版 provider 返回已验证文档闭包内的全部匹配 key，不应用领域筛选或分页。
11. 当前 identity 的 primary 首次发生可降级失败后，provider 实例进入 sticky
    degraded 状态；后续查询直接使用 substring，不重复加载、恢复或查询 Orama。
12. 同一 degraded 实例共享一个按需 legacy artifact 加载 Promise；加载失败不通过
    熔断、退避或定时恢复自动重试。
13. surface 的显式 retry 丢弃当前 identity 的 provider/cache entry，并可用相同
    identity 创建新实例重新尝试 primary。
14. 取消、组件卸载和 stale generation 不是 provider failure，不改变实例状态。
15. `stale-resource` 表示当前 deployment 已不服务请求 identity；禁止 fallback，
    owning surface 提供 hard reload。
16. `provider-failed` 只在 primary 与 fallback 都不可用时返回；owning surface
    沿用现有 retry。
17. 公共 outcome 不暴露失败 provider、`recoverable` 布尔值、内部 stage 或原始
    exception；adapter 在自己的日志边界记录诊断。
18. signal 取消时 `search()` reject 并原样传播 `signal.reason`，不产生
    `cancelled` outcome；该 rejection 不记录为 provider error，不触发 fallback，
    也不进入 sticky degraded。
19. owning query coordinator 在 generation 变化时 abort 旧调用；provider 在每个
    tier 查询前后检查 signal，composition layer 在发布前再次检查 generation。
20. 单次查询的取消 rejection 不取消或污染共享 artifact 加载 Promise。

### 6.1 Orama 相关性层级

Orama primary 使用以下硬层级：

1. 原始 query 精确匹配 `title`；
2. 原始 query 匹配 `title`、`aliases` 或 `keywords`；
3. 派生全拼 query 匹配上述重要字段；
4. 原始 query 匹配 `content`；
5. 派生标题拼音首字母 query 匹配。

层级优先于引擎分数；Orama 分数只在同层级内排序。具体 boost 数值不是持久化
contract，可以在不改变层级语义和验收样例的前提下调整。

SubstringSearchProvider 完全复用各 surface 现有 substring 逻辑和目标：
Catalog 继续使用现有 normalize/match/priority primitive，Workshop 继续使用现有
Registry 查询语义。wrapper 只把现有命中、优先级和顺序机械适配为 `SearchHit`，
不增加拼音、BM25、boost、typo tolerance 或新的相关性规则。它不需要覆盖 Orama 的
全部 match tier。

首版 Orama 查询关闭编辑距离 typo tolerance。原文、全拼和标题首字母提供确定性
召回；只有积累真实漏搜样例和固定评测集后，才能另行引入有限模糊纠错。

中文字段使用 Orama 官方 Mandarin tokenizer。首版采用 token/前缀召回，不额外生成
任意 infix/ngram 字段；中间片段命中不是 Orama primary 的保证。legacy fallback
继续使用 substring，但只在 primary 可降级失败时启用，不能因 Orama 零命中启动。
每个分层查询必须显式使用 `threshold: 0`，要求 tokenizer 产生的全部 query token
在至少一个当前查询字段中共同命中；不得继承 Orama 允许部分 token 命中的默认值。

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

排序采用两阶段组合：

```text
provider: matchTier → provider score
surface:  sourceOrder → canonical key
```

共享 `compareSearchRank()` 只比较前两个搜索维度。owning surface 从自己的权威数据
建立 `sourceOrder`，依次完成领域筛选、共享排名、领域稳定顺序和 canonical key
兜底，并在完整 tie-break 之后分页。Catalog 的 `sourceOrder` 必须来自与搜索
artifact 相同版本的数据闭包；Workshop 必须来自同一个 pinned Registry Index。

Orama 查询不得在完整召回前任意截取固定 top-k，否则同分候选可能在领域 tie-break
前丢失。未来只有规模指标证明必须在 provider 内截断时，才可通过 contract 演进将
`sourceOrdinal` 作为不透明数值传入或写入投影；共享 provider 不解释其领域含义。

## 7. Orama artifact

索引由构建任务预生成。公开边界由项目拥有的 descriptor 和第三方 snapshot 两部分
组成：

- `manifest.*.json` 使用项目拥有的 `CatalogSearchManifest` Envelope v1；
- 三份 `*.legacy.*.json` 共用项目拥有的 `CatalogSearchDocuments` Envelope v2；
- `*.orama.*.json` 保持 Orama 原生 persistence JSON，不再外套项目 Envelope。

两个项目 lineage 都只接受各自当前版本，不迁移无版本或历史输入；未知未来 schema
version 失败关闭。Orama 原生 JSON 不把第三方 persistence version 冒充项目
`schemaVersion`，其兼容性由 manifest descriptor、文件 identity 与恢复后闭包共同
验证。

```ts
type CatalogSearchArtifactIdentity = {
  sha256: `sha256:${string}`;
};

type CatalogSearchScopeDescriptor = {
  documentCount: number;
  documentSetHash: `sha256:${string}`;
  artifacts: {
    orama: CatalogSearchArtifactIdentity;
    legacy: CatalogSearchArtifactIdentity;
  };
};

type CatalogSearchDocumentsData = {
  sourceVersion: VersionKey;
  scope: CatalogSearchScope;
  documentSetHash: `sha256:${string}`;
  documents: CatalogSearchDocument[];
};

type OramaCatalogDocument =
  Omit<CatalogSearchDocument, 'key'> & {
    id: string;
  };

type CatalogSearchManifestData = {
  sourceVersion: VersionKey;
  generatedAt: string;
  searchRevision: `sha256:${string}`;
  format: {
    documentSchemaVersion: 2;
    engineVersion: string;
    persistenceFormatVersion: 1;
    oramaSchemaFingerprint: string;
    tokenizerFingerprint: string;
    rankingFingerprint: string;
  };
  scopes: {
    characters: CatalogSearchScopeDescriptor;
    lore: CatalogSearchScopeDescriptor;
    fortunes: CatalogSearchScopeDescriptor;
  };
};

type SearchRevisionDescriptor = {
  schemaVersion: 1;
  data: Omit<CatalogSearchManifestData, 'searchRevision'>;
};
```

`CatalogSearchDocuments` Envelope v2 的 `data` 使用
`CatalogSearchDocumentsData`。它不包含 `searchRevision`：该 revision 由包括
legacy payload 自身 hash 在内的 descriptor 计算，写回 payload 会产生不可解的
自引用。Orama 原生 snapshot 同样不保存项目 metadata。

领域 contract 始终使用 `key`。Orama adapter 在构建边界机械地把 canonical key
改名为 Orama 原生 `id`，不注册自定义 `getDocumentIndexId`，artifact 内也不同时
保存 `key` 与 `id`：

```ts
const { key, ...fields } = document;
insert(db, { id: key, ...fields });
```

恢复校验时要求 search hit ID 与原始 document 的 `id` 相同且唯一，再移除
engine-specific `id`，以 `key: hit.id` 重建 `CatalogSearchDocument`。重建后的领域
文档才进入 Zod、scope 前缀、expected keys 与 `documentSetHash` 校验。Orama `id`
只是 adapter wire name，不构成第二套领域 identity；该映射规则进入
schema/engine fingerprint。

`@daoyuan/catalog/search` 导出唯一编译期 `CATALOG_SEARCH_FORMAT`，Catalog Data
writer 与 browser reader 共用。reader 在恢复 primary 前把 manifest 的
`engineVersion`、`persistenceFormatVersion`、`oramaSchemaFingerprint`、
`tokenizerFingerprint` 与 `rankingFingerprint` 逐项和本地常量精确比较；任一不
匹配都是 Orama primary 的可降级失败，可以继续读取同 revision legacy。
`documentSchemaVersion` 不兼容则 legacy 也不能安全解码，最终返回
`provider-failed`。首版不做运行时版本协商或“尽量恢复”。

manifest 同时保留 `sourceVersion` 与 Catalog 权威数据已有的 `generatedAt`。前者是
路由和用户选择使用的语义版本，后者用于核对同一版本内的生成数据闭包。loader 必须
与 owning surface 已有的两项 identity 同时比对；不新增 RSC 字段。`generatedAt`
继续来自确定性 source timestamp / `SOURCE_DATE_EPOCH`，不能使用搜索构建时的当前
时间。

manifest 不保存完整 `documentKeys`。provider loader 接收 owning surface 从同版本
权威数据得到的 `expectedKeys`；恢复后的 Orama keys 与解码后的 legacy keys 都必须
与其构成无重复、无缺失、无额外成员的精确闭包。

每个 Catalog 版本的逻辑拓扑固定为：

```text
generated/catalog/{version}/search/manifest.*
generated/catalog/{version}/search/characters.orama.json
generated/catalog/{version}/search/characters.legacy.json
generated/catalog/{version}/search/lore.orama.json
generated/catalog/{version}/search/lore.legacy.json
generated/catalog/{version}/search/fortunes.orama.json
generated/catalog/{version}/search/fortunes.legacy.json
```

仓库内逻辑生成路径保持稳定；Wiki 公开 locator 使用 deployment-local 的统一搜索
闭包 revision：

```text
/api/v1/catalog/{version}/search/manifest.{searchRevision}.json
/api/v1/catalog/{version}/search/characters.orama.{searchRevision}.json
/api/v1/catalog/{version}/search/characters.legacy.{searchRevision}.json
/api/v1/catalog/{version}/search/lore.orama.{searchRevision}.json
/api/v1/catalog/{version}/search/lore.legacy.{searchRevision}.json
/api/v1/catalog/{version}/search/fortunes.orama.{searchRevision}.json
/api/v1/catalog/{version}/search/fortunes.legacy.{searchRevision}.json
```

仓库生成路径不是公开 locator，也不要求不同 server runtime 使用同一种文件读取机制。
Vercel Wiki adapter 通过 Catalog Data Node loader 读取这些生成物；Cloudflare Wiki adapter
在 dev/build 前把同一字节闭包物化到 deployment-local ASSETS 私有 namespace，再由
`env.ASSETS` 读取。该 namespace 对外固定 `404 no-store`，只有上述七个 API URL 是公开
交付契约。两个 adapter 必须复用 `@daoyuan/catalog/search` 的同一有界字节、UTF-8/JSON、
schema、revision 与 payload hash 校验，不能在 provider 叶子复制 decoder。

Catalog Data 同时生成 client-safe 的 `sourceVersion → searchRevision` deployment
metadata，由 Wiki 客户端 bundle 直接携带。owning surface 已知当前
`sourceVersion` 和静态 scope，据此构造 manifest locator；不把
`searchRevision` 加入 RSC props，也不发起 `/latest` 或运行时 revision discovery。
manifest reader 仍须反向核对 `sourceVersion + searchRevision`。

该映射、页面消费者、routes 与七份资源必须同部署原子切换。旧客户端 bundle
自然携带旧 revision：命中 immutable 缓存时继续使用完整旧闭包，缓存未命中并到达
当前 deployment 时收到 `410`。

七个 URL 使用同一个 `searchRevision`。它是整套 manifest 加六份 artifact 搜索资源
闭包的统一 SHA-256 identity，不表示任一单独文件的字节 hash。URL 中使用完整 64 位
小写十六进制，不带算法前缀且不截断；manifest 内使用
`searchRevision: "sha256:<hex>"`。

manifest 仍分别记录六个 payload 的字节 SHA-256。每个响应的强 ETag 使用该文件
自身的 `"sha256:<payloadHex>"`；不能把闭包 revision 作为七份不同响应的字节 ETag。
reader 完成有界读取与 payload hash 验证后才能解码 legacy
`CatalogSearchDocuments` Envelope 或恢复 Orama 原生 snapshot。搜索 reader 不读取
或比较 `Content-Length`。

七个成功响应统一发送：

```http
Cache-Control: public, max-age=31536000, immutable, no-transform
CDN-Cache-Control: public, max-age=31536000, immutable, no-transform
ETag: "sha256:<payloadHash>"
```

同一 locator 的字节永不变化，不使用 `stale-while-revalidate`。浏览器或 CDN 已缓存
的上一 deployment revision 可以继续服务该旧页面的完整旧闭包，这不构成新旧资源
混用；缓存未命中并到达当前 deployment 时才应用 stale-revision 的 `410`。`410` 与
`404` 都使用 `Cache-Control: no-store`。

`SearchRevisionDescriptor` 精确等于 `CatalogSearchManifest` Envelope v1 去掉
`data.searchRevision`，不维护第二套 descriptor 字段或 payload 名称数组。固定的
`scopes.characters/lore/fortunes` 与 `artifacts.orama/legacy` object key 就是规范
payload slot。writer 与 reader 必须复用同一个 Zod codec 和 descriptor 构造函数。

`searchRevision` 按以下无自引用流程确定性计算：

1. 确定性序列化六份 payload，计算各自 SHA-256；
2. 构造上述不含 `searchRevision` 的 `SearchRevisionDescriptor`；
3. 对 descriptor 执行 RFC 8785 JCS canonicalization 后计算 SHA-256；
4. 将结果写入最终 manifest 的 `data.searchRevision`；
5. 用所得 revision 确定性生成最终 manifest；Wiki loader 通过固定纯函数派生七个
   公开 locator。

相同 descriptor 必须产生相同 manifest 字节；任一 payload 或 manifest 语义变化都
必须改变 `searchRevision`。最终 manifest 自身及派生 locator 不回填参与 revision
计算。

manifest 使用固定集合名 `characters | lore | fortunes`，并为每个集合登记：

- document count；
- `documentSetHash`；
- Orama artifact SHA-256；
- legacy artifact SHA-256；

`searchRevision`、source identity、document schema version、engine/persistence
version，以及 Orama schema/tokenizer/ranking fingerprint 只在 manifest 根部
保存一次。三个 scope 不重复这些共同字段。

manifest 不保存完整 pathname、相对 locator 或 artifact filename。固定
`scope + kind + searchRevision` 已能唯一派生 payload URL；route base 与 URL builder
由 Wiki app 拥有。`SearchRevisionDescriptor` 中的规范 payload slot 名只参与闭包
hash，不作为网络输入。

三个 scope 使用同一当前 codec 和 Orama schema，但拥有独立内容 identity、缓存与闭包。
目录内搜索只加载自己的 scope；跨集合搜索读取 manifest 后并行加载所需 scope。首版
不生成第四份聚合 snapshot。

每个 scope 的 payload 布局固定为：

- `xxx.orama.json`：预构建 Orama JSON persistence snapshot，正常路径只读取它；
- `xxx.legacy.json`：使用当前统一文档 codec 的 substring fallback projection，
  仅在 Orama artifact 验证、恢复或查询失败后读取。

manifest 用相同 `documentSetHash` 绑定两个 payload。该 hash 来自生成 Orama snapshot
与 legacy projection 的同一规范文档集合；两个 payload 仍各自拥有内容 SHA-256 和
独立 identity。reader 不允许跨版本、跨 scope 或跨 `documentSetHash` 拼接。

`documentSetHash` 的规范输入固定为 `CatalogSearchDocument[]`：

1. 先完成所有字段规范化、空值移除和数组稳定去重；
2. 拒绝重复 canonical key；
3. 按 canonical key 的 ASCII 升序排列文档；
4. `aliases`、`keywords` 与 `pinyin` 保留各自已确定的首次出现顺序；
5. 对整个数组执行 RFC 8785 JCS，再计算 SHA-256。

所得值写为 `sha256:<hex>`。同一份排序数组同时生成 Orama 与 legacy payload。
`documentSetHash` 不重复 scope、source identity、Envelope metadata 或
`sourceOrder`；canonical-key 排序只保证 artifact 确定性，不替代 owning surface
的领域稳定顺序。

`legacy` 是算法角色，不是 schema 兼容承诺：legacy writer 只产生
`CatalogSearchDocuments` Envelope v2，reader 不接受无版本、历史或未知未来格式。

reader 至少执行：

1. 按 manifest 256 KiB 硬上限有界读取，并从 `unknown` 解码 manifest；
2. 从 manifest 重建 `SearchRevisionDescriptor`，核对其 SHA-256 与客户端携带及
   manifest URL 中的 revision 完全一致；
3. 验证 manifest 的 `sourceVersion/generatedAt` 与 owning surface 一致；
4. 按 payload 对应硬上限有界读取，并验证实际解码 bytes 的 SHA-256；
5. legacy reader 解码 `CatalogSearchDocuments` Envelope v2，核对
   `sourceVersion/scope/documentSetHash`；
6. Orama reader 恢复固定版本的原生 snapshot，再通过 Orama 公开 search API 以
   `limit: documentCount` 有界枚举全部原始 document；
7. 对恢复文档执行当前 Zod schema、document count、key 唯一性、scope key 前缀与
   `documentSetHash` 验证，不读取 Orama 内部 document-store 结构；
8. 对 payload keys 与 owning surface 的 expected keys 做精确集合比较；
9. 只有全部成功后发布对应 provider ready。

不能仅因 Orama `restore()` 没有抛错就信任 snapshot。

首版使用以下序列化 UTF-8 硬上限：

- manifest：256 KiB；
- 每份 `.legacy.json`：2 MiB；
- 每份 `.orama.json`：8 MiB；
- 每个 scope：4,096 documents。

writer 超限时构建失败，reader 超限时拒绝整份资源。普通目录只加载当前 scope，不
预加载三份索引。恢复耗时与 JS heap 在首份真实 Orama artifact 生成后记录 Chromium
基线，再以实测值和明确余量冻结性能门槛；首版不以猜测的时间或内存数字阻塞构建。

Orama 成功返回零命中、查询取消或 query generation 过期时都不读取
`.legacy.json`。只有主 provider 的可降级失败才启动第二次请求。

## 8. 拼音生成

- `pinyin-pro` 是构建依赖，不是搜索页面运行时依赖。
- `title`、`aliases` 和 `keywords` 生成全拼；只有 `title` 生成首字母。
- 不转写完整 `content`。
- 原始汉字 `content` 仍进入 Orama 与 legacy 全文搜索。
- 正文中的重要专有词只有显式进入 `keywords` 后才获得拼音搜索能力。
- 生成使用固定选项并去除声调；每个词只生成一个确定性的规范读音。
- 不自动展开全部多音字候选；额外读音通过自定义词典、`aliases` 或 `keywords`
  显式进入投影。
- 专有名词自定义词典提交到仓库并参与生成 fingerprint。
- 同一 source、词典、生成参数和依赖版本必须产生相同搜索投影。
- 拼音字段是增强字段；原始汉字 title/aliases/keywords/content 仍是权威搜索文本。
- 自定义词典错误不能在浏览器静默修复，必须通过重建 artifact 修正。

查询端必须同时保留原始 query 和派生拼音 query。ASCII 单引号 `'` 只有位于两个
拉丁字母之间时才作为可选拼音音节分隔符。ASCII 空格采用相同规则，但只有整个
query 均由拼音兼容拉丁字符、空格和 `'` 构成时才生成移除分隔符的紧凑拼音
query。`xi an`、`xi'an` 与 `xian` 可以命中同一拼音字段。原始 query 不得被
覆盖，以免改变普通全文检索语义；分隔符也不得写入预构建索引。

artifact 中的拼音一律使用小写 ASCII，并以 `v` 作为 `ü` 的规范编码。派生拼音
query 将 `ü`、`v` 和 `u:` 统一为 `v`，所以 `lü`、`lv`、`lu:` 等价；普通
`u` 不转换，`lu` 与 `lü` 保持不同。该转换不得修改原始 query。

派生拼音 query 同时接受带调字符和每音节尾部的 `1`–`5` 声调数字，例如 `lǜ`、
`lv4`、`lu:4` 都产生紧凑形式 `lv`。只有完整 query 符合拼音输入形态时才生成
去声调变体；原始 query 始终保留，普通混合文本中的数字不得被删除。

派生拼音 query 在上述转换前执行 Unicode `NFKC` 和小写化，以兼容全角拉丁输入。
弯引号 `’` 与 ASCII `'` 等价，但仍只有位于两个拉丁字母之间时才是音节分隔符。
因此 `ＸＩ’ＡＮ`、`xi'an`、`xi an` 和 `xian` 可以命中同一拼音字段；原始
query 保持不变。

`pinyinInitials` 只有在规范化后的 query 至少包含两个拉丁字母时参与召回。单字母
query 仍搜索原始字段和全拼字段，但不启用首字母字段。

## 9. Wiki 组合

### 9.1 Gallery

- 非空查询才启用搜索索引加载。
- 搜索结果 key 与当前 Gallery 轻量人物 ID 闭包交叉验证。
- `compareSearchRank()` 成为搜索相关性主序；同版本 Gallery 源顺序与 canonical
  key 提供稳定 tie-break，完成后才分页。
- gender、world、realm、affiliation、favorites 在命中后裁剪。
- modal 前后人物序列继续消费最终同一数组。

### 9.2 Lore

- 搜索结果只选择已有 Lore entry，不把 snapshot document 直接当页面 DTO。
- 分组、结果数量、查询 URL 传递和 entry 导航继续由 Lore shell 拥有。
- 搜索 index loading/error 不发布不完整结果。

### 9.3 Fortune

- 当前 description 延迟读取将由统一 search document/index 取代搜索职责。
- Fortune descriptions 接口因详情面板仍在使用而保留，只退出搜索职责。
- 分类筛选在 provider 命中后执行。

## 10. Workshop 组合

Workshop 的首个真实生产调用方是公开 Registry 目录。它只复用泛型 provider
contract、排名比较器和 substring adapter，不导入 Orama adapter，也不读取 Catalog
version manifest 或三个 Catalog scope。

Workshop 不新增搜索 contract/index lineage：

- `SubstringSearchProvider` 完全包装公开目录当前的 Registry query 逻辑；
- 输入继续来自浏览器已经验签并固定的同一 Registry Index；
- identity 只绑定 `registryGeneration + pinnedIndexIdentity`；
- provider hit 必须属于该 pinned Index 当前允许公开发现的 package 集合；
- withdrawn package、yanked release 和无 locator tombstone 资格继续由现有 Registry
  contract 决定；
- 不生成或发布 Workshop search artifact、manifest 或 `searchRevision`，也不修改
  signed RegistrySnapshot descriptor。

公开目录继续保留 SSR 首屏、URL query、类型筛选、分页和无 JavaScript `<Form>`
行为。浏览器固定 Registry generation 后，用共享 contract 调用同一现有 substring
搜索；这只是形状适配，不改变目录相关性或加载语义。

authoring relation target 搜索继续使用现有数据库、权限、分页和 SWR HTTP 边界，不在
首个 Workshop 切片迁移。

## 11. Deployment-local 切换与兼容

迁移采用 deployment-local 原子切换：

该 manifest、完整 artifact 集合、routes 与 reader closure 从同一 checkout 生成并原子发布，
所以 manifest Envelope 只接受当前 v1、documents Envelope 只接受当前 v2；
`schemaVersion` 用于严格识别当前 bytes，而不是要求历史 migration。`.legacy.json` 中的
`legacy` 只表示当前 substring fallback 算法，不表示历史 schema 或跨 deployment 兼容。

- manifest、六份 artifact、routes 和三个 Wiki 搜索消费者必须在同一次部署切换；
- 当前部署只服务自己的 `searchRevision`，不读取或兼容上一代 Production 搜索
  artifact；
- 旧页面请求格式合法但不属于当前 deployment 的 revision 时返回 `410 Gone` 与
  `Cache-Control: no-store`，不尝试混用新旧 manifest、Orama snapshot 或 legacy
  projection；
- loader 将 `410` 分类为 stale deployment，不请求同一 revision 的 legacy
  fallback；owning surface 显示“内容已更新，请刷新页面”并提供普通 hard reload；
- 首版不增加自动刷新、当前 revision 响应头或跨 reload 防循环状态；格式非法的
  revision 和不存在的 Catalog version 返回 `404`；
- Gallery/Lore 旧 search-index route、codec 和消费者可在同一次原子切换中删除，
  不保留额外 deployment 兼容窗口；
- 新索引验证或恢复失败时，只回退到相同 `searchRevision` 的 `.legacy.json`；
- 当前页面 URL、query 参数、筛选、导航和 UI 语义仍保持。

Fortune descriptions endpoint 当前同时服务详情展示，因此保留；统一搜索迁移只移除
它的搜索职责，与跨部署兼容无关。

## 12. 验收边界

定稿后至少验证：

- Wiki 与 Workshop 各有一个真实生产 consumer。
- 三个 Wiki scope 使用同一当前文档 codec 和索引格式。
- 汉字、全拼和首字母查询覆盖一组代表性专有名词。
- Orama 成功空结果不调用 fallback。
- Orama 缺失、损坏、版本不兼容或恢复失败时使用 substring 结果。
- 同一 identity 降级后不重复尝试 Orama；显式 retry 才创建新实例恢复 primary。
- 取消和过期查询不会触发 fallback，也不会覆盖新结果。
- 取消 reject 并传播 signal reason，不产生可发布 outcome。
- 所有 provider hit 都属于验证过的文档闭包。
- Gallery 业务筛选与 modal sequence、Lore 分组/导航、Fortune 分类保持。
- 未知未来 schema、scope 或 persistence format 失败关闭。
- 普通构建离线、确定性，重复生成无语义漂移。
- Orama 与拼音 runtime 不进入无搜索意图页面的首屏依赖图。
- stale deployment 与双 provider 失败分别产生 `stale-resource` 和
  `provider-failed`，且不会泄漏原始异常。

## 13. 决策记录

| ID | 状态 | 决定 |
| --- | --- | --- |
| D-001 | Accepted (Revised) | 通用 provider、fallback 与 adapter 位于 `packages/search`；Catalog 专用 contract 位于 `packages/catalog` |
| D-002 | Accepted | Wiki 与 Workshop 都必须成为真实生产 consumer |
| D-003 | Accepted | character、lore、fortune 合并为统一 schema、投影和索引 contract |
| D-004 | Accepted | 每版本一份统一 manifest，并按 characters、lore、fortunes 三个集合生成同格式 scope 索引 |
| D-005 | Accepted | 每个 scope 使用 `xxx.orama.json` 与按需 `xxx.legacy.json`，由 manifest 中共同的 `documentSetHash` 原子绑定 |
| D-006 | Accepted (Revised) | provider runtime 泛型化；Catalog 拥有 artifact lineage，Workshop 公开目录只适配现有 Registry substring 搜索 |
| D-007 | Accepted (Refined) | 全拼覆盖 title/aliases/keywords，首字母只覆盖 title；完整 content 不转写拼音 |
| D-008 | Accepted | 每个词只生成一个规范读音；额外读音由仓库词典、aliases 或 keywords 显式补充 |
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
| D-033 | Accepted (Refined) | 使用官方 Mandarin tokenizer 与 token/前缀召回；每个分层查询显式使用 `threshold: 0` 要求全部 query token 共同命中；首版不构建任意 infix/ngram |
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
| D-048 | Accepted (Refined) | manifest 使用项目 Envelope v1，统一 legacy documents 使用 current-only Envelope v2；Orama 保持受 manifest 约束的原生 persistence JSON |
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

## 14. 冻结状态

当前没有未决 P0/P1。冻结架构已在共享 package、Catalog Data 生成器、Wiki
revisioned routes 与三个 owning surface、Workshop Registry substring consumer
中完整实施。后续变更必须遵守本规格与关联 ADR；非阻断的命名、局部代码组织和
实测性能门槛按既有仓库最佳实践处理，不继续扩张架构 contract。
