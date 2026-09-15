# Workshop CardComponent 划分设计

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中以 pre-launch/current-only 为依据的原地重基线仅记录发布前收敛；后续演进必须遵循 [`schema-evolution.md`](./schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：V1 组件语义与本地识别/投影已实施；候选版本搜索已按 Accepted Route A 实施（WASM resolver）
>
> 日期：2026-07-20
>
> 最近更新：2026-08-17
>
> 上位架构：[`workshop-content-platform.md`](./workshop-content-platform.md)
>
> 本地配置预览：[`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md)
>
> 本地预览 ADR：[`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)
>
> 当前角色卡输入：[`source.json`](../../packages/catalog-data/data/cards/5.4.2/source.json)（v5.4.2；D15 分类基线与 D17 增量分析以 `5.3.0/source.json` 为输入，见第 4 节）

本文专门定义 DaoYuan 角色卡内置内容如何在构建期划分为 `CardComponent`，以及浏览器如何把真实本地条目匹配回这些稳定身份。V1 的分类、成员、身份、官方默认、开关、依赖链和加载顺序均已确认；运行期只允许匹配与降级，不得现场创造组件。完整本地快照、Registry Index 和统一差异视图以本地配置预览专项为准。

## 1. 目标

`CardComponent` 要同时解决三个问题：

1. 把角色卡内置内容投影为稳定、可理解的 Workshop 管理节点。
2. 让用户以功能单元为粒度停用内置内容，从而解决与 DLC/MOD 的依赖或冲突。
3. 在依赖图有效后，继续允许用户预览和开关组件内部的具体条目。

本文不讨论 `.dymod` 的创作、审核、签名、Blob 或账户权限；这些边界由上位架构负责。

## 2. 已确认边界

- 角色卡不是 Workshop 安装的包。
- `daoyuan.core`、门派扩展、正则注入、MVU 状态栏等内容合在一起才是角色卡本身。
- `daoyuan.core` 本身就是一个 `CardComponent`；它是必选解析根节点，不可停用。
- 其它内置组件可以被识别为已激活或未激活，也可以与 DLC/MOD 建立依赖或冲突；成员条目可以独立启停。
- 所有内置组件继承 `daoyuan.core` 版本，不单独维护 SemVer。
- “不单独维护 SemVer”只表示组件不独立发版；解析时每个组件的有效版本等于当前 `daoyuan.core` 精确版本，所有依赖与冲突仍使用 SemVer 约束。
- 如果某个内置功能未来可以独立下载和升级，它应成为 DLC，不再作为独立版本的 `CardComponent`。
- 依赖图和冲突处理只读取完整 `CardComponent` 的激活集合，不能读取条目开关。
- 依赖图有效后，统一差异视图允许预览并在内存临时方案中开关组件内的 Worldbook、Regex 与 Character 条目。
- 条目级开关不参与依赖解析，也不能用来绕过组件级冲突。
- 普通可选 CardComponent 的 owner 开关表达 activation membership：停用时组件退出依赖闭包并把全部成员条目停用；激活时组件重新进入依赖闭包，并按目标 core `source.json` 的官方默认值初始化成员。物理条目仍留在角色卡中，因此这不是 Package 的物理删除。
- 单个成员条目的开关只改变运行状态，不得反向改变组件 membership；package owner 开关同样只改变运行状态，package 的安装/卸载仍由 ledger membership 表达。
- 既有 SillyTavern 条目名称保持不变；Workshop 只建立稳定投影和版本 binding。
- V1 导入后的 `actual` 与初始 `proposed` 来自用户真实角色卡；目标版本 `source.json` 只提供构建期官方默认，用于对照、显式重置和新加入内容，不得在导入时覆盖用户现状。
- `daoyuan.worldbook.core.mvu` 表示角色卡内置的 MVU 数据与更新协议 Worldbook 组件。
- `daoyuan.worldbook.core` 表示未被人工划入专项组件的内置 Worldbook 兜底集合。
- `daoyuan.regex.core` 表示未被人工划入其它 Regex 组件的内置基础 Regex 集合。
- `daoyuan.regex.legacy_character_injection` 表示角色卡原有的八条随机人物名单
  Regex；`daoyuan.regex.workshop_character_injection` 表示 CardManifest 为同一
  core 构建的 Workshop 注入实现。两者继承相同 core 版本、使用相同 core 依赖并
  双向冲突。
- `daoyuan.regex.core.mvu.statusbar` 表示角色卡内置的 MVU 状态栏 Regex 组件。
- `daoyuan.core` 是唯一必选激活根；其它普通 `CardComponent` 是否进入激活集合由 current sidecar/bootstrap、显式 membership 动作或依赖闭包决定，角色池实现身份由物理 carrier 识别。

## 3. 模型层级

```text
CardComponent                        统一的角色卡组件模型
├── daoyuan.core                     required=true，依赖图根节点
├── daoyuan.<官方组件名称>           例如 daoyuan.桃花灼灼
├── worldbooks: WorldbookEntity[]    普通世界书实体
├── characters: WorldbookEntity[]    参与角色池的世界书实体
└── regex: RegexEntry[]              正则条目

WorldbookEntity
├── entryId: string                  稳定条目身份
├── displayName: string              Workshop 展示名
├── worldbook: WorldbookEntry        完整世界书字段
└── images[]                         共享的图片元数据与资源引用
```

各层职责不得混用：

- `daoyuan.core` 与其它内置组件使用同一种 `CardComponent` 模型，不再抽象单独的 CoreRoot 类型。
- `daoyuan.core` 同时表示目标角色卡版本、依赖图根节点和 Worldbook/Regex 之外的基础角色卡本体。
- `CardComponent.id` 是依赖和冲突可以引用的稳定官方组件身份，可以直接使用 `daoyuan.桃花灼灼` 这类官方中文名称；不强制编码底层条目类型或英文 slug。
- 每个具体条目的 `entryId` 是条目配置和跨版本迁移使用的稳定身份。
- 内置条目直接列在 `CardComponent.worldbooks`、`characters` 或 `regex` 中；DLC/MOD 使用 `WorkshopPackage` 中同名的三个数组，不建立通用 `contentOwner` 抽象。
- `SourceBinding` 只描述某个版本中的真实 SillyTavern 条目，不承担永久身份。

## 4. 当前源数据事实

以 `packages/catalog-data/data/cards/5.4.2/source.json` 为当前输入（D15 分类基线分析使用 5.3.0 输入，对应 Worldbook 320 条、Regex 17 条；当前 5.4.2 为 356 条、21 条）：

- Worldbook 位于 `data.character_book.entries`。
- Regex 位于 `data.extensions.regex_scripts`。
- Worldbook 使用 `enabled` 表示源默认状态。
- Regex 使用 `disabled`，Workshop 归一化为 `enabled = !disabled`。
- Worldbook 的数字 `id` 不适合作为跨版本稳定身份。
- Regex 虽有 UUID `id`，仍然只是源版本定位，不替代 Workshop `entryId`。
- 普通 Worldbook 与 Character 在底层都是 Worldbook 条目，并共享完整正文、展示名和图片结构；Character discriminant 只额外决定它是否进入 Workshop 随机角色池。

这些事实只能帮助校验 binding 和默认状态，不能自动决定组件边界。名称、目录、关键词或数组位置都不能被当作可靠分类规则。

## 5. CardComponent 记录形状

以下是 V1 已确认的领域形状；最终 Zod 字段约束由实现 Schema 落地：

```ts
type CardComponent = {
  id: string;
  displayName: string;
  description: string;
  required: boolean;
  memberEntryIds: string[];
  dependencies: Record<string, string>;
  conflicts: Record<string, string>;
};
```

`dependencies` 与 `conflicts` 的 key 是包或 CardComponent ID，value 是 SemVer 范围。CardComponent 不单独发布版本，但它在当前 `CardManifest` 中的有效版本等于 `coreVersion`。

## 6. 划分方案比较与结论

### 6.1 每个源条目一个组件

优点是映射直接；缺点是把依赖图退化成数百个实现细节节点，用户必须理解底层条目，而且与已经确认的“冲突开关粒度是功能组件”不一致。

### 6.2 按源类型或目录形成大组件

例如把全部 Regex 放进一个组件。模型简单，但任何第三方状态栏冲突都会迫使用户停用所有 Regex，粒度过粗。

### 6.3 按可独立关闭的功能单元人工划分

一个组件可以包含共同实现同一功能的一个或多个 Worldbook、Regex 或 Character 条目。依赖和冲突指向功能组件，条目页面仍负责细粒度预览与开关。

**已确认采用此策略。** 组件边界服从用户可理解、可独立停用、可独立产生冲突的功能单元，而不是 SillyTavern 的存储形状。组件归属由官方清单人工维护，构建流程只负责验证，不根据名称、目录或关键词自动分类。

### 6.4 第一个实际边界：MVU 与状态栏

当前 `v52/source.json` 中至少存在两类相关但职责不同的内容：

- Worldbook `227` 至 `231`：`[mvu_update]`、`变量列表`、变量输出格式及初始化等 MVU 数据和更新协议。
- Regex `42f2dc7e-7433-420e-a2c1-b66c4de0f3bb`：`MVU状态栏`，负责读取 MVU 数据并渲染交互界面。

第三方状态栏可能替换界面而继续使用原有 MVU 数据和更新协议。因此，是否把状态栏 Regex 与 MVU Worldbook 规则放进同一组件，会直接决定用户解决状态栏冲突时是否被迫同时停用底层变量能力。

已确认划分为两个组件：

```text
daoyuan.worldbook.core.mvu
├── [mvu_update]
├── 变量列表
├── [mvu_update]变量输出格式
├── [mvu_update]变量输出格式强调
└── [initvar] 初始

daoyuan.regex.core.mvu.statusbar
├── dependsOn: daoyuan.worldbook.core.mvu@<semver-range>
└── MVU状态栏
```

两个组件分别拥有 Worldbook 协议条目与 Regex UI 条目。状态栏组件通过 SemVer 范围硬依赖 MVU Worldbook 组件；用户停用状态栏组件时不会隐式停用它的前置组件。

### 6.5 Regex 基础组件

历史 V1 清单把除专项状态栏外的其它 Regex 全部归入 `daoyuan.regex.core`。角色卡
随机人物集成收敛后，八条 legacy 名单 Regex 从该兜底组拆出，并由每个 core 的
CardManifest 构建器同时生成一个互斥的 Workshop 实现：

```text
daoyuan.regex.legacy_character_injection
└── 八条 RANDOM_* legacy 注入 Regex

daoyuan.regex.workshop_character_injection
└── 八条 Workshop 随机人物注入 Regex
```

其余未被人工划入专项组件的基础 Regex 继续归属：

```text
daoyuan.regex.core
```

两个组件使用相同 core 依赖并双向冲突。包含 Character 的 MOD/DLC 是否依赖
Workshop 组件，由发布者手动声明；resolver 不扫描 package 内容生成隐式依赖。
两套实现对应同八条稳定角色 Regex，不能同时存在；组件切换保留当前 `disabled`，
Workshop 版仍兼容配置助手对玄天界/仙界成员开关的控制。

### 6.6 Worldbook 兜底组件

Worldbook 先按人工清单划入 MVU、门派等专项组件；完成专项划分后，所有仍未分配的 Worldbook 条目统一且唯一归属：

```text
daoyuan.worldbook.core
```

该组件成员的官方运行默认值读取 `source.json.enabled`；当全部受评审成员在本地快照中唯一定位且 selection authority 选择该 owner 时，组件作为已激活节点进入依赖图，成员是否全部停用不改变该激活事实。owner 激活动作按官方默认初始化每个成员，owner 停用动作停用全部成员。唯一归属构建校验必须保证专项条目不会同时残留在兜底组件中。

### 6.7 具体容器结构

CardComponent 与 WorkshopPackage 使用相同的三种明确条目数组，但归属由实际嵌套位置直接表达：

```ts
type WorldbookEntity = {
  entryId: string;
  displayName: string;
  worldbook: WorldbookEntry;
  images: Array<{
    assetId: AssetId;
    theme: string;
    tags: string[];
    comment?: string;
  }>;
};

type CardComponent = {
  worldbooks: WorldbookEntity[];
  characters: WorldbookEntity[];
  regex: RegexEntry[];
};

type WorkshopPackage = {
  worldbooks: WorldbookEntity[];
  characters: WorldbookEntity[];
  regex: RegexEntry[];
};
```

`.dymod` 生成器把三种数组分别规范化为 `worldbooks/`、`characters/` 与 `regex/`。两类 Worldbook 实体的 `worldbook` 字段都直接使用 DaoYuan `source.json` 当前采用的 SillyTavern 字段结构；发布边界只把 source image 的 `assetId` 解析为 canonical URL，输出上游 `images.schema.json` 的 exact Image，不维护 Character 专用转换模型。

DLC/MOD 的 Workshop `entryId` 是唯一领域身份。Worldbook 数字 `id` 只在单个 release 内唯一，Regex UUID `id` 由 Workshop 生成并跨 release 稳定；两者都不参与依赖关系，Worldbook 数字 `id` 也不参与 PackageRelease 版本变化时的稳定条目关联。

DLC/MOD 的发布默认开关只从条目正文派生：Worldbook 与 Character 使用底层 `enabled`，Regex 使用 `!disabled`。PackageRelease manifest/ReleaseDocument 中的 `defaultEnabled` 是不可单独编辑的派生投影，构建时必须与正文一致；它不进入全量 Registry Index。

### 6.8 Zod 验证与受控 schema migration

最终 JSON Schema 必须从具体、可组合的 Zod schema 产生或与其保持同源：

- `.dymod` V1 的完整 Worldbook、Regex 与 Character 正文 Schema 由 [`workshop-dymod-format.md`](./workshop-dymod-format.md#62-v1-条目正文-schema) 唯一维护，本文件不复制字段清单。
- `CardManifest` 的内置源读取器是另一条边界：它显式处理 DaoYuan legacy `source.json`，不能把 Catalog 的宽松字段投影或 `.dymod` 的当前严格发布 Schema 当作自己的 decoder。
- 分别定义 `worldbookEntrySchema`、`characterEntrySchema`、`regexEntrySchema`、`cardComponentSchema` 与 `workshopPackageSchema`。
- `characterEntrySchema` 组合完整 `worldbookEntrySchema` 与角色补充字段，不使用难以收窄的任意键对象。
- 所有持久化 envelope 显式携带整数 `schemaVersion`。
- 只有已上线或由 owning contract 明确登记为仍需读取的历史版本才拥有独立 Zod schema；通过
  `schemaVersion` 判别后逐步迁移到当前结构，并再次通过当前 schema 验证。
- 未知未来版本必须失败，不能回退为旧版或“尽量读取”。
- 编码只输出当前规范版本；业务代码只接收迁移并验证后的当前类型。
- 延续仓库已有 `@daoyuan/schema/versioned-envelope` 模式；若需要多步迁移，只扩展迁移链能力，不在 Workshop 另建平行 codec 体系。
- 已登记的 lazy migration 不得改写不可变发布物；历史发布物只在读取时迁移到内存中的当前视图。
- PostgreSQL 中已登记历史版本的可变数据在读取时只迁移到内存；下一次成功写操作才在同一事务中
  持久化当前 schema，GET 请求不得自动回写。
- Workshop 上线前原子 rebaseline 的图片、`.dymod`、ReleaseDocument 与 Tavern 契约只保留当前
  schema，旧值失败关闭；V1 `LocalSnapshot` 与临时方案不进入 PostgreSQL 或浏览器持久存储。

### 6.9 `daoyuan.core` 内容边界

`daoyuan.core` 代表目标版本中 Worldbook 与 Regex 之外的基础角色卡本体，包括角色卡元数据、description、system prompt、first message 等源字段。它仍使用统一 `CardComponent` 模型，但不要求为了填满条目数组而复制这些基础字段。

官方 `CardManifest` 只为 `daoyuan.core` 记录目标 core 版本、源角色卡定位和规范源内容哈希，用于内容变化提示与构建验证。V1 浏览器可以从本地快照只读预览基础角色卡字段，但不得把它们复制到服务端、编辑模型或临时方案写集。

### 6.10 `daoyuan.桃花灼灼`

v52 中以下四个明确关联的条目组成独立组件：

```text
daoyuan.桃花灼灼
├── dependsOn: daoyuan.worldbook.core >=5.2.0 <6.0.0
├── worldbooks
│   └── 势力详情：桃花宗
└── characters
    ├── 人物详情：桃幽
    ├── 人物详情：颜小落
    └── 人物详情：桃夭诺
```

四个源条目当前均启用，因此该组件的官方运行摘要为 `enabled`；物理 locator 只证明该组件可寻址，activation membership 仍由 component selection authority 决定，不能从运行摘要推导。v52 相比 v51 的其它新增条目不因版本同期出现而自动归入本组件；未被人工指定的 Worldbook 条目继续由 `daoyuan.worldbook.core` 兜底。

`daoyuan.桃花灼灼` 从 core 5.2.0 的 `CardManifest` 开始存在，有效版本随该 manifest 为 5.2.0。它硬依赖 `"daoyuan.worldbook.core": ">=5.2.0 <6.0.0"`，从而通过基础 Worldbook 继续连接到 `daoyuan.core`。其它组件或 DLC/MOD 可以用 `"daoyuan.桃花灼灼": ">=5.2.0 <6.0.0"` 声明依赖；目标 core 的 Manifest 不提供该组件、组件未激活或继承版本不满足范围时，依赖失败。成员运行停用不构成依赖失败。

### 6.11 `daoyuan.聚宝乾坤`

从 core 5.0.0 开始，万宝楼、黑金阁及其明确归属角色共同组成：

```text
daoyuan.聚宝乾坤
├── dependsOn: daoyuan.worldbook.core >=5.0.0 <6.0.0
├── worldbooks
│   ├── 势力详情:万宝楼
│   └── 势力详情:黑金阁
└── characters
    ├── 人物详情:金玉满
    ├── 人物详情:小翠
    ├── 人物详情:万金柝
    ├── 人物详情:万璇玑
    └── 人物详情：百铃          # core 5.2.0 起
```

组件从 core 5.0.0 开始包含万宝楼、黑金阁和最初四名角色；core 5.2.0 加入明确归属黑金阁的角色百铃。对应源条目在各自引入版本均启用，因此组件默认开启，条目摘要为 `enabled`。叶焚渊、显宝、海伊等同期新增但不归属万宝楼或黑金阁的角色，不得因版本同期出现而混入本组件。

## 7. 已完成的设计范围

以下范围均已通过第 8 节决策记录确认：

1. 组件的基本划分原则与成员关系。
2. `daoyuan.core` 与其它内置组件之间的条目划分边界。
3. 组件分类和稳定 ID 语法。
4. 组件级官方默认如何严格从 `source.json` 推导，并与本地 `actual` 分离。
5. 组件与条目两层开关的合成语义。
6. 通过构建期登记的正式名称或 alias 精确识别 `CardManifest`，再在已确定 Manifest 内使用 SourceBinding 匹配真实条目。
7. 内置组件之间以及与 DLC/MOD 的依赖、冲突声明方式。
8. 组件和条目的加载顺序。
9. `CardManifest` 精确 Schema、构建校验与管理员评审流程。
10. 现场只执行真实内容匹配与逐项降级，不动态推断组件语义。

## 8. 决策记录

### D1：组件按功能单元人工划分

- 状态：已确认
- 决策：一个 `CardComponent` 可以包含共同实现同一功能的一个或多个条目。
- 边界：功能单元必须能被用户理解、独立关闭，并作为完整节点参与依赖和冲突解析。
- 维护：官方人工声明组件与条目的关系；构建不得依据源名称或目录自动猜测归属。

### D2：条目归属唯一

- 状态：已确认
- 决策：同一角色卡版本中，一个内置 `ManagedEntry` 最多只能归属一个 `CardComponent`，不能同时成为多个组件的成员。
- 共享能力：多个组件需要同一能力时，将该能力及其条目划为独立组件，由使用方声明依赖。
- 包边界：DLC/MOD 中的条目归属对应 `WorkshopPackage`，不归属 `CardComponent`。
- 校验：`CardManifest` 构建必须拒绝重复组件归属；兜底组件是否覆盖某类未归属内置条目，由该类目的专项决策负责。

### D3：`daoyuan.core` 是必选 CardComponent

- 状态：已确认
- 决策：`daoyuan.core` 不使用额外领域类型；它就是 `required: true` 的 `CardComponent`，同时作为依赖图根节点。
- 所有权：划入核心的条目直接归属 `daoyuan.core`。
- 约束：用户不能停用 `daoyuan.core`；其它组件使用相同模型并以 `required: false` 表示可停用。

### D4：MVU Worldbook 与状态栏分组件

- 状态：已确认
- `daoyuan.worldbook.core.mvu`：拥有 `[mvu_update]`、`变量列表`、变量输出格式与初始化等 Worldbook 条目。
- `daoyuan.regex.core.mvu.statusbar`：拥有 Regex 条目 `MVU状态栏`。
- 边界：停用状态栏组件不得连带停用 MVU Worldbook 数据与更新协议。
- 依赖：`daoyuan.regex.core.mvu.statusbar` 通过 SemVer 范围硬依赖 `daoyuan.worldbook.core.mvu`；依赖方向不可反转。

### D5：只有 `daoyuan.core` 是必选安装根

- 状态：已确认
- 决策：`daoyuan.core` 是唯一 `required: true` 的组件；其它 `CardComponent` 都是可选激活节点。普通可选组件的 owner 开关是 membership 动作：停用退出选择集合，激活重新进入选择集合。
- 物理边界：停用不删除角色卡内置条目，而是从依赖闭包摘除 owner，并把所有安全定位的成员条目停用；这与 package 卸载会移除 ledger-owned 实体不同。
- 命名：组件 ID 中出现 `core` 只是命名空间的一部分，不赋予必选激活语义；例如 `daoyuan.worldbook.core.mvu` 仍是可选激活节点。

### D6：组件选择集合与运行摘要是两个独立事实

- 状态：已确认
- 条目摘要：已激活组件按成员条目的有效开关派生为 `enabled`、`mixed`、`disabled` 或 `unknown`；它只描述运行状态。
- 示例：官方 v52 默认中，`daoyuan.worldbook.core.mvu` 有 3 个源启用条目和 2 个源禁用条目，因此默认摘要为 `mixed`；用户真实快照的摘要必须按匹配后的实际开关另行计算。
- 构图：`proposal.components` 是组件选择事实，`proposal.packages` 是 Package 安装事实。只有拟议 membership 中的节点进入依赖、冲突和加载图；组件成员即使全部停用，只要 owner 仍在 membership 中就继续满足依赖。`actual` 只提供真实 before 对照；actual-only 普通组件表示将停用，actual-only package 表示将物理卸载，proposal-only 节点按类型表示准备激活组件或准备安装 Package。
- 物理可寻址性按条目判断：普通组件有可安全定位且开关可观测的成员时即可操作这些成员；新增但本地没有匹配候选的成员保留诊断，不恢复默认、不生成写入。重复候选、定位矛盾或已有条目的开关不可读仍不能当作缺失跳过，否则会把仍在运行的内容误报为已停用。零成员组件和必选根可参与逻辑选择，角色池实现组仍使用下述整体定位规则。
- 普通组件身份由 `CardComponent.id + coreVersion` 唯一确定；`cardManifestHash` 不参与身份比较或选择决策。Scripts 继续在既有 v1 sidecar 中保存普通可选组件 ID。同一 coreVersion 下，读取时合并当前可定位且有启用成员的组件与仍有效的历史选择，保留原生编辑、重新分类后的物理开关，以及旧选择中已选但全关闭的组件。退役 ID 被忽略，必选状态按当前 Manifest；此过程不依赖 hash 是否变化。显式停用仍通过原子 apply 关闭安全成员并移除选择，因此下次读取不会自行加回；用户随后在 Tavern 原生启用条目时，会重新识别其当前组件。不同 coreVersion 保留现有从必选根重新求解规则。
- 旧格式兼容：规范的 v1 sidecar 原样读取，历史 ID 数组在共享字段 schema 内排序、去重，snapshot/apply plan 继续携带 `cardManifestHash` 供旧解码器接受；新 source selection 比较只使用 null 状态、coreVersion 和组件 ID 集合。仅 hash 损坏的已知 v1 记录可在持久读取边界恢复，其它身份／事务字段仍须有效。恢复时 hash 使用全零 SHA-256 格式的保留占位值，表示内容未知，不是实际摘要，也不用于选择；读取不写回，成功 apply 沿用现有 writer；普通 proposal 使用当前 Manifest 元数据，只卸载保留来源元数据／占位值。未知未来 schema 不回退。
- 更新后的应用：停用普通 owner 只停用可安全定位的条目。非空但全部成员确实缺失的普通可选组件不继承旧选择，也不作为可激活依赖；不能靠选择记录伪造物理内容。成功 apply 沿用现有 sidecar v1 写入当前有效选择，不新增映射表、迁移版本或后台写回。
- 实现组例外：角色池 Legacy/Workshop 两个 implementation candidates 不进入普通组件 sidecar。只要八个物理 locator 唯一且可观测，整组正文即使 modified、mixed 或 custom 也归到内容最接近的受评审 carrier；距离相同稳定选择 Legacy。只有 locator 缺失、重复、矛盾或状态不可观测才不可应用。
- 存储：普通组件 sidecar 与 package ledger 使用同一控制条目和相同 `installationId + revision + planHash` 原子写入，但拥有两个独立的 shipped strict v1 schema；它不进入 Neon、Redis、浏览器存储或服务端 session，却会持久留在 Tavern。当前 reader 分别支持各自 v1；不补回从未发布的旧 package ledger / sidecar 形状，后续版本必须迁移仍可到达的 v1 bytes。
- 冲突：所有已激活组件都参与依赖与冲突解析；`mixed` 或 `disabled` 都不能绕过组件级关系。
- 官方激活：普通 owner 的“激活组件”同时加入 membership 并按 Manifest 默认初始化成员；单个成员的“恢复默认”只重置该条目，不改变 membership。整组恢复默认复用相同的条目可编辑规则，只处理可编辑成员，缺失／未知成员保持原状态；至少一个成员可恢复时提供批量操作，只读或过期快照不提供。

### D7：条目开关不改变组件选择集合

- 状态：已确认
- 决策：用户在统一差异视图中停用组件内全部条目后，组件 activation membership 保持不变，组件不会在应用前自动退出求解图；条目默认重置同样不得反向改写组件选择集合。该规则统一适用于普通组件和实现组件，不按组件 ID 分支。
- 展示：组件的拟议条目摘要可以为 `disabled`，但节点仍以“已激活、全部停用”留在主图并满足依赖、参与冲突；不得显示“应用后移除”。
- 边界：条目编辑永远不得改写组件选择集合。只有显式激活/停用动作或 resolver 的完整选择闭包可以改变 `proposal` component membership；成功 Tavern apply 接受这份既有集合，不从条目摘要重建激活状态。

### D8：组件激活与停用批量更新成员条目

- 状态：已确认
- 普通 owner 停用：用户停用普通可选 CardComponent 时形成 component hard exclusion，resolver 不得把它作为传递依赖重新加入；求解成功后 owner 退出 `proposal.components`，所有 Worldbook、Character 和 Regex 成员条目在同一 apply plan 中设为停用。
- 普通 owner 激活：激活动作形成 component hard root；求解成功后 owner 进入 `proposal.components`，所有成员按精确 `CardManifest` 中从目标 core `source.json` 派生的官方默认初始化，不恢复停用前的逐条调整，也不简单地全部启用。
- 后续调整：组件激活后，用户仍可在统一差异视图中逐项修改；这些变化只持续到下一次 owner membership 动作或会话销毁。Workshop 不在不同 core 版本之间迁移临时方案。
- 原子性：普通 owner membership 与成员目标状态由 resolver-backed 动作一次提交，并支持整次撤销；单个成员条目的运行开关仍直接编辑 proposal，不调用 resolver。
- 依赖所需激活：若依赖闭包需要一个未激活普通组件，resolver 只能从当前 Manifest 中物理可寻址的 candidate 选择并激活它，同时使用官方默认；没有安全 locator 时不得凭依赖现场合成。

### D9：Regex 按独立功能与物理生命周期拆分

- 状态：已确认
- 归属：三条变量更新 Regex（`[不发送]去除变量更新`、`[美化]变量更新中`、`[美化]完整变量更新`）及 `不输出思考` 归入 `daoyuan.regex.core`；`合理性审查`、`天道战斗审查`、`防全知` Worldbook 条目归入 `daoyuan.logic_review`（以各版本实际存在条目为准）；两个动态相遇 Regex 分别归入对应 encounter 组件；`开局创造人物2` 归入 `daoyuan.character_creator`；角色池八条 Regex 由 Legacy/Workshop 实现组拥有；只有剩余非专项 Regex 归入 `daoyuan.regex.core`。MVU 状态栏保持独立且不在本次拆分范围。
- 激活：`daoyuan.regex.core` 只有在全部受评审成员从实际快照中唯一定位且 selection authority 选择该 owner 时才进入依赖图；运行摘要不参与该判断。
- 条目默认：每次执行 owner 激活动作时，每条 Regex 独立读取目标 core 的 `source.json.disabled`，归一化为 `enabled = !disabled`；源禁用条目保持禁用。
- 摘要：各组件的默认运行摘要从自身成员默认值派生，不参与 activation membership 解析。

### D10：剩余 Worldbook 统一归入 `daoyuan.worldbook.core`

- 状态：已确认
- 归属：先按人工清单移出 MVU、门派等专项条目；其余全部 Worldbook 条目唯一归属 `daoyuan.worldbook.core`。
- 激活：`daoyuan.worldbook.core` 只有在全部受评审成员从实际快照中唯一定位且 selection authority 选择该 owner 时才进入依赖图；运行摘要不参与该判断。
- 条目默认：每次执行 owner 激活动作时，每条 Worldbook 独立读取目标 core 的 `source.json.enabled`；owner 停用动作停用全部成员条目。
- 校验：构建必须拒绝专项组件与兜底组件之间的重复归属，并拒绝没有归属的 Worldbook 条目。

### D11：Worldbook 与 Character 共享完整实体结构

- 状态：已确认
- 决策：Character 的底层类型仍是 Worldbook；Workshop 不建立与 Worldbook 平行的第三种源条目类型。
- 结构：普通 Worldbook 与 Character 都直接包含 `displayName`、完整 `WorldbookEntry` 和同形 `images`；只有外层 discriminant 不同。实体名称全链复用同一个 Image entity name schema，取上游 key 的 100 字、非空、无首尾空白约束与 `.dymod` NFC/LF canonical text 约束的交集。
- 容器：`CardComponent` 与 `WorkshopPackage` 都分别拥有 `worldbooks`、`characters`、`regex` 三个明确数组；不使用通用 `contentOwner`。
- 组件：存在 `CharacterEntry` 不会自动生成或要求新的 `CardComponent`。
- 角色池：只有 Character 的 `displayName` 参与 Workshop Regex 随机候选；普通 Worldbook 永不参与。
- 原始数据：图片元数据和角色分类不得改写既有 SillyTavern Worldbook 正文。

### D12：Schema 必须适合 Zod 严格验证和受控 migration

- 状态：已确认
- 结构：使用具体可组合的条目与容器 schema，不使用通用 owner、任意键 facet 或无法可靠收窄的万能对象。
- 版本：持久化或跨进程 Envelope 使用 `schemaVersion`；只有已上线或由 owning contract 明确登记的
  历史 schema 才进入 migration，迁移后的数据必须再次通过当前 Zod schema。
- 兼容：未知未来版本失败；编码只产生当前版本。
- 迁移：已登记旧数据只 lazy 迁移为内存中的当前类型，不原地重写不可变发布物；可变 PostgreSQL
  数据只在下一次成功写操作中事务性保存为当前 schema，GET 不回写。发布时的图片、`.dymod`、
  ReleaseDocument 与 Tavern ledger/session plan 是 shipped baseline；当前不补回未发布旧形状，
  后续破坏性版本必须读取仍可达的发布版本。
- 本地输入：V1 第三方角色卡 JSON 从 `unknown` 本地解码为有界投影，不要求携带 Workshop Envelope；未来 V2 `LocalSnapshotProvider` 消息使用独立的版本化 Envelope。原始快照和临时方案不因迁移写入持久介质。

### D13：`daoyuan.core` 代表基础角色卡本体

- 状态：已确认
- 内容：`daoyuan.core` 代表 Worldbook、Regex 之外的基础角色卡字段，并作为目标 core 版本与依赖图根节点。
- 存储：官方 `CardManifest` 记录版本、源定位和规范内容哈希；用户实际基础正文只留在当前浏览器内存，不复制到服务端或独立可编辑模型。
- 编辑：V1 允许本地只读预览，但不允许编辑或覆盖 description、system prompt、first message 等基础角色卡字段。
- 组件关系：`daoyuan.worldbook.core` 与 `daoyuan.regex.core` 是可独立运行停用的安装节点，不属于 `daoyuan.core` 的内部子对象。

### D14：功能扩展使用官方 CardComponent 名称

- 状态：已确认
- 决策：组件 ID 表达官方定义的功能或扩展单元，不根据其成员类型自动生成 `worldbook`、`character` 或 `sect` 分类路径。
- 示例：桃花宗相关扩展使用 `daoyuan.桃花灼灼`，不使用 `daoyuan.worldbook.sect.taohua`。
- 字符：CardComponent ID 可以包含稳定的官方中文名称；DLC/MOD ID的小写 ASCII 规则不适用于 CardComponent ID。
- 稳定性：正式进入 `CardManifest` 后 ID 不因展示文案调整而改名；如语义发生替换，应创建新 ID 并显式迁移。

### D15：`daoyuan.桃花灼灼` 的成员边界

- 状态：已确认
- Worldbook：`势力详情：桃花宗`。
- Character：`人物详情：桃幽`、`人物详情：颜小落`、`人物详情：桃夭诺`。
- 默认：四个源条目均启用，因此官方运行摘要为 `enabled`；该摘要不决定 activation membership。
- 依赖：`daoyuan.桃花灼灼` 硬依赖 `"daoyuan.worldbook.core": ">=5.2.0 <6.0.0"`，不能成为与角色卡根断开的孤立节点。
- 排除：v52 的其它同期新增条目不自动归入本组件，仍由 `daoyuan.worldbook.core` 兜底，除非后续人工划入其它组件。

### D16：CardComponent 依赖必须带 SemVer

- 状态：已确认
- 有效版本：每个 `CardComponent` 的有效版本等于当前选中 `daoyuan.core` 的精确版本；组件没有独立 release 或独立版本号。
- 关系：依赖和冲突 CardComponent 时仍必须声明 SemVer 约束，解析器用目标组件继承的 core 版本进行匹配。
- 示例：依赖 `daoyuan.桃花灼灼` 的包可以声明 `"daoyuan.桃花灼灼": ">=5.2.0 <6.0.0"`，从而要求该组件已激活且其继承版本满足范围；成员运行开关不参与判断。
- 根版本门禁：每个正式包与非根 CardComponent 都必须沿硬依赖路径最终连接到 `daoyuan.core`；可以直接依赖 core，也可以通过其它节点间接到达，不再设置独立 `compatibility` 字段。

### D17：`daoyuan.聚宝乾坤` 的成员边界

- 状态：已确认
- 起始版本：从 core 5.0.0 的 `CardManifest` 开始存在，有效版本继承 core。
- Worldbook：`势力详情:万宝楼`、`势力详情:黑金阁`。
- Character：从 5.0.0 起包含 `人物详情:金玉满`、`人物详情:小翠`、`人物详情:万金柝`、`人物详情:万璇玑`；从 5.2.0 起增加 `人物详情：百铃`；从 5.4.0 起增加黑金阁影面暗探 `人物详情：谭茜`，使用稳定身份 `daoyuan.character.谭茜`。
- 版本清单：5.0、5.1、5.2 各自拥有独立 `CardManifest`；同一组件 ID 在不同清单中可以拥有不同成员。Workshop 不把 5.1 配置升级或迁移成 5.2 配置。
- 默认：所有成员在各自引入版本的源状态均为启用，因此官方运行摘要为 `enabled`；该摘要不决定 activation membership。
- 依赖：硬依赖 `"daoyuan.worldbook.core": ">=5.0.0 <6.0.0"`，并由基础 Worldbook 继续连接到 `daoyuan.core`。
- 排除：与万宝楼、黑金阁无明确归属关系的同期新增角色不进入本组件。

### D18：本地快照绑定精确 CardManifest

- 状态：已确认
- V1 输入：用户在 Workshop 页面明确选择一份完整角色卡 JSON；浏览器本地解析、验证和匹配，不向服务端传输角色卡字段或派生状态。
- V2 输入：未来 SillyTavern 插件通过同一语义的版本化 `LocalSnapshotProvider` 提供主世界书、插件受控额外世界书和实际生效 Regex；这不改变组件身份或 Manifest 语义。
- 解析：只有 `data.name` 精确命中固定 Registry Index 中构建期登记的正式名称或 alias 后，本地 resolver 才能用该 core 版本选择兼容 DLC/MOD release，并判断 CardComponent 的存在性与继承版本。
- 非目标：Workshop 不安装或升级角色卡，也不存在“把单个 CardComponent 从 5.1 升到 5.2”的操作。
- 隔离：5.1 和 5.2 使用各自完整的 Manifest、本地匹配上下文和临时方案，不是同一持久配置上的增量迁移。
- 成员变化：百铃只出现在 5.2 的 `daoyuan.聚宝乾坤` 中；5.1 匹配和 resolver 不会看到该成员，也不需要迁移它。
- 能力声明：V1 只能验证所选角色卡文件可见的作用域，额外世界书、全局 Regex 和预设 Regex 必须标记为 `unverified`；只有未来 V2 完整快照才能给出完整兼容结论。

### D19：CardManifest 只使用登记名称精确识别

- 状态：已确认
- 上游边界：现有和未来 DaoYuan 角色卡保持原始 SillyTavern JSON 形态；Workshop 不要求向角色卡增加 `coreVersion`、`cardId`、Workshop metadata 或其它辅助字段。
- 唯一路径：浏览器用 `data.name` 对固定 Registry Index 中 CardManifest 构建期登记的正式名称和 alias 做精确匹配；命中唯一 Manifest 时标记为 `exact`。
- 禁止推断：名称被修改或无法精确命中时，不能再用 SourceBinding 覆盖率、版本特征组件、正文相似度、数组位置、内容哈希或“只剩一个候选”推断 Manifest。
- 受支持门禁：所有可识别名称必须随已发布 `CardManifest` 登记；不得从任意名称中的版本号动态生成、维护运行时隐藏 alias 或回退清单。
- 失败与降级：未命中或登记冲突返回 `CARD_MANIFEST_NAME_MISMATCH` 并进入 `unsupported-card`。页面仍提供通用 JSON 只读预览和固定 Index 能证明的精确 PackageRelease 历史诊断，但停用官方默认比较、core/CardComponent 求解和未来应用能力；这是 error-level 无 verdict，不是依赖方案 `invalid`。
- 条目匹配：SourceBinding 仅在 CardManifest 已精确确定后用于把真实内置条目匹配回稳定 `entryId`，不参与 Manifest 身份选择。
- 维护：未来每个受支持角色卡版本通过新增构建期 `CardManifest`、正式名称/alias、SourceBinding 和精确名称测试接入。

### D20：所有非根解析节点必须连接到 `daoyuan.core`

- 状态：已确认
- 根链约束：除 `daoyuan.core` 外，每个 `CardComponent`、DLC 和 MOD 都必须通过一个或多个硬依赖最终连接到本地快照匹配并确认的 `daoyuan.core`；`CardManifest` 构建、PackageRelease 发布校验和浏览器本地 resolver 都必须拒绝孤立节点。
- 直接与间接：节点不必直接声明 core dependency。依赖另一个能够到达 core 的组件或包，也满足根链约束。
- 发布门禁：新的 PackageRelease 必须至少能在当前支持的一个精确 core 版本上完成全依赖求解；用户在临时方案中启用或切换 release 时，再针对本地快照确认的实际精确 core 版本求解。
- 版本约束：根链上的每条依赖仍使用 SemVer 范围，并以各组件继承的当前 core 精确版本进行匹配。
- 基础 Worldbook：`daoyuan.worldbook.core` 依赖 `"daoyuan.core": ">=4.9.0 <6.0.0"`。
- 基础 Regex：`daoyuan.regex.core` 依赖 `"daoyuan.core": ">=4.9.0 <6.0.0"`。
- MVU Worldbook：`daoyuan.worldbook.core.mvu` 依赖 `"daoyuan.worldbook.core": ">=4.9.0 <6.0.0"`。
- MVU 状态栏：`daoyuan.regex.core.mvu.statusbar` 依赖 `"daoyuan.worldbook.core.mvu": ">=4.9.0 <6.0.0"`。
- 聚宝乾坤：`daoyuan.聚宝乾坤` 依赖 `"daoyuan.worldbook.core": ">=5.0.0 <6.0.0"`。
- 桃花灼灼：`daoyuan.桃花灼灼` 依赖 `"daoyuan.worldbook.core": ">=5.2.0 <6.0.0"`。

```text
daoyuan.core
├── daoyuan.worldbook.core
│   ├── daoyuan.worldbook.core.mvu
│   │   └── daoyuan.regex.core.mvu.statusbar
│   ├── daoyuan.聚宝乾坤
│   └── daoyuan.桃花灼灼
└── daoyuan.regex.core
```

### D21：V1 CardComponent 清单收敛

- 状态：已确认
- 当前受支持版本按实际条目存在性最多定义十五个组件：七个既有基础/内容组件、`daoyuan.logic_review`、两个 realm、两个 encounter、`daoyuan.character_creator`，以及 Legacy/Workshop 两个角色注入实现。
- Worldbook 兜底：除 MVU、logic review、realm、聚宝乾坤与桃花灼灼的已确认成员外，其余内置 Worldbook/Character 条目归入 `daoyuan.worldbook.core`。
- Regex 兜底：除 MVU 状态栏、encounter、character creator 与角色注入实现的已确认成员外，其余内置 Regex 归入 `daoyuan.regex.core`。
- 禁止猜测：V1 不再根据势力、角色关系、条目名称或同版本新增批次自动拆出更多组件。
- 后续拆分：只有出现明确的独立停用、依赖或冲突需求时，才在新版本 `CardManifest` 中人工建立稳定组件并调整该版本成员归属；不得在运行时动态分组。

### D22：内置 `entryId` 独立于组件归属

- 状态：已确认
- 全局身份：每个内置条目拥有稳定、全局唯一的 `entryId`，例如 `daoyuan.worldbook.mvu_update`、`daoyuan.character.桃幽`、`daoyuan.regex.mvu_statusbar`。
- ID 结构：`entryId` 表达 DaoYuan 命名空间、条目类型和人工维护的稳定键，不编码所属 CardComponent 或 core 版本。
- 组件引用：每个版本的 `CardManifest` 只通过 `entryId` 声明成员归属；把条目从兜底组件人工拆入专项组件时，`entryId` 保持不变。
- 源定位：Worldbook 数字 ID、原始 comment，Regex UUID、scriptName 和内容哈希都属于该 core 版本的 `SourceBinding`，不替代 `entryId`。
- 临时方案边界：稳定 `entryId` 用于官方映射、资源关联和当前 Manifest 内的 `actual -> proposed` 引用；它不授权把不同 core 版本的临时方案互相迁移。

2026-09-12 分类修正：上述六项移动仅改变组件归属及说明，保留条目 ID、来源绑定、正文、实际开关、默认值和组件依赖冲突。重新生成当前 Manifest 与开局身份引用；历史签名 Index 中的旧 Manifest 保持原始内容和哈希。发布沿用现有 Registry 兼容重算与 generation 原子切换。酒馆同一卡版本的旧选择按 D6 保留，应用时仅更新选择记录中的旧格式 Manifest 元数据，不因重新分类产生条目开关修改；不增加 schema、哈希别名或迁移登记表。

### D23：Worldbook Image 直接对齐上游契约

- 状态：已确认
- 结构：普通 Worldbook 与 Character 共享稳定 `entryId`、Workshop `displayName`、完整 `WorldbookEntry` 和有序 `images`。
- Source/发布边界：编辑中的 Image 使用当前 package 的稳定 `assetId`；发布后直接是 `{ url, theme, tags, comment? }`，与 `third-party/Daoyuan/images.schema.json` 完全同形。
- 闭包：编译器用签名 manifest 的 public Blob URL 解析 `assetId`；ReleaseDocument、Tavern plan、durable ledger 与公共 API 只传 exact Image，不保存 projector 或 `imageAssets` 并行字典。
- 不复制语义：性别、境界、势力等角色设定继续保留在 Worldbook 内容中，不复制为 Workshop 角色字段。
- 当前边界：发布时本契约只有 v1 writer/reader；未发布的 portrait/variant 形状失败关闭。v1 已是 shipped baseline，后续破坏性变化必须升版并保留仍可达的 v1 reader。

```ts
type WorldbookEntity = {
  entryId: string;
  displayName: string;
  worldbook: WorldbookEntry;
  images: SourceImage[];
};

type SourceImage = {
  assetId: AssetId;
  theme: string;
  tags: string[];
  comment?: string;
};
```

### D24：SourceBinding 容忍正文修改但拒绝模糊定位

- 状态：已确认
- Worldbook：在已确定 Manifest 内，仅在当前主世界书中按该版本 binding 的数字 UID 定位。UID 唯一即可建立稳定候选，名称、备注、大小写和后续行变化不参与定位；不同 UID 的同名条目不竞争。此规则同样覆盖来源为 Worldbook 的内置人物条目。
- Regex：在已确定 Manifest 内，仅以该版本 binding 的 UUID 定位；同名不同 UUID 不竞争，重复 UUID 仍是歧义。应用计划使用捕获到的实际名称和正文做写前比较，不再要求名称与 Manifest 相同。
- Workshop inject Regex：通过构建期显式关联的原版 `entryId` 定位同一组角色 Regex，
  再以整组规范内容区分原版、Workshop 版或未可靠识别；不得现场推断关联。
- 内容修改：定位唯一后，正文、当前开关、注入深度和其它非定位字段变化不会丢失稳定身份；该条目标记为 `modified` 并继续保留真实内容。
- 内容哈希：`contentHash` 既用于官方 `source.json`、`CardManifest` 与 binding 的构建期漂移校验，也用于运行期把已定位条目区分为 `exact` 或 `modified`；哈希不承担组件或条目的操作身份。缺少 Tavern 比较基准只将内容状态标为未知；只要 locator 唯一且开关可读，`unverified` 的内置条目仍可操作，不能因此把整个组件判为不可用。包的未验证库存不受此放宽影响。
- 失败处理：不存在目标 UID／UUID 为 `unmatched`，同一个物理 ID 有多个候选为 `ambiguous`；名称相似度和数组位置不用于补猜身份。文件导入和 Tavern 读取共用 ID 定位入口，诊断可展示名称差异，内容哈希仍保留各自原有口径。
- 候选提示：名称或正文相似度只能向用户展示人工确认候选；未经确认不能转换为官方身份。

### D25：内置条目默认只拥有开关；inject component 是窄例外

- 状态：已确认
- V1 内存投影：`proposed` 对每个可靠匹配的内置条目只引用稳定 `entryId` 和归一化 `enabled`；真实完整条目仍只存在于只读 `LocalSnapshot`，不会复制进持久配置。
- V1 非目标：第一版不把调整应用回角色卡，也没有服务端或浏览器持久化 writer。
- V2 Worldbook 边界：未来插件只允许切换安全匹配的主世界书条目 `enabled`；不得新增、改写或删除主世界书条目。
- V2 Regex 边界：插件只安装和管理自己拥有的角色级 MOD Regex；角色中其它既有 Regex、全局 Regex 和预设 Regex 只参与预览与冲突检查，不得被插件修改或删除。
- inject 例外：精确 CardManifest 可以为八条 legacy 随机人物 Regex 发布原版与
  Workshop 两个互斥组件实现。组件切换必须保留 UUID、名称、行为字段和当前
  `disabled`；CardManifest 不使用字段级 override 或任意 JSON Patch。
- 例外闭包：允许的 core、两个组件 ID、slot 顺序与八对 source/generated entry
  由共享 reviewed contract 唯一登记；catalog integrity、LocalSnapshot admission 与
  apply-plan decoder 均拒绝第九项、替代 ID、错误 owner 或其它 build-generated Regex。
- 禁止覆盖：除用户确认的 inject component 切换外，任何阶段都不得写入既有条目的原始名称、正文、注入深度、位置、触发词、排序或其它非受控设置；用户修改必须保留。
- 预览：条目正文优先读取用户实际快照；官方 `source.json` 只提供默认值和官方参考视图，不覆盖用户内容。

```ts
type BuiltinEntryConfig = {
  entryId: string;
  enabled: boolean;
};
```

### D26：默认值存 CardManifest，当前值来自 LocalSnapshot

- 状态：已确认
- 官方默认：每个版本的不可变 `CardManifest` 为每个内置条目保存从对应 `source.json` 推导的 `defaultEnabled`。
- 用户现状：`actual` 从本地快照中可靠匹配的真实条目读取；`proposed` 初始与 `actual` 一致，只在当前 Workshop 消费者标签页内存中记录调整。
- 来源锁定：当前预览固定精确 `coreVersion + cardManifestHash + trustDomain + RegistrySnapshot generation + indexSha256`，确保默认值、成员关系、SourceBinding 和 package 候选来自同一组不可变事实。
- 使用时机：`defaultEnabled` 只用于对照、单个条目显式恢复默认和组件首次激活；正常导入本地快照不能重新套用默认值。
- 展示：统一差异视图同时读取 `actual`、`default` 与 `proposed`，但每个条目只显示一个行内变化上下文，不创建左右双面板。
- 不重复：临时方案不复制 `defaultEnabled` 或原始条目正文；页面关闭后整个方案丢失。

```ts
type ManagedEntryDefinition = {
  entryId: string;
  defaultEnabled: boolean;
  sourceBinding: SourceBinding;
};

type BuiltinEntryConfig = {
  entryId: string;
  enabled: boolean;
};
```

### D27：Package 与普通 CardComponent 使用不同生命周期语义

- 状态：已确认
- Package 运行语义：DLC/MOD owner 开关只批量关闭成员或按当前精确 ReleaseDocument 默认恢复；package membership、依赖、冲突与 load order 保持不变。用户显式卸载 package 才形成 package hard exclusion，并在 apply 中物理移除 ledger-owned 实体。
- 普通组件 membership：普通可选 CardComponent 的 owner 开关直接表达停用/激活。停用形成 component hard exclusion、退出依赖闭包并全关成员；激活形成 component hard root、重新进入依赖闭包并按 Manifest 默认初始化。
- 条目语义：package 或组件内的单个条目开关始终只改变运行状态，不影响 owner membership。
- 明确排除：resolver 不得重新加入用户明确卸载的 package 或停用的普通组件，也不得静默级联移除其它 package。Package 动作允许未 pin 版本无痛升级；普通组件是 soft retention，只有与当前显式 package 目标冲突时才可由求解结果摘除，并必须在统一差异中显示“将停用组件”。
- 版本边界：PackageRelease 版本变化是独立的内存方案变换，不复用运行开关的重置逻辑。

### D28：PackageRelease 版本变化按稳定 entryId 生成拟议差异

- 状态：已确认
- 保留：新旧 release 都存在同一 `entryId` 时，保留当前 `proposed` 开关；名称、内容或归档路径变化不自动产生新身份。
- 新增：只在新 release 出现的条目使用该精确 ReleaseDocument 声明并与发布物交叉验证的 `defaultEnabled`。
- 删除：只在旧 release 存在的条目从拟议闭包移除，并在统一差异视图中明确显示。
- 替换：语义上完全替换旧条目的内容必须使用新 `entryId`，不得继承旧条目开关。
- V1 原子性：本地 resolver 先完成依赖、冲突和循环检查，再一次性替换成功求解的 release 选择与拟议条目状态。无解时保留用户刚提交的直接意图和结构化错误，不提交部分候选 closure；统一预览图继续使用上一份完整图，只叠加本次直接动作与已经证明的最小冲突关系。V1 不保存或应用结果。
- V2 应用：未来插件应用必须针对生成预览的同一次快照重新校验并受控写入；发现快照漂移就中止，不能部分应用。

### D29：候选使用确定性偏好，会话内精确固定

- 状态：已确认
- 首次选择：用户首次启用 DLC/MOD 时，浏览器本地 resolver 在固定 Registry Index 上排除不可用候选，并验证完整依赖路径最终到达当前角色卡的 `daoyuan.core` 根节点；没有当前版本或用户 pin 时，单包候选按 SemVer 降序尝试。
- 精确锁定：当前内存闭包记录每个已选 PackageRelease 的精确版本、artifact hash 和 ReleaseDocument hash；用户可在会话中显式选择其它精确不可变版本。
- 禁止漂移：会话固定索引后，后来发布的新版本不会进入候选，也不会静默改变选择。显式版本选择不得被求解器替换为其它版本。
- 已安装偏好：V1 通过严格名称协议识别出的当前 exact version 先作为 `actual` 固定检查；用户触发添加、删除、升级或“修复依赖”后，它才成为优先保留但可改变的 installed preference。只有用户显式选择 exact version 才是 hard pin。
- 传递依赖：自动引入的依赖按 D32 的稳定候选顺序参与整体约束求解；完整组合不可行时确定性回溯并解释选择较低版本的原因。
- availability 边界：只有 `available` package 下的 `available` Release 进入候选；`withdrawn` package tombstone 与 `yanked` Release 只诊断历史安装，不得进入新的有效解析结果。

### D30：Package withdrawal 与 PackageRelease yank 分层

- 状态：已确认
- Package 状态：package 上的 `deletedAt` 与 `deletedBy` 投影为 `available | withdrawn`。withdrawn 后整个 package 从公开页面、搜索、作者主页和可用候选中消失；Index 只保留无 locator、不可选择的最小 solver tombstone。
- Release 状态：精确 PackageRelease 另有 `available | yanked` 候选状态。yanked Release 保留版本历史、精确详情、求解事实、artifact identity 与只读 ReleaseDocument locator，但移除公开 artifact 安装 locator、停止既有受控下载入口的安装跳转并退出候选。
- 历史安装：本地识别出的 withdrawn package 或 yanked Release 继续参与历史依赖与冲突诊断；前者必须移除/替换或等待 package 恢复，后者可以升级或降级到同 package 的其它 available Release。
- 数据保留：package、草稿、提交、审核、release、artifact、Blob 和引用全部保留，不进入级联清理。
- 管理能力：管理员后台可以 withdraw/restore package 或 yank/restore 精确 Release；每次变化写入最小审计并生成新 RegistrySnapshot generation，不重写不可变 artifact。

### D31：软删除 package 的公开下载返回 404

- 状态：已确认
- 公开入口：公开页面、package API 和既有 `.dymod` 下载端点都把 withdrawn package 当作不存在并返回 `404`；V1 不存在接收用户状态的公开 resolver API。
- 管理入口：底层 artifact 保留，管理员授权视图可以访问；恢复 package 后，只重新开放 available releases 的公开安装 locator，既有 yanked Releases 仍不可发现。
- 对象边界：Index 不再发现 ReleaseDocument/artifact locator，但已知不可变 URL、内容寻址图片或客户端 cache 仍可能访问；withdrawal 不是物理删除或访问控制，Workshop 不再主动展示这些链接。

### D32：SemVer 求解与最终依赖图职责分离

- 状态：已确认
- SemVer：使用 `semver` 解析范围、判断候选是否满足约束并比较版本。
- 图实现：使用 `@dagrejs/graphlib` 构建最终已选版本图、查找完整循环并执行拓扑排序；V1 不使用 `dependency-graph`。
- Resolver core：优先采用成熟维护、browser Worker 兼容且能提供确定性与原因链的 PubGrub/约束求解依赖；Workshop 只实现 Registry Index 领域 adapter、候选偏好与原因展示，不手写新的通用 SAT/CDCL/PubGrub 内核。当前 workspace 的 `semver` 与 graphlib 都不是版本求解器；若找不到合适依赖，必须新增 ADR 而不是退回自研。
- 目录：交互式求解只读取当前会话已验证并固定的完整 Registry Index；服务端不接收本地开关或临时方案，也不返回用户专属求解结果。
- 求解语义：使用 constraint propagation、incompatibility learning 与 non-chronological backjumping；先排除 withdrawn package、yanked Release 和用户 hard exclusion，再优先选择剩余候选最少的 package，平局按完整 ID，候选偏好为 exact pin、V1 名称识别或未来 V2 登记的当前安装版本、SemVer 降序，并解释非最高候选。
- 结果语义：返回上述稳定顺序找到的第一个兼容方案，不执行全局最小变更优化，也不得把结果表述为“最优”；UI 只展示“需要处理”“将更换版本”“建议调整”等面向用户的结果，不暴露求解器内部术语。
- 构图时机：只有已经选定精确版本的 PackageRelease 和 proposal 中已激活的 CardComponent 才进入最终加载图；成员运行摘要不参与节点筛选。
- 确定性：无依赖关系节点的顺序由 Workshop 显式 tie-breaker 决定，不依赖 graphlib 的插入顺序。
- 不完整边界：取消、Worker 终止或 operational watchdog 只返回 `resolution-incomplete`，不得冒充无解；协议不设置任意 candidate-decision correctness cap。

### D33：无依赖节点使用稳定 tie-breaker

- 状态：已确认
- 优先级：依赖边决定的顺序永远优先；只有当前同时可加载的节点才比较 tie-breaker。
- 顺序：就绪节点按 `CardComponent -> DLC -> MOD -> 完整节点 ID 升序` 排列。
- 非语义：tie-breaker 只保证相同输入产生确定结果，不构成作者可依赖的隐式加载约束。
- 显式关系：作者需要某个 package/component 先加载时必须声明 dependency，不能依赖类别或字典序巧合。

### D34：包内 Worldbook/Character 与 Regex 分别排序

- 状态：已确认
- 顺序表：每个 PackageRelease 保存 `worldbookOrder` 和 `regexOrder` 两张显式 `entryId` 顺序表。
- Worldbook：`worldbookOrder` 同时包含普通 Worldbook 与 Character，因为 Character 最终仍进入 SillyTavern Worldbook。
- Regex：`regexOrder` 只包含 Regex，不与 Worldbook 建立伪全局交错顺序。
- 完整性：每个相关 `entryId` 必须在正确顺序表中恰好出现一次，不能遗漏、重复或跨类型出现。
- 作者体验：Workshop 编辑器通过拖拽生成顺序表；`.dymod` 文件名、目录枚举和 ZIP 文件顺序没有加载语义。
- 内置内容：CardComponent 顺序从目标 core `source.json` 原数组投影，Workshop 不重排用户已有条目。

### D35：每个 core 版本使用独立 CardManifest

- 状态：已确认
- 独立清单：5.1、5.2 等每个受支持 core 版本各自拥有一份 `CardManifest`。
- 当前定位：一份清单只保存该版本中条目的 SourceBinding，不在一个条目下汇总多个版本的 bindings map。
- 稳定关联：不同版本中相同 `entryId` 表示同一个稳定条目；其源数字 ID、原始名称或 Regex UUID 可以随版本不同而分别记录。
- 本地边界：各版本清单、本地匹配上下文和临时方案相互独立；相同 `entryId` 不触发跨 core 临时方案迁移。

### D36：软删除不级联影响依赖者的可见性

- 状态：已确认
- 管理员软删除只作用于目标 package，不自动删除、隐藏或改写依赖它的其它 DLC/MOD。
- 依赖者仍保留公开页面、release 和 artifact，但浏览器在包含 withdrawn tombstone 的新索引上会因缺少可用前置而失败。
- 恢复目标 package 后，只有其中仍为 `available` 的正式 releases 重新成为候选；既有 `yanked` releases 保持不可选择。满足其它约束的依赖者在加载新 generation 后恢复可解，不要求重新发布，已固定旧索引的会话不静默变化。

### D37：Neon 使用关系表与版本化 JSONB 混合模型

- 状态：已确认
- Neon 关系表保存 package、release、依赖、审核、权限、软删除、Blob 引用等稳定关系与约束。
- Worldbook、Regex、Character 正文和草稿、提交、release 内容快照保存为带 `schemaVersion` 的 JSONB，并由 Zod 严格验证。
- 已发布 release 和提交快照不可变；可变草稿才按 lazy migration 规则在成功写操作中升级持久化格式。
- 图片和 `.dymod` 二进制保存在 Blob，Neon 只保存引用和元数据。

### D38：Workshop 对象存储与现有 R2 发布管线隔离

- 状态：已确认
- Workshop 图片上传和 `.dymod` artifact 使用 Workshop 独立对象存储（Cloudflare 线为 R2 buckets，历史 Vercel 线为 Vercel Blob）。
- 现有角色卡图片与 Scripts 使用的 R2/CDN 继续只由显式 release 流程拥有；Workshop 运行时不写入或复用该发布管线。
- 正式 Workshop 对象采用不可覆盖路径，Neon 保存引用、哈希与媒体元数据。

### D39：草稿 Blob 与正式 public Blob 分区

- 状态：已确认
- 草稿和冻结 submission 图片保存在 private bucket/Store，只能通过 Workshop 鉴权接口预览。
- 审核批准后，发布构建器重新验证最终字节并写入 public 内容寻址路径；签名 manifest 只引用该 public 对象。
- 驳回或孤立的 private Blob 可以按回收策略清理，已发布 public Blob 不进入草稿清理流程。

### D40：组件语义只在构建期定义，现场只匹配与降级

- 状态：已确认
- 构建期：`CardComponent.id`、成员 `entryId`、SourceBinding、官方默认、依赖、冲突和版本成员变化由受评审 registry 定义，并由 `build:data`/CardManifest 生成门禁验证。legacy 随机人物专项在同一阶段生成原版与 Workshop 两个互斥组件、规范内容及显式条目关联。
- 运行期组件边界：浏览器只能把真实内置条目标记为 `exact | modified | ambiguous | unmatched`，不得根据名称、正文、目录、相似度或当前包选择创造新 CardComponent、依赖或冲突。
- resolver 边界：包含 Character 的 MOD/DLC 是否依赖 Workshop inject component，
  由发布者显式声明；resolver 不读取条目类型，也不生成隐式依赖。
- PackageRelease 例外：严格安装名称只负责定位 Registry 已发布的 `packageId + exact version + artifactSha256 + entryId`，不会创造新的 package、组件语义或关系；宽松名称与正文相似度仍不得产生管理身份。
- 局部降级：单个条目或组件匹配失败不使整份角色卡失效；可靠匹配的其它组件继续预览与求解，失败内容原样保留并显示 warning 或 blocking error。
- Manifest 失败：正式名称或登记 alias 精确匹配失败时进入 `unsupported-card`，仍提供通用 JSON 只读预览，并对严格 marker 已识别的精确 PackageRelease 运行 package-to-package 历史诊断；core/component 边为 `core-unverified`，候选搜索、完整求解和未来应用能力停用。不得使用 SourceBinding 或正文反向推断 Manifest。

### D41：V1 用严格名称协议恢复已安装 PackageRelease

- 状态：已确认
- 规范格式：Worldbook/Character `comment` 与 Regex `scriptName` 只接受 `[DLC][title][x.y.z][packageId#artifactHashPrefix][entryId]` 或对应 `[MOD]` 形式；hash 前缀固定为完整 artifact SHA-256 的前 16 位小写十六进制。
- 身份：`title` 只展示且不得包含 `[` 或 `]`，V1 不定义转义形式；机器身份由 `packageId + exact version + artifactSha256` 承担，条目映射由稳定 `entryId` 承担。任一合法名称经固定 Index 核对完整 artifact identity 后即识别该 Release；ReleaseDocument 随后验证 entryId 与闭包，不反向改变 Release 身份。
- 当前代次缺失：合法 marker 的 `packageId + version` 不存在于当前固定 Index 时返回 `PACKAGE_RELEASE_NOT_IN_SNAPSHOT` 无 verdict；它可能来自较新 generation，当前会话不得换代，用户需刷新并重新选择文件。
- 身份矛盾：已知 `packageId + version` 的 16 位 artifact hash prefix 不匹配时返回 blocking `PACKAGE_RELEASE_ARTIFACT_MISMATCH`；`title` 差异不影响机器身份。
- 严格闭包：available package 下的 available/yanked Release 必须在 V1 测试 JSON 中完整包含全部条目且每个 `entryId` 恰好一次。缺失、重复、未知 ID、错误类型或同 package 多 Release 是 blocking error。
- 修改：开关是允许变化的配置状态；其它正文变化保留身份并产生 warning。用户可以在 `proposed` 中还原 ReleaseDocument 控制的正文、scope、injection 和 Regex 设置，但还原保留当前 `proposed.enabled`；重置开关默认值是单独动作。V1 不写回或导出角色卡。
- withdrawal 降级：withdrawn tombstone 仍以 package/version/artifact identity 识别 Release 并支持包级历史诊断，但没有 ReleaseDocument locator；entryId、闭包、正文差异和还原能力统一为 `unverified-withdrawn`。该节点不能进入有效 verdict，不能用降级绕过正常闭包要求。

### D42：导入检查与拟议版本求解分阶段

- 状态：已确认
- 导入：页面原样展示并按识别出的 exact versions 检查 `actual`；`proposed` 初始完全相同，不能因 resolver 偏好自动升级或降级。
- 已安装节点同质：严格名称只能证明 PackageRelease 已安装，不能证明它最初是用户主动选择还是传递加入；重新读取后所有已识别包都是同一种普通已安装节点，不保存或猜测 root/manual/auto 来源。它们都保留在安装状态中，当前精确版本只是 installed preference；只有用户本次显式选择 exact version 才是 hard pin。
- 撤回状态：导入的 withdrawn package 或 yanked Release 保持原样参与历史诊断，但不能得到有效 verdict；页面只解释并提示显式修复，不在导入阶段自动替换。
- 触发与提交：用户添加、删除、升级 DLC/MOD、停用/激活普通 CardComponent 或点击“修复依赖”的动作本身授权本地求解；成功结果原子替换内存 `proposed`，不再增加“接受完整修复”的状态，并提供整次动作撤销。所有直接和传递变化都先进入同一个差异视图，不得静默修改。
- 临时来源：只在尚未应用的当前动作中记录“用户加入”或“求解器加入”，用于解释、整次撤销和清理本次会话求解器自动加入、尚未真实安装且现已无用的节点；重新读取后这一来源消失。
- 无解：保留用户直接意图并展示已证明的最小冲突集，不提交任何部分求解结果。预览保留上一份完整依赖图，只叠加直接动作与冲突关系，不能把部分 closure 冒充当前结果。
- Repair 权限：可以添加缺失传递依赖、改变未 pin package 版本，并执行上述会话内自动清理；不能删除 `actual` package、覆盖 pin 或撤销 hard exclusion。普通可选 CardComponent 是按稳定 ID 顺序尝试保留的 soft preference：与显式 package 目标冲突时可从完整解中省略，省略即停用且必须展示；若连停用普通组件也无解，才返回真正的 dependency resolution failure。
- 升级边界：重新读取的 package exact version 是 installed preference，不是 hard pin。用户升级角色卡或已有 package 时，resolver 必须先在当前固定 Registry 中搜索兼容 release，允许无痛升级到满足新 core/Manifest 的版本；只有用户本次显式 exact pin、withdrawn/yanked 限制或所有当前候选都无解时才阻断。
- 求解边界：resolver 选择 Package 安装 membership 与组件 activation membership，不读取或修改单个 entry activation。依赖目标已在 membership 中时，无论条目是否全关都已满足；目标组件未选中时只能从物理可寻址的当前 Manifest candidate 激活。普通组件停用后即不再满足依赖，不能用成员开关伪装 membership。
- 卸载与停用：用户卸载 Package 或停用普通组件分别形成对应 hard exclusion；resolver 不能重加，也不能自动级联卸载其它 Package。角色池 implementation group 继续只在受评审 peers 间选择 carrier，不使用普通停用语义。

### D43：Workshop 消费者界面共享选择状态与依赖预览

- 状态：已确认
- 会话：目录卡片、package/release 详情、可展开的“预览”面板和配置详情共享一个浏览器标签页内存会话、一份 `actual + proposed` 选择状态和一个按需 Worker。内部导航保留；刷新、关闭或离开消费者界面销毁。V1 更换角色卡会清空调整、锁定、排除与撤销历史并重建。
- Registry 所有权：浏览器首次进入消费者界面时自行读取、验签并固定 RegistrySnapshot；水合后的目录、详情、交互与预览都按这份 Index 统一投影。公开 SSR 可以读取另一代首屏事实，但不能在客户端接管后继续形成第二套交互状态；不使用 URL generation、Cookie、服务端 session 或页面 Lease 强制共享。
- 目录快捷动作：每个 package 卡片使用 split `+`。主按钮以 latest 偏好加入但不锁定；下拉只列当前 Index 中最新三个 `available` exact versions，选择后形成 hard pin。已经安装或已选择时显示对应状态，不用 `+` 暗示重复加入或升级。
- 精确详情动作：package 详情切换到固定 `available` release 后只显示普通 `+`；加入该 exact release 会 hard-pin。已安装其它版本时显示“切换到 vX.Y.Z”，同版本则显示“已安装”或“已选择”。锁定/取消锁定与移除可从 release/package 详情、预览图节点详情和配置详情显式执行，目录卡片不以 `+` 承担移除；`yanked` release 只有撤回与历史状态，没有新增、切换或锁定入口。
- 预览图：可展开的“预览”面板直接展示解析后的单一 proposed-selected 有向图，而不是 Package 候选或 CardManifest 全库存。所有拟议安装 Package 与拟议激活 CardComponent 都可作为根，每个 `packageId` 或 CardComponent 只出现一个可视节点；条目运行状态只作为 badge，不改变图 membership。已卸载 Package、已停用普通组件或被替换的 implementation 进入统一差异；`Manifest candidates - (actual ∪ proposal)` 按结构事实分流，普通 candidate 进入“未激活组件”并提供“激活”，受评审 implementation candidate 进入“其他方案”并提供“切换到”。冲突节点的快捷退出只消费 Projection 明确给出的 membership capability：未提交移除意图的 actual Package 可移除，用户本次直接选择且尚未安装的 Package 可取消，普通可选组件可停用；solver 自动引入且没有 direct intent 的 Package、required、角色池、不可寻址和只读节点没有入口，条目运行开关不参与冲突处理。
- Card 上下文：未选择且精确匹配 CardManifest 的本地角色卡时，仍可展示 package-to-package 分析，但必须用面向用户的提示说明尚未完成 core/CardComponent 检查；用户可在同一面板本地选择角色卡，正文不出浏览器。V1 首次选择会与此前加入的 package 合并，更换则重建。
- 视图边界：配置详情是同一选择状态与图的展开视图，不建立第二份状态、第二个窗口或当前/拟议双面板；原始值与拟议值在同一节点或条目详情中展示差异。
- 生命周期：固定 snapshot 到期后不静默续签；求解与变更能力停用、既有公共内容和结果只读，完整刷新后建立新会话。
