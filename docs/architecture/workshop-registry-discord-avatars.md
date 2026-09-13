# Registry 发布者 Discord 外链头像

日期：2026-09-13。状态：本地实现；尚未部署、执行远程迁移或发布 Scripts。

## 版本与范围

当前基线已经有开局预设的 Registry Index v2 和 PublicationSource v2；头像不能复用这两个版本号改变已发布语义。本次新 writer 使用 Index v3、PublicationSource Envelope v3。descriptor 继续 v1，ReleaseDocument 继续 v2；HTTP 发布者 DTO 原本已允许 HTTPS URL，因此其 envelope 不变。既有 current URL、内容寻址 namespace、签名和 generation/CAS 流程不变。

v1/v2 的 Index 和 PublicationSource 仍按历史 schema 严格验证，avatar 必须为 null。原始 canonical bytes、SHA-256、长度与 source hash 保持不变，验证后归一化为当前内存模型。历史 ReleaseDocument、`.dymod` 不重建、不改写。未知未来版本仍拒绝。

v3 publisher.currentAvatarUrl 允许 null 或唯一构造器生成的 `https://cdn.discordapp.com/avatars/{subject}/{avatarHash}.webp?size=128`。subject 和 hash 沿用 Auth 的数字 ID 与头像 hash 语法。头像更新不改变 release/artifact identity。

## 身份与同步

接受公开 Discord CDN 外链意味着公开 URL 中的 Discord 用户 ID 和 avatar hash，允许访客关联 Workshop 发布者与 Discord 账号。此约束取代旧规范只允许 Workshop 自有头像的规则。Workshop 账号设置显示公开用途说明，图片请求使用 no-referrer；图片失败或没有自定义头像时回退到名称首字。

已验证 session 的 subject 与 identitySnapshot.avatarHash 在 identity 边界生成 publicAvatarUrl，保存到 publisher profile 的 nullable public_avatar_url。仅存这一公开 URL，不额外保存 Discord 原始 ID，不新增下载代理、图片托管、后台同步或依赖。

沿用现有资料维护时机与 session issuedAt 顺序。较新的身份观察刷新头像；与已存观察时间和 hash 相同的会话也可补齐迁移或旧实例遗漏的公开 URL，旧 session 不回退新值；仅头像变化和头像移除也推进公开修订并在同一事务冻结 Registry mutation。重复同值与规范化等价昵称不推进公开修订。没有新登录会话时不会自动发现 Discord 上的头像变化。

历史 profile 新列默认 null，不能从 HMAC lookup key 反推 CDN URL，不进行数据库 backfill。作者当前匹配的会话进入现有资料维护路径即可补齐。

排队 release 保留冻结的作者展示信息与公开修订；继续核验 publisherId、作品、release 和 build 事实。随后排队的 publisher_profile_changed 将目录收敛到新资料，头像变化不会阻断历史 release 重放。

## 历史发布任务与资源生命周期

未建立 snapshot plan 的旧 source 可由当前 writer 生成 v3。已经持久化 building plan 的任务必须恢复原 Index hash/length：source 版本不能单独决定目标版本，因为旧 source 也可能已经由新 writer 建立 v3 plan。恢复仅选择与冻结 identity 精确匹配、通过原 schema 验证的候选；不覆盖计划，不重置数据。v1 精确命中在开局目录读取前返回，不新增历史任务依赖。descriptor 续期直接复用原 Index 字节。

保留 v1/v2 readers，因 Neon request、历史 R2 Index、缓存/LKG、固定 generation 页面及独立发布的 Scripts 仍可提供这些字节。目前无历史 reader 删除期限或清理完成证据。

## 上线顺序与回滚

1. 执行追加的 expand、validate、contract 迁移：新增 nullable public_avatar_url，更新资料修订 trigger，允许 source schemaVersion 1/2/3。原 SQL 与已发布 migration metadata 不改动。
2. 先发布支持 v3 Index 的 Scripts；共享 transport reader保留 v1，以及带 openingDirectory 的 v2/v3。
3. 部署保留 v1/v2 reader 的 Workshop，再开始产生 v3 publication。迁移或 Scripts release 需要独立明确授权，本次本地代码工作不执行。
4. 已固定旧 generation 的页面继续使用原字节；旧 build 若重新读取新 current 会拒绝未来版本，需刷新获取新 build，可用的旧 LKG仅按既有过期规则回退。不新增平行 pointer 或双写。
5. 写入 v3 后只能回滚到仍支持 v3 读取的构建；不能直接回滚到只读 v1/v2 的 writer/reader。历史头像 URL 会保留在不可变旧目录中，当前头像移除不抹除已发布历史。
