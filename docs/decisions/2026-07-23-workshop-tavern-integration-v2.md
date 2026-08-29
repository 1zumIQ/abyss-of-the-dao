# ADR：Workshop V2 Tavern 集成边界

> 状态：Accepted
>
> 日期：2026-07-23
>
> 详细规格：[`../architecture/workshop-tavern-integration-v2.md`](../architecture/workshop-tavern-integration-v2.md)
>
> Patch 1 ADR：[`2026-07-24-workshop-v2-patch-1-private-artifact-delivery.md`](./2026-07-24-workshop-v2-patch-1-private-artifact-delivery.md)
>
> 《道渊》角色卡运行时增量设计（讨论中）：[`../architecture/workshop-daoyuan-card-integration.md`](../architecture/workshop-daoyuan-card-integration.md)

## Context

Workshop V1 已经在浏览器内建立本地角色卡快照、固定并验签 Registry
generation、验证 ReleaseDocument、求解依赖与冲突，并以统一差异视图维护
`actual` 和 `proposed`。V1 刻意不连接或修改 SillyTavern。

V2 要在 `apps/scripts` 增加一个运行于 JS-Slash-Runner 的脚本。该脚本注册
唯一的 `/dymod` slash command，在 Tavern 父页面打开 Workshop iframe
modal；若宿主已经配置「道渊工坊」button，脚本还被动响应其 click event，
但不创建或修改按钮。用户从 iframe 管理当前角色的 DLC/MOD 安装、卸载和条目开关。
DLC/MOD 正文进入脚本管理的关联副世界书，主世界书只允许安全匹配后的开关
投影。

这引入了新的跨交付单元、跨 origin、跨 realm 和本地持久写入边界。iframe
需要正常登录与使用 Workshop 页面，但不能直接获得通用 Tavern API，也不能
把角色私有内容上传到 Workshop 服务端。安装还必须在角色切换、内容漂移、
网络失败、脚本重载和 Tavern API 部分失败时保持可证明的一致性。

## Decision drivers

- 本地角色卡、世界书和 Regex 内容不得离开用户设备。
- 主世界书正文保持不可写；副世界书与角色级 Regex 具有明确 controller
  ownership。
- 复用 V1 Registry、ReleaseDocument、resolver、`actual` / `proposed` 与
  diff 语义，不新建第二套配置模型。
- Tavern API capability、Workshop 登录 credential 与公开 artifact 信任域
  必须相互隔离。
- app 仍是独立交付单元；共享 package 只在出现真实双消费者后提取。
- 所有本地写入都绑定已预览快照，并在 apply 前重新验证。
- 协议可演进、失败关闭、有界，并能诊断而不记录私有内容或秘密。

## Inherited V1 invariants

V2 继续使用 `/workshop/configurations` 页面和 V1 availability/resolver，
不把以下流程作为新的架构选择：

1. Workshop iframe 在固定 Registry generation 下识别
   `yanked` / `withdrawn` 实际安装、展示冲突并限制操作。
2. 用户显式处理异常后，Workshop 重新完成完整解析与检查，只提交
   `verdict: valid` 的最终方案。
3. 最终目标闭包只包含 `available` package 的 `available` release。
4. controller 只确认收到的公开输入完整且与方案声明一致，并确认 Tavern
   read set 仍与预览快照一致；两项通过后原样执行。它不判断版本、不实现
   availability/resolver，也不重新解析依赖。

最终方案可以用 package ID、version 或 artifact hash 引用当前异常安装，以
表达关闭、卸载或基线校验，但 `yanked` / `withdrawn` release 不得成为目标
安装、目标启用或解析候选。诊断标签是否出现在 Envelope 中不改变该约束。

## Decision

接受以下决策：

1. V2 由 Scripts 侧 JS-Slash-Runner/Tavern controller 与 Workshop iframe
   协作完成。
2. Workshop 提供配置和安装交互；Scripts controller 拥有本地 Tavern
   capability。
3. Package 世界书内容进入 controller 管理的副世界书。
4. 主世界书禁止新增、删除和正文改写，只允许安全匹配后的开关投影。
5. iframe 登录复用统一认证规格，不传递 Cookie、token 或账户秘密。
6. 本地私有内容不进入 DaoYuan HTTP、服务端存储、日志或遥测。
7. 除 `/workshop/admin/**` document 外，Workshop 的消费者、authoring、
   submission、review、publication 和 governance 功能都必须能在 iframe
   内正常工作。管理 document 保持反嵌入并在新的顶层页面打开。
8. Workshop iframe 只使用声明式 controller protocol。Scripts controller
   独占 JS-Slash-Runner API，并在应用前重新读取当前角色与受控目标，完成
   ownership、漂移和最小写入校验。协议不映射细粒度 Tavern API。
9. 每张 Tavern 角色卡拥有一本不与其它角色卡共享的 DaoYuan 副世界书。
   该卡全部 DLC/MOD 的 Worldbook/Character 条目按已解析加载顺序合并进入
   这一本书。
10. “同一张角色卡”按 Tavern 本地角色记录判断。复制、另存为或重新导入成
    新 character/avatar ID 的记录获得新的副世界书；保留原 ID 的原位更新
    继续使用既有副世界书。
11. controller 只把“当前角色 `additional[]` 实际绑定 + 书内恰好一个正确
    绑定关系词条”同时成立的副世界书视为自有。名称或外部缓存不授予
    ownership；任一条件缺失、损坏、错配或重复时失败关闭。
12. 绑定关系与 durable 安装 ledger 使用两个职责分离的禁用控制词条；各自的
    `extra.daoyuanWorkshop` 都采用标准版本化 JSON Envelope。两个 Envelope
    均不得复制到任何 prompt-bearing 字段或进入 LLM 上下文；无法证明宿主
    round-trip 与 prompt 隔离兼容时，V2 安装管理失败关闭。新 Controller
    必须迁移所有正式旧 durable schema。
13. preview/apply 使用严格 Snapshot CAS。controller 让已确认计划绑定完整
    snapshot 与规范 plan identity，并在首次写入前重新读取、精确比较；任何
    漂移都拒绝整次 apply，禁止自动 rebase。
14. Workshop iframe 匿名获取固定 Registry generation 对应的 descriptor、
    Index 与 ReleaseDocument；`.dymod` 获取边界由 Patch 1 修订为登录后取得
    private Blob 的 exact-path、GET-only、短期签名 URL。Scripts controller
    作为本地执行器对最终 bytes 独立执行现有发布格式、哈希、签名、ZIP 文件
    闭包与资源上限校验，只应用自己解码的对象。
15. Tavern 不提供跨世界书、角色绑定和 Regex 的事务，V2 不增加 durable
    operation journal。apply 首次失败后停止，不自动续跑或回滚；已有
    installation 的 ledger 只在其它目标写入并回读成功后提交，首次安装采用
    D-012a 的“完整书后绑定”例外。部分结果由下次 capture 作为 drift 暴露。
16. package 与 CardComponent 总开关沿用 V1：关闭全部成员但保持安装，重新
    开启时按当前精确 Release/Manifest 默认值重置，不保存关闭前组合；升级时
    既有 `entryId` 保留开关，新条目采用目标版本默认值。
17. apply preflight 中任一主世界书投影无法再次精确定位时，提示“本地状态已
    变化”，使 preview 失效并在首次写入前拒绝整个方案；不得省略失败投影后
    执行其余内容。
18. 卸载最后一个 package 后保留仍绑定当前角色的空副世界书、绑定关系与
    ledger 两个禁用控制词条及原 `installationId`；ledger 提交空 inventory，
    不执行解绑或删除。
19. 副世界书初始名称为
    `DaoYuan Workshop · <完整 installationId>`，不包含角色名且不随角色改名。
    名称不承担 ownership；用户手动改名后 controller 仍按实际绑定与关系词条
    发现，不自动改回。
20. modal session 固定绑定打开/显式重载时的角色。当前角色变化后立即失效旧
    snapshot/preview，modal 保持打开并显示阻断状态；只有用户点击“加载当前
    角色”才丢弃旧 proposed 并创建新 session。
21. Tavern 父页面只保留一个 Workshop host/modal/session。bootstrap 幂等，
    热重载时最新 capability generation 接管并清理旧监听，旧消息、snapshot
    和 plan 失效；不跨脚本 iframe 迁移或接续旧 session。
22. apply 首次 Tavern mutation 前允许关闭并取消；首次 mutation 开始后暂时
    禁用关闭、Escape 和 backdrop dismissal，直到成功、失败或 deadline 终态。
    外部页面/脚本卸载仍服从 D-007，不实现后台续跑。
23. 使用仍有效且本会话完整复验的 V1 last-known-good generation 产生
    `verdict: valid` 方案时，允许执行 Tavern mutation。controller 不增加
    online/current/latest 分支；它只确认收到的内容与声明一致、Tavern 状态
    未变，然后照方案执行。
24. V2 不持久化或比较最高 Registry generation，也不承诺跨会话
    rollback/freeze protection。generation 只作为方案和输入的精确身份，不是
    “越大越可信”的安全策略；Controller 不参与新旧判断。
25. `apps/scripts` 参考现有发布方式同时发布小型 `daoyuan-workshop`
    bootstrap 与自包含 `daoyuan-workshop-controller`。普通用户 bootstrap
    默认跟随同 channel 的 `latest` controller；不可变 release 副本只用于
    发布验证、诊断和人工 promote/rollback。
26. V2 不增加独立 `protocolVersion`。`schemaVersion` 保持单向向后兼容：
    新 Controller 显式迁移正式旧 durable 数据，当前 writer 只写当前版本；
    不保证旧 Controller 读取新数据，未知未来版本失败关闭。
27. 读取历史 ownership/ledger 时只在内存迁移为当前的“绑定关系 + ledger”
    模型。打开 modal、capture 和只读 preview 不写 Tavern；下一次用户确认的
    apply 到达对应业务写入步骤时，当前 writer 才写两个职责分离的控制词条；
    已有 installation 仍以 ledger 为最后提交步骤，后续失败仍按 D-007 暴露
    可能部分应用。
28. 首次安装一次创建包含最终内容、绑定关系词条和 revision `1` ledger 的
    完整副世界书并回读，再绑定当前角色并回读。最终成功必须同时满足实际
    绑定、唯一正确的绑定关系词条、ledger 和全部目标状态；关系词条存在但
    未绑定的孤儿 marker 世界书由 controller 本地发现并报告，但不自动绑定、
    认领或删除。
29. 固定资源写入顺序为：角色级 Regex、主世界书开关投影、副世界书目标内容
    与关系/ledger，最后仅在首次安装写当前角色 `additional[]` 绑定。每类资源
    只写一次最终投影并立即回读，不增加启用/停用双阶段提交。
30. ledger `schemaVersion: 1` 保存顶层
    `trustDomain + generation + indexSha256 + planHash`，以及按 resolver
    `loadOrder` 排列的
    `packageId + version + artifactSha256 + releaseDocumentSha256`。不复制
    bytes、签名、expiry、pathname、availability、byte length 或最高
    generation；后续字段与版本演进服从 D-011b 的单向向后兼容规则。
31. 角色级 Regex ownership 必须由 ledger 中的稳定
    `packageId + entryId + regexId` 与 Regex 自身严格 `scriptName`
    PackageRelease marker 双重匹配。稳定 entry 跨升级保留 UUID；任一证据
    缺失、重复或矛盾都阻断整案，不自动认领、改名或删除。
32. ledger 每个 exact package 保存最小 `entries[]`：按
    `worldbookOrder` 后接 `regexOrder` 排列；Worldbook/Character 只含
    `entryId + kind`，Regex 再含 `regexId`。不复制正文、开关、默认值、
    marker 文本、世界书 UID 或主世界书投影。
33. controller 只把 V1 识别、内容 diff 与冲突检查所需的有界版本化
    `LocalSnapshot` 投影交给 Workshop iframe/Worker，并且只在当前消费者
    modal session 内存中处理。数据不进入 HTTP、持久存储、日志、错误上报或
    遥测；角色 locator、`characterId`、原始关系/ledger Envelope、
    `snapshotHash`、无关 Tavern 字段与 Tavern capability 留在 controller。
    离开消费者路由或结束文档生命周期时沿用 V1 清除语义，不把快照暴露给
    authoring、review 或 admin。
34. 每个受支持 core 的 CardManifest 为八条 legacy 随机人物 Regex 构建原版与
    Workshop 两个 CardComponent。两者继承相同 core 版本、使用相同 core 依赖并
    双向冲突。包含 Character 的 MOD/DLC 是否依赖 Workshop component，由发布者
    手动声明；resolver 不扫描 package 内容生成隐式依赖，也不提供自动切换建议。
    两套组件对应同八条稳定角色 Regex；切换保留配置助手管理的 `disabled`。选择
    原版组件即恢复原版实现，CardManifest 不增加字段级 override。

## Consequences

D-001 的已确认后果：

- iframe 不是删减版消费者站点；除 admin 外的现有 Workshop 页面和功能都要
  保持可用。
- V2 可以为 Tavern surface 增加受约束的导航外壳和 modal 协作，但不得复制
  Registry、账户、authoring、review 或 publication 业务实现。
- 普通 Workshop principal reader 的 `primary → embed` Cookie source policy
  已在当前源码实施；具体部署与目标 WebView 往返仍须独立验收。authoring、
  review 与 publication 继续逐请求执行 Workshop profile/RBAC。
- Cookie 无法回传时，只有 Patch 1 的
  `workshop.artifact-download.v1` 可以使用 DPoP fallback 请求服务端签发已发布
  artifact；只有 `GET` 签发并计数，并以 `200` 专用能力 Envelope 交给 iframe，
  再由 iframe 以无 Cookie/Auth/DPoP headers 的独立请求读取 Blob。`HEAD` 只做
  不含 `Location` 的已鉴权预检。该例外不创建 `WorkshopActor`，不扩张到其它
  Workshop 能力。
- `/workshop/admin/**` document 保持反嵌入，使用精确、隔离 opener 的顶层
  链接；这不放宽管理 API 的 Cookie、RBAC 或来源校验。

D-002 的已确认后果：

- JS-Slash-Runner API 变化留在 Scripts adapter 内，不成为公开跨 origin
  ABI。
- 依照继承的 V1 不变量，Workshop 生成并展示确定性目标方案，但不能绕过
  controller 自行组织世界书或 Regex 写入。
- controller 是 apply 时 ownership、当前角色、snapshot identity、漂移和
  防重放校验的最终执行边界，不是第二个 resolver。
- snapshot/plan identity 与并发采用 D-005；失败恢复采用 D-007。具体消息
  Envelope 字段、deadline 和资源写入顺序继续按对应决策细化。

D-003a 的已确认后果：

- 一个角色卡的完整 package closure 物化成一本副世界书，跨 package 与包内
  顺序都来自现有 resolver/ReleaseDocument 事实。
- 每张卡可以独立选择 package 版本和条目开关；修改一张卡不改变其它卡。
- controller 不需要协调多本 package 世界书，但副世界书、角色级 Regex、
  主世界书开关投影和安装登记仍是多个独立写入；失败按 D-007 停止并暴露
  drift，不声称原子事务。

D-003b 的已确认后果：

- 相同内容的本地角色卡副本拥有彼此隔离的版本、安装与条目开关状态。
- `data.name`、CardManifest、core version 与内容 hash 都不能把两个本地角色
  记录合并成同一个安装 target。
- character/avatar ID 只留在当前 Tavern 安装中；不上传、不写入角色卡正文，
  也不承诺跨导出/导入继承。

D-003c 的已确认后果：

- controller-owned 副世界书可以在脚本重载和缓存丢失后由当前角色实际绑定与
  书内绑定关系词条共同自描述恢复。
- 世界书名称碰撞不会导致用户世界书被认领；名称只负责展示和 API 寻址。
- 实际绑定或关系词条任一缺失、损坏、绑定到其它 character ID 或重复时，
  controller 不执行覆盖、删除或自动修复。
- controller 可从本地世界书列表发现声明属于当前角色却未实际绑定的孤儿
  marker 世界书并报告有界诊断，但不自动绑定、认领或删除。

D-003d 的已确认后果：

- 最后一个 package 卸载后，副世界书、角色绑定、两个控制词条和
  `installationId` 保留，ledger revision 推进且 inventory 为空。
- 后续 capture 将其识别为零 package 的既有 installation，重新安装复用原书，
  不重复创建 ownership。
- 两个控制词条继续保持禁用且无 prompt 内容；空书不进入 LLM 上下文。
- 普通 package 卸载不隐式解绑或删除 integration，避免额外非事务失败点。

D-003e 的已确认后果：

- 初始名称只含固定前缀和完整随机 `installationId`，不暴露角色名或 locator，
  也不需要角色名清理、截断和同步。
- 名称仅用于寻址/展示；当前实际绑定与正确关系词条才证明 ownership。
- 用户手动改名后 controller 继续使用实际名称，不自动恢复或维护别名。
- 候选名称已存在时视为本地状态变化，不读取或覆盖同名书；下一次 preview
  使用新的候选 installation。

D-004 的已确认后果：

- 绑定关系与 durable 安装 ledger 分属两个控制词条；各自只存在于保留
  `extra.daoyuanWorkshop` 键，并采用 `{ schemaVersion, data }` Envelope。
- writer 只写当前版本；新 reader 显式迁移所有曾由正式 V2 writer 持久化、
  仍可能存在于 Tavern 的历史版本；未知未来版本、损坏或超限数据失败关闭，
  且不得退回名称推断。
- 两个 Envelope 都不进入 `name`、`content`、关键词或其它 prompt-bearing
  字段；两个控制词条同时保持禁用、空正文、空关键词、零概率并禁止递归。
- 支持 Tavern / JS-Slash-Runner 版本必须通过 `extra` round-trip 和 prompt
  哨兵测试；无法证明隔离时禁止 V2 capture 后续 apply 与任何 Tavern 写入。
- 关系与 ledger 是角色私有本地状态，不原样进入 DaoYuan HTTP、iframe 消息、
  日志、遥测或错误上报；iframe 只获取最小化、脱敏后的声明式状态与孤儿诊断。

D-005 的已确认后果：

- controller capture 的完整规范 read set 以域分离 JCS SHA-256 形成内部
  `snapshotHash`；iframe 只获得所需实际状态投影和不透明 `snapshotId`。
- 通过 controller 校验的规范计划拥有 `planHash` 与不透明 `previewId`；用户
  确认后任何计划变化都必须重新预览。
- 同一 installation 的 apply 在 controller 内串行；首次写入前重新读取并精确
  比较 character、installation、ownership、ledger revision、Registry、
  snapshot 与 plan identity。
- 漂移使 preview 失效并返回结构化原因，不自动 merge/rebase。一次性
  `actionId` 的重复消息绝不触发第二次写入。
- Tavern 没有跨资源原生事务；预检后的外部竞态、部分失败、补偿与最终核对
  由 D-007 明确处理。

D-006 的已确认后果：

- iframe 匿名代理固定 Registry generation 的公开 descriptor、Index 与
  ReleaseDocument；`.dymod` 必须经 Patch 1 登录入口取得 private Blob 短期
  URL。Workshop 首跳返回 `200` 专用能力 Envelope，Blob 第二跳固定
  `credentials: "omit" + no-referrer` 且无 Cookie/Auth/DPoP headers。签名 URL
  与凭据不进入 controller 协议，其解码对象也不能直接成为 Tavern 写入输入。
- canonical artifact `HEAD` 与 `GET` 共用鉴权、limiter 与 current Registry
  检查，但只返回无 `Location` 的空预检响应；它不调用 signer/计数，也不产生
  `artifact_url_issued`。
- Workshop 应用按稳定 Cookie/DPoP subject 对 `GET + HEAD` 合计执行独立
  `120/60s`；Workshop Project 再叠加 exact-method、`IP+JA4 50/10s` edge
  limit 和 Preview/Production 两条默认关闭 emergency stop。边缘规则不进入
  controller/Auth 协议，也不能撤销已签发 URL。
- controller 作为本地执行器的最终输入校验方，独立核对 Registry /
  ReleaseDocument / artifact identity、签名、ZIP 闭包、Schema 与资源上限，
  并只应用自己归一化的领域对象。
- 这些措施防发布错配和远程供应链篡改，不是不可篡改的本地信任根。修改
  bootstrap、controller、verifier、公钥配置或同权限本地代码可以绕过校验，
  且明确不在威胁模型内。
- 实现不增加混淆、自校验、远程证明、代码签名、防调试或权限加固。已有纯
  verifier 在出现第二个真实消费者后按最小边界复用即可。
- Patch 1 只阻止匿名直链与永久 hotlink；短期 URL 在过期前可复制，已下载
  bytes 可再分发，不增加 DRM、逐用户加密或 per-URL revoke store。

D-007 的已确认后果：

- 不持久化 `pendingOperation`、before-image 或未完成目标计划，不承诺跨资源
  原子性、崩溃续跑或自动回滚。
- controller 按固定顺序逐步写入和回读，首次失败后立即停止，不做补偿性
  写入；响应明确标记可能部分应用。
- 已有 installation 的 ledger revision 最后提交。任一步、ledger 写入或最终
  capture 对实际绑定、关系词条和目标状态的核对失败都不报告成功。
- 下次 capture 只会看到最后成功 ledger 与当前实际资源之间的 drift，无法
  判断它来自中断、用户手改还是其它脚本；后续修复必须重新预览并显式确认。
- 首次安装中断可能留下关系词条正确但未绑定的孤儿 marker 世界书；它不满足
  ownership，controller 自行报告但不自动绑定、认领或删除。

D-012a 的已确认后果：

- 首次安装不创建 revision `0` scaffold，也不为追求 ledger 字面最后而重复
  replace 同一本世界书。
- 完整副世界书是最后一个内容写入，当前角色绑定是最后一个 Tavern mutation。
- 只有实际绑定回读成功、绑定关系词条唯一正确、ledger 与全部目标状态匹配时
  才报告成功。

D-012b 的已确认后果：

- 固定顺序是
  `角色级 Regex → 主世界书开关 → 副世界书/ledger → 首次安装绑定`。
- 每类资源只写一次最终投影并立即回读；不按启用/停用再拆分阶段，也不声称
  顺序本身消除了 Tavern 缺少事务导致的部分应用。
- 任一步失败继续按 D-007 首错停止；下次操作必须重新 capture、preview 并由
  用户确认。

D-013a 的已确认后果：

- ledger v1 以固定 Registry identity 和有序 exact PackageRelease identity
  精确描述最后成功方案，不复制公开 wire 文档。
- persisted generation 只参与历史方案身份与 drift 诊断，不进行新旧比较，
  descriptor 后来过期也不会让既有 installation 失去 ownership。
- 同版本扩展只能增加可归一化的可选字段；破坏性变化提升
  `schemaVersion`。新 Controller 迁移正式历史版本，未知未来版本失败关闭，
  不承诺旧 Controller 读取新数据。

D-014a 的已确认后果：

- controller-managed 角色级 Regex 由 ledger UUID 与严格 PackageRelease
  marker 双重识别，ID 或名称单独命中都不授予修改/删除权限。
- 同一 `packageId + entryId` 跨升级保留 `regexId`，新 entry 使用新的小写
  UUIDv4。
- Regex 正文、开关和其它设置继续以 Tavern actual 为准，不复制进 ledger；
  用户修改正文不移除 ownership，但覆盖必须进入新的 preview。

D-014b 的已确认后果：

- ledger 在 Registry cache 丢失时仍能识别最后成功方案的完整受控 entry 集合，
  包括已经缺失的 Regex。
- entry 数组复用 ReleaseDocument 的规范顺序，不增加独立 order 字段。
- Tavern 正文、开关、世界书 UID 与主世界书投影继续由当前 snapshot 和固定
  ReleaseDocument/CardManifest 决定，不形成第二套持久状态。

D-015a 的已确认后果：

- Workshop Worker 可以继续复用 V1 的识别、内容检查、冲突检查和统一 diff，
  controller 不复制这些职责。
- 跨 iframe 投影只包含 V1 功能所需的有界本地字段；Tavern capability、
  ownership/CAS 私有身份与无关宿主对象不越过 controller 边界。
- LocalSnapshot 只存在于消费者 modal session；离开消费者路由或结束文档
  生命周期会清除快照与未提交方案，authoring、review 和 admin 不获得它。
- 该方案不新增服务端上传、持久化或遥测路径。

D-008a 的已确认后果：

- `actual` Tavern 开关是唯一持久事实；Release/Manifest 默认值只用于首次
  加入、升级中新条目和显式重置，`proposed` 只存在于当前 preview。
- 关闭总开关会关闭全部成员但不卸载；重新开启按当前精确版本默认值初始化，
  不恢复关闭前组合。
- 升降级时稳定 `entryId` 保留当前开关，新条目采用目标版本默认，删除条目
  从目标移除。
- 停用节点退出有效依赖图，但 resolver 不得自动重新启用、自动关闭其它节点
  或把停用转换成卸载。
- ledger 只登记 inventory，不保存总开关、逐条开关或关闭前状态副本。

D-008b 的已确认后果：

- apply 前重新验证计划涉及的全部主世界书 SourceBinding；任一失配都返回
  `LOCAL_STATE_CHANGED` 和“本地状态已变化”。
- 整个 `previewId` 在首次写入前失效；副世界书、Regex、主世界书与两个控制
  词条均不修改，用户必须重新预览。
- 不允许省略坏投影、自动改 locator 或自动 rebase，因此实际开始执行的计划
  始终等于用户确认的 `planHash`。
- preflight 之后的宿主 API 失败仍服从 D-007，不能声称跨资源原子性。

D-009a 的已确认后果：

- modal session 固定到一个本地角色；`CHAT_CHANGED` 只负责尽早通知，每个
  controller 请求仍重新验证当前 locator。
- 角色切换使旧 snapshot/preview 永久失效，modal 保持打开并显示“当前角色已
  切换”；用户必须显式“加载当前角色”。
- 显式重载会丢弃旧 proposed、Worker 与缓存，不自动迁移或 rebase。
- 写入前检测到切换时整案不执行；异步写入后才观察到切换时服从 D-007。

D-009b 的已确认后果：

- `/dymod` 从 JS-Slash-Runner 的 `sourceWindow.SillyTavern` context 注册；
  每次 bootstrap 创建新 command，并由 parser 原子式替换当前 `dymod`
  registration，使最终可访问的 command 只调用本次最新 `open`。父页面
  runtime 仍保持幂等，任一时刻最多一个可访问 command/host/modal/session。
- 「道渊工坊」button 仍由宿主配置；Workshop 只通过 `sourceWindow` 的
  `getButtonEvent`/`eventOn` 订阅 click event。重复 bootstrap 精确移除自身旧
  listener 并绑定本次最新 `open`，不调用 button mutation API，也不清除外部
  listener。
- 每次有效 bootstrap 注册新的内存 capability generation；最新 generation
  接管并清理旧 bridge、listeners 和 pre-write 工作。
- 热重载使已打开 modal 显示“控制器已重新加载”，用户必须显式建立新 session。
- 不迁移 Worker、snapshot、plan 或在途 apply；首次写入后的中断服从 D-007。
- 父页面全局键只实现协作式单例，不是本地不可篡改机制。

D-009c 的已确认后果：

- 首次 Tavern mutation 前关闭会 abort 工作、销毁 session 且不写入。
- 首次 mutation 后 modal 暂时不可关闭，直到有 deadline 约束的 apply 进入
  成功、失败或 timeout 终态；不提供假取消，也不在关闭后后台执行。
- 外部刷新、卸载或崩溃仍可能中断，按 D-007 报告可能部分应用。
- modal 关闭或 iframe document reload 后旧 channel/snapshot/preview 全部
  失效；重新打开重新 capture，不持久化 proposed。

D-010a 的已确认后果：

- 仍有效且本会话完整复验的 V1 last-known-good generation 可以产生并应用
  `verdict: valid` 的最终方案。
- Workshop 负责备齐方案实际要求的精确输入；缺少必需 bytes 时不提交可应用
  方案，不要求纯关闭/卸载操作获取无关 artifact 正文。
- controller 不查询 `current`、不比较 generation 新旧、不判断版本或依赖；
  它只确认收到的内容与声明一致、本地 Tavern read set 未漂移，然后原样执行。

D-010b 的已确认后果：

- V2 只验证当前固定 generation 的签名、有效期、Schema、hash 和输入身份，
  接受仍有效的旧签名 generation。
- ledger、Controller 与 Workshop Cache Storage 都不新增
  `maxAcceptedGeneration`；不承诺跨会话 rollback/freeze protection。
- generation 继续参与 `planHash` 和精确输入绑定，但数值大小不表示信任等级。
- Controller 不记忆、比较或裁决 generation 新旧。

D-011a 的已确认后果：

- Scripts release package 与 versioned manifest 新增
  `daoyuan-workshop(.min).js` 和
  `daoyuan-workshop-controller(.min).js`，继续由显式
  `release:script:*` 发布。
- bootstrap 根据自身 URL 加载相邻 controller，始终保持 channel 与
  `latest`/immutable release 路径一致。
- 普通用户自动跟随 `latest`；同一页面已加载实例由 parent singleton 固定，
  不在运行中静默换 bundle。
- 不增加单独 updater、SRI、自校验或远程证明。

D-011b 的已确认后果：

- 新 Controller 必须显式迁移正式旧 durable Envelope；当前 writer 只写当前
  Schema。旧 Controller 读取新数据不在兼容承诺内，未知未来版本失败关闭。
- 不增加独立 `protocolVersion`、版本范围协商、历史 writer 或旧 adapter。
- 任一 peer 无法解码 Envelope 或缺少所需 capability 时不建立可写 session，
  并提示完整重载 Tavern。
- session-scoped snapshot/preview/plan 不跨 Controller reload 恢复。

D-011c 的已确认后果：

- 历史 ownership/ledger 在 capture/preview 中只迁移为当前的关系/ledger
  内存模型，不产生 Tavern mutation。
- 只有用户确认的 apply 本身提交新 ledger revision 时，当前 writer 才写当前
  关系/ledger Envelope；已有 installation 仍在其它目标写入与回读成功后提交
  ledger，首次安装服从 D-012a。
- 没有业务变更时旧 Envelope 原样保留；无法迁移或未知未来版本继续失败关闭。

D-016 的已确认后果：

- legacy 随机人物 Regex 在 CardManifest 构建期形成原版与 Workshop 两个完整、
  互斥的 CardComponent；两者有效版本同步继承当前 core。
- 包含 Character 的 MOD/DLC 由发布者决定是否显式依赖 Workshop inject
  component；resolver 只处理已经声明的依赖和双向冲突。
- 两套组件对应同八条稳定角色 Regex，不能同时存在；配置助手继续管理其
  `disabled`，组件切换保留当前开关。
- LocalSnapshot 以精确 CardManifest + SourceBinding 识别原版、Workshop 版或混合
  状态；组件替换绑定 snapshot CAS，写入后回读，不进入 package ledger。
- 共享协议唯一登记 v5.2/v5.3 的两个 component ID 与八对 source/generated entry；
  CardManifest catalog、binder 和 apply plan 分层拒绝额外、替代或错误归属的派生关系。
- mixed/custom 组仅在八个 locator 唯一且内容、开关可观测时允许用户显式 repair，
  plan 以空 source component 表示未识别来源；missing/duplicate 不可应用。
- Character `displayName` 必须绑定签名 ReleaseDocument 后才进入 durable ledger 与
  `window.__DaoyuanWorkshopRuntime__.characters`；未变 release 只能复用既有一致名称，
  旧 ledger 缺名时必须重新验证 artifact。
- `randLegacy()` 使用 core、chat、楼层和候选快照生成确定性八项唯一 tuple；本地 EJS
  fixture 已执行生成产物，真实 Prompt Inspector 回读仍是 Scripts 发布前验收。
- 选择原版组件即恢复原版实现。不自动扫描 package Character、不补隐式依赖、
  不提供切换建议，也不增加 CardManifest 字段级 override 或独立恢复状态。

## Rejected options

### D-001：消费者专用 iframe

已拒绝只在 iframe 中提供目录、本地安装配置和账户功能，并把 authoring、
submission、review、publication 与 governance 全部转到顶层的方案。产品
要求除 admin 外的完整 Workshop surface 在 iframe 内可用。

### D-002：细粒度 Tavern RPC

已拒绝把 `getWorldbook`、`createOrReplaceWorldbook`、角色世界书绑定和
Regex 更新等 JS-Slash-Runner API 逐个包装成跨 iframe RPC，再由 Workshop
iframe 自行编排 Tavern 写入。该方案会把宿主 API 变成公开 ABI，并把最终
ownership 与漂移校验拆散到无本地 capability 的一侧。

### D-003c：名称或外部映射授予 ownership

已拒绝仅凭 DaoYuan 世界书名称前缀认定 ownership，也拒绝把
`characterId -> worldbookName` 外部映射作为唯一 ownership 事实源。两者都
可能在名称碰撞或外部状态丢失/漂移时误覆盖用户内容。

### D-003d：最后卸载时解绑并删除

已拒绝在最后一个 package 卸载时自动修改角色 `additional[]` 并删除副世界书。
两个操作无法原子提交，中断后可能留下失效绑定或不满足 ownership 条件的
孤儿书；保留两个禁用控制词条的空书更符合已选的简单失败模型。

### D-003e：角色名派生与自动同步

已拒绝用角色名加短 ID 生成副世界书名称，也拒绝在角色改名时自动同步书名。
名称不承担 identity；展示便利不足以抵消字符规范化、碰撞和额外非事务 rename
行为。

### D-004：从名称重建或仅用外部 ledger

已拒绝只从 Worldbook `comment` / Regex `scriptName` 重建安装状态；这些标记
不能证明 package 的完整 inventory、已删除资源或最后成功计划。也拒绝把
精确 ledger 仅存入 script/global variables、Web Storage 等外部介质，因为
缓存丢失后副世界书将无法自描述恢复 controller inventory。

### D-005：自动 rebase 已预览方案

已拒绝 apply 时把已预览方案自动合并或重新求解到最新 Tavern 状态。这样得到
的目标不再匹配用户确认的 `planHash`；任何变化后的方案都必须生成新的
preview identity 并再次展示确认。

### D-006：信任 iframe 解码对象

已拒绝让 iframe 解码出的 Worldbook/Regex 对象直接成为 Tavern 写入输入；
本地执行器必须把最终输入重新绑定到固定 Registry、ReleaseDocument 与原始
artifact bytes。也未选择由 Tavern origin 直接下载作为主路径，避免把 CORS
和 redirect 能力变成宿主兼容前提。

### D-007：durable journal 与自动补偿

已拒绝在 ledger 中保存 `pendingOperation` 或完整 before-image，也拒绝 shadow
worldbook、崩溃续跑与自动补偿事务。Tavern 没有提供相应原子能力；这些设计
会引入额外私有状态和迁移复杂度，超出本阶段需要。

### D-008a：记忆关闭前逐条状态

已拒绝把 package/CardComponent 关闭前的逐条开关组合写进 ledger 并在重新
开启时恢复。V1 已有明确的 Release/Manifest 默认值重置语义；额外副本会与
Tavern `actual` 竞争并增加无必要迁移。

### D-008b：省略失败投影后继续

已拒绝在主世界书投影失配时只跳过对应条目并继续安装副世界书或 Regex。这样
会使实际执行内容不同于用户确认的 `planHash`，并可能让依赖图与实际启用状态
不一致。

### D-009a：角色切换时自动 recapture

已拒绝把旧 modal session 自动切到新角色，也拒绝自动 rebase 或复活切回原
角色前的 preview。自动关闭虽然安全但会隐藏中断原因；保留阻断状态并要求
显式加载更清楚。

### D-009b：多 host 共存或跨热重载迁移

已拒绝让重复 bootstrap 创建多个 host/modal/listeners，也拒绝把旧 session
迁移给新的脚本 iframe。旧 capability 与当前状态无法安全等同；最新
generation 接管并要求重新 capture 更简单。

### D-009c：关闭后继续或用关闭取消 mutation

已拒绝关闭 modal 后在后台继续 apply，也拒绝把关闭动作解释成“停止剩余
mutation”。前者隐藏结果，后者主动留下部分应用；首次写入后只能等待有
deadline 的终态。

### D-010a：Controller 增加在线或版本裁决

已拒绝由 Controller 查询 `current`、比较 generation 新旧、判断 release 是否
可用或重新解析依赖。这样既重复 Workshop 的 V1 责任，也会让实际执行偏离用户
确认的固定方案。

### D-010b：持久化最高 generation

已拒绝在 ledger、Controller 状态或 Workshop Cache Storage 中增加
`maxAcceptedGeneration`。这会引入新的持久状态、迁移和恢复语义，而 V2 明确
不承诺跨会话 rollback/freeze protection。

### D-011a：默认固定不可变 Controller release

已拒绝让普通用户 bootstrap 固定 `releaseId` 并依赖手动替换脚本更新。
不可变副本继续保留给发布验证、诊断与人工 promote/rollback；默认运行路径
复用现有 Scripts `latest` 发布机制。

### D-011b：第二套协议版本或双向兼容

已拒绝增加独立 `protocolVersion`、历史 writer、版本范围协商和完整旧状态机，
也不保证旧 Controller 读取新 writer 数据。V2 只保证新 Controller 正常读取
正式旧 durable 数据。

### D-011c：只读 capture 自动改写 ledger

已拒绝在读取成功后立即写回当前 Envelope。单纯打开配置页不得产生未预览的
Tavern mutation，也不应为 Schema 整理新增部分失败路径。

### D-012a：revision 0 scaffold

已拒绝先创建并绑定 revision `0` 的空 installation，再执行其它资源并第二次
替换世界书提交完整 ledger。该方案只为追求 ledger 字面最后而增加 durable
中间态和额外写入；一次创建完整世界书、最后绑定已经满足所需的失败可见性。

### D-014a：Regex 仅凭 ID 或 marker 授权

已拒绝只凭 ledger `regexId` 或只凭 `scriptName` marker 修改、删除角色级
Regex。两者都可能被复制、损坏或与另一条记录冲突；双证据只复用现有字段，
不增加新的 Tavern metadata。

### D-015a：只传摘要或完整 Tavern 对象

已拒绝让 controller 生成状态摘要或最终 diff，因为这会复制 V1 的识别、内容
检查与差异职责。也拒绝把完整原始 Tavern 对象交给 iframe，因为其中包含
Workshop 配置功能不需要的本地字段；有界版本化 `LocalSnapshot` 投影已经
足够。
