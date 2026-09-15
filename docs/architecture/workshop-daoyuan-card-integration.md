# Workshop 与《道渊》角色卡集成设计

> 发布状态修订（2026-08-30）：Workshop 已发布。Tavern durable state 与跨交付单元协议的后续演进须遵循 [`schema-evolution.md`](./schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：已实现；目标 Tavern 运行验收待完成
>
> 日期：2026-08-17
>
> 当前基线：《道渊》v5.4.2
>
> 相关规格：[`workshop-tavern-integration-v2.md`](./workshop-tavern-integration-v2.md)
>
> 角色卡现状：[`daoyuan-v53-character-card-runtime.md`](./daoyuan-v53-character-card-runtime.md)

本文定义 Workshop Character 如何接入角色卡的八个随机人物占位符。本文不讨论
MVU 状态栏和 Wiki 脚本。

## 1. 核心设计

每个受支持 core 版本在构建 CardManifest 时生成两个互斥 CardComponent：

```text
daoyuan.core @ <coreVersion>
├─ daoyuan.regex.legacy_character_injection
└─ daoyuan.regex.workshop_character_injection

legacy_character_injection
  conflicts with workshop_character_injection

workshop_character_injection
  conflicts with legacy_character_injection
```

两个组件都：

- 继承当前 `coreVersion`，不独立发版；
- 使用相同的 `daoyuan.core` 依赖范围；
- 双向声明冲突。

原版组件包含角色卡当前的八条静态名单 Regex：

```text
RANDOM_NPC
RANDOM_NPC_HIGH
RANDOM_FAIRY_LOW
RANDOM_FAIRY_HIGH
RANDOM_BEAUTY
RANDOM_JUESE
RANDOM_XUAN
RANDOM_XIAN
```

Workshop 组件由同一版本的 CardManifest builder 生成，使用该版本的 legacy 静态
名单和 `window.parent.__DaoyuanWorkshopRuntime__.characters` runtime。

不采用 CardManifest 字段级 override，不增加 `buildOverrides` 或单独的恢复状态。

## 2. Character package 依赖

自作者 ruleset `2026-09-05.v2` 起，MOD/DLC 只要包含任一启用的 Character 条目，
就必须由发布者显式声明 Workshop 角色池注入组件依赖；可以使用固定版本或兼容范围：

```text
<package>
  depends on daoyuan.regex.workshop_character_injection @ <compatible range>
```

发布者声明依赖后，resolver 按普通依赖引入 Workshop inject component，并通过组件
冲突排除原版 inject component。完整作者校验在缺少直接依赖时阻止提交，并提供
前往依赖列表的中文修复说明；仅禁用的 Character 不触发这项规则。

历史安装语义保持：此前发布但没有该依赖的 Character package 仍可安装，不会自动
进入角色卡随机池。新规则不修改已签名内容、历史报告或既有安装 reader。

Workshop 不自动扫描 package 的 Character 来补依赖，也不提供自动切换建议；
resolver 只处理发布者已经声明的版本、依赖和冲突。

## 3. CardManifest build

每个受支持 core 的构建流程必须：

1. 通过受评审的 source identity 精确定位八条 legacy Regex；
2. 验证八个占位符均存在且不重复；
3. 解析该版本的八个 legacy 静态名单；
4. 生成原版 inject component；
5. 生成 Workshop inject component；
6. 写入相同 core 依赖与双向冲突；
7. 将两套规范内容与 hash 纳入不可变 CardManifest；
8. 任一 Regex 缺失、重复或无法解析时使构建失败。

CardManifest 只需补充表达该构建结果所需的两类成员：

```text
source-backed Regex
  └─ 绑定 source.json 中的原版条目

build-generated Regex
  └─ 显式关联对应原版条目
  └─ 携带完整的 Workshop 版规范内容
```

两类成员各自拥有唯一的 Manifest `entryId`；关联关系由构建结果明确给出，不在
运行时按名称相似、正文相似或数组位置推断。当前只为这八条 Regex 支持构建生成
成员，不抽象任意内建内容生成或通用 patch 框架。

两个组件 ID、受支持 core、slot 顺序和八对 source/generated `entryId` 由共享的
`WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT` 唯一声明。CardManifest catalog integrity
必须精确验证两组件的成员归属、core dependency、双向 conflict 和八对派生关系；
存在第九项、替代 entryId、错误 owner 或额外 build-generated Regex 时整份目录失败。

Workshop 版的 UUID、`scriptName`、`findRegex`、placement、prompt scope、
`runOnEdit` 和其它行为字段必须与原版一致；当前只有随机池实现不同。

## 4. Tavern 中的组件切换

原版和 Workshop 版是同八个稳定角色 Regex 的两套实现，不是同时安装的两组
Regex。两组并存会竞争相同占位符，也会破坏配置助手按名称控制开关的契约。

```text
原版组件生效
  八条角色 Regex 使用 source.json 实现

Workshop 组件生效
  同八条角色 Regex 使用 CardManifest 构建实现
```

apply plan 表达“选择并物化目标 CardComponent”，不表达字段级 override。底层
writer 可以只写两套实现间实际变化的字段，但这不进入 resolver 模型。

组件切换必须保留八条 Regex 当前的 `disabled`。配置助手继续负责：

- 玄天界模式启用玄天界四条、关闭仙界四条；
- 仙界模式启用仙界四条、关闭玄天界四条。

切换实现后，配置助手仍按原名称控制同一组 Regex；UUID 也保持不变。

选择原版组件就是恢复目标 core 的原版实现，不增加独立“恢复角色卡源版本”动作。

## 5. resolver 边界

resolver 只接收普通节点关系：

```text
legacy inject component
  depends on core
  conflicts with workshop inject component

workshop inject component
  depends on core
  conflicts with legacy inject component

Character package
  optionally depends on workshop inject component
```

resolver 不：

- 解析 legacy Regex；
- 扫描 package 条目类型；
- 判断某个 Worldbook 是否是 Character；
- 自动添加 Workshop component 依赖；
- 生成或应用 Regex 内容；
- 维护原版/Workshop 内容状态。

## 6. Workshop Character Registry

Workshop host/controller 提供固定入口：

```ts
window.parent.__DaoyuanWorkshopRuntime__.characters
```

这是 Workshop/Scripts 自用的冻结 Runtime；`registerBridge`、`open`、`close`、
`uninstall` 与 `characters` 由同一个 singleton 拥有。不得恢复旧的
`window.workshop` 或 `window.DaoYuanWorkshop` 别名。

Workshop 只登记 MOD/DLC 自己声明的 Character，不扫描或分类角色卡原有世界书：

```ts
type RuntimeCharacter = {
  entryId: string;
  displayName: string;
};

type RuntimeCharacterSeed = {
  coreVersion: string;
  chatId: string;
  turn: number;
};

interface WorkshopCharacters {
  rand(seed: RuntimeCharacterSeed): Promise<string | null>;
  randLegacy(seed: RuntimeCharacterSeed): Promise<readonly [
    RANDOM_NPC: string,
    RANDOM_NPC_HIGH: string,
    RANDOM_FAIRY_LOW: string,
    RANDOM_FAIRY_HIGH: string,
    RANDOM_BEAUTY: string,
    RANDOM_JUESE: string,
    RANDOM_XUAN: string,
    RANDOM_XIAN: string,
  ] | null>;
}
```

静态 legacy pools 随 CardManifest/core 版本确定；当前配置中已安装且启用的
Workshop Character 动态加入所有 legacy slot。Workshop Character 暂不增加
realm、tier 或 beauty eligibility 元数据。

每个 enabled Worldbook/Character 的 `displayName` 与 exact Image 必须和签名 ReleaseDocument
中的 entry 内容一致；Image URL 还须与签名 `.dymod` manifest 的 asset/blob 闭包精确一致，
才能写入 durable ledger。相同 release 只有在当前 ledger 已保存同一
`kind + entryId + displayName + ordered images` inventory 时才可免传 ReleaseDocument；缺名、缺图或内容不同都
必须重新传输并验证，不能信任 iframe plan 单独提供的值。发布时 ledger v1 是 shipped baseline；
当前不读取未发布旧形状，后续破坏性版本必须迁移仍可能保存在 Tavern 中的 v1 bytes。

第三方只使用由 JS-Slash-Runner 发现的冻结公共入口：

```ts
await waitGlobalInitialized('DaoyuanWorkshopAPI');
const workshop = globalThis.DaoyuanWorkshopAPI;
workshop.open();
const entries = await workshop.getEntry();
const images = await workshop.getImages();
```

`open()` 直接复用内部 host 的打开能力，不创建第二套 modal 或 session 状态；公共入口不暴露关闭、
卸载或 bridge 管理。`waitGlobalInitialized()` 只负责发现由 Bootstrap 通过 `initializeGlobal`
发布的唯一 frozen `open + getEntry + getImages` facade。`getEntry()` 与 `getImages()` 等待 Host 当前
角色代的同一个 content attempt；每代只执行一次 verified entity scan，公共方法本身不重新读取
Ledger / Worldbook / Registry，也不重建 index。`getImages()` 返回与
`third-party/Daoyuan/images.schema.json` 及 `daoyuan-images` SDK 一致的 schema v2
`ImageIndex`。同一代并发调用复用 Host 当前刷新，等待中发生代际切换时继续跟随最新代，绝不返回
过期结果。Workshop 与 Catalog 数据构建共同消费
`@daoyuan/catalog/images` 的 schema/types，不维护平行 decoder。该 runtime 不复制 SDK 查询方法，也不读取上游
`images.json` 内容；唯一数据源是当前角色中 ownership/ledger 验证通过且实际 enabled 的
Workshop Worldbook/Character inventory。Character 注册为 `type: "character"`，普通 Worldbook
注册为 `type: "sect"`，两者都原样使用发布 entry 的 ordered exact Images。同名同类型实体按
稳定 package/release/entry 顺序合并并对完整 Image 去重；同一名称同时成为 `character` 与
`sect` 时只让图片投影失败关闭，不抹掉合法 entry identity。索引及嵌套值全部冻结；`getImages()` 按
调用方可采取的动作区分失败：
可信结果没有图片为 `WORKSHOP_IMAGES_EMPTY`，ownership/ledger 或索引投影无效为
`WORKSHOP_IMAGES_INVALID`，宿主读取或订阅失败为 `WORKSHOP_IMAGES_READ_FAILED`，卸载后保留的旧
facade 为 `WORKSHOP_API_STALE`。公开错误只承诺 `code`，原始诊断仍留在内部 owner；任何失败都不会
返回部分、陈旧或伪造的空 index。卸载后的旧 facade 不可复活，后续安装创建新的冻结 API 身份。

`getEntry()` 批量返回 shipped v1 Envelope，当前 writer/reader 均支持 v1。每个 entry 只包含
`packageId + packageDisplayName + version + entryId + kind + displayName + primaryKeys`；仅当前角色关联、
Binding、Ledger、marker 和完整物理 inventory 闭合且实际 enabled 的受控 Character / Worldbook 有资格
进入。`primaryKeys` 只取当前受控物理 entry 的主 keys；Regex、控制词条、普通 Worldbook、
disabled/unmanaged 内容、secondary keys、正文、ReleaseDocument、Registry locator、mutation 与 session
信息都不公开。合法空集合 resolve `entries: []`；非法投影与宿主读取失败
分别拒绝 `WORKSHOP_ENTRIES_INVALID`、`WORKSHOP_ENTRIES_READ_FAILED`，旧 facade 仍拒绝
`WORKSHOP_API_STALE`。导航 URL 不属于该 identity/metadata 契约；term-widget 在 snapshot 通过 codec 与
`workshopOrigin` 信任校验后，使用共享 route builder 拼装 exact release 与 embed URL，再进入既有 URL
清洗和 allowlist。

Envelope 的 `revision` 只是同一 API identity 内 entry metadata 的 equality token。完整输入未变化时复用
冻结 content snapshot；仅图片变化时也复用未变化的 entry index 与 revision。真正进入 `mutating` 后，
成功及任何 post-mutation failure 都 fresh scan 实际状态，不能继续公开写入前缓存。没有图片的 enabled
entry 仍可由 `getEntry()` 返回，而 `getImages()` 可按图片语义返回 empty。

term-widget 把当前 Workshop entries 合并到静态 Wiki records，只维护一个 matcher、一个 streaming
controller、一个 MutationObserver 和同一套 popover/modal。Workshop record 匹配 `displayName` 与
trim、去空、按首次出现去重的 `primaryKeys`，并
使用 `workshop:${packageId}:${version}:${entryId}` identity；Character / Worldbook 分别复用现有
character / lore 大类样式。同名时当前安装的 Workshop entry 是 primary，Wiki record 仍作为
alternative。缺少简介、细类和缩略图时使用 `Workshop · 角色` / `Workshop · 世界书` 来源 badge 与通用
`——「作品名」` 来源署名，不伪造 Wiki 元数据；消费侧拼装链接后，点击继续打开 exact
`/workshop/embed/packages/:packageId/releases/:version/entries/:entryId` 页面，并复用共享 Frame、Media、
EmbedModalBridge 与文本 fallback。

被临时 access policy 拒绝的 exact embed 请求不会再落到没有 modal handshake 的普通 Workshop shell。
Proxy 只对 embed path 改写到复用 `EmbedModalBridge`、Workshop BrowserAuth facade 与 session refresh
bridge 的专用门禁；它先向 term-widget 宿主发送 ready，再按 unauthenticated、denied、provider
unavailable 分别展示登录、切换账户或同 URL 重试，认证成功后刷新原 exact URL。普通页面门禁、
allowed entry route、授权判定、cookie、sandbox 与 postMessage origin 边界不变。

随机角色池、entry index 与公共图片索引投影同一次 verified entity scan：`rand()` 与 `randLegacy()` 只
筛选 enabled Character 的 `displayName`，普通 Worldbook 即使带图片也永不进入角色池；没有图片
的 Character 仍可作为候选。

`rand()` 从全部候选的去重并集中抽取；`randLegacy()` 返回八个 slot，并保证同一批
可见姓名不重复。两者都以 `coreVersion + chatId + turn + 候选快照` 作为确定性输入；
Workshop 版 Regex 从提示词模板生成期的 `chatId` 和 `lastMessageId` 传入 seed，因此
同一聊天楼层的普通生成、regenerate 和 swipe 固定使用同一批角色，不依赖 Regex 调用
顺序、wall clock 或 generation event 缓存。候选不足时整体返回 `null`，不能无限重试。

SillyTavern 的 Tavern Regex 先于提示词模板处理，目标提示词模板又在生成期暴露
`chatId`、`lastMessageId` 并支持 async EJS；这些事实足以确定构建契约。真实目标
Tavern 仍须用 Prompt Inspector 回读八个 slot，作为 Scripts 发布前运行证据。

## 7. 本地识别与预览

LocalSnapshot 先通过原版 SourceBinding 的 UUID 与 `scriptName` 定位八条角色
Regex，再比较 CardManifest 中两套规范内容：

- 八条全部匹配原版：当前实现为原版组件；
- 八条全部匹配 Workshop 版：当前实现为 Workshop 组件；
- mixed、modified 或 custom，但八个物理 locator 仍唯一且正文、开关均可观测：逐项比较
  两套规范正文并保留距离更近的受评审 carrier；距离相同稳定选择原版组件。该 carrier
  只承担 implementation membership 与替换 source，不把用户正文误判为受评审内容；
- 缺失、重复、定位矛盾或内容/开关不可观测：无法建立安全 carrier，当前实现不可应用。

`disabled` 是运行配置，不参与两套实现的身份判断。命中一套实现时，只有该组件进入
`actual` 选择集合；另一组件是 Manifest 中可用的角色池备选方案，不应因为 Tavern 中不存在
第二组 Regex 而产生缺失诊断，也不得获得当前版本。八条运行配置的摘要只用于
展示 `enabled | mixed | disabled`，不决定 selection membership；即使八条全部停用，已识别
实现仍满足依赖并参与冲突。

无法建立安全 carrier 时保留实际内容并显示阻断诊断，不选择任一候选，也不能生成实现选择意图。
用户确认包含
组件替换的方案后，统一差异视图显示组件变化，并可展开查看八条 Regex 的内容差异。

角色池 implementation identity 不写入普通 CardComponent selection sidecar。它始终从当前八条
Regex 的物理 carrier 观察结果恢复，并在 apply plan 中使用显式 source/target peer。这样普通组件
可以按激活/停用语义持久化，而角色池仍保持“同八个物理槽位、两个受评审实现候选”的窄替换模型。

## 8. Tavern apply

应用组件替换时必须：

- 命中精确 CardManifest；
- 唯一定位八条目标 Regex；
- 以八条 Regex 作为同一个组件替换意图；
- 对每项携带共享契约限定的 source/target `entryId`、物理 UUID/名称、初始正文与目标正文；
- 保留 apply 前最新且已验证的 `disabled`；
- 写入后回读并确认八条均属于目标实现；
- 与 package ledger 同 revision 写入普通 CardComponent selection，但不得把 Legacy/Workshop
  implementation candidate ID写入该 selection；
- 角色、Regex 列表或目标内容漂移时，在首次写入前整案失败；
- 不为内建 Regex 建立 package ledger ownership。

如果 Tavern API 只能整组写入角色 Regex，controller 必须从 preflight 后的最新完整
列表生成写入值，并原样保留所有无关 Regex；不得用陈旧 snapshot 覆盖配置助手的
并发开关变化。

## 9. 决策记录

| ID | 决策 | 状态 | 当前结论 |
| --- | --- | --- | --- |
| DYI-001 | Workshop 是否识别上游人物 | 已确认 | 不识别，只理解 MOD/DLC Character |
| DYI-002 | inject 组件 | 已确认 | 每个 core 构建原版与 Workshop 两个组件 |
| DYI-003 | 组件关系 | 已确认 | 同步依赖 core，并互相冲突 |
| DYI-004 | Character package 依赖 | 已确认 | 由 MOD/DLC 发布者手动声明 |
| DYI-005 | resolver 职责 | 已确认 | 只处理已声明的依赖和冲突 |
| DYI-006 | CardManifest 内容 | 已实现 | source-backed/build-generated 最终态只允许共享契约锁定的八对关系，不使用 override |
| DYI-007 | 配置助手职责 | 已确认 | 继续管理八条 Regex 的 `disabled` |
| DYI-008 | 恢复语义 | 已确认 | 选择原版组件即恢复原版实现 |
| DYI-009 | legacy pools | 已确认 | 每个 core 静态构建，Workshop Character 动态加入 |
| DYI-010 | prompt batch 边界 | 已实现，本地 fixture 通过；目标运行证据待实测 | `coreVersion + chatId + lastMessageId` 确定同楼层批次，八个 slot 不重复 |

## 10. 不采用的方案

- 自动识别“包含 Character 的 package”并补依赖；
- 首次安装 Character 时建议或自动切换 Workshop 随机池；
- 让 resolver 根据条目内容推断依赖或组件选择；
- CardManifest 顶层 `buildOverrides` 或字段级 source/override/custom 状态；
- 同时安装两组竞争相同占位符的 Regex；
- 扫描角色卡世界书来识别上游 Character；
- 给 Workshop Character 增加玄天界/仙界等适配字段；
- 为内建 inject component 建立 package ledger ownership。
