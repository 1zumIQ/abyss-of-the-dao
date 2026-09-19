# Gallery 传统、随机与周榜排序架构

状态：当前实现与维护契约
更新时间：2026-08-06

Gallery modal 的路由所有权以 [`2026-08-06-gallery-canonical-intercepted-modal-routes.md`](../decisions/2026-08-06-gallery-canonical-intercepted-modal-routes.md) 为准。

人物列表排序的产品规则以本文为准。涉及 applause API、读取冷却、自然周边界或批量快照合法性的修改，必须同时更新 [`docs/architecture/applause-counter-spec.md`](./applause-counter-spec.md)。

## 1. 目标与非目标

当前 Gallery 同时支持三种展示意图：

- `legacy`：恢复旧 Gallery 的 `搜索相关性 → 境界 → 中文名` 顺序；无搜索和筛选时仍注入与其它模式相同的上一周 Top N 首行，首行之后继续传统排序。
- `discovery`：无搜索和筛选时突出一个由上一周决定的 Top N 首行，其余人物稳定随机。有搜索或筛选时全部候选稳定随机。
- `ranked`：始终使用完整的 `搜索相关性 → 本周点赞数 → 境界 → 中文名` 排序；无搜索和筛选时把同一组上周 Top N 置于第 0 行，剩余人物继续按本周完整排序。

三种模式共用同一条 featured-row 流水线，不在组件中分别拼接热榜。该能力不是独立排行榜，也不把完整 Gallery 顺序下放给服务端。featured Top N 由 Gallery 页面 SSR 阶段按版本解析：服务端读取上一周快照并调用 `resolveFeaturedTopByVersion`（strict-previous），把单版本结果作为 `GalleryData.featuredTop` 随 RSC 携带；weekly API 不再携带任何 featured 数据（HTTP body 与 header 均已移除，协议为 Envelope v3）。上一周全员为零、历史读取失败或运行时不配置时结果为 `unavailable`，不渲染首行；没有任何客户端兜底派生。热榜能力不新增 Gallery 专用请求、不轮询、不把排序结果写入存储；人物全文搜索索引则遵循下文独立的按需静态投影边界。

## 2. 术语

- **候选集**：只经过搜索、性别、世界、境界、势力和收藏裁剪的人物数组。
- **最终数组**：候选集经过 `legacy`、`discovery` 或 `ranked` 策略后的唯一人物顺序。可见卡片和 modal 前后人物序列必须共用它。
- **允许热榜首行**：`isFilteredView === false`。版本、立绘偏好和 modal 状态不参与判断。
- **完整本周 Map**：`/api/v1/characters/applause/rankings/weekly` 的 v1/v2 版本联合经 Zod 解码、迁移和语义验证后发布的本周 `characterId → weekCount` Map。缺项、负数、非安全整数或未完成响应都不是完整本周 Map。
- **resolved featured Top**：SSR 阶段由服务端针对当前版本给出的最终首行候选，状态为 `ready` 或 `unavailable`，随 `GalleryData.featuredTop` 携带。`ready` 时来源固定为 `previous`，包含 weekId 与最多 10 位人物：上一周读取成功且该版本任一人物有点赞才产生；上一周全零、历史读取不可用或单版本静态元数据异常时均为 `unavailable`，客户端不渲染首行，也不派生本周 Top N。历史 wire 中的 `current` 来源在 reader 层级迁移为 `unavailable`。
- **实际一行**：由 Gallery 容器宽度、卡片最小宽度和 gap 共同测得的当前列数；首行人数为 `min(列数, 10, 候选数)`，不是固定设备断点。
- **featured chrome**：首行整框、标签和为它预留的纵向空间。当前总 block 尺寸由实际渲染使用的 `--featured-row-padding-block-start` 与 `--featured-row-padding-block-end` 相加得到。

## 3. 状态模型

排序意图、筛选状态、周榜状态和列数状态彼此独立。SSR Top N 首行只依赖 resolved featured Top 与列数测量，与周榜状态无关；周榜快照只驱动 `ranked` 尾部与徽标：

| 排序意图 | 搜索/筛选 | 首行与周榜/列数状态 | 人物顺序 | 首行表现 |
| --- | --- | --- | --- | --- |
| `legacy` | 无 | featured ready、列数未知 | 传统排序候选保持可用 | 单行骨架；测量后把 Top N 从传统尾部抽出注入第 0 行 |
| `legacy` | 无 | featured ready、列数已测 | resolved Top N + 去重后的传统排序尾部 | 普通第 0 行，整行框选 |
| `legacy` | 有 | 任意 | 全部候选按传统顺序 | 不渲染骨架、框或标签 |
| `discovery` | 无 | seed 尚未就绪 | 暂不输出人物 | SSR 单行响应式骨架 |
| `discovery` | 无 | featured ready、列数未知 | seed 就绪后展示稳定随机候选 | 单行骨架，无框和标签 |
| `discovery` | 无 | featured ready、列数已测 | resolved Top N + 去重后的稳定随机尾部 | 普通第 0 行，整行框选 |
| `discovery` | 有 | 任意 | 全部候选稳定随机 | 不渲染骨架、框或标签 |
| `ranked` | 无 | 周榜 ready、列数未知 | resolved Top N + 去重后的本周 ranked 尾部 | 单行骨架，测量后框选第 0 行 |
| `ranked` | 无 | 周榜 ready、列数已测 | resolved Top N + 去重后的本周 ranked 尾部 | 整行框选 |
| `ranked` | 无 | 周榜未 ready（idle/loading/failed/不完整）、列数已测 | 稳定随机候选，不应用半套排序 | 普通第 0 行（SSR Top N + 随机尾部），整行框选 |
| `ranked` | 无 | 周榜未 ready、列数未知 | 稳定随机候选，不应用半套排序 | 单行骨架 |
| `ranked` | 有 | 周榜 idle/loading | 稳定随机候选，不应用半套排序 | 不渲染骨架、框或标签 |
| `ranked` | 有 | 周榜 ready | 完整 ranked 数组 | 不框选 |
| `discovery` | 无 | featured `unavailable`、列数已测 | 稳定随机候选 | 不渲染骨架、框或标签 |
| `legacy` | 无 | featured `unavailable`、列数已测 | 传统排序候选 | 不渲染骨架、框或标签 |
| `ranked` | 无 | featured `unavailable`、本周可用 | 本周 ranked 候选 | 不渲染骨架、框或标签 |
| `legacy` | 无 | 本周 failed / 不完整 | 传统排序尾部 + SSR Top N 首行 | 普通第 0 行，整行框选 |
| `discovery` | 无 | 本周 failed / 不完整 | 稳定随机尾部 + SSR Top N 首行 | 普通第 0 行，整行框选 |
| `ranked` | 无 | 本周 failed / 不完整 | 稳定随机降级 + SSR Top N 首行 | 普通第 0 行，整行框选 |

本周失败或计数不完整时，`legacy` 仍是完整的传统排序、`ranked` 意图和 `sort=ranked` 保留，但 `appliedMode` 仍是 `random`（`legacy` 为 `legacy`），不能把降级视图描述成“已完成排序”。SSR Top N 首行由 SSR 快照持有，与本周状态无关：本周 failed / 不完整时首行照常渲染。featured `unavailable` 时三种模式都不渲染首行，不 toast。

## 4. 数据流与模块边界

```text
CharacterData (server only)
  -> GalleryData light RSC
     -> cards + filter fields + images + cardSummary
  -> Gallery search projection
     -> /api/v1/catalog/{version}/characters/search-index

GalleryData
  -> useGalleryFilters
     -> blank query: light filters immediately
     -> nonblank query: useGallerySearchIndex
        -> Wiki-local immutable SWR
        -> Envelope/Zod + revision/source identity + exact ID closure
        -> complete characterId -> searchText Map
     -> filterCharacters (publish only after the complete Map is ready)
     -> candidates + isFilteredView + orderMode
  -> useGalleryOrdering
     -> searchText Map + document seed + current-week snapshot + resolved featured Top + measured columns
     -> orderGalleryCharacters
     -> final characters + featuredRow
  -> VirtualizedCharacterGrid
     -> responsive rows / skeleton / featured chrome
  -> useGalleryModalOpening
     -> the same final character sequence
```

模块职责：

| 文件 | 责任 |
| --- | --- |
| `src/modules/catalog/gallery/contracts/index.ts` | 轻量首屏人物、三种排序模式与 featured-row DTO 的 browser-safe 契约 |
| `src/modules/catalog/gallery/server/gallery-data.ts` | 从同一份服务端 dataset 投影轻量 RSC 与独立全文搜索资源 |
| `src/modules/catalog/client-data/domain/contracts.ts` | Gallery 搜索 Envelope/Zod 与内容 revision URL 的边界契约 |
| `src/modules/catalog/client-data/client/use-wiki-catalog-data.ts` | 以带内容 revision 的资源 URL 作为唯一 SWR key，统一 immutable 读取、预加载和显式重试 |
| `src/modules/catalog/gallery/client/use-gallery-search-index.ts` | 非空查询时读取索引，并以版本、生成时间、revision 和精确人物 ID 闭包失败关闭 |
| `src/modules/catalog/gallery/client/character-search.ts` | 从已验证的全文 Map 读取搜索文本，并计算现有搜索相关性层级 |
| `src/modules/catalog/gallery/client/filter-characters.ts` | 只裁剪候选，不排序 |
| `src/modules/catalog/gallery/client/gallery-ordering.ts` | 传统/稳定随机/周榜 comparator、完整快照验证、共享 resolved Top 注入与去重 |
| `packages/ui/src/lib/stable-random.ts` | 共享原语：`mixUint32` 与「每个 `Document` 一次 uint32 seed」 |
| `packages/ui/src/components/use-document-shuffle-seed.ts` | 把当前 `Document` 的 seed 以 `number \| null` 交给消费者；seed 未知时的展示顺序由消费者决定 |
| `src/modules/catalog/gallery/client/use-gallery-ordering.ts` | 连接 SSR/client seed、周榜快照、列数和纯排序模型 |
| `src/modules/catalog/gallery/client/use-gallery-filters.ts` | 管理 URL、modal background search、候选集与活跃筛选判断 |
| `src/modules/catalog/gallery/ui/VirtualizedCharacterGrid.tsx` | 测量列数、分行、虚拟化、首行骨架和 featured chrome |
| `src/modules/catalog/gallery/client/GalleryClient.tsx` | 组合上述模块，并把同一最终数组交给网格和 modal 序列 |

不要把这些职责重新合并到一个 `.filter(...).sort(...)`、组件 render 分支或卡片内部。

## 5. 稳定随机契约

### 5.1 生命周期

seed 是 `@daoyuan/ui/stable-random` 提供的共享原语，保存于当前 `Document` 的非枚举 `Symbol.for('daoyuan.document.shuffle-seed')` 属性；同一 seed 也服务于 Workshop 目录的随机排序：

- 同一 document 的搜索、筛选、排序切换、resize、modal 打开/关闭和 Fast Refresh 模块副本都读取同一值；传统排序不消费 seed，但切回随机时继续使用原值。
- 完整刷新和新标签页创建新 `Document`，自然获得新 seed。
- 不使用 `localStorage` 或 `sessionStorage`，因为它们会跨刷新保留。
- 不使用模块级 `let`、组件 `useRef` 或 `useState` 作为事实源，因为模块替换和组件重挂载会缩短生命周期。

客户端使用 `crypto.getRandomValues()` 生成 seed。SSR 与 hydration 阶段 `useDocumentShuffleSeed()` 返回 `null`；服务端不能伪造一个稍后会与客户端不同的随机顺序，消费方必须自己决定 seed 未知时显示什么（本页在 seed pending 只输出骨架）。

### 5.2 稳定总序

每个人物通过 `seed + characterId` 得到确定的 uint32 score，再以 `characterId` 作为碰撞兜底。该模型保证：

- 输入数组反转不会改变结果。
- 同 seed、同人物集合得到相同总序。
- 筛选到子集时，剩余人物的相对随机顺序不变。
- 热榜人物从随机区抽出后，随机尾部只删除这些 ID，不重新洗牌。

禁止在 render、filter 回调或 resize 回调中调用 `Math.random()` 或重新生成 seed。

## 6. 候选裁剪与排序规则

### 6.1 活跃搜索/筛选

以下任一条件成立即为 filtered view：

- `normalizeSearchQuery(query)` 非空；纯空白不算搜索。
- gender、world、realm、affiliation 任一集合不是完整默认集合。
- `favoritesOnly === true`。

排序模式、版本、立绘偏好和 modal 状态不计入 active filter count，也不关闭或开启 filtered view。

首屏 RSC 不包含 `searchText`。搜索框获得操作意图时可预加载当前版本和内容 revision 对应的 `{ id, searchText }[]` 静态 Envelope；只有 `normalizeSearchQuery(query)` 非空时才启用搜索并消费该请求。索引未完整到达、身份不一致或 ID 集与轻量人物不完全相等时，不得先用姓名等轻字段发布部分结果，也不得显示误导性的 `0/N`；结果区用与空结果相同的 state layout/component 呈现 loading/error，完整校验成功后一次性发布最终候选集和 modal sequence。清空查询立即回到轻量 RSC 视图，再次输入时复用相同 SWR cache。

### 6.2 搜索相关性

搜索沿用既有层级，数字越小越相关：

1. 中文名完整匹配。
2. 中文名包含匹配。
3. 别名、势力、境界等重要字段匹配。
4. 完整人物正文匹配。
5. 不匹配。

filter 阶段只判断是否匹配；`legacy` 与 `ranked` comparator 读取同一相关性。性别、世界、境界、势力和收藏不增加相关性权重。

### 6.3 三种尾部顺序与最终 tie-break

`legacy` 在搜索相关性之后使用：

```text
realmSortWeight 升序（低境界在前，未知最后）
→ name.localeCompare(other, 'zh-CN') 升序
→ characterId 升序
```

本周 `ranked` 与服务端生成的每版本 Top 10 使用：

```text
weekCount 降序
→ realmSortWeight 升序（低境界在前，未知最后）
→ name.localeCompare(other, 'zh-CN') 升序
→ characterId 升序
```

`ranked` 在它之前增加搜索相关性；`discovery` 尾部使用 document seed 的稳定随机总序。上一周按当前版本全员为零时结果为 `unavailable`，不渲染首行；上一周的零赞不是合法首行候选，因此成组人数等于该版本上一周实际有点赞的人物数，不足 10 位时不补齐。三种模式都先把 resolved Top N 注入第 0 行，再按 ID 从各自尾部去重。

## 7. 周榜加载、失败与重试

Gallery weekly consumer 在挂载和周边界校准时负责 `ensureWeeklyRanking()`，只消费本周 `characterId → weekCount` Map 与 `rankings`（供 ranked 排序与徽标），不携带 featured 数据；featured Top N 完全来自 SSR `initialData`。搜索、筛选、滚动和单卡挂载不能发起额外读取。在途周榜请求共享同一 Promise。

本周读取失败后的规则分两类，均不影响 SSR Top N 首行：

- malformed/incomplete `200`、普通网络错误或超时：周榜进入 failed；`legacy` 保持传统顺序，`discovery` / `ranked` 稳定随机降级，SSR Top N 首行照常渲染。不会后台自动重试，用户显式切换到周榜排序可以再次调用 `ensureWeeklyRanking()`。
- `429`、WAF `403`、`503` 或其他服务冷却：周榜 segment 不能绕过读取或服务 cooldown。只有 cooldown 到期后的新显式操作、重新挂载或完整页面加载才可能真正发出请求。

若 SSR 阶段 featured Top 为 `unavailable`，客户端不渲染首行、不 toast、不从本周 Map 派生替代品。乐观点赞只更新逐人物反馈数字。POST 成功可在同周 `ready` 完整周榜基线上单调 patch 周榜 Map 并重算本周 ranked；featured 首行由 SSR 快照持有，在页面上不随本周 patch 变化，也不随本周失败或计数不完整而消失。

人物 modal 打开时，Gallery 使用打开瞬间的周榜快照冻结背景排序与前后人物序列。期间较新的 weekly/full 快照仍可立即更新 modal 内徽标，但只能在 modal 关闭后原子应用到 Gallery 顺序，且不能改写滚动位置。

## 8. 响应式首行与 SSR

### 8.1 三阶段首绘

随机与周榜模式的首绘分为三个阶段，不能混写成一个同步状态：

1. **seed pending（SSR/hydration）**：服务端不知道 document seed，只输出首行骨架，不输出随机人物尾部。
2. **columns pending**：客户端已有 seed 后可以显示稳定随机尾部；网格尚未测得精确列数时继续显示响应式单行骨架。列数未知是 featured 骨架的唯一来源——SSR Top N 数据已随 RSC 就绪，但服务端无法预知视口列数，首行只能在列数测量后渲染。
3. **measured**：网格报告实际列数，人物分行与周榜行全部使用同一个 `min(列数, 10)` 上限；列数测量完成后、周榜行渲染前，第 0 行按 `min(列数, 10)` 渲染同一个金色组框的占位（框 + 标签位骨架药丸 + 组内瓦片）以及列数减去该值张普通卡骨架，与替换它的真实周榜行同槽位同形状。

传统模式的尾部顺序不依赖随机 seed，因此 SSR 可以在热榜骨架之后直接输出确定的传统排序人物；列数测量后只把 SSR Top N 从同一尾部抽出并注入第 0 行，不重排剩余人物。本周周榜只影响 `ranked` 尾部，不参与首行时序：周榜在途、失败或计数不完整都不延迟或取消首行。

首屏占位窗口只有一个数字（`ui/grid-window.ts` 的 `INITIAL_STATIC_CARD_COUNT`）：它是网格测量前的静态窗口、虚拟化阈值、网格未测列数行的 placeholder 数量，也是整屏骨架的片数。骨架与网格铺同一份窗口、同一个列模板（`@daoyuan/ui/grid-geometry` 是两边共用的列宽算术），所以同列、同瓦片尺寸、替换时首屏不跳；手机上 12 张会摊开近三屏，由 CSS 把骨架块裁到一屏之内（`.c-gallery-loading__grid { max-block-size: 100dvh; overflow: clip }`）——骨架在 hydration 之前就是服务端 HTML，客户端量测不可能成为用户看到的那一帧，因此封顶只能由 CSS 负责。窗口与列数不必相等：占位数量决定单行占位铺到第几列，窗口大于可见列数时多出的占位被 CSS 裁切（常态、按设计），窗口小于可见列数时占位行只铺满左侧若干列、行高与行数不变。未测量行仍渲染单行 inert placeholder：CSS 使用一条显式 row、`grid-auto-flow: column` 和隐式列，把超过当前可见列数的 placeholder 横向裁切；它们不会换成第二行，也不会退化成一张全宽巨型卡片。

首屏就绪后由 `@daoyuan/ui/reveal` 的相位机播一次揭示：卡片按 `--reveal-delay` 错落上浮，进度发丝线走满，窗口（`REVEAL_WINDOW_MS`）结束后状态类移除、不再回放。骨架微光、列几何与揭示时间线是 wiki 与 workshop 共用的原语（`packages/ui`）；首屏片数的规则各随其加载壳的寿命——wiki 的壳在 hydration 前就是最终输出，用静态窗口加 CSS 封顶，workshop 的目录壳活到 seed 就绪，用应用内的实测覆盖。

### 8.2 测量同源

网格从同一组 CSS token 读取：

- `--character-grid-card-min`
- `--character-grid-gap`
- `--character-card-body-height`
- `--featured-row-padding-block-start`
- `--featured-row-padding-block-end`

列数、卡片行高、骨架、人物 chunk 和 virtualizer estimate 不得各自维护不同断点或魔法数字。

ready 首行增加的纵向空间等于 `--featured-row-padding-block-start + --featured-row-padding-block-end`；virtualizer 直接读取并相加这两个真实 padding token，不维护可能漂移的派生总量 token，也不把 `--character-grid-gap` 重复计入。该变化属于列数测量的原子切换（SSR Top N 只依赖列数，不依赖周榜）；不能造成持续抖动、自动改写 `scrollY` 或与下一行书签重叠。virtualizer 必须：

- 对 ready 的人物第 0 行把 chrome 高度加入 estimate。
- featured chrome 加入/移除时重新 measure。
- 第 0 行在 skeleton、普通行与 featured 行之间切换时禁用 virtualizer 的滚动补偿；其几何变化不得调用 `window.scrollTo`。第 1 行起仍保留非向后滚动时的 above-viewport 补偿。
- modal 背景冻结且不挂 `measureElement` 时，从 cache 恢复同一 chrome-aware estimate。

## 9. 首行视觉与无障碍

ready 热榜首行是普通第 0 行，不是独立 section、sticky 区或额外推荐列表。视觉约束：

- 一个连续长方形框包住整行，不给单卡加热榜边框。
- 使用低饱和暖金、轻内描边和既有墨绿黑背景。
- `Flame + 上周 Top N` 或 `Flame + 本周 Top N` 嵌入上边框，不增加独立标题行；名称必须与 resolved source 一致。
- 不使用热榜渐变、动画、强发光或 sticky。
- featured chrome 的 block 空间进入虚拟行几何，inline 方向可以克制地超出卡片边缘。

无障碍约束：

- ready 行使用一个 `role="group"`，名称为 `上周 Top N，共 N 位人物` 或 `本周 Top N，共 N 位人物`。
- 可见的 `Flame + 上周 Top N` / `本周 Top N` 标签 `aria-hidden="true"`，避免与 group 名称重复播报。
- loading 行整体 `aria-hidden="true"`，人物列表在此期间设置 `aria-busy="true"`。
- 全文索引 loading/error 使用独立的 `role="status"` / `role="alert"`；该 live state 不得放入 `aria-busy="true"` 的祖先中，以免通知被延迟或抑制。
- 排序使用单选 `ToggleGroup`，三个 segment 只有 `ListOrdered / Shuffle / Flame` 图标，视觉上不渲染文字；分别以“传统排序 / 随机排序 / 热度周榜排序”作为稳定的无障碍名称，并保留原生 `radio` 语义。当前项不可再次取消，键盘方向键可在同组内切换；周榜 segment 保留 pending/failed 描述与可操作状态。

## 10. URL 与 modal 状态

Gallery URL 只接受：

- 缺省 `sort`：`discovery`。
- `sort=legacy`：`legacy`。
- `sort=ranked`：`ranked`。

`sort=random`、`sort=weekly` 和其他值不作为别名；构造新的 Gallery background search 时会被规范化掉。

Gallery modal 直接使用人物或设定详情的 canonical URL，由 `(route-modal)` surface group
中的 `(.)` intercepted route
渲染。背景版本、`q / gender / world / realm / affiliation / favorites / sort=legacy|ranked`
只保留在原 Gallery history entry 与 modal interaction state，不进入 modal RSC URL。

因此，从 Gallery 打开 modal 再关闭/后退会恢复 ranked 状态；刷新或复制 Gallery URL 也会保留。直接复制或刷新可见的 canonical 详情 URL 不承诺重建此前的 Gallery 排序上下文。

Gallery modal 由 `app/(route-modal)/@modal/(.)[version]/**` 统一拥有。Changelog 的隐藏
modal 继续由 `app/(route-modal)/@modal/modal/[version]/**` 拥有，并对全部人物/Lore 目标各
预渲染一次；不得把背景版本重新加入隐藏路径或静态参数，否则会恢复
`背景版本 × 目标` 的笛卡尔积。该 slot 只覆盖 Gallery、Rankings、Changelog 与 Share；
根布局及其它 Wiki 页面不挂载命名 slot。

## 11. Toolbar 与 reset

顶部筛选工具区顺序是：

```text
搜索
→ 结果状态 + 返回顶部 → [ListOrdered | Shuffle | Flame] → 立绘偏好 → 仅看收藏 → 筛选
```

Segmented control 必须紧邻“返回顶部”右侧并留在同一个 toolbar actions 行，不得增加独立 grid row 或改变 topbar 高度。视觉采用 iOS 式圆角轨道和单一滑动圆形选中块，并复用项目的 `--gold-bright`：深色轨道高 `1.75rem`，选中圆固定为 `1.5rem × 1.5rem`，使用平面黄色填充和深色反色图标，不使用金属渐变、镜面高光或强发光。切换时圆点使用克制的弹性位移动画，图标同步过渡明暗与缩放，并在 `prefers-reduced-motion: reduce` 下关闭位移和缩放 transition。

搜索或筛选激活时，reset 位于搜索框尾部；移动筛选 Sheet footer 的“重置条件”会同时清除筛选并回到默认随机模式。排序不计入“`N 项筛选`”，但传统或周榜模式会让 Sheet 的“重置条件”保持可用。

## 12. 维护与验证

修改 comparator、seed、周榜状态或响应式行模型时，至少运行：

```bash
pnpm --filter @daoyuan/ui test:unit
pnpm --filter @daoyuan/wiki exec vitest run \
  src/modules/catalog/gallery/client/gallery-ordering.test.ts \
  src/modules/catalog/gallery/client/use-gallery-search-index.test.tsx \
  src/modules/catalog/gallery/client/character-search.test.ts \
  src/modules/catalog/gallery/client/filter-characters.test.ts \
  src/modules/catalog/gallery/client/GalleryClient.test.tsx \
  src/modules/catalog/gallery/server/gallery-data.test.ts \
  src/modules/catalog/gallery/testing/integration/gallery-application.test.tsx \
  'src/app/api/v1/catalog/[version]/characters/search-index/route.test.ts' \
  src/modules/catalog/gallery/ui/VirtualizedCharacterGrid.test.tsx \
  src/modules/catalog/gallery/ui/FilterPanel.test.tsx \
  src/modules/catalog/gallery/modal-opening/gallery-modal-routes.test.ts \
  src/app/globals.test.ts
pnpm typecheck
pnpm lint
pnpm validate:module-boundaries
pnpm build
```

浏览器验收至少覆盖桌面与 375px CSS viewport；375px 是当前 Gallery 的最小移动端验收宽度：

1. 首次打开时只出现一条响应式骨架，不出现全宽巨型单卡或第二行骨架。
2. 桌面和移动端 ready 首行人数等于实际列数，框只出现一次。
3. 三个图标 segment 均保持同一热榜首行；控件紧邻置顶按钮右侧且不改变 toolbar 高度；传统尾部按旧规则、随机尾部保持 document seed、周榜尾部按本周热度。
4. 非空搜索先显示可播报的全文索引 loading，不展示部分结果或 empty state；索引完整后一次显示最终结果。搜索及每类筛选都会移除热榜骨架、框和标签；清空后按当前模式恢复完整可见顺序，重新输入相同查询不重复请求。
5. `sort=legacy` / `sort=ranked` 写入 URL 并由 hidden modal href 保留；切回随机移除 `sort`。
6. loading 时传统尾部仍可用、周榜不应用半套排序；failed 时传统保持原序，周榜随机降级且意图保留。
7. resize、modal 打开/关闭和 frozen background 不产生重复人物、重洗随机尾部或行重叠。
8. 浏览器控制台没有 hydration、key、ResizeObserver 或虚拟化警告。

## 13. 常见故障定位

| 症状 | 优先检查 |
| --- | --- |
| 搜索清空后随机尾部变化 | seed 是否仍存于实际 `Document`，是否引入模块级或组件级随机状态 |
| SSR 出现一张全宽巨型骨架 | `--unmeasured` 单行 auto-flow/crop 是否丢失，placeholder 上限是否覆盖最大列数 |
| 热榜框与下一行书签重叠 | featured chrome 是否进入 block 几何和 row-0 estimate |
| modal 返回后顺序不同 | 网格与 modal sequence 是否仍共用 `ordering.characters`，hidden background search 是否保留非默认 sort，局部 parallel slot 是否仍保留原 Gallery |
| ranked 保持随机 | 周榜是否完整、是否处于 cooldown/failed、`appliedMode` 是否仍为 `random` |
| legacy 没有热榜首行 | 是否误把传统 comparator 提前返回，绕过共享 weekly/featured 注入与去重流水线 |
| 搜索/筛选后仍显示热榜 | `isFilteredView` 是否由 normalized query 和全部筛选集合统一计算 |
| 全文搜索一直 loading 或直接空结果 | revision/source identity 是否匹配，搜索索引与轻量人物 ID 是否形成精确双向闭包 |
| 读屏没有播报全文索引状态 | `role="status"` / `role="alert"` 是否被放进 `aria-busy` 祖先 |
| resize 后 Top N 重复或尾部重洗 | featured ID 是否先从稳定随机尾部删除，column change 是否误生成新 seed |

## 14. 明确拒绝的实现

- 固定 Top N 或按设备名写死首行人数。
- 单卡热榜边框、独立排行榜 section、sticky 热榜。
- 每次 render/filter/resize 重新 shuffle。
- 用 `sessionStorage` 跨刷新保存 seed。
- 周榜逐人物到达就局部重排，或把缺失 count 当 `0`。
- 在 FilterPanel 或 GalleryClient 中为传统模式单独拼接热榜人物。
- 在卡片组件中读取排序模式或决定 featured 状态。
- 把 `searchText` 或人物 `rawText` 放回 Gallery 首屏 RSC。
- 全文索引未完成或闭包不完整时先按轻字段显示部分搜索结果。
- 为 `sort=weekly` 保留兼容别名。
- 把 Gallery 隐藏筛选状态写入 canonical 详情 URL。
