# 维护手册

这个项目的运行时数据源只有 `src/gen/datasets`。维护新版本时，原始 JSON 放在 `data/` 作为输入，R2 图片资产记录在 `data/image-assets.json` 作为 sidecar manifest，然后统一通过 `pnpm build:data` 生成提交用的数据集。

## 新版本接入流程

以下示例假设新增版本是 `5.2`，代码 key 是 `v52`。如果只是修补已有版本，把命令里的 `v52` 换成目标版本即可。

1. 放入原始数据文件。

   ```bash
   data/《道渊》5.2版本.json
   ```

   原始 JSON 是事实来源，不要为了图片 CDN、缩略图或生成字段去改它。人物例外修正继续放在 `data/character-overrides.json`，并优先使用窄范围、按角色名的修正。

2. 注册版本 key。

   更新 `src/config/versions.ts`：

   - 在 `CONCRETE_VERSION_KEYS` 加入 `v52`。
   - 在 `VERSION_SELECTOR_ORDER` 中放入展示顺序，通常新版本排第一。
   - 在 `VERSION_LABELS` 加入 `v52: '5.2'`。
   - 如果新版本要成为默认版本，更新 `LATEST_CONCRETE_VERSION`。
   - 不要随手改 `LEGACY_SHARE_VERSION_KEY`；它是旧分享 payload 缺版本时的兼容 fallback，只有产品明确决定迁移旧分享语义时才改。

3. 注册数据构建脚本的源文件映射。

   更新 `scripts/build-data.ts`：

   - 在 `sourceJsonPaths` 加入 `v52: path.join(root, 'data/《道渊》5.2版本.json')`。
   - 在 `imageMapsForVersion()` 加入 `v52` 分支，确保每个版本只消费自己的图片表。

   更新 `scripts/sync-r2-images.ts`：

   - 在 `sourcePathForVersion()` 加入 `v52: '《道渊》5.2版本.json'`。

   如果 TypeScript 或测试提示缺少 `v52`，按提示同步测试 fixture 和版本枚举断言。

4. 先 dry-run R2 图片同步。

   ```bash
   pnpm sync:images:r2 --versions v52 --dry-run
   ```

   dry-run 会下载源图并生成 `portrait` / `thumb` 输出，但不会上传 R2，也不会写 `data/image-assets.json`。如果怀疑远端图片 URL 没变但内容变了，增加内容校验：

   ```bash
   pnpm sync:images:r2 --versions v52 --dry-run --verify-content
   ```

5. 上传 R2 图片并更新 manifest。

   dry-run 成功后再执行真实上传：

   ```bash
   pnpm sync:images:r2 --versions v52
   ```

   这一步会上传到 `daoyuan` R2 bucket，并写入 `data/image-assets.json`。公开 URL 使用 `https://cdn.daoyuan.mayuworld.com`。

   R2 key 格式固定为：

   ```text
   characters/{version}/images/{name}.{variant}.{hash}.{ext}
   ```

   例如：

   ```text
   characters/v52/images/苏千媚.portrait.a13f9c.webp
   characters/v52/images/苏千媚.thumb.91b72d.webp
   ```

   `portrait` 是完整大图，使用无损 WebP，保留原始宽高，不降采样。`thumb` 是画廊卡片预览图，按当前卡片 2:3、居中 `cover` 规则预裁剪，目标是只传输卡片实际会展示的像素。

   如果源 URL 没变但需要重编码或重新上传，使用：

   ```bash
   pnpm sync:images:r2 --versions v52 --force
   ```

6. 生成数据集。

   ```bash
   pnpm build:data
   ```

   生成结果应只落在 `src/gen/datasets`。不要恢复 `public/data`，不要引入客户端 dataset loader 或 `/api/datasets` 兼容层。

   `build:data` 会把 `data/image-assets.json` 中的 R2 结果写入角色数据：

   - `character.image`：完整 `portrait` URL。
   - `character.imageSize`：完整图宽高。
   - `character.imageThumb`：画廊 `thumb` URL。
   - `character.imageThumbSize`：缩略图宽高。

   画廊卡片使用 `imageThumb ?? image`，详情页、modal、分享和 OG 继续使用完整 `image`。

7. 验证。

   最少跑下面四个命令：

   ```bash
   pnpm build:data
   pnpm test --runInBand
   pnpm typecheck
   pnpm lint
   ```

   发布前建议再跑：

   ```bash
   pnpm build
   ```

   检查 `pnpm build:data` 输出摘要，重点看新版本的 `missing image` 和 `missing image size` 是否为 `none`。同时确认没有 `public/data` 变更。

8. 提交和部署。

   新版本通常需要提交：

   - `data/《道渊》5.2版本.json`
   - `data/image-assets.json`
   - `src/config/versions.ts`
   - `scripts/build-data.ts`
   - `scripts/sync-r2-images.ts`
   - `src/gen/datasets/**`
   - 对应测试更新

   ## 发布轨道

   本仓库保留多套发布轨道：

   | 分支 | 平台 | 用途 |
   | :--- | :--- | :--- |
   | `dev` | Vercel | Preview，保持历史预览页面。 |
   | `main` | Vercel | Production，只有生产发布时推送。 |
   | `netlify-main` | Netlify | Netlify production，通过 Netlify 的 GitHub Connect 自动触发构建部署。 |

   发布时选择一条平台轨道。`netlify-main` 分支使用 Upstash Redis 作为分享短链存储，OG 字体从 Cloudflare R2 CDN 加载。

   Netlify 部署环境变量：

   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`
   - `NEXT_PUBLIC_SITE_URL`（Netlify 分配或自定义域名）
   - `NEXT_PUBLIC_ASSET_CDN_BASE_URL`（通常 `https://cdn.daoyuan.mayuworld.com`）
   - `OG_FONT_CDN_BASE_URL`（字体 CDN，通常 `https://cdn.daoyuan.mayuworld.com`）

   `dev` 分支对应 Vercel Preview，`main` 分支对应 Vercel Production。日常新版本先推 `dev` 看 preview，确认后再合入或推向 `main` 发布生产。

## 常用命令

```bash
pnpm sync:images:r2 --versions v51 --dry-run
pnpm sync:images:r2 --versions v51
pnpm sync:images:r2 --versions v51 --force
pnpm sync:images:r2 --versions v51 --dry-run --verify-content
pnpm build:data
pnpm test --runInBand
pnpm typecheck
pnpm lint
```
