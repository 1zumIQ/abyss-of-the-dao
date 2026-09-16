---
feature: workshop-review-private-image-preview
status: delivered
updated: 2026-09-16
branch: preview-cf
commits: uncommitted (local edits verified)
---

# Workshop Review Private Image Preview Verification Unification

## Report

### What Was Fixed
- **Resolved `REVIEW_DATA_INTEGRITY_FAILED` on Workshop Review Private Image Previews**: Fixed the 503 error when viewing newly submitted mod packages on `/workshop/review/submissions/[submissionId]`.
- **Root Cause**:
  1. In `drizzle-asset-persistence.ts`, `readSubmissionAsset` previously derived an `expectedPathname` using the submission's `context.submission.snapshotDraftId`. When private images were originally uploaded under a previous draft iteration (e.g. initial upload or draft revision reuse), `storage.pathname` kept the original draft scope, causing a false integrity failure. Furthermore, passing `expectedPathname` forward caused downstream R2 preview lookups to query a nonexistent key.
  2. ETag comparisons in R2 preview handlers (`asset-preview.ts` and `preview-operations.ts`) used raw string inequality (`!==`), which failed when Cloudflare R2 or HTTP headers returned quoted (`"..."`) or weak (`W/"..."`) ETags.
- **Key Implementation Decisions**:
  1. **Canonical Authenticity Validation (`@/platform/blob`)**: Implemented and exported `parsePrivateImageBlobPathname` and `isAuthenticPrivateImageBlobPathname` matching the PostgreSQL `workshop_private_images_pathname` schema constraint. Decoupled the immutable package, private object ID, and SHA-256 content address from the transient draft lifecycle.
  2. **Blob ETag Normalization (`@/platform/blob`)**: Introduced `normalizeWorkshopBlobEtag` and `sameWorkshopBlobEtag` supporting unquoted, quoted, and weak ETags. Applied across `r2-blob-adapter.ts`, `asset-preview.ts`, and `preview-operations.ts`.
  3. **Verified R2 Key Forwarding (`drizzle-asset-persistence.ts`)**: Replaced `expectedPathname` with `asServerOwnedPathname(storage.pathname)` verified via `isAuthenticPrivateImageBlobPathname`.
- **Verification Results**:
  - `pnpm validate:module-boundaries`: Passed (4,047 production sources).
  - `pnpm --filter @daoyuan/workshop test:unit`: All unit tests in `src/platform/blob/`, `src/modules/review/`, and `src/modules/assets/` passed.
  - `drizzle-persistence.integration.test.ts`: Added high-fidelity integration test scenarios covering standard first upload, revised draft reuse, and tampered pathnames (all 13 tests passed).
  - Full repo check (`pnpm check`): 56 tasks passed across monorepo, 589 test files passed (5,112 tests, 0 failures).
  - Independent subagent code review: Completed with verdict **APPROVED / PASS**.

## [S1] Problem

在生产环境的创意工坊审核端（`/workshop/review/submissions/[submissionId]`），首次上传的 MOD 无法正常预览图片，所有图片缩略图请求（`GET /workshop/api/review/submissions/[submissionId]/assets/[assetId]/preview`）均返回：
```json
{"schemaVersion":1,"data":{"code":"REVIEW_DATA_INTEGRITY_FAILED","message":"The Workshop review data is temporarily unavailable","outcomeUnknown":false}}
```

经排查，该问题源于三层实现缺陷与读取/持久化校验漂移：
1. **草稿路径假设冲突**：在 `drizzle-asset-persistence.ts` 的 `readSubmissionAsset` 中，逻辑硬编码假设私有图片在 R2 中的存储路径一定等于 `buildPrivateImageBlobPathname({ packageRecordId, draftId: context.submission.snapshotDraftId, ... })`，并强校验 `storage.pathname !== expectedPathname`。然而实际写入 R2 发生在作者上传图片时的具体草稿生命周期（`claim.draftId`）；当作者经历了草稿重置、被拒后二次修改（`createDraftFromRejectedSubmission` 生成新 `draftId` 并复用既有图片对象）等场景时，`storage.pathname` 保留原始写入路径，与审核快照的 `snapshotDraftId` 不一致，导致校验崩溃；并且即便绕过校验，向下传递 `expectedPathname` 也会导致向 R2 请求不存在的路径而报 503。
2. **作者端与审核端读取校验漂移**：作者端预览（`drizzle-image-preview-persistence.ts`）直接复用 `projectPrivateAssetPreview`，读取并信任已落库且满足数据库检查约束的 `source.pathname`；而审核端缺少统一的路径校验与投影原语，手写了孤立且脆弱的推导逻辑。
3. **ETag 引号比对不容错**：在 R2 对象读取时，`asset-preview.ts` 和 `preview-operations.ts` 使用字面全等比较 ETag，但 Cloudflare R2 / HTTP 头部的 ETag 存在带引号与不带引号格式差异，缺乏全仓统一的 `sameWorkshopBlobEtag` 归一化比对机制。
4. **集成测试盲区**：既有 `readSubmissionAsset` 集成测试仅覆盖了 `kind: 'inherited_release'` 和已发布形态，对 `kind: 'draft_private'`（首次上传 MOD）完全无集成测试覆盖。

## [S2] Design

### D1 统一私有图片路径规范与认证校验原语 (`@/platform/blob`)
在 `apps/workshop/src/platform/blob/pathnames.ts` 中增强私有图片路径解析与认证原语，严格对齐 PostgreSQL 数据库约束 `workshop_private_images_pathname`：
1. 提供 `parsePrivateImageBlobPathname(pathname: string): ParsedPrivateImagePath | null`：
   - 使用正则匹配 `^packages/(${uuidV7})/drafts/(${uuidV7})/assets/(${uuidV7})/(${sha256})\.webp$`。
   - 提取并返回 `{ packageRecordId, draftId, privateObjectId, sha256 }`。
2. 提供 `isAuthenticPrivateImageBlobPathname(pathname: string, expected: { packageRecordId: string, privateObjectId: string, sha256: string }): boolean`：
   - 校验路径符合服务端私有图片格式，且 `packageRecordId`、`privateObjectId`、`sha256` 与对象记录严格一致。
   - 允许 `draftId` 为合法的 UUIDv7（即保持写入时所处的草稿作用域），不强求与后续审核快照的 `snapshotDraftId` 恒等，彻底消除重制草稿或复用图片时的路径漂移。

### D2 统一 Blob ETag 归一化比对原语 (`@/platform/blob`)
在 `apps/workshop/src/platform/blob/etag.ts` 中提取复用已有的 ETag 去引号逻辑：
1. `normalizeWorkshopBlobEtag(etag: string): string`：去除前导和后置的 `"` 双引号。
2. `sameWorkshopBlobEtag(left: string, right: string): boolean`：归一化后比对，确保来自 R2 `put()`、`get()`、`head()` 及 HTTP 标头的 ETag 比对一致。
3. 替换 `r2-blob-adapter.ts`、`asset-preview.ts` 及 `preview-operations.ts` 中的手写去引号或裸 `!==` 逻辑。

### D3 重构审核端资源持久化读取 (`drizzle-asset-persistence.ts`)
1. 移除 `expectedPathname` 的手写拼装与针对 `context.submission.snapshotDraftId` 的强等断言。
2. 使用统一的 `isAuthenticPrivateImageBlobPathname(storage.pathname, ...)` 校验 `storage.pathname`。
3. 校验通过后，将真实且合法的 `asServerOwnedPathname(storage.pathname)` 传递给 `ReviewSubmissionAssetRead.source.pathname`，确保后续从 R2 读取时命中真实存储的 key。

### D4 审核端预览端口元数据对齐 (`asset-preview.ts`)
在 `createWorkshopReviewAssetPreviewPort.open` 中：
- 使用 `sameWorkshopBlobEtag(blob.metadata.etag, source.etag)` 校验 R2 对象的 ETag 一致性，防止因引号包装差异导致 `REVIEW_DATA_INTEGRITY_FAILED`。

## [S3] Out of Scope
1. 不更改 `workshop_private_image_objects` 的数据库表结构或现有的 PostgreSQL CHECK 约束（数据库约束已足够严密且正确）。
2. 不修改已发布的公开 Release 资源路径与发布流水线（`inherited_release` / `release_asset` 保持现有稳定逻辑）。
3. 不破坏任何现有的 API 接口定义和 HTTP 响应契约。

## Tasks
- [x] T1: 实现私有图片路径解析与认证原语并补充单元测试 — acceptance: `parsePrivateImageBlobPathname` 与 `isAuthenticPrivateImageBlobPathname` 覆盖有效与非法路径，单测全绿 (covers: S2/D1)
- [x] T2: 实现 ETag 归一化比对原语并在 blob 模块导出 — acceptance: `sameWorkshopBlobEtag` 覆盖带引号与去引号组合，单测全绿 (covers: S2/D2)
- [x] T3: 重构审核端 `readSubmissionAsset` 校验逻辑，消除草稿 ID 漂移 — acceptance: 采用统一认证原语，传递持久化存储路径 (covers: S2/D3; depends: T1)
- [x] T4: 在审核与作者端图片预览中应用 `sameWorkshopBlobEtag` — acceptance: `asset-preview.ts` 使用统一 ETag 比对 (covers: S2/D2, S2/D4; depends: T2)
- [x] T5: 编写集成与单元回归测试并全仓验证 — acceptance: `drizzle-persistence.integration.test.ts` 覆盖首次上传 MOD 与被拒二次修改的 `draft_private` 图片读取，`pnpm check` 与测试全部通过 (covers: S2/D1, S2/D3, S2/D4; depends: T3, T4)
