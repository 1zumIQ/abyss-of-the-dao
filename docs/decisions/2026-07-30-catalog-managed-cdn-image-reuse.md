# ADR：Catalog 自有 CDN 图片复用与规范 OG 派生

> 状态：Accepted（代码与全量迁移已实施）
>
> 日期：2026-07-30
>
> 稳定规范：
> [`../architecture/catalog-v53-multi-portrait-spec.md`](../architecture/catalog-v53-multi-portrait-spec.md)
>
> 部分取代：
> [`2026-07-28-catalog-v53-multi-portrait-data-model.md`](./2026-07-28-catalog-v53-multi-portrait-data-model.md)
> 中“OG 的派生算法保持不变”的决策

## Context

Catalog 图片源已经允许来自版本化 `portraits.json`、legacy 图片发现和
`character-overrides.json` 的 `$sourceImages`。其中也可能直接出现
`https://cdn.daoyuan.mayuworld.com/**` 自有 CDN URL。

当前图片 provider 只能把图床 URL 解析为真实下载 URL，不能表达“该资源已经由当前
R2/CDN 托管”。同步器因此仍会把自有 CDN URL 当作普通外部源下载、规范化，并生成
主 WebP 与 OG JPEG。内容寻址能够避免覆盖完全相同的目标对象，但普通 Manifest
快路径不会验证被引用的公网对象仍然存在，也不能直接复用一套已知完整的主图、LQIP
和 OG。

现有转换还直接从各自的原始图床文件生成 OG。两个源文件即使规范化后得到完全相同的
无损 WebP 主图，也可能因为原始编码或 metadata 不同而得到不同的 OG JPEG。决策时的
Image Manifest 有 422 个 source entry、417 张唯一主图，其中 4 张相同主图各自关联
了多个 OG URL。规范 CDN 主图重新进入当前管线时，主图 URL 可以保持不变，OG URL
却仍可能变化。

## Decision drivers

- 自有 CDN URL 必须先验证实际可读，不能仅凭 host 或 Manifest 记录假定对象存在。
- 已经完整发布的资产应直接复用，不做无意义的转码或上传。
- 任意自有 CDN 图片仍必须满足现有 Catalog 图片契约：主图宽高、LQIP 和 OG 均不可
  缺失。
- 同一规范主图只能对应一种确定性的 OG 内容，不能由原始图床编码决定。
- 普通 `build:data` 必须继续离线、确定性；所有远程读取和 R2 写入仍只属于显式图片
  同步命令。
- 不覆盖不可变对象，不把迁移与旧对象删除绑定为一次不可逆操作。
- provider、Manifest 编排和 R2 上传保持清晰职责边界。

## Options

### A. 自有 CDN URL 返回成功后无条件跳过

只对 URL 发出 `HEAD`，成功后不下载、不转换、不写 Manifest 派生信息。

该方案无法为首次出现的任意 CDN URL 生成宽高、LQIP 和 OG，也会迫使公开
`PortraitAsset` 契约把现有必填字段改为可选，因此不采用。

### B. 复用历史主图，但继续从每个原始源生成 OG

同步器可以反查已有主图并减少上传，但同一主图仍可能关联多个 OG；规范 CDN 主图
再次转换时也可能产生新的 OG URL。该方案只隐藏重复，没有消除成因，因此不采用。

### C. 识别已托管资源，并从规范主图统一派生 OG

provider 标记自有 CDN URL；同步器负责验证、Manifest 反查、降级转换和内容寻址
上传。转换管线先生成唯一的规范主图，再只从该主图生成 OG。

选择该方案。

## Decision

### 1. Provider 职责

新增 Daoyuan CDN image provider，并把 provider 解析结果演进为可以区分外部源与
已托管源的内部判别联合。

Daoyuan CDN provider 只负责：

- 精确识别 `https://cdn.daoyuan.mayuworld.com/**`；
- 标记 URL 为当前系统已经托管的资源；
- 通过注入的读取端口支持安全的存在性检查和内容读取。

provider 不读取 Image Manifest，不选择历史 OG，不决定上传，也不调用 Wrangler 或
R2 API。Manifest 反查、转换、对象复用和上传仍由 `sync:images:r2` 编排。

匹配使用精确 HTTPS origin；不接受凭据、非默认端口、子域名或降级 HTTP。存在性
检查不得把跳转到其它 origin 的成功响应视为自有资源存在。

该规则作用于同步器解析后的全部图片源，包括所有注册版本的 `portraits.json`、
legacy 图片发现和 `$sourceImages` 覆盖；provider 不感知 URL 来自哪个 authoring
文件。

### 2. 自有 CDN 资源复用

普通同步为每个不同的自有 CDN source URL 验证输入资源及 Manifest 将要继续引用的
不同主图、OG URL：

- 默认模式使用 `HEAD` 确认公网 URL 成功响应；
- `--verify-content` 使用 `GET` 读取完整内容，并分别核对 `sourceHash`、
  `variants.image.outputHash` 和 `variants.og.outputHash`；
- 404 只表示对应对象不存在；超时、5xx、跨 origin 跳转和其它异常均使该 source
  失败，不能误判为可重建的缺失；
- 首次没有完整 Manifest metadata 时，允许 `GET` 一次输入图片，以计算完整哈希、
  宽高和 LQIP。

如果自有 CDN source URL 与当前 profile 下某个 `variants.image.url` 精确一致，且
其整套资产完整可读，同步器直接复用该主图 metadata、LQIP 和唯一 OG，不转换、不
上传。多个 Manifest source 可以引用同一组不可变 variants，但每个 entry 继续保存
自己的 source identity 和 usages。

如果输入 source 本身不存在，整项失败。若输入仍存在但已记录的派生 OG 缺失，则
降级到正常转换：复用内容寻址后相同的主图对象，重新生成并按需上传规范 OG，再更新
Manifest。无法反查为规范主图的任意自有 CDN URL 也走同一正常转换与上传去重流程。

普通 Manifest 快路径对外部 source 保持现有行为；对自有 CDN source，跳过转换前
仍必须完成上述公网存在性检查。

`--force` 保留现有语义：跳过 Manifest 级整套复用，重新下载并转换；生成目标对象
后仍执行完整哈希去重，已经存在且一致的不可变对象不重复上传。

### 3. 唯一 OG 派生

图片转换顺序固定为：

```text
原始 source
    ↓
规范无损 WebP 主图
    ├─→ WebP LQIP
    └─→ 512px OG JPEG
```

OG 只能以规范主图 bytes 为输入，不能再直接读取原始图床 bytes。由此建立以下不变量：

```text
相同规范主图 bytes + 相同 OG profile = 相同 OG bytes
```

因此同一主图 URL 在同一 profile 下只能关联一个 OG URL。Manifest decoder 或同步
编排一旦发现当前 profile 下同一主图关联不同 OG，必须失败关闭，不能按 source
顺序任意选择。

该变化属于图片转换 profile 变化。profile fingerprint 必须显式包含“OG 输入为规范
主图”这一语义，使旧 Manifest 无法被普通增量同步或 `build:data` 静默复用。Manifest
JSON 形状和字段含义不变，本决策不单独增加 Envelope schema version。

### 4. 全量迁移

新 profile 上线必须通过一次显式全量同步迁移全部注册版本：

```bash
pnpm sync:images:r2 --all
```

部分版本同步在旧 profile 存在时继续失败关闭。同步器只有在全部 source、派生对象和
Manifest 校验成功后才写入新 Manifest；中途失败不得切换本地 Manifest 或生产引用。

迁移可能为大量现有主图产生新的规范 OG URL。已有且完整哈希一致的目标对象继续
复用；缺失对象才上传。任何已存在但完整哈希不匹配的不可变 key 都使整批失败，不能
覆盖。

本次迁移不自动删除旧 OG。新 Manifest、Catalog artifacts、构建和公网读取完成验证
后，才允许使用现有清理命令先生成 dry-run 差集；实际删除需要单独显式授权，并且
必须晚于新引用部署。

### 5. Manifest 与公开契约

`image-assets.json` 继续是唯一 Image Manifest，不新增 provider 专用 sidecar 或第二
套 CDN inventory。provider classification 由 source URL 和当前同步配置派生，不
持久化冗余 `provider` 字段。

Manifest entry、Catalog `PortraitAsset` 和现有 URL/API 形状保持不变。自有 CDN
复用只改变同步时的远程验证、派生来源和上传决策；普通数据构建仍只读取已经提交并
通过当前 profile 校验的 Manifest，不发出网络请求。

## Consequences

- `portraits.json` 可以安全引用已经发布的 Daoyuan CDN 图片；完整资产在确认存在后
  直接复用。
- 任意 CDN 图片首次进入系统时仍能生成完整 metadata、LQIP 与 OG，不放宽公开
  Catalog 契约。
- OG 成为规范主图的确定性派生物，同一主图不再因外部图床编码不同产生多个 OG。
- profile 迁移需要全量读取 source，并可能上传大量新 OG；这是一次显式、有副作用的
  运维操作，不能进入普通 build、CI 或 Vercel deployment。
- 默认同步会为自有 CDN 引用增加公网 `HEAD` 请求；完整字节验证仍由
  `--verify-content` 显式启用。
- 旧 OG 默认留在 R2，回收继续由独立、可预览、需单独授权的清理流程负责。
- provider contract 获得“已托管资源”语义，但 Manifest 和 R2 业务不会泄漏进
  provider 实现。

## Implementation status

代码、自动化测试和同步文档已实施。2026-07-30 先执行了无写入的全量预演：

```text
422 sources, 399 objects would upload, 0 sources skipped, 533.4s
dry run: 422 manifest entries
```

预演确认 422 个来源均可读取和转换，并验证了将被复用的现有内容寻址对象；期间没有
写入 R2 或本地 Manifest。

取得维护者单独授权后，随后执行了真实全量同步：

```text
422 sources, 399 objects uploaded, 0 sources skipped, 719.5s
422 manifest entries
```

R2 已补齐 399 个内容寻址对象，本地 Image Manifest 已切换至新 profile
`7a3c495c3b6be826ddfa700554cf68000ed97753a9e445b7da775c387475bc66`。迁移后的
422 个 entry 对应 417 张唯一主图和 417 张唯一 OG，同一主图关联多个 OG 的数量为
0。v49–v53 的 769 个角色生成产物已随新 Manifest 重建，差异只包含 OG URL；全仓
`pnpm check` 和 `pnpm build` 均通过。

该授权不包含旧 OG 清理或部署；清理仍须在新引用完成部署和公网验证后，先 dry-run，
再取得另一份显式授权。
