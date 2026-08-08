---
feature: modal-image-switch-handoff
status: delivered
updated: 2026-08-08
branch: dev-cf
commits: 6a79d1825..9e8536abc
---

# Modal 内切换图片的缩略图 handoff

## Report

**What was built** — 新增会话级解码资源 registry(`packages/ui/src/image/handoff.ts`,`@daoyuan/ui/image/handoff` 导出),任何成功 settle 的解码结果按 `sourceUrl → resourceUrl` 记录:adapter `settleImageLoad` 统一记录画廊卡片/loading 态/排行等所有图片,`ProgressiveImage` 缩略图层 onLoad 与 portrait prefetch settle 补充记录(拒绝 `source→source` 自引用)。`ProgressiveImage` 的 handoff 解析顺序改为 显式 prop → registry → 自动请求,registry 命中与显式 handoff 完全一致(unoptimized 精确复用、无 blur 占位、直接计入缩略图已加载);显式 handoff 仍保留 `preserveHandoffLayer`(modal 下层视图可能仍在绘制该资源),registry 命中的层在 original 加载后正常卸载。

无 handoff 时的自动缩略图请求改为确定性单 URL(`getImageRequest(...).src`),与 prefetch 完全一致(prefetch 去掉 srcset/sizes 歧义选择)。结果:modal 内切换立绘变体/索引/版本时,已解码或已预取的缩略图直接显示,不再因不同 DPR 选出的宽度不一致而重复下载不同尺寸、闪烁 blur 占位;预取与首次渲染竞态合并为单次下载。

**Verification** — `pnpm check`(全仓 typecheck+lint+test+module-boundaries)42/42 PASS,wiki 1455 passed / 34 skipped;`pnpm build:cloudflare` 5/5 PASS;`pnpm build:vercel` 5/5 PASS;`pnpm --filter @daoyuan/ui typecheck`、`pnpm --filter @daoyuan/ui lint` PASS;定向套件 5 文件 104 tests PASS(loading-state、CharacterModalShell 83、components、cloudflare adapter、prefetch)。

**Journey log** — ① 首版 registry 记录所有 settle 包括自引用(`source→source`,原图层/unoptimized 直连层),loading-state 测试暴露反馈回路:原图层 settle 后 registry 把原图 URL 当 handoff,`preserveHandoffLayer` 使缩略图层永久不卸载。修复:registry 拒绝自引用;`preserveHandoffLayer` 收窄为仅显式 handoff。② prefetch 去 srcset 后 `CharacterModalShell.test` 断言旧行为(w=256/w=640 srcset),改为断言确定性单 URL(w=640、srcset 为空)——这也顺带验证了注册表查询在切换时命中预取资源。③ 适配器 settle 按 `src` prop 作键,而确定性缩略图层/原图层都是 unoptimized 直连图(`currentSrc===src`),适配器层永远无法产生 `source→缩略URL` 记录;必须由 `ProgressiveImage` 缩略图层 onLoad 按 source URL 记录,否则"切回已看图"只能靠 HTTP 缓存。④ vitest 环境经 `#wiki/provider/image` 条件解析走 cloudflare 线,loading-state 的 fixture 文件名不满足不可变 catalog 模式 → `resolveSource` 返回 null → 走纯 `<img>` 路径,间接覆盖了退化路径。

## [S1] Problem

1. Modal 内切换图片(立绘变体/索引切换、版本切换、切回已看过的图)时,`ProgressiveImage` 的缩略图层以 `key` 重新挂载,内部 `loadedSource` 状态归零,回到"blur 占位 + 重新加载"的初始状态。
2. 只有打开 modal 的**那一张**图有显式 handoff(画廊卡片 `currentSrc`);其余图没有。没有 handoff 时,缩略图层走 Unpic 响应式请求(按 devicePixelRatio 选 `w256/w384/w640/w828...`),而真实已加载/预取的缩略图走的是另一套 URL 生成(`getImageRequest` 的 1x/2x srcset 选择,画廊卡片按视口选宽),两套请求在不同 DPR 下(1.5、3、1x 与 2x 混用)选出的 URL 不一致 → 同一张原图产生不同宽度的重复下载。
3. 重复下载期间缩略图层显示 blur 占位,切换图片时用户看到明显模糊闪烁,而不是直接显示已经在内存/解码缓存里的缩略图。

## [S2] Design

### S2.1 解码资源 handoff registry

在 `packages/ui/src/image/handoff.ts` 新增会话级模块单例 `Map<sourceUrl, resourceUrl>`:

- `recordDecodedImageHandoff(sourceUrl, resourceUrl)` — trim 后非空才记录;任何成功 settle 的解码结果都可以写入。
- `decodedImageHandoffFor(sourceUrl)` — 只读查询,未命中返回 `undefined`。
- 在 `packages/ui/package.json` 增加导出 `"./image/handoff"`。
- 不做容量上限/过期(与会话规模一致,与现有 `prefetchedThumbnails` Set 同一取舍);不导出 reset。

### S2.2 解码 settle 时记录 handoff

`packages/ui/src/image/client.tsx` 的 `settleImageLoad` 在解码 gate 通过、确认 settle 之后调用 `recordDecodedImageHandoff(src, loadedResource)` —— 画廊卡片、loading 态、排行、changelog 等所有走 adapter `Image` 的图片由这一处统一记录,调用方零改动。另有两处补充记录点(见 S2.3/S2.4):`ProgressiveImage` 缩略图层 onLoad、portrait prefetch settle。

记录失败静默跳过,不影响渲染路径。

### S2.3 ProgressiveImage 查询 registry + 确定性缩略图请求

`packages/ui/src/image/components.tsx`:

- handoff 解析顺序:显式 `handoff` prop(sourceUrl 匹配)→ registry → 无。registry 命中与显式 handoff 行为完全一致:`unoptimized` 精确复用该资源、不带 blur placeholder、计入 `thumbnailLoaded`(不显示 `loadingFallback`)、缩略图层保留到组件卸载。
- 无 handoff 时的自动缩略图请求改为**确定性单 URL**:`getImageRequest({ src: sourceUrl, ...thumbnailDimensions }).src`,与 prefetch(S2.4)同一 URL;浏览器对该 URL 的 cache/coalescing 使竞态(modal 先渲染、prefetch 后执行)只发生一次下载。仅在 `thumbnailDimensions` 缺失的 fill 路径保留原响应式请求。缩略图层 onLoad 时记录 `recordDecodedImageHandoff(sourceUrl, currentSrc || src)` —— 适配器 settle 记录以 `src` prop 为键,而确定性缩略图层是 unoptimized 直连图(`currentSrc === src`,自引用被跳过),只有组件层能按 source URL 键产生这条记录。
- `createImageComponents` 签名增加 `getImageRequest` 参数;三个调用点同步更新:wiki `apps/wiki/src/platform/image/client/index.ts`、workshop `apps/workshop/src/platform/image/components/index.ts`、测试 double `components.test.tsx`。

### S2.4 prefetch 对齐同一确定性请求并记录

`apps/wiki/src/modules/catalog/modal/character/prefetch-character-portrait-thumbnails.ts`:

- 去掉 `image.srcset`/`image.sizes` 设置,只设 `image.src = request.src` —— 与 S2.3 的自动请求 URL 完全一致,消除 1x/2x srcset 的 DPR 选择不确定性。
- 预取成功 settle 后调用 `recordDecodedImageHandoff(url, image.currentSrc || request.src)`,让"预取过但从未展示"的缩略图也能被 modal 直接复用。

### S2.5 边界行为

- registry 未命中时行为与现状一致(自动请求 + blur 占位),不新增失败路径。
- 显式 `DecodedImageHandoff` 契约、`ModalOpeningImage`、loading 态组件不变;画廊卡片的响应式缩略图(`sizes`/`coverAspectRatio`)不改。
- 原图层渐进淡入逻辑不变;切回已看过的图时 registry 中已有该 source 的缩略图记录(缩略图层 settle 时记录 `source→确定性URL`),缩略图层直接复用已解码资源,零网络。registry 拒绝 `source === resource` 的自引用记录:原图层 settle 的 `source→source` 无复用价值,且会让缩略图层被误判为显式 handoff 而永久保留。

## [S3] Out of Scope

- 不新建任何组件:继续复用现有 `ProgressiveImage`/`ThumbnailImage` 与显式 handoff 机制(用户明确要求不重复造轮子)。
- 不改画廊卡片缩略图的响应式选宽与 `coverAspectRatio` 裁剪逻辑。
- 不做 registry 容量上限、过期或 LRU(会话级 Map 足够)。
- 不改 modal 打开流程的显式 handoff 传递链(gallery → loading → detail 已工作,本次只补足打开之后的内切换)。
- 不改原图层渐进淡入与 fallback 逻辑。

## Tasks

- [x] T1: 新增 `packages/ui/src/image/handoff.ts`(record/consult)+ `./image/handoff` 导出;`client.tsx` `settleImageLoad` 记录 `src → loadedResource` — acceptance: `image.test.tsx` 新增用例 —— `fireEvent.load` 后 `decodedImageHandoffFor(src)` 返回实际加载资源;packages/ui typecheck/lint 通过 (covers: S2.1, S2.2)
- [x] T2: `components.tsx` 按 S2.3 解析 registry handoff 并改为确定性缩略图请求;`createImageComponents` 签名与 wiki/workshop/测试 double 三处调用点更新 — acceptance: `components.test.tsx` 新增用例 —— 预置 registry 后 `ProgressiveImage` 缩略图层直接使用记录的 URL(unoptimized、无 blur placeholder、无 loadingFallback);无 registry 时缩略图 src 等于 `getImageRequest(...).src`;既有用例全部通过 (covers: S2.3; depends: T1)
- [x] T3: `prefetch-character-portrait-thumbnails.ts` 只设 `image.src = request.src`(去掉 srcset/sizes)并在成功 settle 后记录 handoff — acceptance: 新增 prefetch 单测(stub `window.Image`)——请求 URL 恰为 `getImageRequest(...).src`、无 srcset、load 后 registry 可查到该 source 的 handoff (covers: S2.4; depends: T1)
- [x] T4: 全量验证 — acceptance: `pnpm --filter @daoyuan/wiki test`、`pnpm --filter @daoyuan/wiki typecheck`、`pnpm --filter @daoyuan/wiki lint`、workshop typecheck、`pnpm check` 结果记录,失败项标记 PRE-EXISTING 并说明 (covers: S2.1–S2.5; depends: T1–T3)
