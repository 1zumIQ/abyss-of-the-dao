# Gallery 传统、随机与周榜排序架构

状态：当前实现与维护契约
更新时间：2026-07-27

Gallery modal 的路由所有权与静态生成策略以 [`2026-07-17-single-layer-gallery-modal-routes.md`](../decisions/2026-07-17-single-layer-gallery-modal-routes.md) 为准。

人物列表排序的产品规则以本文为准。涉及 applause API、读取冷却、自然周边界或批量快照合法性的修改，必须同时更新 [`docs/architecture/applause-counter-spec.md`](./applause-counter-spec.md)。

## 1. 目标与非目标

当前 Gallery 同时支持三种展示意图：

- `legacy`：恢复旧 Gallery 的 `搜索相关性 → 境界 → 中文名` 顺序；无搜索和筛选时仍注入与其它模式相同的上一周（或本周回退）Top N 首行，首行之后继续传统排序。
- `discovery`：无搜索和筛选时突出一个由上一周决定的 Top N 首行，其余人物稳定随机；上一周对当前版本全员为零时，首行回退本周 Top N。有搜索或筛选时全部候选稳定随机。
- `ranked`：始终使用完整的 `搜索相关性 → 本周点赞数 → 境界 → 中文名` 排序；无搜索和筛选时把同一组上周（或本周回退）Top N 置于第 0 行，剩余人物继续按本周完整排序。

三种模式共用同一条 featured-row 流水线，不在组件中分别拼接热榜。该能力不是独立排行榜，也不把完整 Gallery 顺序下放给服务端。它只消费 applause 的轻量周榜快照：当前 body 与 `X-Applause-Featured-Top` JSON header 都使用 `{ schemaVersion: 2, data: ... }` Envelope，`data.featuredTopByVersion` 携带服务端按版本预先裁剪的最多 7 位首行人物；客户端 decoder 同时接受 legacy flat v1，并以合法 header 为准。热榜能力不新增 Gallery 专用请求、不轮询、不把排序结果写入存储；人物全文搜索索引则遵循下文独立的按需静态投影边界。

## 2. 术语

- **候选集**：只经过搜索、性别、世界、境界、势力和收藏裁剪的人物数组。
- **最终数组**：候选集经过 `legacy`、`discovery` 或 `ranked` 策略后的唯一人物顺序。可见卡片和 modal 前后人物序列必须共用它。
- **允许热榜首行**：`isFilteredView === false`。版本、立绘偏好和 modal 状态不参与判断。
- **完整本周 Map**：`/api/v1/characters/applause/rankings/weekly` 的 v1/v2 版本联合经 Zod 解码、迁移和语义验证后发布的本周 `characterId → weekCount` Map。缺项、负数、非安全整数或未完成响应都不是完整本周 Map。
- **resolved featured Top**：同一响应的版本化 `X-Applause-Featured-Top` JSON header 针对每个版本给出的最终首行候选，状态为 `ready` 或 `unavailable`；header 的 `asOf` 必须与 body 一致。`ready` 时包含来源、weekId 与最多 7 位人物：上一周读取成功且该版本任一人物有点赞时来源为 `previous`；全员为零或历史读取不可用时来源为 `current`，并使用本周 Top 7。它不是客户端从全站 Top 7 再过滤得到的近似值。若单版本静态元数据异常而得到 `unavailable`，客户端仍用已经完整验证的本周 Map 与当前候选集派生本周 Top N；这不是把未知历史数据解释为零。
- **实际一行**：由 Gallery 容器宽度、卡片最小宽度和 gap 共同测得的当前列数；首行人数为 `min(列数, 7, 候选数)`，不是固定设备断点。
- **featured chrome**：首行整框、标签和为它预留的纵向空间。当前总 block 尺寸由实际渲染使用的 `--featured-row-padding-block-start` 与 `--featured-row-padding-block-end` 相加得到。

## 3. 状态模型

排序意图、筛选状态、周榜状态和列数状态彼此独立：

| 排序意图 | 搜索/筛选 | 周榜/列数 | 人物顺序 | 首行表现 |
| --- | --- | --- | --- | --- |
| `legacy` | 无 | 周榜 loading 或列数未知 | 传统排序候选保持可用 | 单行骨架；ready 后从传统尾部去重 |
| `legacy` | 无 | 完整周榜与列数 ready | resolved Top N + 去重后的传统排序尾部 | 普通第 0 行，整行框选 |
| `legacy` | 有 | 任意 | 全部候选按传统顺序 | 不渲染骨架、框或标签 |
| `discovery` | 无 | seed 尚未就绪 | 暂不输出人物 | SSR 单行响应式骨架 |
| `discovery` | 无 | 周榜 loading 或列数未知 | seed 就绪后展示稳定随机候选 | 单行骨架，无框和标签 |
| `discovery` | 无 | 完整周榜与列数 ready | resolved Top N + 去重后的稳定随机尾部 | 普通第 0 行，整行框选 |
| `discovery` | 有 | 任意 | 全部候选稳定随机 | 不渲染骨架、框或标签 |
| `ranked` | 无 | 周榜 loading | 保留稳定随机候选，不应用半套排序 | 单行骨架 |
| `ranked` | 无 | 周榜 ready、列数未知 | resolved Top N + 去重后的本周 ranked 尾部 | 单行骨架，测量后框选第 0 行 |
| `ranked` | 无 | 周榜与列数 ready | resolved Top N + 去重后的本周 ranked 尾部 | 整行框选 |
| `ranked` | 有 | 周榜 idle/loading | 稳定随机候选，不应用半套排序 | 不渲染骨架、框或标签 |
| `ranked` | 有 | 周榜 ready | 完整 ranked 数组 | 不框选 |
| `discovery` | 无 | featured 无法读取、本周可用 | 本周 Top N + 稳定随机尾部 | 使用本周框与标签，静默降级 |
| `legacy` | 无 | featured 无法读取、本周可用 | 本周 Top N + 传统排序尾部 | 使用本周框与标签，静默降级 |
| `ranked` | 无 | featured 无法读取、本周可用 | 本周 Top N + 本周 ranked 尾部 | 使用本周框与标签；仅 toast 一次 |
| `legacy` | 无 | 本周 failed / 不完整 | 保持传统排序 | 不渲染骨架、框或标签 |
| `discovery` / `ranked` | 任意 | 本周 failed / 不完整 | 稳定随机降级 | 不渲染骨架、框或标签 |

本周失败时，`legacy` 仍是完整的传统排序，只失去装饰性热榜首行；`ranked` 意图和 `sort=ranked` 保留，但 `appliedMode` 仍是 `random`，不能把降级视图描述成“已完成排序”。只有 featured 读取失败时，本周 `ranked` 仍然是已完成排序，并使用本周 Top N 首行。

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
| `src/modules/catalog/gallery/client/document-shuffle-seed.ts` | 在真实 `Document` 上创建并保存一次 uint32 seed |
| `src/modules/catalog/gallery/client/use-gallery-ordering.ts` | 连接 SSR/client seed、周榜快照、列数和纯排序模型 |
| `src/modules/catalog/gallery/client/use-gallery-filters.ts` | 管理 URL、modal background search、候选集与活跃筛选判断 |
| `src/modules/catalog/gallery/ui/VirtualizedCharacterGrid.tsx` | 测量列数、分行、虚拟化、首行骨架和 featured chrome |
| `src/modules/catalog/gallery/client/GalleryClient.tsx` | 组合上述模块，并把同一最终数组交给网格和 modal 序列 |

不要把这些职责重新合并到一个 `.filter(...).sort(...)`、组件 render 分支或卡片内部。

## 5. 稳定随机契约

### 5.1 生命周期

seed 保存于当前 `Document` 的非枚举 `Symbol.for('daoyuan.gallery.shuffle-seed')` 属性：

- 同一 document 的搜索、筛选、排序切换、resize、modal 打开/关闭和 Fast Refresh 模块副本都读取同一值；传统排序不消费 seed，但切回随机时继续使用原值。
- 完整刷新和新标签页创建新 `Document`，自然获得新 seed。
- 不使用 `localStorage` 或 `sessionStorage`，因为它们会跨刷新保留。
- 不使用模块级 `let`、组件 `useRef` 或 `useState` 作为事实源，因为模块替换和组件重挂载会缩短生命周期。

客户端使用 `crypto.getRandomValues()` 生成 seed。SSR 的 seed snapshot 是 `undefined`；服务端不能伪造一个稍后会与客户端不同的随机顺序。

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

本周 `ranked` 与服务端生成的每版本 Top 7 使用：

```text
weekCount 降序
→ realmSortWeight 升序（低境界在前，未知最后）
→ name.localeCompare(other, 'zh-CN') 升序
→ characterId 升序
```

`ranked` 在它之前增加搜索相关性；`discovery` 尾部使用 document seed 的稳定随机总序。上一周按当前版本全员为零时，服务端改用同一周榜规则从本周选出 Top 7；否则上一周的零赞仍是合法值，会继续按境界、中文名和 ID 补满实际一行。三种模式都先把 resolved Top N 注入第 0 行，再按 ID 从各自尾部去重。

## 7. 周榜加载、失败与重试

Gallery weekly consumer 在挂载和周边界校准时负责 `ensureWeeklyRanking()`；同一次 HTTP 响应的 v1/v2 body 与版本化 featured header 经过同一 `asOf` 校验后，原子发布本周全量排序依据和每版本 featured Top 状态，合法 header 优先。featured 元数据缺失或局部非法只让对应版本降级为 `unavailable`，不能污染已经完整验证的本周 Map。搜索、筛选、滚动和单卡挂载不能发起额外读取。在途周榜请求共享同一 Promise。

本周读取失败后的规则分两类：

- malformed/incomplete `200`、普通网络错误或超时：周榜进入 failed，移除骨架；`legacy` 保持传统顺序，`discovery` / `ranked` 稳定随机降级。不会后台自动重试，用户显式切换到周榜排序可以再次调用 `ensureWeeklyRanking()`。
- `429`、WAF `403`、`503` 或其他服务冷却：周榜 segment 不能绕过读取或服务 cooldown。只有 cooldown 到期后的新显式操作、重新挂载或完整页面加载才可能真正发出请求。

若本周完整 Map 成功、但当前版本 featured Top 不能完整验证，不能把它当成“上一周全零”：客户端从完整本周 Map 与当前候选集派生本周 Top N，`ranked` 每个 document / 自然周最多一次 toast“上周 Top N 暂不可用，已按本周排序”，`legacy` 与 `discovery` 静默降级。服务端的整条历史读取不可用时也直接产出来源为 `current` 的 ready Top N。已成功取得的同周历史 featured Top 在后台刷新失败时保留到周边界，不再次 toast。乐观点赞只更新逐人物反馈数字。POST 成功可在同周 `ready` 完整周榜基线上单调 patch 周榜 Map 并重算本周 ranked；若 featured 来源为 `current`，同样立即重算本周 Top N，来源为 `previous` 则保持历史快照不变。

人物 modal 打开时，Gallery 使用打开瞬间的周榜快照冻结背景排序与前后人物序列。期间较新的 weekly/full 快照仍可立即更新 modal 内徽标，但只能在 modal 关闭后原子应用到 Gallery 顺序，且不能改写滚动位置。

## 8. 响应式首行与 SSR

### 8.1 三阶段首绘

随机与周榜模式的首绘分为三个阶段，不能混写成一个同步状态：

1. **seed pending（SSR/hydration）**：服务端不知道 document seed，只输出首行骨架，不输出随机人物尾部。
2. **columns pending**：客户端已有 seed 后可以显示稳定随机尾部；网格尚未测得精确列数时继续显示响应式单行骨架。
3. **measured**：网格报告实际列数，骨架数量、人物分行和 Top N 全部使用 `min(列数, 7)` 的同一上限。

传统模式的尾部顺序不依赖随机 seed，因此 SSR 可以在热榜骨架之后直接输出确定的传统排序人物；周榜和列数 ready 后只把 Top N 从同一尾部抽出并注入第 0 行，不重排剩余人物。

未测量骨架当前渲染 8 个 inert placeholder。CSS 使用一条显式 row、`grid-auto-flow: column` 和隐式列，把超过当前可见列数的 placeholder 横向裁切；它们不会换成第二行，也不会退化成一张全宽巨型卡片。若未来 shell 最大列数超过 8，必须一起更新常量和 SSR 回归测试。

### 8.2 测量同源

网格从同一组 CSS token 读取：

- `--character-grid-card-min`
- `--character-grid-gap`
- `--character-card-body-height`
- `--featured-row-padding-block-start`
- `--featured-row-padding-block-end`

列数、卡片行高、骨架、人物 chunk 和 virtualizer estimate 不得各自维护不同断点或魔法数字。

ready 首行增加的纵向空间等于 `--featured-row-padding-block-start + --featured-row-padding-block-end`；virtualizer 直接读取并相加这两个真实 padding token，不维护可能漂移的派生总量 token，也不把 `--character-grid-gap` 重复计入。该变化属于周榜 ready 的一次原子切换；不能造成持续抖动、自动改写 `scrollY` 或与下一行书签重叠。virtualizer 必须：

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

modal 有两种不同 URL：

- **隐藏 RSC href/backgroundSearch**：使用 `/modal/{targetVersion}/characters/{name}` 或 `/modal/{targetVersion}/lore/{category}/{entry}`，并保留 `q / gender / world / realm / affiliation / favorites / sort=legacy|ranked`，供同一 Gallery 历史上下文中的 modal 和返回列表使用。背景版本不进入该 href，而由当前 document 的 parallel-slot 与 modal interaction state 持有。
- **可见 canonical displayPath**：人物或设定详情的规范 URL，不暴露 Gallery 的隐藏筛选和排序状态。

因此，从 Gallery 打开 modal 再关闭/后退会恢复 ranked 状态；刷新或复制 Gallery URL 也会保留。直接复制或刷新可见的 canonical 详情 URL 不承诺重建此前的 Gallery 排序上下文。

Gallery 隐藏 modal 由根级 `app/@modal/modal/[version]/**` 统一拥有，并对全部人物/Lore 目标各预渲染一次。不得把背景版本重新加入路径或静态参数，否则会恢复 `背景版本 × 目标` 的笛卡尔积。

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
pnpm --filter @daoyuan/wiki exec vitest run \
  src/modules/catalog/gallery/client/gallery-ordering.test.ts \
  src/modules/catalog/gallery/client/use-gallery-search-index.test.tsx \
  src/modules/catalog/gallery/client/character-search.test.ts \
  src/modules/catalog/gallery/client/filter-characters.test.ts \
  src/modules/catalog/gallery/client/document-shuffle-seed.test.ts \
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
pnpm validate:architecture-baselines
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
| modal 返回后顺序不同 | 网格与 modal sequence 是否仍共用 `ordering.characters`，hidden background search 是否保留非默认 sort，根级 parallel slot 是否仍保留原 Gallery |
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
