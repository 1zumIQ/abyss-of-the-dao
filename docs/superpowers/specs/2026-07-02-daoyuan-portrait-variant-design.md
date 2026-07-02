# 《道渊》人物立绘形态切换设计

## 背景

`v52` 源数据在 `MVU状态栏` 脚本中新增了 `charPortraitsFemale`，用于给一部分男角色提供女版立绘。当前站点生成数据仍是单主图 schema：

- `CharacterRecord.image`
- `CharacterRecord.imageThumb`
- `CharacterRecord.imageOg`
- 对应的 `imageSize` / `imageThumbSize` / `imageOgSize`

modal 和独立详情页通过 `characterImageFor(character, version)` 读取单图。为了支持男/女立绘切换，需要扩展 generated dataset、R2 图片同步 manifest、share payload、OG 渲染和客户端图片展示状态。

本设计来自产品讨论，核心取舍是：`portrait` 不是强校验业务参数，而是 best-effort 展示 hint。非法或不可用组合不返回 400，直接回退默认图，以保留现有静态页面和静态 intercepted modal 的渲染契约。

## 目标

1. 支持 `v52` 及之后版本中部分男角色的 `♂ / ♀` 立绘切换。
2. 切换控件只出现在有 female 变体的男角色上，放在人物图片左下角。
3. `portrait=male|female` 进入 URL、分享短链 payload 和 OG 渲染输入；分享落地页和 OG 图必须保留 female 状态。
4. `portrait` 使用 best-effort fallback：可用 female 时显示女版，不可用或非法时显示默认图。
5. 页面和 modal 的 Server Component 不读取 `searchParams`，尽量保持现有 SSG/static route 行为。
6. 独立详情页直开 `?portrait=female` 时避免出现“男图闪女图”的明显闪烁，同时尽快显示有效 portrait 的 thumb。
7. Gallery toolbar 提供一个全局持久 portrait 默认偏好开关，用于让 gallery 卡片、thumb 预览和打开的 modal 默认优先显示 female 变体。
8. Gallery 卡片、changelog 缩略图、上下一个角色预览不继承当前详情页内部的临时 portrait 覆盖；Gallery 卡片只跟随全局默认偏好。
9. 女版图片进入现有 R2/CDN 增量同步和 `portrait/thumb/og` 派生图流程。

## 非目标

- 不给女角色或未知性别角色设计男/女立绘切换。
- 不用 `portrait` 改写角色资料中的 `gender`、标题符号或筛选字段。
- 不让全局 portrait 默认偏好改变筛选条件、性别符号、人物资料或“重置筛选”的行为。
- 不把 `portrait` 作为强校验参数返回 400。
- 不让 Gallery 列表或 changelog 列表继承当前详情页内部的女版图临时覆盖。
- 不在大图预览层额外放置立绘切换控件。
- 不把 portrait 默认偏好加入迁移码或旧域名迁移 schema。
- 不自动把 v52 的 female 映射沿用到 v53+。每个版本只使用该版本源数据或 override 中明确存在的 female 映射。
- 不为了 portrait 状态把角色详情页或 intercepted modal 改成动态渲染。

## Portrait 模型

新增类型：

```ts
export type PortraitVariant = 'male' | 'female';
```

语义：

- 无 `portrait` 参数：默认男版图，即现有顶层 `image`。
- `portrait=male`：显式男版图，仍使用现有顶层 `image`。
- `portrait=female`：请求 female 变体；如果当前角色存在可用 female 图，则显示 female 图，否则回退顶层默认图。
- 其他值：按无参数处理或在客户端清理为当前有效状态。

`male` 是可被 URL 和分享显式保存的状态，但不需要单独图片字段。`female` 是额外可选变体。

## Gallery 默认偏好

Gallery toolbar 在 `toolbar-favorites-only` 左边增加一个单按钮 toggle：

- 图标随状态在 `♂`（默认男版）与 `♀`（女版）间切换：未按下显示 `♂`，按下显示 `♀`。切换时采用交叉旋转淡变动效（旧 glyph `rotate(120deg) scale(0.5) opacity:0`，新 glyph `rotate(0) scale(1) opacity:1`，`cubic-bezier(0.16,1,0.3,1)` ~300ms），同时颜色从暖金 `--gold-bright` 反差到冷玉 `--jade`，以暖↔冷色反差体现 switch 语义；无边框、无背景色。`prefers-reduced-motion` 下关闭旋转，仅保留 opacity 淡变。
- 未按下表示全局默认优先男版图。
- 按下并高亮表示全局默认优先 female 变体。
- 使用 `aria-pressed` 表达状态，`aria-label` / `title` 表达当前默认图偏好。
- 当前版本没有任何支持 female portrait 的人物时，按钮禁用并说明“当前版本暂无女版立绘”，但不清除已保存偏好。

这个偏好是图片展示默认值，不是筛选器：

- 不计入 active filter count。
- 点击“重置筛选”不改变该偏好。
- 不改变 `gender`、性别符号、资料字段、筛选结果或收藏过滤。
- 不参与迁移码或旧域名迁移。

持久化语义：

- 默认值为 `male`。
- 客户端用 localStorage 保存，例如 `daoyuan_character_gallery_portrait`。
- 客户端同步写一个普通 cookie，例如 `default-portrait`，用于后续可能的客户端初始值读取和跨刷新偏好保持。
- 不在静态 gallery / character Server Component page 中读取该 cookie，以免把静态 route 变成 request-time rendering。

作用范围：

- Gallery 卡片图片候选使用当前全局默认偏好。支持 female 的角色优先显示 female thumb / full fallback；不支持的角色无感回退默认图。
- Gallery 打开支持 female 的人物 modal 时，把全局默认偏好投射为当前人物的初始 portrait 状态。
- 当全局默认是 `female` 且目标人物支持 female 时，visible display path 使用 `?portrait=female`，分享 payload 和 OG 因而保留 female。
- 当全局默认是 `female` 但目标人物不支持 female 时，不写 `portrait=female`，直接回退默认图。
- modal 内已有的 `♂ / ♀` 切换只覆盖当前人物和当前 URL，不反写全局默认偏好。
- 直接访问独立详情页且 URL 没有 `portrait` 参数时，使用全局默认偏好决定初始图片；URL 中的显式 `portrait=male|female` 优先级高于全局默认偏好。

## 数据契约

默认男版字段保持不变，以兼容所有现有消费者：

```ts
interface CharacterRecord {
  image: string;
  imageSize?: CharacterImageSize;
  imageThumb?: string;
  imageThumbSize?: CharacterImageSize;
  imageOg?: string;
  imageOgSize?: CharacterImageSize;
  portraitVariants?: {
    female?: CharacterPortraitAsset;
  };
}

interface CharacterPortraitAsset {
  image: string;
  imageSize?: CharacterImageSize;
  imageThumb?: string;
  imageThumbSize?: CharacterImageSize;
  imageOg?: string;
  imageOgSize?: CharacterImageSize;
}
```

生成规则：

- `charPortraits` 继续生成顶层默认图。
- `charPortraitsFemale` 可选提取；不存在时视为没有 female 变体，不让构建失败。
- 只有 `v52` 及之后版本考虑 female 映射。
- 只有 `character.gender === '男'` 且源里存在该角色 female 图片时，生成 `portraitVariants.female`。
- female 映射不跨版本继承。

建议 domain helper：

```ts
function normalizePortraitVariant(value: unknown): PortraitVariant | undefined;

function characterPortraitAssetFor(
  character: CharacterRecord,
  variant: PortraitVariant | undefined,
): CharacterPortraitAsset;

function hasFemalePortraitVariant(character: CharacterRecord): boolean;
```

`characterPortraitAssetFor(character, 'female')` 在不可用时回退默认图，不抛错。

## 图片同步与 Manifest

女版原图进入现有 `sync-r2-images` 管线，继续生成：

- lossless/full portrait WebP
- thumb WebP
- OG JPEG

默认男版 R2 key 不变：

```text
characters/images/韩立.portrait.<hash>.webp
characters/images/韩立.thumb.<hash>.webp
characters/images/韩立.og.<hash>.jpg
```

female 变体沿用同一 R2 key 形状，不在 key 中增加 `female` 段；这是本功能的最终命名约定。female 与默认图的区分不靠 key 文本，而靠 source URL、内容 hash 和 manifest usage：

```text
characters/images/韩立.portrait.<hash>.webp
characters/images/韩立.thumb.<hash>.webp
characters/images/韩立.og.<hash>.jpg
```

如果男女源图不同，即使同属“韩立”，内容 hash 也不同，因此最终文件名仍不同；如果 source URL 和内容相同，则它们就是同一份可复用资产。

`data/image-assets.json` 仍以 source URL 作为 manifest entry key，方便增量去重。manifest 升级到 `schemaVersion: 3`，因为 `ImageAssetUsage` 增加了 portrait 语义。v3 写出的每个 usage 都应显式包含 `portraitVariant: "male" | "female"`，其中 `"male"` 表示默认顶层图片用途。同一 source URL 同时被默认图和 female 变体复用时，只上传一份资产，并让多个 usages 指向同一组 `portrait/thumb/og` 派生 URL。`usages` 增加变体信息，例如：

```json
{
  "version": "v52",
  "name": "韩立",
  "portraitVariant": "female"
}
```

旧 `schemaVersion: 2` manifest 只作为迁移输入兼容读取；读取 v2 时，没有 `portraitVariant` 的 usage 一律 normalize 为 `portraitVariant: "male"`，下一次写回必须输出 `schemaVersion: 3`。

usage 去重 key 必须从 `version + name` 扩展为 `version + name + normalizedPortraitVariant`，否则同一角色的 male/female usage 会互相覆盖。同步脚本的 `Total` / `Uploaded` / `Skipped` 仍按去重后的 source URL entry 计数；同一 source URL 的 male/female 多 usage 不应导致重复上传。

构建数据时不能仅用 source URL 全局命中后盲目写回顶层字段；必须先把 manifest usage normalize 到 v3 语义，再按 `version + name + portraitVariant` 找到对应 usage：

- normalized `portraitVariant: "male"` 时，写回顶层 `image/imageThumb/imageOg`。
- `portraitVariant: "female"` 时，写回 `portraitVariants.female`。
- 同一 manifest entry 可以同时服务这两类 usage，但生成数据必须保持角色字段语义分离。

生成数据的现有 `stats.imageCount` 语义保持不变：只统计拥有默认顶层 `image` 的角色数量，不因为 female 变体额外递增。如需观测 female 覆盖面，可以新增独立的 `stats.femalePortraitVariantCount`，但不能改变 `imageCount` 的历史含义。

## URL 行为

切换控件使用 `history.replaceState` 或 Next router replace 语义更新当前 URL，不新增浏览器历史记录。

- 点击 `♀`：写入 `portrait=female`。
- 点击 `♂`：写入 `portrait=male`。
- 普通无参数打开默认男版，不自动补 `portrait=male`。
- 客户端导航到不支持 female 的男角色时，如果当前状态是 `female`，显示默认图，并在 URL 中归一为 `portrait=male`。
- 客户端导航到女角色或未知性别角色时，隐藏控件并回退默认图；如果 URL 有显式 `portrait`，移除该参数。因为本设计放弃 400 校验，不需要服务端拒绝显式 `portrait`。
- 非法 `portrait` 值按无参数处理；用户触发切换后再写入当前有效的 `male/female` 状态。

Gallery 背景 search params 的保留规则需要更新：

- `portrait` 不应进入 Gallery background search。
- Gallery 页面自身的 URL 不因为全局 portrait 默认偏好增加 `portrait=female`。
- 从 Gallery 打开人物 modal 时，如果全局默认偏好为 `female` 且目标角色支持 female，则构造当前人物 display path 时加入 `portrait=female`；RSC href 仍不包含该参数。
- modal 内部 route display path 需要保留 `portrait`，用于当前人物资源状态。
- routed RSC href 仍应保持不带 `portrait` 的静态 modal 路径；只在 browser visible/display path 和 modal history state 中保留 `portrait`。
- `resolveScopedModalRoute` / `scheduleModalDisplayPath` / modal navigation session 的实现需要区分 `href` 与 `displayPath`：`href` 用于加载静态 route，`displayPath` 用于当前地址栏和 history。
- changelog scoped modal routes 也必须遵守同一拆分：`resolveChangelogModalRoute` 不能把当前 `portrait` 复制进 RSC `href`，但可以让 `displayPath` / history state 保留当前人物的 `portrait`。

## Modal UI

控件位置：

- 放在人物图片区域左下角。
- 桌面和移动端折叠/展开状态都跟随图片区域，不放进正文滚动内容。
- 当前角色无 female 变体时完全不显示，不显示禁用态。

视觉形式：

- 紧凑 segmented control。
- 仅显示 `♂` 和 `♀` 符号，不显示“男/女”文字。
- 当前项高亮。
- 使用现有 `c-character-modal__...` BEM 命名，例如：
  - `c-character-modal__portrait-toggle`
  - `c-character-modal__portrait-toggle-btn`
  - `c-character-modal__portrait-toggle-btn--active`

可访问性：

- 使用两个真实 `<button>`。
- `aria-label` 分别为“显示男版立绘”“显示女版立绘”。
- 当前按钮 `aria-pressed="true"`。
- Tab 可聚焦，Enter/Space 可切换。

Gallery toolbar 的全局默认偏好按钮使用单个真实 `<button>`：

- 图标为 `⚧`。
- `aria-pressed="true"` 表示默认优先 female。
- disabled 表示当前版本没有可用 female portrait，但保存的偏好不被重置。
- 该按钮放在 favorites-only 按钮左侧，不进入 mobile filter sheet 的筛选表单，也不计入 active filter count。

CSS 单位：

- 遵守本仓库 responsive CSS unit standard。
- 移动端布局宽高、间距、定位使用 `rem`、`%`、`dvh`、`vw` 等响应式单位，不新增硬编码 mobile `px` 控制。

## 独立详情页

独立详情页也支持 `portrait` hint，但不能在 Server Component page 中读取 `searchParams`，否则会让 route 动态化。

实现方向：

1. 服务端仍渲染静态详情页和默认图数据，不在 Server Component page 读取 `searchParams`。
2. 图片区域由一个小型 thumb-first client portrait island 接管 portrait 状态。
3. 该 island 不能在服务端或 hydration 首帧输出与服务器 HTML 不同的具体图片；否则会产生 hydration mismatch。
4. 对可切换 portrait 的角色，SSR 与首次 hydration render 输出同一个稳定 media frame。这个 frame 可以有中性背景或低信息量 blur shell，但在 URL 可能请求 female 时，不能先露出默认男版 `image` 或 `imageThumb`。
5. 为了最快显示 thumb，静态 HTML 应把默认图和 female 变体的 thumb/full URL、尺寸作为普通 props/data 提供给 client island。mount 后立即用 `window.location.search` 或 Suspense-wrapped `useSearchParams` 计算有效 portrait，第一张可见的具体图片必须是有效 asset 的 `imageThumb`，不是 full 图。
6. 如果需要进一步缩短 blank/shell 时间，可以在 island 内使用很小的 pre-hydration URL guard：只在浏览器读取 `window.location.search`，选择有效 `imageThumb`，并把它写入 island 的 data attribute 或受控 img 占位。该 guard 不能让 page 变动态；若会改动 React 将接管的 DOM，必须使用 `suppressHydrationWarning` 或等价策略避免 hydration 警告。
7. full portrait 只在有效 thumb 可见或解码后再替换；female full 加载失败时回退默认图。不能出现 `portrait=female` 先显示男版 thumb/full、再切 female 的可见闪烁。
8. media aspect、初始高度、blur/thumb 尺寸和图片 state key 都必须来自有效 portrait asset：优先 `imageThumbSize`，缺失时用同一 asset 的 `imageSize`，再缺失才回退默认图尺寸。
9. 如果使用 `useSearchParams`，必须将读取 search params 的 client 子树包在 `<Suspense>` 中，并提供与 SSR 一致的 fallback；否则静态生产构建会触发 missing Suspense boundary 风险。
10. 如果 URL 是 `portrait=female` 且角色有 female 变体，mount 后显示 female thumb，然后显示 female full；否则显示默认 thumb/full。
11. 如果 URL 没有显式 `portrait`，mount 后读取全局默认偏好；偏好为 female 且角色支持 female 时，按 female thumb-first 规则显示。
12. modal 本身已经是 client shell，切换不需要额外 SSR 防闪处理，但也应使用同一 portrait helper、thumb-first 加载顺序和有效尺寸规则保持行为一致。

普通独立详情页 metadata 和默认 OG 仍按默认图生成。female OG 由 share 或 `/api/og` 专用入口处理。

## Share 与 OG

分享 payload 增加可选字段：

```ts
portrait?: PortraitVariant;
```

规则：

- 当前为 `portrait=female` 时，短链 payload 必须存 `portrait: "female"`。
- 当前为显式 `portrait=male` 时，短链 payload 存 `portrait: "male"`。
- 当前为无参数默认男版时，不强制写 `portrait`。
- 片段分享和普通分享都必须保留 portrait 状态。
- direct share URL 使用同名 `portrait` 参数。

`ShareButton` 需要接收当前 portrait 状态，并传给 `createShareAction`。

分享落地页初始化：

- direct share 和短链 share 都需要在解析 payload/query 时保留 normalized `portrait`。
- share landing 打开 modal 时，必须先根据 stored/direct `portrait` 解析有效 portrait asset，再把当前 portrait、有效 `initialImageSize`、有效 thumb/full URL 和图片 state key 传给 modal。
- `portrait=female` 且 female 可用时，share landing 的第一张具体可见图片应是 female thumb，modal 尺寸也应按 female 的 `imageThumbSize` / `imageSize` 初始化，不能先按默认男图尺寸布局再跳到女图。
- `portrait=female` 但 female 不可用时，按 best-effort fallback 使用默认图和默认尺寸；这不是错误状态。

OG 渲染：

- `portrait=female` 且存在 female OG 图时，使用 `portraitVariants.female.imageOg`。
- 如果 female OG 缺失但 female full 图可用，按现有 OG fallback 规则处理。
- 不可用或非法 portrait 值回退默认 `imageOg` / 默认图。
- `portrait=male` 和无参数男版使用同一默认 OG 图。
- 短链 `/api/og?share=<id>` 从 stored payload 读取 portrait。
- direct `/api/og?name=...&version=...&portrait=female` best-effort 使用女版。
- OG cache key / direct share URL 的输入必须包含 normalized `portrait`；用户分享 female 状态时，生成的预览图不能静默落回默认男版，除非该角色没有可用 female asset。

## Navigation 语义

当前 portrait 状态是当前人物详情资源状态，不是全局偏好。

- 在同一支持 female 的男角色中，点击 `♂ / ♀` 只替换当前 URL，不新增历史。
- 上/下一个角色导航不让 Gallery/changelog 缩略图变化。
- 从支持 female 的角色切到不支持 female 的男角色，当前 modal 应显示默认图、隐藏 female 控件，并把 URL 归一为 `portrait=male`。
- 从支持 female 的角色切到女角色或未知性别角色，当前 modal 应显示默认图、隐藏控件，并移除 URL 中的 `portrait`。
- 切换详情版本到 v49-v51 时，不显示控件并回退默认图。
- 切回 v52 后不自动恢复隐藏的 female 状态，除非 URL 或当前状态仍明确是 `portrait=female` 且目标角色支持 female；如果之前已归一为 `portrait=male` 或移除参数，则保持默认图。
- modal 关闭和返回历史继续遵守现有 modal navigation / share closeToPath 规则。

## 测试计划

数据与构建：

- `scripts/build-data.test.ts`
  - 提取 `charPortraitsFemale`。
  - 缺少 `charPortraitsFemale` 时不报错。
  - female 变体只生成到 v52+ 且男角色有映射时。
  - `portraitVariants.female` 包含 portrait/thumb/og URL 和尺寸。
  - `stats.imageCount` 继续只统计默认顶层图片，不因 female 变体递增。
- `scripts/sync-r2-images.test.ts`
  - female 变体 R2 key 不包含 `.female.`，最终约定仍是 `姓名.portrait.<hash>.webp` / `姓名.thumb.<hash>.webp` / `姓名.og.<hash>.jpg`。
  - 男女源图不同时依靠 hash 生成不同文件名；男女 source URL 相同时只上传一份资产。
  - manifest 升级到 `schemaVersion: 3`；新写出的 usages 必须显式包含 `portraitVariant: "male"` 或 `"female"`。
  - 读取旧 `schemaVersion: 2` manifest 时，缺省 `portraitVariant` 的 usage normalize 为 `"male"`，写回后变成 v3。
  - 同一 source URL 只上传一份资产。
  - manifest usages 能表达 `portraitVariant: "female"`。
  - 同一 source URL 同时有 male/female usages 时，两个 usage 复用同一组派生 URL。
  - usage 去重包含 normalized `portraitVariant`，同一 `version/name` 的 male/female usage 不互相覆盖。

Domain：

- `src/domain/character.test.ts`
  - `normalizePortraitVariant` 接受 `male/female`。
  - 非法值 undefined。
  - female 不可用时 `characterPortraitAssetFor` 回退默认图。
  - `hasFemalePortraitVariant` 只对存在有效 female asset 的角色为 true。

Share / OG：

- `src/domain/share.ts` 相关测试
  - share payload normalize 保留 `portrait`.
  - 非法 portrait 不进入 payload。
- `src/app/actions/share.ts` 相关测试
  - 短链 payload 存储 portrait。
- `src/server/share-store.test.ts`
  - stored payload 解析保留 portrait。
- `src/server/share-landing.test.ts` / `share-resolution.test.ts`
  - direct/short share landing 传递 portrait。
  - `portrait=female` share landing 使用 female asset 的 thumb/full URL、`initialImageSize` 和图片 state key。
- `src/server/og-route.test.ts`
  - direct 和 short share 的 female OG best-effort 生效。
  - 不支持 female 时回退默认 OG。
  - female share 生成的 OG 输入包含 normalized `portrait`，不会因为 share/OG cache key 缺失 portrait 而落回默认图。

UI：

- `src/components/UserPreferencesProvider.test.tsx`
  - portrait 默认偏好默认是 male。
  - 保存 female/male 时同步 localStorage 和 cookie。
  - 非法 stored portrait 回退 male。
- `src/components/GalleryClient.test.tsx`
  - toolbar `♂/♀` 切换按钮在 favorites-only 左边，默认显示 `♂`，激活后显示 `♀`。
  - 按钮切换全局 portrait 默认偏好，但不改变 active filter count、不参与 reset filters。
  - 当前版本没有 female portrait 时按钮禁用但保留偏好。
  - 全局 female 默认让支持角色的 Gallery 卡片使用 female thumb，并让不支持角色回退默认图。
  - Gallery URL 不因切换全局偏好写入 `portrait`。
  - 从 Gallery 打开支持角色 modal 时，visible display path / share 状态保留 `portrait=female`。
- `src/components/CharacterCard.test.tsx`
  - `portraitVariant="female"` 时使用 female thumb / full fallback。
  - 不支持 female 的角色在 female 默认下回退默认图。
- `src/components/CharacterDetailContent.test.tsx`
  - 有 female 变体时显示 `♂ / ♀` 控件。
  - 无 female 变体时不显示控件。
  - 点击切换使用 replace 更新 `portrait` 参数。
  - 标题性别符号和 InfoGrid 性别不随 portrait 改变。
- `src/components/CharacterModalShell.test.tsx`
  - modal 当前 portrait 状态传给图片、share、preview。
  - modal 初始布局、thumb 和 full 图都使用当前有效 portrait asset。
  - 切换人物/版本时 portrait 状态按规则 fallback。
- 独立详情页组件测试
  - `?portrait=female` mount 后先显示女版 thumb，再显示女版 full。
  - 无 URL portrait 且全局默认为 female 时，支持角色先显示女版 thumb。
  - SSR 与首次 hydration render 使用同一个稳定 media frame，避免 hydration mismatch。
  - `?portrait=female` 可用时，女版 thumb 出现前不显示默认男版 thumb/full。
  - 如果使用 `useSearchParams`，相关 client 子树有 Suspense fallback。

路由静态契约：

- `src/app/modal-routing.test.ts`
  - character modal route 和 standalone character route 不直接读取 `searchParams`。
  - 不引入 request-time portrait 校验到 page 层。
  - Gallery 和 changelog modal 的 RSC `href` 都不包含 `portrait`；visible `displayPath` / history state 可以保留 `portrait`。

验证命令：

```bash
pnpm build:data
pnpm test --runInBand
pnpm exec tsc -b --pretty false
pnpm lint
pnpm build
```

浏览器烟测：

1. 打开 `/v52`，进入有 female 变体的男角色 modal。
2. 确认图片左下角出现 `♂ / ♀`。
3. 点击 `♀`，确认图片切到女版，URL 写入 `portrait=female`，浏览器后退不在男女图之间跳转。
4. 点击 `♂`，确认图片回默认图，URL 写入 `portrait=male`。
5. 复制分享，打开短链，确认 modal 初始显示对应 portrait。
6. 直开 `/v52/characters/<name>?portrait=female`，确认没有明显男图闪女图，并且第一张具体可见图片是 female thumb。
7. 切到 v51 或无 female 角色，确认控件消失且默认图稳定。
8. Gallery/changelog 缩略图不受当前 portrait 状态影响。
9. 分享 female 状态，确认短链落地页和 OG 预览都保留 female。

## 风险与处理

- 风险：为了服务端校验 `portrait` 读取 `searchParams`，破坏静态路由。
  - 处理：`portrait` 明确定义为 best-effort hint，不做 page 层 400 校验。
- 风险：独立详情页 female 直开出现男图闪烁。
  - 处理：可切换角色的图片区域使用 thumb-first hydration-safe portrait island；SSR 和首次 hydration render 输出同一稳定 media frame，首个具体图片使用有效 portrait 的 thumb，不先显示默认男图。
- 风险：manifest 以 source URL 去重后，一个 source URL 多用途导致生成数据找错变体。
  - 处理：manifest 升级为 `schemaVersion: 3`，`usages` 明确记录 `version/name/portraitVariant`，生成数据按 usage 反查；旧 v2 manifest 仅作为迁移输入读取，缺省 usage 归一为 male/default。
- 风险：modal route helpers 清理 query 导致 `portrait` 丢失，或者把 `portrait` 带进 RSC href 破坏静态 route。
  - 处理：明确区分静态 `href` 与可见 `displayPath`；`portrait` 只进入 display path / history state，不进入 Gallery background search 或静态 RSC href。
- 风险：按钮遮挡移动端图片或影响大图预览。
  - 处理：控件只在 modal 图片左下角，使用响应式单位；预览层不显示控件。
- 风险：share 与 OG 忘记携带 portrait，用户分享女版后落回默认图。
  - 处理：把 `portrait` 加入 share payload normalization、action、store、landing、OG 路由的完整测试链。
