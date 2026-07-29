# Catalog 共享搜索 Provider 与 Orama 索引规格

> 状态：Draft（设计访谈进行中）
>
> 日期：2026-07-29
>
> 范围：`@daoyuan/catalog` 搜索 provider、Catalog Search Index contract、
> Catalog Data 预构建、Wiki Gallery/Lore/Fortune 搜索与 Workshop 首个消费者
>
> 关联决策：
> [`2026-07-29-shared-catalog-search-provider.md`](../decisions/2026-07-29-shared-catalog-search-provider.md)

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
数据来源和业务语义与 Wiki 不同。共享 provider 只统一查询引擎、结果和 fallback
语义，不把这些页面的数据 authority 或 read model 合并。

## 2. 目标

- 在 `packages/catalog` 建立 Wiki 与 Workshop 可用的稳定搜索 provider contract。
- 用预构建 Orama 索引作为主 provider。
- 用当前 deterministic substring 逻辑作为 fallback provider。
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

## 4. 模块边界

目标依赖方向：

```text
catalog-data build
  -> @daoyuan/catalog/search contract + projection rules
  -> deterministic documents + pinyin fields + Orama artifact

wiki
  -> Wiki-owned fetch/SWR + route composition
  -> @daoyuan/catalog/search/provider
  -> domain filters/order/UI

workshop
  -> Workshop-owned pinned Registry/read model
  -> @daoyuan/catalog/search/provider
  -> Workshop domain filters/order/UI
```

`@daoyuan/catalog/search/provider` 是对 key、文档输入和 provider 名称使用泛型的
runtime；Catalog contract 与 Workshop Registry contract 各自在 owning domain
完成特化。它与 `@daoyuan/catalog/search/orama` 必须保持 browser-safe：

- 不导入 Next、React、SWR、Node builtin、环境变量或 app source；
- 不拥有 HTTP URL、fetch policy、toast、retry button 或页面状态文案；
- 接收调用者提供的已验证 artifact 或受约束 loader port；
- 支持 `AbortSignal`，并确保过期查询结果不会被发布。

Catalog Data 拥有生成器、生成参数和提交到 Git 的确定性 artifact。普通
`build:data` 不访问网络，也不发布外部对象。

## 5. 统一文档模型

当前拟定模型：

```ts
type CatalogSearchKind = 'character' | 'lore' | 'fortune';

type CatalogSearchDocument = {
  key: string;
  kind: CatalogSearchKind;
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

### 5.1 Identity

- `key` 是索引和 provider hit 的唯一 identity。
- 首版格式固定为 `${kind}:${sourceId}`。
- `sourceId` 是非负安全整数，只能在 `kind` 内解释。
- 同一 artifact 内 `key` 不能重复，且必须与 `kind/sourceId` 的规范拼接完全一致。
- reader 不能接受 caller 自报但未出现在验证文档闭包中的 hit。

### 5.2 字段语义

- `title`：主要显示名，承担最高搜索权重。
- `aliases`：别名或等价名称，不包含正文关键词的复制。
- `keywords`：领域拥有的重要搜索词。
- `content`：可全文搜索的正文；不包含为了排序而重复拼接的 title。
- `pinyin`：只从 `title`、`aliases`、`keywords` 产生的无声调全拼搜索文本。
- `pinyinInitials`：只与上述重要字段同源的首字母搜索文本。
- `category`：目录分类；没有分类的文档省略。
- `href`：稳定公开目标；没有独立目标页面的文档省略。

`content` 不转写拼音；正文中需要通过拼音发现的专有词必须显式进入 `keywords`。
最终是否将重要字段拼音拆成多个带权字段、是否保留 `href`，仍需逐项确认。确认前
不得用开放 metadata map 代替明确字段。

### 5.3 领域投影

目标投影基线：

| kind | title | aliases | keywords | content | category |
| --- | --- | --- | --- | --- | --- |
| character | 人物名 | 人物 aliases | 势力、境界、世界等 | 人物 rawText | 可选 |
| lore | 词条标题 | 空或明确 alias | keys | 词条 rawText | Lore category |
| fortune | 气运名 | 空或明确 alias | category label | 效果描述 | Fortune category |

投影必须从各领域已解码数据产生，不能重新解析页面 HTML。

## 6. Provider 状态与 fallback

泛型 provider runtime 输出有序 key 和来源；Catalog Search 将其特化为：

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
```

状态规则：

1. 空查询由调用者视为搜索未启用；provider 不负责返回完整目录。
2. Orama 成功的空 hits 是最终成功结果。
3. Orama artifact 缺失、验证失败、版本不兼容、恢复失败或查询失败时才进入 fallback。
4. `AbortSignal` 取消、query generation 过期或组件卸载不进入 fallback。
5. substring provider 只读取同一已验证 document projection，不读取未经解码响应。
6. substring 也不可用时返回 `unavailable`；共享 package 不产生用户文案。
7. fallback 不能把部分 Orama hits 与 substring hits 混合成未定义的相关性序列。

## 7. Orama artifact

索引由构建任务预生成。公开边界由项目拥有的 descriptor 和第三方 snapshot 两部分
组成：

```ts
type CatalogSearchIndexDescriptor = {
  sourceVersion: VersionKey;
  generatedAt: string;
  scope: CatalogSearchScope;
  documentCount: number;
  documentKeys: string[];
  engine: {
    name: 'orama';
    engineVersion: string;
    persistenceFormatVersion: 1;
    schemaFingerprint: string;
  };
  artifact: {
    byteLength: number;
    sha256: `sha256:${string}`;
  };
};
```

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

manifest 使用固定集合名 `characters | lore | fortunes`，并为每个集合登记：

- scope；
- document count；
- 内容 revision；
- 共同的 `documentSetHash`；
- Orama artifact locator、byte length 与 SHA-256；
- legacy artifact locator、byte length 与 SHA-256；
- engine version 与 persistence format version；
- search schema fingerprint；

三个 scope 使用同一当前 codec 和 Orama schema，但拥有独立内容 identity、缓存与闭包。
目录内搜索只加载自己的 scope；跨集合搜索读取 manifest 后并行加载所需 scope。首版
不生成第四份聚合 snapshot。

每个 scope 的 payload 布局固定为：

- `xxx.orama.json`：预构建 Orama JSON persistence snapshot，正常路径只读取它；
- `xxx.legacy.json`：使用当前统一文档 codec 的 substring fallback projection，
  仅在 Orama artifact 验证、恢复或查询失败后读取。

manifest 用相同 `documentSetHash` 绑定两个 payload。该 hash 来自生成 Orama snapshot
与 legacy projection 的同一规范文档集合；两个 payload 仍各自拥有内容 SHA-256 和
byte length。reader 不允许跨版本、跨 scope 或跨 `documentSetHash` 拼接。

`legacy` 是算法角色，不是 schema 兼容承诺：legacy writer 只产生当前版本 Envelope，
reader 不接受无版本、历史或未知未来格式。

reader 至少执行：

1. 在读取前检查可信 `Content-Length` 提示；
2. 有界读取完整 artifact；
3. 验证实际 byte length 与 SHA-256；
4. 从 `unknown` 解码当前 descriptor，拒绝未知未来 schema；
5. 验证 `sourceVersion/generatedAt/scope/revision`；
6. 恢复固定版本的 Orama snapshot；
7. 验证恢复后的 document count、key 唯一性、scope 闭包与 `documentSetHash`；
8. 只有全部成功后发布 provider ready。

不能仅因 Orama `restore()` 没有抛错就信任 snapshot。

Orama 成功返回零命中、查询取消或 query generation 过期时都不读取
`.legacy.json`。只有主 provider 的可降级失败才启动第二次请求。

## 8. 拼音生成

- `pinyin-pro` 是构建依赖，不是搜索页面运行时依赖。
- 只转写 `title`、`aliases` 和 `keywords`；不转写完整 `content`。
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

## 9. Wiki 组合

### 9.1 Gallery

- 非空查询才启用搜索索引加载。
- 搜索结果 key 与当前 Gallery 轻量人物 ID 闭包交叉验证。
- provider 排名成为搜索相关性主序；领域排序继续提供稳定 tie-break。
- gender、world、realm、affiliation、favorites 在命中后裁剪。
- modal 前后人物序列继续消费最终同一数组。

### 9.2 Lore

- 搜索结果只选择已有 Lore entry，不把 snapshot document 直接当页面 DTO。
- 分组、结果数量、查询 URL 传递和 entry 导航继续由 Lore shell 拥有。
- 搜索 index loading/error 不发布不完整结果。

### 9.3 Fortune

- 当前 description 延迟读取将由统一 search document/index 取代搜索职责。
- Fortune detail 是否继续独立按需读取 description，不由本 ADR 自动决定。
- 分类筛选在 provider 命中后执行。

## 10. Workshop 组合

Workshop 的首个真实生产调用方是公开 Registry 目录。它只复用泛型 provider runtime、
Orama adapter 与 fallback 语义，不读取 Catalog version manifest 或三个 Catalog
scope。

Workshop Registry Search 使用独立 contract/index lineage：

- search identity 绑定固定 Registry generation、descriptor 和 Index hash；
- 文档由同一代允许公开发现的 package/release projection 产生；
- provider hit 必须交叉验证回同一 pinned Registry Index；
- withdrawn package、yanked release 的搜索资格和无 locator tombstone 语义继续由
  Registry contract 决定；
- Registry publication 负责搜索 artifact 的生成、locator 和缓存，不把它写入
  `packages/catalog-data/generated/catalog`；
- Catalog `sourceVersion`、Catalog scope 和 Workshop generation 不能互相替代。

公开目录继续保留 SSR 首屏、URL query、类型筛选、分页和无 JavaScript `<Form>`
行为。浏览器固定 Registry generation 后才使用 provider 增强搜索；provider 未就绪
或失败时保持现有目录读取语义。

authoring relation target 搜索继续使用现有数据库、权限、分页和 SWR HTTP 边界，不在
首个 Workshop 切片迁移。

## 11. 迁移与兼容

迁移期间：

- 当前 Gallery/Lore/Fortune 路径、query 参数和 UI 行为保持；
- 当前 app-local HTTP contract 在所有消费者切换前继续存在；
- 新 provider 可先以 substring 实现接管页面行为，再启用 Orama primary；
- 新索引验证或恢复失败时，substring fallback 必须仍能从统一文档投影工作；
- 旧接口只能在 import、route、架构基线和测试均无消费者后删除。

是否保留一段跨 deployment 的旧 reader 兼容窗口，还是以同一次部署原子切换所有静态
消费者，仍待确认。

## 12. 验收边界

定稿后至少验证：

- Wiki 与 Workshop 各有一个真实生产 consumer。
- 三个 Wiki scope 使用同一当前文档 codec 和索引格式。
- 汉字、全拼和首字母查询覆盖一组代表性专有名词。
- Orama 成功空结果不调用 fallback。
- Orama 缺失、损坏、版本不兼容或恢复失败时使用 substring 结果。
- 取消和过期查询不会触发 fallback，也不会覆盖新结果。
- 所有 provider hit 都属于验证过的文档闭包。
- Gallery 业务筛选与 modal sequence、Lore 分组/导航、Fortune 分类保持。
- 未知未来 schema、scope 或 persistence format 失败关闭。
- 普通构建离线、确定性，重复生成无语义漂移。
- Orama 与拼音 runtime 不进入无搜索意图页面的首屏依赖图。

## 13. 决策记录

| ID | 状态 | 决定 |
| --- | --- | --- |
| D-001 | Accepted | provider、substring fallback 与 Orama adapter 位于 `packages/catalog` |
| D-002 | Accepted | Wiki 与 Workshop 都必须成为真实生产 consumer |
| D-003 | Accepted | character、lore、fortune 合并为统一 schema、投影和索引 contract |
| D-004 | Accepted | 每版本一份统一 manifest，并按 characters、lore、fortunes 三个集合生成同格式 scope 索引 |
| D-005 | Accepted | 每个 scope 使用 `xxx.orama.json` 与按需 `xxx.legacy.json`，由 manifest 中共同的 `documentSetHash` 原子绑定 |
| D-006 | Accepted | provider runtime 泛型化；Catalog Search 与 Workshop Registry Search 各自拥有 lineage，首个 Workshop consumer 是公开目录 |
| D-007 | Accepted | 拼音只覆盖 `title`、`aliases`、`keywords`；完整 `content` 不转写拼音 |
| D-008 | Accepted | 每个词只生成一个规范读音；额外读音由仓库词典、aliases 或 keywords 显式补充 |
| D-009 | Accepted | ASCII `'` 在拉丁拼音音节之间是可选查询分隔符，只从派生拼音 query 中移除 |
| D-010 | Accepted | 纯拼音形态中的 ASCII 空格与 `'` 等价；保留原始 query 并派生紧凑拼音 query |
| D-011 | Accepted | artifact 使用 `v` 编码 `ü`；派生拼音 query 兼容 `ü`、`v`、`u:`，不转换普通 `u` |
| D-012 | Accepted | 派生拼音 query 兼容带调字符和每音节尾部的 `1`–`5` 声调数字，仅对完整拼音形态去调 |
| D-013 | Accepted | 派生拼音 query 执行 Unicode NFKC 和小写化，并将字母间的 `’` 作为 `'` 的等价分隔符 |
| D-014 | Pending | 原文重要字段、拼音字段与完整正文之间的相关性层级 |

## 14. 待决问题

当前只讨论 D-014。后续问题按依赖顺序逐项提出，不并行冻结：

1. 主 provider 的字段相关性层级；
2. 同层级相关性和领域 tie-break；
3. artifact producer、URL、revision 和缓存身份；
4. 旧接口切换与退役；
5. 大小、恢复时间和浏览器内存预算。
