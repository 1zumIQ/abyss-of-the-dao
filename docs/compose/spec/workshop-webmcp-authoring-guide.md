---
feature: workshop-webmcp-authoring-guide
status: delivered
updated: 2026-09-06
branch: codex/webmcp-authoring-guide
commits: 44494811fd63738baa696f9abc2b7a3ee9a26bb2..0b8e181a8c4a6b74c536a9b6b111f5dc2416e974
---

# WebMCP MOD 创作指南与参考资料

本规格已完成主要产品选择的逐项确认，可以作为实现依据。
实现以当前工作树中的 `dev-cf` 基线 `44494811fd63738baa696f9abc2b7a3ee9a26bb2` 为起点。

基线：[现有 Workshop / Wiki WebMCP](./workshop-wiki-webmcp.md)、
[安装条目可读名称](./workshop-readable-installed-entry-names.md)。

## Report

**What was built** — 新增 `daoyuan.workshop.read_authoring_guide` 只读工具和两个单一来源的
Markdown 文档。主指南指导通用关系调研、原生世界书编写、草稿操作与交付；字段表独立读取，
API 仅链接上游。文档路径沿用 Workshop 访问检查，两个静态地址精确配置 worker-first、
Markdown MIME 与 no-store；工具拒绝 HTML、重定向、空正文与不可用响应。

Wiki 搜索在同一个 provider / ranker 结果上增加 V2 分页，返回总数与后续游标；V1 路径与
响应保持已发布行为。游标绑定查询、资料与实际 provider，变化时明确失败；不增加索引、
研究会话存储、字段查询服务、道渊运行时 helper 或外部世界书改写。

独立审查分别通过规格符合性、正确性、代码库一致性和新增复杂度评估，最终 Critical 为 0。
首轮提出的真实宿主及跨任务方法证明缺口，已用隔离 Tavern 完整生成与两类实际资料创作补齐。

**Verification** — 以下均读取最终退出结果；日志及临时证据根为
`/tmp/daoyuan-webmcp-authoring.6ddfEt/`。

| 命令或验收 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile --offline` | PASS，锁文件保持 |
| Catalog agent-knowledge 定向测试 | PASS，3 files / 12 tests |
| Wiki agent-knowledge 与 V2 route 定向测试 | PASS，4 files / 30 tests |
| Workshop WebMCP 与 proxy 定向测试 | PASS，4 files / 126 tests |
| `pnpm check` | PASS，56/56 tasks；模块边界 3547 production sources；Workshop 529 files / 4288 tests，Wiki 243 passed files / 1633 passed tests |
| `pnpm build:cloudflare` | PASS，5/5 tasks |
| `pnpm build:vercel` | PASS，5/5 tasks |
| `pnpm test:e2e:workshop-cloudflare-preview` | PASS，7/7；含最终文档的真实 HTTP 正文与头检查 |
| `pnpm --filter @daoyuan/workshop verify:http-semantics` | PASS，两个 Markdown 与源文件一致，关闭后 404，既有公开路由语义保持 |
| Wiki route-runtime-boundaries / Workshop next-build-budgets（`--assume-fresh`） | PASS，无新增禁止依赖 |
| `node /tmp/daoyuan-webmcp-authoring.6ddfEt/verify-cf-doc-access.mjs` | PASS，12 个允许/未授权/关闭及规范/编码 URL 场景 |
| 隔离真实 Tavern 原生生成 | PASS，17 轮 / 307 断言；主任务重跑 `host-acceptance/assert-acceptance.mjs` 确认 exit 0 |
| 通用调研人工验收 | PASS，宗门/师徒与家庭/亲友两类任务，六次查询遍历 46 页、保存 220 份详情 Markdown，形成带关键来源的原创样稿 |
| 实现提交 Husky `pnpm check:affected` | PASS，44/44 tasks，最终 exit 0 |
| `git diff --check` | PASS |

宿主证据使用固定插件版本、最小原生夹具和本地固定回复端点，覆盖真实 MVU 持久化、关键词
激活、模板求值及最终提示词，未冒充真实 Workshop 安装、完整 Production 角色卡或真实模型
推理。连续生成需等待前一轮 MVU 写回；初始快循环竞争保留为已知适用边界，详见下方验收记录。
现有未登录创建页的 Cloudflare fixture 仍有 UnknownFailure 诊断，Tavern 图片缩略图/WASM
等无关警告也保留，不声称修复或零日志。

本轮仅本地实现、验证和提交。所有临时服务均停止；未推送、部署、发布或改动用户已有
Tavern 数据。构建留下的 20 个仅 `data.generatedAt` 变化的 Catalog 文件排除在提交外并保留。

**Journey log**

1. Cloudflare Assets 默认先于 Worker 返回文件；两个文档采用精确 worker-first 规则，避免绕过现有访问检查。
2. V1 截取结果没有总数，不能迁移为完整分页；保留 V1 HTTP，以独立 V2 入口共用同一个查询 owner。
3. 首轮独立审查拒绝用源码夹具与文档复核代替完整验收，随后补齐真实宿主与两类研究到创作的证据。
4. MVU 生成 Promise 返回不等于写回完成；以原生完成事件同步测试，并以实际 loopback HTTP 请求作为最终提示词事实源。

## [S1] Problem

让 Agent 在创作前充分了解相关原作资料，并能使用道渊的 MVU 字段及
MVU / ST-Prompt-Template 原生 API 编写可用的角色和世界书。
指导内容应具体、可执行，参考资料应简洁并直接服务于当前创作。

## [S2] Design

### [S2.1] 原生世界书与外部 JSON

- 使用 MVU / ST-Prompt-Template 已有 API，不引入道渊专用运行时 helper。
- 支持外部 JSON 世界书沿现有导入路径使用，不要求作者先改写成道渊专用模板格式。
- 不为引用机制重写 EJS 正文、插入控制条目、附加引用标记或改变原有触发设置。
- 使用原生 `getwi` 的名称或正则匹配。正文不要求依赖作品名、版本、
  `packageId`、`entryId` 或安装后的物理 UID。
- 当前安装名称保留原条目名，因此包含式正则可以兼容外部原名与安装后的名称。
  不强制改为只能匹配 Workshop 前缀的正则。

例如，同一段正文可用于外部条目 `勇敢妞妞`，也可用于安装后的
`[MOD][示例自定义角色 MOD][1.0.0][勇敢妞妞]`：

```ejs
<%- await getwi('', /.*勇敢妞妞.*/) %>
```

这是对原生匹配能力的使用。具体查找范围、多匹配结果和执行时机遵循上游行为，
文档说明必要语义，不通过新增身份解析层改变它。
“可直接使用”不表示自动修复任意外部脚本；依赖原名精确匹配或固定书名的外部正文，
仍需按其实际语义判断。指南解释名称引用需要考虑的差异，沿用原生匹配语义，
不新增导入拦截或自动改写行为。

### [S2.2] 面向关系的通用调研

- 创作对象可以是人物、地区、组织、家庭、宗门、事件或其他设定。
- 根据对象的身份、归属、活动范围、师承、亲友、敌对关系和历史经历展开检索。
- 不能只搜用户输入的名称，也不能只读搜索摘要后开始创作。
- 研究地区时核实相关人物与势力；研究宗门时核实掌门、长老、弟子和门派关系；
  研究家庭或个人时同样追查家人、师徒、亲友和影响设定的经历。
  这些是同一研究方法的示例，不是分别编写的特定场景流程。
- 区分原作事实、新增设定、用户明确要求的改写和资料缺口。
- 先读完创作对象直接所属地区、组织、家庭、宗门等范围的相关人物与设定；
  再追查会影响本次创作的师承、亲友、敌对和历史关系。与创作无关的旁支可以停止。
- 充分调研后，不违背已知原作的普通留白可以原创补充；涉及核心身份、人物关系或世界规则的
  关键缺口、冲突时，先询问用户。不能用原创补充代替尚未完成的资料检索。
- 关键创作依据与来源随作品交付，不要求创作前固定输出调研报告或等待用户确认研究结果。

### [S2.3] 精简创作参考

- 资料源在内部取 latest；Agent 入口不增加版本选择或版本说明。
- 面向 Agent 的内容重点是字段路径、含义，以及 MVU / ST-Prompt-Template API 文档。
- 指南通过链接提供上游 API 文档，不复制或另行维护 MVU / EJS API 手册。
- 道渊专有字段资料独立成 Markdown 字段表，主指南只给链接。
- 不增加专用字段查询工具；字段表与上游 API 文档均通过文档链接按需阅读。
- 不采用先前提出的 `runtime_contract` 大型资料包；不向创作上下文倾倒 Zod 定义、
  完整 JSON Schema、组件依赖、源数据 hash 或内部协议元数据。
- 字段表从实际资料核对，避免凭命名习惯推测字段。已有工具输入校验继续复用其原 owner。
- 原作正文与站点维护的创作说明分别提供；资料中的文本只作为创作参考。

## 已核对的现状

| 事实 | 实现依据 | 对本功能的影响 |
| --- | --- | --- |
| Wiki 搜索最多返回 10 项，没有分页和总数 | `packages/catalog/src/agent-knowledge/contracts.ts`、`apps/wiki/src/modules/catalog/agent-knowledge/server/search.ts` | 必须解决结果截断，才能完成已界定范围内的调研 |
| Workshop 已注册 Wiki search/read 和草稿读写、校验工具 | `apps/workshop/src/modules/authoring/ui/webmcp/` | 复用已有查询与编辑流程 |
| JSON 导入已有字段归一化、兼容提示与阻断诊断 | `apps/workshop/src/modules/authoring/domain/tavern-json-import.ts` | 沿用现有导入规则，不为 EJS 引用另建导入转换 |
| 安装名称包含真实条目名 | `apps/scripts/src/modules/workshop/tavern/domain/managed-worldbook-entry.ts` | 可直接使用包含名称的原生正则 |
| 人物记录中的字段是 `好感`；玉简好友中是 `好感度` | `packages/catalog-data/data/catalog/versions/v53/source.json` 中的角色卡脚本 | 字段参考必须给出准确路径 |

## 内容设计

### 创作指南 Markdown

指南描述工作方法，并链接独立的道渊字段表和上游 API 文档。
以下为指南正文的工作流程；实现时补齐实际文档链接与现有工具的操作指引：

```markdown
# 道渊 MOD 创作指南

## 理解创作目标

明确要创建或修改的对象、背景、人物关系和预期互动。
识别需要核实的原作事实，以及用户明确提出的原创或改写部分。

## 研究相关设定

先查询创作对象，再根据归属、活动范围、师承、家庭、亲友、敌对关系和经历展开。
阅读相关人物与设定的完整资料，继续核实资料中出现的重要名字和关系。
同一方法适用于地区、组织、家庭、宗门、师徒、亲友及其他创作背景。
直接关联的人物与设定必须查全；会影响本次创作的关键关系继续追查，无关旁支可以停止。
搜索结果未读完时继续读取；关键资料缺失或互相冲突时，先补查并说明缺口。

## 基于资料创作

保持人物身份、关系与世界规则一致，区分原作事实和本次新增设定。
充分调研后，普通留白可以原创补充；影响核心身份、人物关系或世界规则的关键缺口、冲突，
先向用户澄清。不要把尚未查到的原作事实当作可以随意补写的留白。
完成调研后直接进入创作，关键依据和来源在交付时附上。
仅为当前内容确有需要的动态效果读取字段及 API 参考。
使用准确的 MVU 路径，明确人物状态尚未建立时应输出什么。
用原生 EJS 条件和世界书 API 表达好感、地点等变化。
通过原生名称或正则引用世界书，保持正文适用于外部 JSON 导入。
根据条目的实际用途设置常驻或关键词触发、插入位置与深度、递归、分组等参数。
需要了解具体参数时，查阅链接中的世界书文档。

## 检查作品

检查设定依据、变量读取、动态分支、条目引用和触发方式。
通过现有草稿工具编辑并检查实际结果。
交付时说明完成内容、关键依据和来源，以及有实质影响的资料或运行验证缺口。
不把未核实的设定当作原作事实，也不输出完整搜索日志。
```

### 指南中的草稿操作指引

指南使用实际工具名说明必要顺序，具体参数格式交给现有工具说明：

1. 使用 `daoyuan.wiki.search` 与 `daoyuan.wiki.read` 完成资料检索、结果遍历和正文阅读。
2. 在现有新建页面建立草稿，或使用 `daoyuan.workshop.inspect_draft` 了解已有草稿和条目。
3. 使用 `daoyuan.workshop.manage_entries` 创建条目或导入外部 Tavern JSON，按需要打开待编辑条目。
4. 先 `read_current_section`，再 `update_current_section`；依据读取到的完整内容修改，
   保留本次范围外的内容。使用返回的观察信息完成保存，不在指南中重复解释内部并发机制。
5. 使用 `validate_draft` 发起校验，再用 `inspect_draft` 查看进度和问题；修复后重查结果。
6. 交付作品及关键依据、来源。提交审核、发布或安装仅在用户对相应动作已有授权时进行。

步骤 4–6 的工具名均属于 `daoyuan.workshop`。本功能不另建草稿、上传或保存通道。

### MVU 字段参考

字段表作为独立 Markdown 提供，主指南仅链接，不内嵌全文。
采用容易查阅的路径与含义表。仅在影响使用时补充值域、缺失行为和短示例。
覆盖可供 MOD 创作使用的状态字段，按世界、主角、人物、道侣等实际结构分组；
动态记录使用 `<姓名>`、`<物品名>` 等占位符，不展开具体聊天数据。
下面仅是字段内容示例，不将最终字段表限制为这五个字段。
实现时根据角色卡实际资料核对路径和含义，后续随资料更新维护这份 Markdown；
不为此另建运行时模型、Schema 导出器或字段查询系统。

| 路径 | 含义 |
| --- | --- |
| `stat_data.人物.<姓名>.好感` | NPC 对主角的好感 |
| `stat_data.人物.<姓名>.关系阶段` | 与 NPC 当前的关系阶段 |
| `stat_data.世界.当前地点` | 当前场景地点 |
| `stat_data.主角.所在界` | 主角所在世界 |
| `stat_data.玉简.<好友姓名>.好感度` | 玉简好友记录中的好感度 |

示例：`getvar('stat_data.人物.勇敢妞妞.好感')`。
条目安装名称不作为 MVU 人物键。
当前人物记录没有独立 NPC 位置字段，资料不得虚构该字段。

### MVU 与 ST-Prompt-Template API 参考

- 指南提供上游文档链接与简短用途说明，不在站内重新编写 API 参考或集中返回全部手册。
- 引导 Agent 按实际任务查阅：MVU 状态读取、更新与初始化；EJS 的 `getvar`、`getwi`、
  条件输出和原生世界书激活。
- 指南可保留与创作方法直接相关的短例子，但不展开通用 API 参数手册。
- 必要的使用原则包括区分状态读取、状态写入、正文拼接和原生激活；具体 API 语义查上游。

上游参考：
[ST-Prompt-Template API](https://github.com/zonde306/ST-Prompt-Template/blob/main/docs/reference.md)、
[ST-Prompt-Template 功能说明](https://github.com/zonde306/ST-Prompt-Template/blob/main/docs/features.md)、
[SillyTavern 世界书参数与触发规则](https://docs.sillytavern.app/usage/core-concepts/worldinfo/)。
世界书参数直接链接官方说明，不在指南中复制参数全集或对所有条目强制套用同一配置。
角色卡引用的 [MVU-offline](https://github.com/NLKASHEI/MVU-offline) 当前仅公开 bundle，
没有独立 API 手册。可核对
[Tavern Helper 的 MVU API 声明与示例](https://github.com/N0VI028/JS-Slash-Runner/blob/main/%40types/iframe/exported.mvu.d.ts)，
其本地参考位于 `third-party/JS-Slash-Runner/@types/iframe/exported.mvu.d.ts`。
确定 MVU 文档入口时还需核实这些 API 在实际使用的引擎与调用环境中成立，
不能直接套用其他角色卡的字段或把 Tavern Helper 脚本接口当作 EJS 内置函数。

## [S2.4] WebMCP 与文档交付

- 新增一个读取主指南的只读工具，建议名为 `daoyuan.workshop.read_authoring_guide`。
  不接收版本或任务配置，返回 Markdown 正文；字段表和 API 手册不随之展开。
- 指南在现有 Workshop 草稿 WebMCP 生命周期中注册，相关创作工具的说明给出简短阅读指引。
  不记录调用历史，不以“已读指南”作为草稿写入条件。
- 主指南和字段表各有一个固定、可直接读取的 Markdown 地址。Agent 可通过链接阅读字段表，
  固定路径为 `/workshop/authoring-guide.md` 与 `/workshop/mvu-fields.md`，唯一内容源放在
  `apps/workshop/public/workshop/`。文档访问沿用站点现有可见性与权限边界。
- Cloudflare 对这两个路径精确配置 worker-first，经过现有 proxy 后再读取 Assets；
  Next 与 Assets 响应都明确使用 Markdown MIME 和 no-store，避免返回登录 HTML 或旧文档。
- 文档由 Workshop authoring 拥有，每份内容只维护一个来源；工具返回与文档链接读取同一份内容。
  上游 API 文档保持原站链接，不引入文档镜像或通用抓取代理。
- Wiki 保持搜索与详情读取的现有职责；补充结果遍历后，Agent 自己按指南展开关系检索。
  不由搜索服务自动生成角色背景或替 Agent 判断所有叙事关系。

### [S2.5] Wiki 结果遍历

- 底层 provider 已按文档集合取得匹配项；当前 server owner 在排序后执行
  `.slice(0, input.limit)`。分页放在这一既有结果投影处，不新增索引、排序器或关系推断服务。
- 保持每次响应有界，提供匹配总数及后续页入口；Agent 继续读取直到没有后续结果。
  延续参数只用于翻页，不要求 Agent 处理搜索内部元数据。
- 总数表示当前查询的全部匹配，不表示某地区、组织或人物关系的语义全集。
  指南要求继续用别名、所属势力及正文中的关键名字展开查询。
- 分页复用已有资料身份与可用性检查；不能把数据变化、读取失败或失效资源当作“没有更多”。
  不为调研持久化搜索会话或阅读记录。
- 新分页通过 `/api/v2/catalog/agent/search` 交付，V1 路径、响应与 reader 保留原有行为。
  两个入口共享一个搜索 owner，新的 WebMCP 客户端使用 V2；旧服务不支持分页时明确失败，
  不把旧响应截取的结果解释成完整列表。新边界从 unknown 解码，沿用仓库版本化 codec。
- 分页返回 `results`、`total`、`nextCursor`。可选 `cursor` 绑定查询、scope、version、limit、
  offset、已有资料身份与实际搜索 provider；损坏或跨查询游标为无效请求，资料或 provider
  变化为 STALE_RESOURCE。游标无服务端存储，也不新增签名框架。
  这些传输实现不进入 Agent 的创作指南。

## [S2.6] 实现范围与验收

- 在现有 WebMCP 中提供创作指南，指南链接独立字段 Markdown 与上游 API 文档。
- 字段 Markdown 使用可直接读取的站点文档地址，不新增专用字段查询工具。
- 在现有查询结果上补齐分页，验证跨页没有遗漏或重复、最后一页可识别、查询失败不伪装成空结果。
- 引导通用关系调研，不加入已读标记、研究审批或新的草稿状态流程。
- 测试外部名称与安装后名称对同一原生正则的匹配，以及原生 API 的实际读取结果。
- 通过地区、宗门、家庭或师徒等不同任务验证研究方法可迁移，不能只为青木域示例定制行为。
- 检查字段资料的准确性，以及好感分支、地点分支、缺失人物记录和重复注入等可见行为。
- 原生 EJS 的执行顺序与宿主效果需要相应运行证据，静态匹配不代替完整运行验收。
- 调研完成后直接创作，交付时附关键依据与来源；只有 Q4 定义的关键缺口、冲突需要先澄清。

## [S3] Out of Scope

不改写外部 EJS 或世界书触发配置，不引入道渊运行时 helper、字段查询服务、API 文档镜像、
第二搜索索引、研究会话存储或新的草稿保存通道。不推送、部署、发布或修改远端 Tavern 数据。

## Tasks

- [x] T1: 编写指南与字段 Markdown — acceptance: 通用调研与交付规则完整、字段准确且分组覆盖，API 仅链接上游 (covers: S2.1, S2.2, S2.3)
- [x] T2: 交付文档并注册只读工具 — acceptance: 固定地址与工具读取同一正文，MIME、访问边界及失败行为正确，不返回字段全文 (covers: S2.4; depends: T1)
- [x] T3: 为现有 Wiki 查询增加分页 — acceptance: 完整有界遍历、总数与末页准确，坏游标及数据变化失败关闭，V1 行为保持 (covers: S2.5)
- [x] T4: 验证原生世界书示例与通用创作流程 — acceptance: 原名/安装名通过原生 getwi 读取，动态好感/地点分支与缺失状态符合预期，不改变世界书 (covers: S2.1, S2.2, S2.3, S2.6; depends: T1, T2, T3)
- [x] T5: 完成集成验证与独立审查 — acceptance: 定向检查、边界与所需构建通过，规格/正确性/一致性/新增复杂度分别审查，无未关闭 critical (covers: S2.4, S2.5, S2.6; depends: T2, T3, T4)

### 验证证据

文档设计阶段仅检查 Markdown 结构、链接目标与规格一致性，不运行应用构建。
实现阶段在相应 owner 运行必要的查询、工具和文档交付检查；只有实际修改了跨模块入口、
共享查询契约或交付路径时，再运行对应的边界、类型和构建检查。
世界书运行验收记录实际环境与可见结果，未运行的场景明确保留为验证缺口。

#### 实际 Tavern 宿主验收

在完全独立的临时目录运行 SillyTavern 1.18.0、Tavern Helper 4.9.3、
ST-Prompt-Template 1.17.8.1 与角色卡使用的 MVU-offline v1.0.2。
MVU bundle 通过真实 Tavern Helper global script 原样载入，未替换 `Mvu`、`getvar`、
`getwi`、EJS 或宿主扫描器。模型请求只发送到本地固定响应服务，不调用真实模型。

真实角色和世界书 API 创建两个夹具，详情标题分别为原名与 Workshop 四段安装名，
控制条目的 EJS 完全相同。通过 `Mvu.replaceMvuData` 写入楼层，保存聊天后由
`/api/chats/get` 独立读回，再走普通 `generate('normal')`、关键词扫描、模板求值、
最终请求发送及 MVU 响应写回。最终请求作为输出事实源，另核对原生 Prompt Inspector。

- 两种名称各跑低好感、重复低好感、高好感、重复高好感、地点退出、缺失人物、无关键词、
  地点重新进入，共 16 轮连续生成。
- 只有控制条目被关键词激活；被引用条目保持启用、无关键词且非常驻，最终正文与有效分支
  各出现一次，无旧分支、重复片段或未求值 EJS。
- 两个世界书的完整 JSON 与初始原生读回完全一致。
- 页面重载并重新打开保存聊天后，再执行一次不写入测试状态的普通生成，读取持久化 MVU
  状态，输出与重载前一致。
- 最终 17 轮、307/307 断言通过。主任务另行运行结果检查器并确认 exit 0。

初始快循环发现一次上一轮 MVU 延迟解析覆盖下一次测试输入。该 MVU 对响应处理有节流，
生成 Promise 返回不代表变量已完成写回；最终矩阵等待 MVU 写回后的原生
`CHARACTER_MESSAGE_RENDERED` 事件，再进行下一轮，未修改插件或通过固定 sleep 掩盖时序。
本结论覆盖前次 MVU 写回完成后的正常连续生成，不保证外部并发覆盖状态没有竞争。
验收使用固定版本的最小原生夹具，未执行真实 Workshop 安装、完整 Production 角色卡或真实
模型推理；图片缩略图/WASM 等无关宿主警告保留在日志中，不声称零日志。

证据位于 `/tmp/daoyuan-webmcp-authoring.6ddfEt/host-acceptance/`：
`README.md`、`accepted-matrix-results.json`、`reload-generation.json`、
`prompt-15.json` 至 `prompt-31.json`、`post-matrix-native-readback.json`、
`native-prompt-inspector.png`、`acceptance-assertions.json` 和 `cleanup.json`。
可复核命令：`node /tmp/daoyuan-webmcp-authoring.6ddfEt/host-acceptance/assert-acceptance.mjs`。
临时 8001/8002 服务与浏览器会话均已关闭，用户原有 8000 实例保持不变。

#### 通用调研人工验收

在本地 Next 产物 `0b8e181a8c4a6b74c536a9b6b111f5dc2416e974` 上，按主指南使用
V2 HTTP 搜索与 `Accept: text/markdown` 详情读取，完成两类创作任务。
六次查询共遍历 46 页，220 份 Markdown 响应保存在临时验收目录；匹配候选数不冒充关系全集。
关键人物与设定正文另行完整阅读，交付时才列来源。没有创建远端草稿或发布这些验收样稿。

| 任务 | 实际研究路径与关键事实 | 停止依据与创作结果 |
| --- | --- | --- |
| 玉灵宫普通药圃弟子（宗门、师徒） | `玉灵宫` 13 页 / 62 项；结合正文确认顾长枫、萧玉寒、苏清禾、云糯糯、林若悠五名直接成员。读仙界核心区域确认青华仙域；按云糯糯正文补查 `药圃` 2 页 / 6 项。苏清禾为顾长枫座下大弟子，云糯糯靠近苏清禾且避开萧玉寒，均有明确来源。 | 五名直接成员及正文指向的关键人物已覆盖，日常药圃场景不继续展开无关仙域冲突。产生原创样稿“许知芩”：普通轮值弟子，与云糯糯照看药圃、向苏清禾请教；姓名、职责与新事件标明原创，保留原宫主、长老、圣女及师承。 |
| 袁琪的锻兵友人（家庭、亲友） | `袁琪` 1 页 / 3 项，追查 `袁战天` 12 页 / 60 项、`神猿族` 12 页 / 60 项、`万妖山脉` 6 页 / 29 项。完整阅读父女、族群与东极青木域正文，确认袁战天为族长和袁琪之父，袁琪为少主；族群驻万妖山脉、以擂台和力量定尊卑。 | 内部训练和武备修整场景需要的父女与族群规则已确认，不继续展开外部势力的无关家谱。产生原创样稿“石砺”：神猿族锻兵学徒，以比试和修理结识袁琪；不新增秘密血亲、继承者或替换族长。 |

两份样稿均在正文之后列关键原作来源。未记载的普通职责、姓名与相处事件作为原创留白；
若任务改为替换宫主、秘密亲传或重写父女家谱，则按指南先澄清，不能由无资料推定。
这是人工应用指南的实测记录，不是对任意 Agent 都会遵循指南的自动保证。
可复核证据：`/tmp/daoyuan-webmcp-authoring.6ddfEt/research/acceptance.json`、
同目录查询遍历汇总结果、Markdown 原文、`sect-delivery.md` 与 `family-delivery.md`；
执行入口为 `/tmp/daoyuan-webmcp-authoring.6ddfEt/research-query.mjs`。

## 访谈记录

### Q1：调研停止条件（已确认）

用户选择：直接关联查全，关键关系继续追查。
先读完创作对象直接所属地区、组织、家庭、宗门等范围的相关人物与设定，
再追查会影响本次创作的师承、亲友、敌对和历史关系；与创作无关的旁支可以停止。

### Q2：参考资料的交付方式（已确认）

用户选择：指南只提供上游文档链接。
不采用本站重编一套 MVU / EJS API 参考的建议。
道渊专有字段资料不能由通用 API 文档代替，其承载方式见 Q3。

### Q3：道渊 MVU 字段资料的承载方式（已确认）

用户选择：独立 Markdown 字段表。
单独提供字段路径与含义，主指南只给链接；MVU / EJS API 仍直接链接上游。
不内嵌完整字段表，也不增加字段查询工具。

### Q4：原作留白与关键缺口（已确认）

用户同意：充分调研后，不违背已知原作的留白可以作为原创设定补充；
涉及核心身份、关系或世界规则的关键缺口与冲突时先询问用户。
不能将未完成检索造成的信息不足当作原作留白。

### Q5：调研依据的呈现方式（已确认）

用户选择：交付时附关键依据与来源。
完成研究后直接创作，不要求创作前固定输出调研摘要；关键缺口与冲突仍按 Q4 先行澄清。
