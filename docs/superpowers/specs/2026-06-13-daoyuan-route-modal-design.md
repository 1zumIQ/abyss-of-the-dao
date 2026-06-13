# 《道渊》根级路由 Modal 设计

## 背景

项目已经迁到 Next.js App Router，并有这些稳定契约：

- `src/app/[version]/page.tsx` 渲染版本图库。
- `src/app/[version]/characters/[name]/page.tsx` 渲染人物详情资源路径。
- `src/server/character-data.ts` 和 `src/gen/datasets` 是运行时展示数据边界。
- 分享、OG、版本字段、`+` 解码、预览域名和移动端 modal 布局都有既有行为约束。

当前 `GalleryClient` 仍然负责打开人物 modal、手写 `window.history.pushState`、根据 pathname 反推选中人物、处理跨版本 modal 数据加载。这个模型已经能工作，但路由语义和 UI 状态耦合较重。目标是改成 Next.js 官方 Intercepting Routes + Parallel Routes 模式，让人物详情 URL 成为人物资源的唯一表达，同时保留 Gallery 背景上下文。

## 目标

1. 使用根级 `@modal` parallel slot 实现路由级人物详情 modal。
2. 直接打开或刷新 `/v51/characters/林若悠` 时显示独立人物详情页。
3. 从 Gallery 软导航到 `/v49/characters/林若悠` 时，背景 Gallery 保持当前版本，`@modal` 渲染目标版本人物。
4. 保持分享行为不变：短链和 direct share 最终都打开人物详情 modal，并保留分享高亮、分享文案、`rev` 和版本语义。
5. 移除 `GalleryClient` 中的手写 modal route 状态同步、跨版本 modal fetch 和 modal 渲染职责。
6. 将人物详情内容抽成可复用组件，供独立详情页和 modal 共用。
7. 保持 defaultVersion/localStorage 作为客户端偏好；`[version]` 是可链接资源路径，不是唯一主页状态来源。

## 非目标

- 不改变人物数据生成、版本数据源、OG 图片生成和 share API 的业务契约。
- 不把筛选状态编码进人物详情 URL。
- 不要求 direct share 隐藏 `fragment` 或 `message`；当前 direct share 长链接暴露这些参数的行为保持不变。
- 不让无效版本静默降级到最新版本。

## 官方路由模型

Next.js 官方建议用 Intercepting Routes 和 Parallel Routes 实现可深链 modal。关键约束是：

- `@modal` 是 slot，不是 URL segment。
- `(.)`、`(..)` 等拦截匹配按 route segment 计算，不按文件系统层级计算。
- 软导航可以在当前 layout 中拦截并渲染 modal；直接访问同一 URL 时走目标页面。
- parallel slot 需要 `default.tsx` 或 catch-all 来避免客户端导航后残留旧 slot 内容。

本设计采用根级 slot，避免把 modal slot 绑死在某个 Gallery 版本下面。

## 路由结构

目标结构：

```text
src/app/layout.tsx
src/app/@modal/default.tsx
src/app/@modal/[...catchAll]/page.tsx
src/app/@modal/(.)[version]/characters/[name]/page.tsx
src/app/@modal/(.)[version]/characters/[name]/loading.tsx

src/app/page.tsx
src/app/[version]/page.tsx
src/app/[version]/loading.tsx
src/app/[version]/not-found.tsx
src/app/[version]/characters/[name]/page.tsx
src/app/[version]/characters/[name]/loading.tsx
src/app/[version]/characters/[name]/not-found.tsx
```

`src/app/layout.tsx` 改为接收 `modal`：

```tsx
export default function RootLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>
        <UserPreferencesProvider>
          {children}
          {modal}
        </UserPreferencesProvider>
      </body>
    </html>
  );
}
```

`UserPreferencesProvider` 是客户端 provider，用于让 Gallery 和根级 modal 共享收藏、defaultVersion 等浏览器偏好。根 layout 仍然是 Server Component，只嵌入这个小的 Client Provider。

`src/app/@modal/default.tsx` 返回 `null`。

`src/app/@modal/[...catchAll]/page.tsx` 返回 `null`，防止从 modal 导航到非 modal 路径后旧 modal 残留。

`src/app/@modal/(.)[version]/characters/[name]/page.tsx` 是人物 modal route。它服务端读取 URL 中的 `version/name/searchParams`，渲染客户端 `CharacterModalShell`。

`src/app/[version]/characters/[name]/page.tsx` 是独立人物详情页。它不再渲染 `GalleryClient initialSelectedName`，而是渲染独立详情页组件并继续生成 metadata、canonical 和 OG。

## `[version]` 的语义

`/[version]` 是可链接的 Gallery 资源路径，也是服务端无法读取 localStorage 时的默认入口。它不取代客户端 defaultVersion。

- 用户从根 `/` 进入时，服务端可以继续 redirect 到当前默认 concrete version，例如 `/v51`。
- 用户在 Gallery 内切换版本时，`GalleryClient` 仍可以更新 defaultVersion/localStorage，并导航到 `/<version>`。
- 分享打开的 modal 版本不写入 defaultVersion/localStorage。
- `/v51` 背景可以打开 `/v49/characters/林若悠` modal；这不是版本冲突，而是背景视图和人物资源的正常分离。

## 分享流程

分享行为不允许改变。迁移后短链和 direct share 仍必须最终打开人物详情 modal，并保留当前分享高亮能力。

### 短链

```text
/share/:id
  -> HTML/redirect 到默认 Gallery: /v51?share=<id>
  -> Gallery 挂载 ShareLandingController
  -> GET /api/share?id=<id>&format=json
  -> 得到 { name, version, fragment, message, rev }
  -> window.history.replaceState(null, '', '/v51') 同步清理背景 URL 中的入口 query
  -> router.push('/<version>/characters/<canonicalName>?share=<id>')
  -> 根 @modal 拦截软导航，打开人物详情 modal
  -> modal route 用 share=<id> 读取分享上下文并渲染高亮
```

短链不把 `fragment` 或 `message` 展开到最终 URL。modal route 可以按 `share=<id>` 读取同一个 share payload，得到 `fragment/message/rev/version`。如果 share 已过期，Gallery 显示当前过期提示，不导航到人物 modal。

同步 `replaceState` 再 `router.push` 是硬性流程：背景历史项先清理成 `/v51`，再新增人物 modal 历史项。这样关闭 modal 的 `router.back()` 会回到干净 Gallery，而不是回到 `/v51?share=<id>` 并再次触发分享。

这里不能连续同步调用 `router.replace('/v51')` 和 `router.push(modalPath)`。App Router 的 `useRouter` 导航是 React transition 状态更新，连续 replace/push 可能被 batching 合并或丢弃 replace，导致背景历史仍带分享入口 query。`ShareLandingController` 必须用原生 Browser History API 同步改写当前历史项，再用 Next router 触发软导航：

```ts
window.history.replaceState(null, '', cleanBackgroundPath);
router.push(characterModalPath);
```

### Direct Share

```text
/v51?name=林若悠&version=v49&fragment=...&message=...&rev=2
  -> Gallery 挂载 ShareLandingController
  -> 解析 direct share query
  -> window.history.replaceState(null, '', '/v51') 同步清理背景 URL
  -> router.push('/v49/characters/林若悠?fragment=...&message=...&rev=2')
  -> 根 @modal 拦截软导航，打开 v49 人物详情 modal
  -> 背景 Gallery 保持 v51，不写 localStorage
```

Direct share 继续保留 `fragment/message/rev` query，因为这是当前长链接能力的一部分。`URLSearchParams.get()` 已经返回解码后的值，不能再次把 `+` 当空格处理。

### 分享上下文传递

`ShareLandingController` 只负责从入口 query 导航到人物资源 URL。真正的分享高亮由 modal route 根据 `searchParams` 构造 `shareLanding`：

- `share=<id>`：服务端读取 share payload。
- `fragment/message/rev`：按 direct share 参数构造 payload。
- 参数缺失：按普通人物 modal 渲染。
- 版本非法、人物缺失、短链过期：沿用当前错误提示和无效输入处理，不静默回退到最新版本。

## 组件边界

### GalleryClient

`GalleryClient` 保留：

- 搜索、筛选、收藏显示、页面版本选择。
- 版本选择导航到 `/<nextVersion>` 并更新 defaultVersion/localStorage。
- 人物卡片点击导航到 `characterPath(pageVersion, name)`。
- 渲染 `ShareLandingController`。

`GalleryClient` 移除：

- `selected` 和 `modalDataState`。
- `loadModalCharacterByName`。
- `window.history.pushState` 和 modal route sessionStorage TTL。
- `usePathname` 反推 selected modal。
- `CharacterModal` 和 `ModalVersionState` 渲染。

### ShareLandingController

新增轻量客户端组件，挂在 Gallery 页面中：

- 读取当前 Gallery URL 的分享入口参数。
- 请求短链 JSON 或解析 direct share。
- 校验版本和人物名，必要时先解析 canonical name。
- 先 `window.history.replaceState(null, '', cleanBackgroundPath)`，再 `router.push(characterModalPath)`。
- 不在同一个 effect 中连续调用 `router.replace` 和 `router.push`。
- 在 StrictMode 下避免重复导航。
- 不写 defaultVersion/localStorage。

### UserPreferencesProvider

新增根级客户端 provider，提供：

- favorite names。
- toggle favorite。
- defaultVersion 读取和写入。

Gallery 和 modal 都通过 provider 读取收藏状态，避免根级 `@modal` 因为不在 `GalleryClient` 子树内而丢失收藏能力。筛选状态不进入 provider。

### CharacterDetailContent

从现有 `CharacterModal` 中抽出纯人物详情内容：

- 图片和图片比例变量。
- 名称、身份、境界、势力、设定文本。
- markdown 渲染、分享高亮、人物名称链接。
- 分享按钮和收藏按钮。
- 版本 tag 和版本选择入口。

它不负责：

- backdrop。
- `aria-modal`。
- body scroll lock。
- 焦点陷阱。
- portal。
- 关闭 modal。

### CharacterModalShell

客户端 modal 外壳，负责：

- 遮罩、焦点管理、Escape、点击遮罩关闭。
- body scroll lock。
- 移动端展开/折叠和图片交互。
- 记录当前 modal session 的 `backgroundGalleryPath` 和 modal 内人物历史层级。
- 关闭控件、Escape 和点击遮罩关闭的是整个 modal，不是返回上一角色。
- 当前 modal session 只有一层且上一条历史可确认是背景 Gallery 时，关闭使用 `router.back()`。
- 当前 modal session 有多层人物历史时，关闭应一次性退回背景 Gallery，例如按记录层级使用 `window.history.go(-modalDepth)`；无法确认时 fallback 到 `router.replace(backgroundGalleryPath)`。

`backgroundGalleryPath` 可以由 `ShareLandingController` 在 sessionStorage 中记录，也可以从当前 provider/defaultVersion 推导。普通从 Gallery 点击打开的 modal 应优先依赖浏览器历史。

### StandaloneCharacterPage

独立详情页使用 `CharacterDetailContent`，但不使用 modal 外壳。它需要有自己的页面布局和返回 Gallery 的链接，返回目标优先为同版本 Gallery `/<version>`。

## 数据读取

Gallery 页继续使用 `getVersionDataset(version)` 读取完整版本数据。

Modal route 和独立详情页不依赖背景 Gallery 数据。它们从 URL 中的 `version/name` 读取：

- 当前人物完整记录。
- 当前版本人物索引，用于上一/下一和人物名称链接。
- alias resolution，用于 canonical redirect。
- share payload 或 direct share payload。

为避免每次 modal 都加载完整版本数据，新增或强化 server helper：

```ts
type CharacterDetailRouteData = {
  version: VersionKey;
  character: CharacterRecord;
  charactersForNavigation: Array<{ id: number; name: string; aliases: string[] }>;
  canonicalName: string;
  matchedBy: 'name' | 'alias';
};
```

该 helper 可以基于 `loadDatasetIndex(version)` 和单个 `loadDatasetCharacter(version, id)` 实现。只有 Gallery 页需要完整 `CharacterData`。

## Modal 内导航

所有 modal 内导航都改为 route-first：

- 版本切换：`router.push(characterPath(nextVersion, currentName))`，用户主动切换后清掉分享上下文。
- 人物名称链接：`router.push(characterPath(currentVersion, linkedCanonicalName))`，普通人物跳转清掉分享上下文。
- 上一/下一：基于当前 modal route 的同版本索引导航，不读取背景 Gallery 的筛选结果。
- 左上角返回上一角色：只在 modal 内人物层级存在时返回上一人物。
- 关闭：回到背景 Gallery；没有可用背景时 fallback 到 `/<defaultVersion>` 或记录的 background path。

筛选结果只影响背景 Gallery 列表，不影响 modal 内上一/下一。这避免把复杂筛选状态塞进 URL，也让 modal route 可以独立渲染。

### 上一/下一规则

上一/下一必须只依赖当前 modal route 的 `version` 和服务端返回的 `charactersForNavigation`：

- 导航列表按当前版本数据源的稳定人物顺序排列，通常是 `src/gen/datasets/<version>/index.json` 的顺序。
- 当前人物先通过 canonical name 或 id 定位到该列表中的唯一项；alias 只参与解析，不作为列表项。
- `下一` 从当前索引加一，`上一` 从当前索引减一。
- 列表循环导航：最后一个人物的 `下一` 指向第一个人物，第一个人物的 `上一` 指向最后一个人物。
- 列表长度小于等于 1，或当前人物无法定位时，上一/下一按钮、键盘方向键和移动端 swipe 都禁用。
- 导航目标必须使用 canonical name 构造 `characterPath(currentVersion, target.name)`，不能保留 alias URL。
- 上一/下一属于主动浏览，会清掉 `share`、`fragment`、`message`、`rev`，目标 URL 不继承分享 query。
- 上一/下一不读取背景 Gallery 的搜索、筛选、收藏、滚动位置，也不受背景版本影响。
- 桌面按钮、移动端覆盖按钮、键盘方向键和 swipe 必须共用同一套索引计算，不能各自实现不同边界规则。

### 人物链接、alias 和上一级返回

正文中的人物名链接和 alias 链接都属于 modal 内层级导航，但规则和上一/下一不同：

- 点击正文人物名或 alias 时，先在当前版本人物索引中解析到 canonical target，再 `router.push(characterPath(currentVersion, canonicalTarget.name))`。
- 内部链接不得故意 push alias URL 再依赖 route redirect；canonical 化必须发生在 push 前。
- 这类跳转会新增一个 modal 内人物历史层级，并显示左上角 `返回上一角色` 控件。
- 左上角 `返回上一角色` 只返回 modal 内上一级人物，不关闭 modal，也不回到背景 Gallery。
- 当可以确认浏览器上一条历史就是同一 modal session 的上一人物时，左上角返回调用 `router.back()`。
- 如果上一层路径由组件记录但浏览器历史不可确认，左上角返回 fallback 为 `router.replace(previousModalPath)`，避免误退到背景 Gallery 或站外页面。
- 直接访问、刷新或外部进入 alias URL 时，route 层 redirect 到 canonical URL；由于没有 modal 内上一级，左上角 `返回上一角色` 不显示。
- 用户通过正文 alias 从 A 跳到 B 后，URL 应为 B 的 canonical path；点击左上角返回后回到 A 的 canonical modal path，并保持背景 Gallery 不变。

分享上下文只在分享场景内保留：

- 初始短链或 direct share 打开的 modal 必须保留分享高亮、分享文案和 `rev`。
- 用户主动切换版本、上一/下一人物或点击正文中的其他人物链接时，清掉 `share`、`fragment`、`message`、`rev`，回到普通人物 modal。
- 用户没有离开初始分享人物时，继续使用现有分享高亮逻辑。

## 错误处理

- 独立详情页：无效版本、缺失人物、无法解析 alias 时使用 `notFound()`。
- Modal route：无效版本或缺失人物时渲染 modal 内 unavailable/error 状态，背景 Gallery 不消失。
- Alias URL：modal route 和独立详情页都 redirect 到 canonical `characterPath(version, canonicalName)`。
- 短链过期：Gallery 保持当前页面，显示当前过期 toast，不导航。
- Direct share 无效版本：不静默降级；保持当前无效输入处理和测试语义。
- Share payload 中版本缺失：继续使用既有 legacy share version 规则。

## 样式约束

复用现有 BEM 风格和 `c-` / `l-` 命名。新增 class 不使用 Tailwind utility 冲突名称。

移动端 modal 布局继续遵守 AGENTS.md 响应式单位标准：

- 不新增移动端宽高控制用硬编码 `px`。
- modal 高度边界优先使用 `dvh`。
- 宽度、padding、gap、border、icon sizing 使用 `%`、`vw`、`rem`、`clamp()` 等响应式单位。
- 保持 `docs/superpowers/specs/2026-06-12-daoyuan-mobile-modal-layout-requirements.md` 中的宽度稳定要求。

## 测试策略

先写回归，再迁实现。

### 单元和组件测试

- `ShareLandingController`：
  - `/v51?share=<id>` 先用 `window.history.replaceState(null, '', '/v51')` 同步清理背景 URL，再 push 到 `/<payload.version>/characters/<name>?share=<id>`。
  - direct share 先用 `window.history.replaceState(null, '', '/v51')` 同步清理背景 URL，再 push 到 `/<query.version>/characters/<name>?fragment=...&message=...&rev=...`。
  - 不在同一轮 effect 中连续调用 `router.replace` 和 `router.push`。
  - 不写 defaultVersion/localStorage。
  - StrictMode 下不重复导航。
  - `C++`、`A+B` 不被二次解码破坏。

- `GalleryClient`：
  - 点击人物卡片只触发 route navigation。
  - 不再渲染 modal。
  - 页面版本选择仍更新 defaultVersion 并导航到版本 Gallery。

- `CharacterModalShell`：
  - 渲染 `aria-modal`、焦点陷阱、Escape、遮罩关闭。
  - 首层 modal 关闭调用 `router.back()` 回到背景 Gallery；多层 modal 人物历史关闭按记录层级一次性回到背景 Gallery。
  - 无法确认可回退背景时，关闭 fallback 到 `router.replace(backgroundGalleryPath)`。
  - 版本切换、上一/下一和人物链接使用 `router.push`。
  - 上一/下一按当前版本完整索引循环导航，列表长度小于等于 1 时禁用。
  - 正文 alias 跳转前解析 canonical path，左上角返回只返回 modal 内上一人物。

- `StandaloneCharacterPage`：
  - 直接渲染人物详情内容。
  - metadata、canonical、OG URL 保持现有语义。

- Server route helpers：
  - canonical name 解析。
  - alias redirect。
  - 缺失人物和无效版本处理。
  - modal data helper 只加载 index 和目标人物，不回到旧客户端 dataset fetch。

### 集成和浏览器验证

本地验证优先使用 AGENTS.md 要求：先检查 `3000` 是否已有本项目服务；没有则用 `vercel dev --listen 3000` 或项目可用命令启动。

验收场景：

1. `/v51` 点击林若悠，URL 变为 `/v51/characters/林若悠`，显示 modal。
2. 刷新 `/v51/characters/林若悠`，显示独立详情页，不显示 Gallery 背景 modal。
3. `/v51?name=林若悠&version=v49&fragment=...` 最终显示 v49 modal，背景 Gallery 保持 v51。
4. `/share/:id` 最终显示人物 modal，短链 fragment 高亮仍存在，最终 URL 不展开 fragment。
5. modal 内切换到 `5.0`，URL 和内容都变为 `/v50/characters/<name>`。
6. modal 内上一/下一按当前版本完整索引循环导航，不受背景筛选影响，并清掉分享 query。
7. modal 内正文 alias 链接跳到 canonical 目标人物后，左上角返回回到上一级 canonical modal URL，不关闭 modal。
8. 首层 modal 中浏览器后退关闭 modal，回到干净背景 Gallery。
9. 移动端 `390x844` 下 modal 宽度稳定，不因角色图片比例跳变。
10. Network 中没有旧 `/data/v*.json` 客户端请求。

## 风险与缓解

- 根级 `@modal` 不在 `GalleryClient` 子树中，不能直接拿 Gallery state。通过 `UserPreferencesProvider` 共享收藏和 defaultVersion，筛选状态明确不共享。
- 分享入口如果只用 `replace`，关闭 modal 可能离开站点。通过 `window.history.replaceState(null, '', cleanBackgroundPath)` 再 `router.push(modalPath)` 保留可回退的背景历史。
- 分享入口如果连续调用 `router.replace` 和 `router.push`，App Router transition 可能丢掉 replace。背景 URL 清理必须用同步 Browser History API 完成。
- modal 内正文 alias 导航和关闭 modal 都会使用浏览器历史。需要记录 modal 内人物层级，确保左上角返回只退到上一人物，关闭操作仍回到背景 Gallery。
- 短链 payload 可能被 Gallery 和 modal route 各读取一次。先接受这点，用现有 share store 缓存和轻量 JSON 控制风险；需要时再加客户端传递优化。
- Jest 难以完全模拟 App Router intercepting 行为。单元测试锁住导航意图，最终用浏览器 smoke 验证软导航、刷新和后退语义。
- 一次性路由化改动较大。实现计划应按测试、slot、Gallery 拆分、详情内容拆分、modal route、分享验收的顺序推进，每一步都保持可验证。

## 验收标准

- `GalleryClient` 不再包含 `window.history.pushState`、modal route sessionStorage TTL、`loadModalCharacterByName` 或 `CharacterModal` 渲染。
- 根 layout 渲染 `@modal` slot。
- `src/app/@modal/(.)[version]/characters/[name]/page.tsx` 存在并能打开目标版本人物 modal。
- `src/app/[version]/characters/[name]/page.tsx` 是独立详情页，不通过 Gallery 假装 modal。
- `/share/:id` 和 direct share 最终都打开人物 modal，并保留分享高亮能力。
- 分享打开的 modal 版本不写入 defaultVersion/localStorage。
- 分享入口背景 URL 用原生 `window.history.replaceState` 同步清理，不连续调用 `router.replace` 和 `router.push`。
- modal 上一/下一按当前版本完整索引循环导航，和背景筛选状态解耦。
- modal 内 alias 链接跳转 canonical 目标后，左上角返回回到上一级 modal 人物，不误退到背景 Gallery。
- 首层 modal 后退关闭回到背景 Gallery，不重复触发 share landing。
- `pnpm test`、`pnpm build` 通过。
- 浏览器 smoke 覆盖 Gallery 点击、direct share、短链、刷新详情页、modal 内版本切换和移动端布局。
