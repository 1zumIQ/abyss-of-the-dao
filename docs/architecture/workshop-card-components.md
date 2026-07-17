# Workshop CardComponent 划分设计

> 状态：V1 设计已确认
>
> 日期：2026-07-17
>
> 上位架构：[`workshop-content-platform.md`](./workshop-content-platform.md)
>
> 当前角色卡输入：[`source.json`](../../packages/catalog-data/data/catalog/versions/v52/source.json)

本文专门定义 DaoYuan 角色卡内置内容如何划分为 `CardComponent`。V1 的分类、成员、身份、默认状态、开关、依赖链、版本识别和加载顺序均已确认；后续实现以本文决策记录为准。

## 1. 目标

`CardComponent` 要同时解决三个问题：

1. 把角色卡内置内容投影为稳定、可理解的 Workshop 管理节点。
2. 让用户以功能单元为粒度关闭内置内容，从而解决与 DLC/MOD 的依赖或冲突。
3. 在依赖图有效后，继续允许用户预览和开关组件内部的具体条目。

本文不讨论 `.dymod` 的创作、审核、签名、Blob 或账户权限；这些边界由上位架构负责。

## 2. 已确认边界

- 角色卡不是 Workshop 安装的包。
- `daoyuan.core`、门派扩展、正则注入、MVU 状态栏等内容合在一起才是角色卡本身。
- `daoyuan.core` 本身就是一个 `CardComponent`；它是必选解析根节点，不可关闭。
- 其它内置组件可以关闭，也可以与 DLC/MOD 建立依赖或冲突。
- 所有内置组件继承 `daoyuan.core` 版本，不单独维护 SemVer。
- “不单独维护 SemVer”只表示组件不独立发版；解析时每个组件的有效版本等于当前 `daoyuan.core` 精确版本，所有依赖与冲突仍使用 SemVer 约束。
- 如果某个内置功能未来可以独立下载和升级，它应成为 DLC，不再作为独立版本的 `CardComponent`。
- 依赖图和冲突处理的用户开关粒度是完整 `CardComponent`，不能精确到某个条目。
- 依赖图有效后，独立的条目配置页面允许预览和开关组件内的 Worldbook、Regex 与 Character 条目。
- 条目级开关不参与依赖解析，也不能用来绕过组件级冲突。
- CardComponent 总开关具有权威重置语义：关闭时全部成员条目关闭；开启时全部成员条目重置为目标 core `source.json` 的默认值。
- 既有 SillyTavern 条目名称保持不变；Workshop 只建立稳定投影和版本 binding。
- 用户初始条目状态来自目标版本的角色卡 `source.json`，不是 Workshop 管理员手工维护的第二套默认值。
- `daoyuan.worldbook.core.mvu` 表示角色卡内置的 MVU 数据与更新协议 Worldbook 组件。
- `daoyuan.worldbook.core` 表示未被人工划入专项组件的内置 Worldbook 兜底集合。
- `daoyuan.regex.core` 表示未被人工划入其它 Regex 组件的内置基础 Regex 集合。
- `daoyuan.regex.core.mvu.statusbar` 表示角色卡内置的 MVU 状态栏 Regex 组件。
- `daoyuan.core` 是唯一不可关闭的组件；其它所有 `CardComponent` 均允许用户关闭。

## 3. 模型层级

```text
CardComponent                        统一的角色卡组件模型
├── daoyuan.core                     required=true，依赖图根节点
├── daoyuan.<官方组件名称>           例如 daoyuan.桃花灼灼
├── worldbooks: WorldbookEntry[]     普通世界书条目
├── characters: CharacterEntry[]     带角色功能的世界书条目
└── regex: RegexEntry[]              正则条目

CharacterEntry
├── entryId: string                  稳定条目身份
├── displayName: string              Workshop 展示名
├── worldbook: WorldbookEntry        完整世界书字段
├── portrait?: BlobRef               可选主肖像
└── portraitVariants[]               可选命名肖像变体
```

各层职责不得混用：

- `daoyuan.core` 与其它内置组件使用同一种 `CardComponent` 模型，不再抽象单独的 CoreRoot 类型。
- `daoyuan.core` 同时表示目标角色卡版本、依赖图根节点和 Worldbook/Regex 之外的基础角色卡本体。
- `CardComponent.id` 是依赖和冲突可以引用的稳定官方组件身份，可以直接使用 `daoyuan.桃花灼灼` 这类官方中文名称；不强制编码底层条目类型或英文 slug。
- 每个具体条目的 `entryId` 是条目配置和跨版本迁移使用的稳定身份。
- 内置条目直接列在 `CardComponent.worldbooks`、`characters` 或 `regex` 中；DLC/MOD 使用 `WorkshopPackage` 中同名的三个数组，不建立通用 `contentOwner` 抽象。
- `SourceBinding` 只描述某个版本中的真实 SillyTavern 条目，不承担永久身份。

## 4. 当前源数据事实

以 `packages/catalog-data/data/catalog/versions/v52/source.json` 为当前分析输入：

- Worldbook 位于 `data.character_book.entries`，共 307 条。
- Regex 位于 `data.extensions.regex_scripts`，共 17 条。
- Worldbook 使用 `enabled` 表示源默认状态。
- Regex 使用 `disabled`，Workshop 归一化为 `enabled = !disabled`。
- Worldbook 的数字 `id` 不适合作为跨版本稳定身份。
- Regex 虽有 UUID `id`，仍然只是源版本定位，不替代 Workshop `entryId`。
- Character 在底层始终是 Worldbook 条目；`CharacterEntry.worldbook` 保存完整 Worldbook 结构，外层增加图片等角色功能。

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

例如把全部 Regex 放进一个组件。模型简单，但任何第三方状态栏冲突都会迫使用户关闭所有 Regex，粒度过粗。

### 6.3 按可独立关闭的功能单元人工划分

一个组件可以包含共同实现同一功能的一个或多个 Worldbook、Regex 或 Character 条目。依赖和冲突指向功能组件，条目页面仍负责细粒度预览与开关。

**已确认采用此策略。** 组件边界服从用户可理解、可独立关闭、可独立产生冲突的功能单元，而不是 SillyTavern 的存储形状。组件归属由官方清单人工维护，构建流程只负责验证，不根据名称、目录或关键词自动分类。

### 6.4 第一个实际边界：MVU 与状态栏

当前 `v52/source.json` 中至少存在两类相关但职责不同的内容：

- Worldbook `227` 至 `231`：`[mvu_update]`、`变量列表`、变量输出格式及初始化等 MVU 数据和更新协议。
- Regex `42f2dc7e-7433-420e-a2c1-b66c4de0f3bb`：`MVU状态栏`，负责读取 MVU 数据并渲染交互界面。

第三方状态栏可能替换界面而继续使用原有 MVU 数据和更新协议。因此，是否把状态栏 Regex 与 MVU Worldbook 规则放进同一组件，会直接决定用户解决状态栏冲突时是否被迫同时关闭底层变量能力。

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

两个组件分别拥有 Worldbook 协议条目与 Regex UI 条目。状态栏组件通过 SemVer 范围硬依赖 MVU Worldbook 组件；用户关闭状态栏组件时不会隐式关闭它的前置组件。

### 6.5 Regex 基础组件

在 v52 中，Regex `MVU状态栏` 已唯一归属 `daoyuan.regex.core.mvu.statusbar`；其余 16 个 Regex 条目全部归属：

```text
daoyuan.regex.core
```

该组件默认开启并进入依赖图。开启总开关时，每个 Regex 分别读取源 `disabled`，并按 `enabled = !disabled` 归一化，而不是全部设为启用。因此 `daoyuan.regex.core` 可以在图中，同时内部条目摘要为 `mixed`；关闭总开关时全部 Regex 关闭。

### 6.6 Worldbook 兜底组件

Worldbook 先按人工清单划入 MVU、门派等专项组件；完成专项划分后，所有仍未分配的 Worldbook 条目统一且唯一归属：

```text
daoyuan.worldbook.core
```

该组件默认开启并进入依赖图。开启总开关时，每个成员条目读取 `source.json.enabled`；关闭总开关时全部成员条目关闭。唯一归属构建校验必须保证专项条目不会同时残留在兜底组件中。

### 6.7 具体容器结构

CardComponent 与 WorkshopPackage 使用相同的三种明确条目数组，但归属由实际嵌套位置直接表达：

```ts
type CharacterEntry = {
  entryId: string;
  displayName: string;
  worldbook: WorldbookEntry;
  portrait?: BlobRef;
  portraitVariants: Array<{
    id: string;
    label: string;
    image: BlobRef;
  }>;
};

type CardComponent = {
  worldbooks: WorldbookEntry[];
  characters: CharacterEntry[];
  regex: RegexEntry[];
};

type WorkshopPackage = {
  worldbooks: WorldbookEntry[];
  characters: CharacterEntry[];
  regex: RegexEntry[];
};
```

`.dymod` 生成器把三种数组分别规范化为 `worldbooks/`、`characters/` 与 `regex/`。`WorldbookEntry` 与 `RegexEntry` 直接使用 DaoYuan `source.json` 当前采用的 SillyTavern 字段结构；`CharacterEntry` 是独立的编辑和发布结构，其 `worldbook` 字段就是完整 SillyTavern Worldbook 条目，不需要第二套正文转换模型。

DLC/MOD 的 Workshop `entryId` 是唯一领域身份。Worldbook 数字 `id` 只在单个 release 内唯一，Regex UUID `id` 由 Workshop 生成并跨 release 稳定；两者都不参与依赖关系，Worldbook 数字 `id` 也不参与条目升级或配置迁移。

DLC/MOD 的发布默认开关只从条目正文派生：Worldbook 与 Character 使用底层 `enabled`，Regex 使用 `!disabled`。PackageRelease/manifest 中的 `defaultEnabled` 是不可单独编辑的索引投影，构建时必须与正文一致。

### 6.8 Zod 验证与 lazy migration

最终 JSON Schema 必须从具体、可组合的 Zod schema 产生或与其保持同源：

- `.dymod` V1 的完整 Worldbook、Regex 与 Character 正文 Schema 由 [`workshop-dymod-format.md`](./workshop-dymod-format.md#62-v1-条目正文-schema) 唯一维护，本文件不复制字段清单。
- `CardManifest` 的内置源读取器是另一条边界：它显式处理 DaoYuan legacy `source.json`，不能把 Catalog 的宽松字段投影或 `.dymod` 的当前严格发布 Schema 当作自己的 decoder。
- 分别定义 `worldbookEntrySchema`、`characterEntrySchema`、`regexEntrySchema`、`cardComponentSchema` 与 `workshopPackageSchema`。
- `characterEntrySchema` 组合完整 `worldbookEntrySchema` 与角色补充字段，不使用难以收窄的任意键对象。
- 所有持久化 envelope 显式携带整数 `schemaVersion`。
- 每个历史版本拥有独立 Zod schema，通过 `schemaVersion` 判别后逐步迁移到当前结构，并再次通过当前 schema 验证。
- 未知未来版本必须失败，不能回退为旧版或“尽量读取”。
- 编码只输出当前规范版本；业务代码只接收迁移并验证后的当前类型。
- 延续仓库已有 `@daoyuan/schema/versioned-envelope` 模式；若需要多步迁移，只扩展迁移链能力，不在 Workshop 另建平行 codec 体系。
- lazy migration 不得改写不可变的已发布 `.dymod`；历史发布物只在读取时迁移到内存中的当前视图。
- PostgreSQL 中的可变草稿和用户配置在读取旧 schema 时只迁移到内存；下一次成功写操作才在同一事务中持久化当前 schema，GET 请求不得自动回写。

### 6.9 `daoyuan.core` 内容边界

`daoyuan.core` 代表目标版本中 Worldbook 与 Regex 之外的基础角色卡本体，包括角色卡元数据、description、system prompt、first message 等源字段。它仍使用统一 `CardComponent` 模型，但不要求为了填满条目数组而复制这些基础字段。

Workshop 只为 `daoyuan.core` 记录目标 core 版本、源角色卡定位和规范源内容哈希，用于兼容门禁与构建验证。第一阶段不提供基础角色卡字段的复制、编辑或覆盖功能。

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

四个源条目当前均启用，因此该组件在新建配置中默认开启并进入依赖图。v52 相比 v51 的其它新增条目不因版本同期出现而自动归入本组件；未被人工指定的 Worldbook 条目继续由 `daoyuan.worldbook.core` 兜底。

`daoyuan.桃花灼灼` 从 core 5.2.0 的 `CardManifest` 开始存在，有效版本随该 manifest 为 5.2.0。它硬依赖 `"daoyuan.worldbook.core": ">=5.2.0 <6.0.0"`，从而通过基础 Worldbook 继续连接到 `daoyuan.core`。其它组件或 DLC/MOD 可以用 `"daoyuan.桃花灼灼": ">=5.2.0 <6.0.0"` 声明依赖；目标 core 中不存在该组件、组件总开关无法开启或继承版本不满足范围时，依赖失败。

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
4. 组件级默认状态如何严格从 `source.json` 推导。
5. 组件与条目两层开关的合成语义。
6. 从 `data.name` 正则提取候选 core 版本，以及各版本 `CardManifest` 的独立解析边界。
7. 内置组件之间以及与 DLC/MOD 的依赖、冲突声明方式。
8. 组件和条目的加载顺序。
9. `CardManifest` 精确 Schema、构建校验与管理员评审流程。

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
- 约束：用户不能关闭 `daoyuan.core`；其它组件使用相同模型并以 `required: false` 表示可关闭。

### D4：MVU Worldbook 与状态栏分组件

- 状态：已确认
- `daoyuan.worldbook.core.mvu`：拥有 `[mvu_update]`、`变量列表`、变量输出格式与初始化等 Worldbook 条目。
- `daoyuan.regex.core.mvu.statusbar`：拥有 Regex 条目 `MVU状态栏`。
- 边界：关闭状态栏组件不得连带关闭 MVU Worldbook 数据与更新协议。
- 依赖：`daoyuan.regex.core.mvu.statusbar` 通过 SemVer 范围硬依赖 `daoyuan.worldbook.core.mvu`；依赖方向不可反转。

### D5：只有 `daoyuan.core` 不可关闭

- 状态：已确认
- 决策：`daoyuan.core` 是唯一 `required: true` 的组件；其它所有 `CardComponent` 都是 `required: false`，允许用户关闭。
- 命名：组件 ID 中出现 `core` 只是命名空间的一部分，不赋予不可关闭语义；例如 `daoyuan.worldbook.core.mvu` 仍可关闭。

### D6：条目摘要三态，关闭的组件不进入图

- 状态：已确认
- 条目摘要：组件按成员条目的有效开关汇总为 `enabled`、`mixed` 或 `disabled`；分别表示全部启用、部分启用和全部禁用。
- 示例：`daoyuan.worldbook.core.mvu` 在 v52 中有 3 个源启用条目和 2 个源禁用条目，因此摘要为 `mixed`。
- 构图：依赖图不存在 `inactive` 节点。解析器读取用户配置中的组件总开关，只把 `daoyuan.core`、总开关为开的组件及其依赖闭包加入图；总开关为关的组件直接缺席。
- 存储：无需额外持久化所谓“组件集合”；它只是对配置中总开关为开的组件 ID 的临时筛选结果。
- 冲突：总开关为开且摘要为 `mixed` 的组件正常参与依赖与冲突解析，不能因部分条目关闭而绕过组件级关系。
- 默认总开关：新建用户配置时，条目摘要为 `enabled` 或 `mixed` 的组件默认开启；摘要为 `disabled` 的组件默认关闭；`daoyuan.core` 无条件开启。
- 示例：v52 的 `daoyuan.worldbook.core.mvu` 摘要为 `mixed`，因此组件总开关默认开启。

### D7：条目开关不改变组件总开关

- 状态：已确认
- 决策：用户在条目配置页关闭组件内全部条目后，组件总开关保持原值，组件不会因此自动退出依赖图。
- 展示：组件总开关可以为开，同时条目摘要为 `disabled`；这表示组件仍参与依赖解析，但当前没有成员条目生效。
- 边界：只有组件总开关可以让组件进入或退出依赖图；条目开关不得隐式改写依赖或冲突结果。

### D8：组件总开关重置成员条目

- 状态：已确认
- 关闭：关闭 CardComponent 总开关时，所有 Worldbook、Character 和 Regex 成员条目都设为关闭；配置中不保留一套仍显示为开启的隐藏条目偏好。
- 开启：开启 CardComponent 总开关时，所有成员条目按目标 core `source.json` 重新初始化默认状态；不恢复关闭前的逐条用户配置，也不简单地全部开启。
- 后续配置：总开关开启后，用户仍可在条目配置页逐项修改；这些修改持续到下一次切换组件总开关。Workshop 不在不同 core 版本之间迁移这份配置。
- 原子性：总开关、成员条目状态和由此产生的新配置必须在一次配置变更中原子提交，不能暴露“组件已关闭但条目仍开启”的中间状态。
- 依赖启用：组件因依赖闭包而被开启时使用同一初始化规则，不存在绕过 source 默认值的第二条路径。

### D9：剩余 Regex 统一归入 `daoyuan.regex.core`

- 状态：已确认
- 归属：除 Regex `MVU状态栏` 外，v52 中其余全部 Regex 条目归属 `daoyuan.regex.core`，不再按变量美化、NPC 注入或其它用途继续拆分组件。
- 总开关：`daoyuan.regex.core` 在默认配置中开启，因此默认进入依赖图。
- 条目默认：每次开启组件总开关时，每条 Regex 独立读取目标 core 的 `source.json.disabled`，归一化为 `enabled = !disabled`；源禁用条目保持禁用。
- 摘要：由于成员条目同时存在启用与禁用状态，v52 的 `daoyuan.regex.core` 默认摘要为 `mixed`。

### D10：剩余 Worldbook 统一归入 `daoyuan.worldbook.core`

- 状态：已确认
- 归属：先按人工清单移出 MVU、门派等专项条目；其余全部 Worldbook 条目唯一归属 `daoyuan.worldbook.core`。
- 总开关：`daoyuan.worldbook.core` 在默认配置中开启，因此默认进入依赖图。
- 条目默认：每次开启组件总开关时，每条 Worldbook 独立读取目标 core 的 `source.json.enabled`；关闭总开关时全部成员条目关闭。
- 校验：构建必须拒绝专项组件与兜底组件之间的重复归属，并拒绝没有归属的 Worldbook 条目。

### D11：CharacterEntry 包含完整 WorldbookEntry

- 状态：已确认
- 决策：Character 的底层类型仍是 Worldbook；Workshop 不建立与 Worldbook 平行的第三种源条目类型。
- 结构：`CharacterEntry` 直接包含完整 `WorldbookEntry`，并增加图片与其它角色专属字段。
- 容器：`CardComponent` 与 `WorkshopPackage` 都分别拥有 `worldbooks`、`characters`、`regex` 三个明确数组；不使用通用 `contentOwner`。
- 组件：存在 `CharacterEntry` 不会自动生成或要求新的 `CardComponent`。
- 原始数据：角色补充信息不得改写既有 SillyTavern Worldbook 条目的名称或源内容。

### D12：Schema 必须适合 Zod 严格验证和 lazy migration

- 状态：已确认
- 结构：使用具体可组合的条目与容器 schema，不使用通用 owner、任意键 facet 或无法可靠收窄的万能对象。
- 版本：持久化 envelope 使用 `schemaVersion` 判别历史 schema；迁移后的数据必须再次通过当前 Zod schema。
- 兼容：未知未来版本失败；编码只产生当前版本。
- 迁移：读取旧数据时 lazy 迁移为内存中的当前类型。不可变 release 和 `.dymod` 永不原地重写；可变 PostgreSQL 草稿与用户配置只在下一次成功写操作中事务性保存为当前 schema，GET 不回写。

### D13：`daoyuan.core` 代表基础角色卡本体

- 状态：已确认
- 内容：`daoyuan.core` 代表 Worldbook、Regex 之外的基础角色卡字段，并作为目标 core 版本与依赖图根节点。
- 存储：Workshop 记录版本、源定位和规范内容哈希，不复制基础角色卡正文到独立可编辑模型。
- 编辑：第一阶段不允许 Workshop 编辑或覆盖 description、system prompt、first message 等基础角色卡字段。
- 组件关系：`daoyuan.worldbook.core` 与 `daoyuan.regex.core` 是独立的可关闭组件，不属于 `daoyuan.core` 的内部子对象。

### D14：功能扩展使用官方 CardComponent 名称

- 状态：已确认
- 决策：组件 ID 表达官方定义的功能或扩展单元，不根据其成员类型自动生成 `worldbook`、`character` 或 `sect` 分类路径。
- 示例：桃花宗相关扩展使用 `daoyuan.桃花灼灼`，不使用 `daoyuan.worldbook.sect.taohua`。
- 字符：CardComponent ID 可以包含稳定的官方中文名称；DLC/MOD 技术名称的小写 ASCII 规则不适用于 CardComponent ID。
- 稳定性：正式进入 `CardManifest` 后 ID 不因展示文案调整而改名；如语义发生替换，应创建新 ID 并显式迁移。

### D15：`daoyuan.桃花灼灼` 的成员边界

- 状态：已确认
- Worldbook：`势力详情：桃花宗`。
- Character：`人物详情：桃幽`、`人物详情：颜小落`、`人物详情：桃夭诺`。
- 默认：四个源条目均启用，因此组件总开关默认开启，条目摘要为 `enabled`。
- 依赖：`daoyuan.桃花灼灼` 硬依赖 `"daoyuan.worldbook.core": ">=5.2.0 <6.0.0"`，不能成为与角色卡根断开的孤立节点。
- 排除：v52 的其它同期新增条目不自动归入本组件，仍由 `daoyuan.worldbook.core` 兜底，除非后续人工划入其它组件。

### D16：CardComponent 依赖必须带 SemVer

- 状态：已确认
- 有效版本：每个 `CardComponent` 的有效版本等于当前选中 `daoyuan.core` 的精确版本；组件没有独立 release 或独立版本号。
- 关系：依赖和冲突 CardComponent 时仍必须声明 SemVer 约束，解析器用目标组件继承的 core 版本进行匹配。
- 示例：依赖 `daoyuan.桃花灼灼` 的包可以声明 `"daoyuan.桃花灼灼": ">=5.2.0 <6.0.0"`，从而要求该组件存在、开启且其继承版本满足范围。
- 根版本门禁：每个正式包与非根 CardComponent 都必须沿硬依赖路径最终连接到 `daoyuan.core`；可以直接依赖 core，也可以通过其它节点间接到达，不再设置独立 `compatibility` 字段。

### D17：`daoyuan.聚宝乾坤` 的成员边界

- 状态：已确认
- 起始版本：从 core 5.0.0 的 `CardManifest` 开始存在，有效版本继承 core。
- Worldbook：`势力详情:万宝楼`、`势力详情:黑金阁`。
- Character：从 5.0.0 起包含 `人物详情:金玉满`、`人物详情:小翠`、`人物详情:万金柝`、`人物详情:万璇玑`；从 5.2.0 起增加 `人物详情：百铃`。
- 版本清单：5.0、5.1、5.2 各自拥有独立 `CardManifest`；同一组件 ID 在不同清单中可以拥有不同成员。Workshop 不把 5.1 配置升级或迁移成 5.2 配置。
- 默认：所有成员在各自引入版本的源状态均为启用，因此组件总开关默认开启，条目摘要为 `enabled`。
- 依赖：硬依赖 `"daoyuan.worldbook.core": ">=5.0.0 <6.0.0"`，并由基础 Worldbook 继续连接到 `daoyuan.core`。
- 排除：与万宝楼、黑金阁无明确归属关系的同期新增角色不进入本组件。

### D18：Resolver 绑定用户已安装角色卡的精确版本

- 状态：已确认
- 输入：角色卡来自用户在 SillyTavern 中的安装；Workshop 解析其精确 `daoyuan.core` 版本，并以此选择唯一对应的 `CardManifest`。
- 解析：resolver 根据该精确 core 版本选择兼容的 DLC/MOD release，并判断 CardComponent 的存在性与继承版本。
- 非目标：Workshop 不安装或升级角色卡，也不存在“把单个 CardComponent 从 5.1 升到 5.2”的操作。
- 隔离：安装 5.1 就使用完整的 5.1 组件清单和配置；安装 5.2 就使用完整的 5.2 组件清单和配置。两者不是同一配置上的增量迁移。
- 成员变化：百铃只出现在 5.2 的 `daoyuan.聚宝乾坤` 中；5.1 resolver 不会看到该成员，也不需要迁移它。
- V1 交付边界：第一阶段实现角色卡版本解析器、验证规则和 resolver 输入契约，但不实现从 SillyTavern 本地安装向 Workshop 传输角色卡数据的客户端集成。
- 能力声明：在真实客户端集成出现前，Workshop 不得声称能够自动读取用户本地角色卡或 SillyTavern 配置；测试和服务端解析使用显式提供的受控输入。
- 后续集成：未来客户端只读取并提交已安装角色卡的 `data.name`；不向 Workshop 服务端上传完整角色卡 JSON。服务端从名称中正则提取版本号得到候选 `coreVersion`，不接受客户端直接声明的版本号。

### D19：角色卡版本从 `data.name` 正则提取

- 状态：已确认
- 永久边界：现有和未来 DaoYuan 角色卡都保持上游原始 JSON 形态；Workshop 不要求、也不规划向角色卡增加 `coreVersion`、`cardId`、Workshop metadata 或其它辅助字段。
- 唯一输入：版本识别只使用角色卡 `data.name`，不计算完整 JSON 哈希，也不检查正文、Worldbook、Regex、条目开关或数组顺序。
- 修改容忍：用户修改角色卡中除 `data.name` 外的任何内容，都不影响版本识别；Workshop 不尝试用内容差异推断另一个版本。
- 提取规则：`data.name` 必须先出现“道渊”，再从其后的文本中提取首个版本号；允许现有名称中的书名号、可选 `v` 和“版本”等展示字符。
- 版本语法：只接受 `x.y` 或 `x.y.z` 数字版本；`x.y` 规范化为 `x.y.0`。不接受 prerelease 或 build metadata。
- 受支持门禁：正则只能产生候选版本。候选版本必须精确命中已发布的 `CardManifest.coreVersion`，不能因为名称中出现任意版本号就动态生成或回退清单。
- 失败：名称不含“道渊”、其后没有合法版本号，或候选版本没有对应 `CardManifest` 时，返回“不支持或无法识别的角色卡”。
- 维护：未来每个受支持角色卡版本通过新增 `CardManifest`、SourceBinding 和解析测试接入；只要名称继续包含“道渊”和版本号，就不需要增加名称别名或修改其它上游字段。

### D20：所有非根解析节点必须连接到 `daoyuan.core`

- 状态：已确认
- 根链约束：除 `daoyuan.core` 外，每个 `CardComponent`、DLC 和 MOD 都必须通过一个或多个硬依赖最终连接到当前用户角色卡对应的 `daoyuan.core`；`CardManifest` 构建、PackageRelease 发布校验和 resolver 都必须拒绝孤立节点。
- 直接与间接：节点不必直接声明 core dependency。依赖另一个能够到达 core 的组件或包，也满足根链约束。
- 发布门禁：新的 PackageRelease 必须至少能在当前支持的一个精确 core 版本上完成全依赖求解；用户启用或升级时再针对其实际精确 core 版本求解。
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
- V1 只定义七个组件：`daoyuan.core`、`daoyuan.worldbook.core`、`daoyuan.worldbook.core.mvu`、`daoyuan.regex.core`、`daoyuan.regex.core.mvu.statusbar`、`daoyuan.聚宝乾坤`、`daoyuan.桃花灼灼`。
- Worldbook 兜底：除 MVU、聚宝乾坤与桃花灼灼的已确认成员外，其余内置 Worldbook 和 Character 条目全部归入 `daoyuan.worldbook.core`。
- Regex 兜底：除 `MVU状态栏` 外，其余内置 Regex 全部归入 `daoyuan.regex.core`。
- 禁止猜测：V1 不再根据势力、角色关系、条目名称或同版本新增批次自动拆出更多组件。
- 后续拆分：只有出现明确的独立关闭、依赖或冲突需求时，才在新版本 `CardManifest` 中人工建立稳定组件并调整该版本成员归属；不得在运行时动态分组。

### D22：内置 `entryId` 独立于组件归属

- 状态：已确认
- 全局身份：每个内置条目拥有稳定、全局唯一的 `entryId`，例如 `daoyuan.worldbook.mvu_update`、`daoyuan.character.桃幽`、`daoyuan.regex.mvu_statusbar`。
- ID 结构：`entryId` 表达 DaoYuan 命名空间、条目类型和人工维护的稳定键，不编码所属 CardComponent 或 core 版本。
- 组件引用：每个版本的 `CardManifest` 只通过 `entryId` 声明成员归属；把条目从兜底组件人工拆入专项组件时，`entryId` 保持不变。
- 源定位：Worldbook 数字 ID、原始 comment，Regex UUID、scriptName 和内容哈希都属于该 core 版本的 `SourceBinding`，不替代 `entryId`。
- 配置边界：稳定 `entryId` 用于官方映射、资源关联和当前版本配置引用；它不改变“不同 core 版本配置相互独立、不做用户配置迁移”的既定规则。

### D23：V1 CharacterEntry 只增加肖像能力

- 状态：已确认
- 结构：`CharacterEntry` 包含稳定 `entryId`、Workshop `displayName`、完整 `WorldbookEntry`、可选主肖像 `portrait` 和命名肖像变体 `portraitVariants`。
- 变体：每个肖像变体包含稳定 `id`、展示 `label` 与一个 `BlobRef image`；同一角色的变体 ID 必须唯一。
- 派生资源：缩略图、OG 图和其它展示尺寸由 Blob 处理流程从主资源派生，不进入作者维护的 `CharacterEntry`。
- 不复制语义：性别、境界、势力等角色设定继续保留在 Worldbook 内容中，不复制为 Workshop 角色字段。
- V1 边界：不增加通用附件、任意 facet 或角色元数据字典；将来出现明确的新资源类型时通过新的 schemaVersion 显式增加字段并 lazy migrate。

```ts
type CharacterEntry = {
  entryId: string;
  displayName: string;
  worldbook: WorldbookEntry;
  portrait?: BlobRef;
  portraitVariants: Array<{
    id: string;
    label: string;
    image: BlobRef;
  }>;
};

type BlobRef = string; // manifest 中的 sha256:<64位小写十六进制>
```

### D24：SourceBinding 容忍正文修改但拒绝模糊定位

- 状态：已确认
- Worldbook：运行时必须同时匹配该版本 binding 中的源数字 `id` 与原始 `comment`；两者任一不符都不能认作同一内置条目。
- Regex：运行时以该版本 binding 中的 UUID `id` 定位，并校验原始 `scriptName`。
- 内容修改：正文、当前开关、注入深度和其它非定位字段不参与身份匹配；用户修改这些内容后仍可管理同一条目。
- 内容哈希：`contentHash` 只用于官方 `source.json`、`CardManifest` 和 binding 的构建期漂移校验，不作为用户运行时匹配条件。
- 失败处理：定位字段不匹配时返回结构化“无法安全映射”问题并停止控制该条目；不得按相似名称、内容哈希近似或数组位置回退匹配。

### D25：内置条目配置只拥有开关

- 状态：已确认
- 持久化：用户配置对每个内置条目只保存稳定 `entryId` 和归一化 `enabled`，不保存原始条目的完整副本。
- Worldbook 写入边界：未来实际应用配置时只允许修改匹配条目的 `enabled`。
- Regex 写入边界：未来实际应用配置时只允许修改匹配条目的 `disabled = !enabled`。
- 禁止覆盖：Workshop 不写入既有条目的原始名称、正文、注入深度、位置、触发词、排序或其它设置；用户在角色卡中的修改必须保留。
- 预览：接入真实 SillyTavern 客户端后，条目预览优先读取用户实际条目；官方 `source.json` 只提供默认值和官方参考视图，不覆盖用户内容。

```ts
type BuiltinEntryConfig = {
  entryId: string;
  enabled: boolean;
};
```

### D26：默认值存 CardManifest，当前值存用户配置

- 状态：已确认
- 官方默认：每个版本的不可变 `CardManifest` 为每个内置条目保存从对应 `source.json` 推导的 `defaultEnabled`。
- 用户现状：用户配置完整保存该 core 版本下每个组件总开关和每个成员条目的当前 `enabled`，不采用只记录差异的稀疏覆盖。
- 来源锁定：用户配置引用精确 `coreVersion` 与 `cardManifestHash`，确保默认值、成员关系和 SourceBinding 来自同一份不可变清单。
- 使用时机：`defaultEnabled` 只用于新建配置、首次出现成员和重新开启组件时的权威重置；正常读取用户配置不能重新套用默认值。
- 展示：UI 从 CardManifest 读取默认状态、从用户配置读取当前状态，因此可以展示差异并提供明确重置能力。
- 不重复：不把 `defaultEnabled` 复制进每一份用户配置；清单哈希保证其引用的默认来源不会静默漂移。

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

### D27：DLC/MOD 包总开关与 CardComponent 同构

- 状态：已确认
- 对称语义：DLC/MOD 包总开关与 CardComponent 总开关采用相同的退出图、关闭全部成员和重新开启重置行为。
- 关闭：包退出依赖图，包内全部条目的当前有效状态在同一次配置变更中设为关闭。
- 开启：包内全部条目按当前不可变 `PackageRelease.defaultEnabled` 重置，不恢复关闭前的逐条用户配置。
- 后续配置：包重新进入有效图后，用户可以再次逐条调整；条目开关不影响包节点是否存在。
- 版本边界：PackageRelease 升级是独立的配置迁移事件，不复用总开关的重置逻辑。

### D28：PackageRelease 升级按稳定 entryId 原子迁移

- 状态：已确认
- 保留：新旧 release 都存在同一 `entryId` 时，保留用户当前开关；名称、内容或归档路径变化不自动产生新身份。
- 新增：只在新 release 出现的条目使用该 release 声明的 `defaultEnabled`。
- 删除：只在旧 release 存在的条目从新配置移除。
- 替换：语义上完全替换旧条目的内容必须使用新 `entryId`，不得继承旧条目开关。
- 原子升级：resolver 先完成依赖、冲突和循环检查，再原子保存 release 选择与迁移后的条目配置；失败时保留旧 release 和旧有效配置。

### D29：首次启用选最高兼容版本，已有配置不自动升级

- 状态：已确认
- 首次选择：用户首次启用 DLC/MOD 时，resolver 选择全部依赖约束都满足且已正式发布的最高版本，并验证完整依赖路径最终到达当前角色卡的 `daoyuan.core` 根节点。
- 精确锁定：用户配置保存每个已选 PackageRelease 的精确版本和 artifact hash。
- 禁止漂移：发布新版本不会静默改变已有用户配置，也不会自动触发条目迁移。
- 显式升级：只有用户明确执行升级时才重新求解候选图，并使用 D28 的原子迁移规则。
- 删除边界：管理员已软删除的 MOD/DLC 不得进入新的解析结果；V1 不定义 SillyTavern、本地安装或客户端既有状态的后续处理。

### D30：管理员删除是 package 级可恢复软删除

- 状态：已确认
- 单一状态：V1 只在 package 上保存 `deletedAt` 与 `deletedBy`，不增加 withdrawn、yanked、quarantined、release 级下架或永久删除状态。
- 用户可见性：软删除后，package 从公开页面、搜索、作者主页和新的 resolver 候选中消失。
- 数据保留：package、草稿、提交、审核、release、artifact、Blob 和引用全部保留，不进入级联清理。
- 管理能力：管理员后台仍可查看并恢复；恢复清空删除标记。删除与恢复写入最小审计记录。
- 客户端边界：V1 不定义 SillyTavern、本地安装或客户端既有状态如何响应服务端软删除。

### D31：软删除 package 的公开下载返回 404

- 状态：已确认
- 公开入口：公开页面、API、resolver 和 `.dymod` 下载端点都把软删除 package 当作不存在并返回 `404`。
- 管理入口：底层 artifact 保留，管理员授权视图可以访问；恢复 package 后公开下载重新开放。
- Blob 边界：已经公开的内容寻址图片 Blob URL 继续可访问，因为可能被其它 package 共享且无法撤回客户端缓存；Workshop 不再主动展示软删除 package 的 Blob 链接。

### D32：SemVer 求解与最终依赖图职责分离

- 状态：已确认
- SemVer：使用 `semver` 解析范围、判断候选是否满足约束并比较版本。
- 图实现：使用 `@dagrejs/graphlib` 构建最终已选版本图、查找完整循环并执行拓扑排序；V1 不使用 `dependency-graph`。
- Resolver：Workshop 自己实现约束收集、确定性候选排序、回溯搜索和最终验证；最高版本组合不可行但较低版本可行时必须自动回溯，graphlib 不承担版本求解。
- 确定性求解：候选版本按 SemVer 降序、待决 package 按完整 ID 升序探索，选择第一个满足全部依赖、冲突、循环和根可达性约束的完整解，并在结果中解释非最高版本选择。
- 构图时机：只有已经选定精确版本的 PackageRelease 和当前有效 CardComponent 才进入最终加载图。
- 确定性：无依赖关系节点的顺序由 Workshop 显式 tie-breaker 决定，不依赖 graphlib 的插入顺序。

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
- 配置边界：各版本清单和用户配置仍相互独立，相同 `entryId` 不触发跨 core 用户配置迁移。

### D36：软删除不级联影响依赖者的可见性

- 状态：已确认
- 管理员软删除只作用于目标 package，不自动删除、隐藏或改写依赖它的其它 DLC/MOD。
- 依赖者仍保留公开页面、release 和 artifact，但新的 resolver 求解因缺少可用前置而失败。
- 恢复目标 package 后，满足其它约束的依赖者自动恢复可解，不要求重新发布。

### D37：Neon 使用关系表与版本化 JSONB 混合模型

- 状态：已确认
- Neon 关系表保存 package、release、依赖、审核、权限、软删除、Blob 引用等稳定关系与约束。
- Worldbook、Regex、Character 正文和草稿、提交、release 内容快照保存为带 `schemaVersion` 的 JSONB，并由 Zod 严格验证。
- 已发布 release 和提交快照不可变；可变草稿才按 lazy migration 规则在成功写操作中升级持久化格式。
- 图片和 `.dymod` 二进制保存在 Blob，Neon 只保存引用和元数据。

### D38：Workshop Blob 与现有 R2 发布管线隔离

- 状态：已确认
- Workshop 图片上传和 `.dymod` artifact 使用 Vercel Blob。
- 现有角色卡图片与 Scripts 使用的 R2/CDN 继续只由显式 release 流程拥有；Workshop 运行时不写入或复用该发布管线。
- 正式 Workshop 对象采用不可覆盖路径，Neon 保存引用、哈希与媒体元数据。

### D39：草稿 Blob 与正式 public Blob 分区

- 状态：已确认
- 草稿和冻结 submission 图片保存在 private Vercel Blob，只能通过 Workshop 鉴权接口预览。
- 审核批准后，发布构建器重新验证最终字节并写入 public 内容寻址路径；签名 manifest 只引用该 public 对象。
- 驳回或孤立的 private Blob 可以按回收策略清理，已发布 public Blob 不进入草稿清理流程。
