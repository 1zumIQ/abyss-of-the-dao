# 道渊 MOD 创作指南

先明确要创作或修改的对象、背景、人物关系和预期互动，再查原作、写草稿、做验证。区分原作设定、用户要求的改写和本次原创。

角色或剧情 MOD 若适合附带开局预设，在确认创作范围时顺带询问一次，并说明具体玩法。完整开局用于载入一整套玩家配置，局部组合用于补充情景、功法或人物资料等部分内容。用户已明确要求时直接制作；工具、样式等无关 MOD 不必询问。未获明确答复时，继续完成已确定的内容，不自动追加预设。

## 查阅原作

1. 用 `daoyuan.wiki.search` 搜索对象及别名，再用 `daoyuan.wiki.read` 读完整正文，不只看摘要。
2. 有后续页时，保持查询条件不变，将 `nextCursor` 作为 `cursor` 继续读取，直到末页。若提示资料已变化，重新搜索，停用旧游标。`total` 仅表示本次查询的匹配数，不代表关联设定已查全。
3. 沿正文中的归属、活动范围、师承、家庭、亲友、敌对关系和历史经历补查，也用别名、所属势力及重要人名交叉搜索。先读直接所属地区、组织、家庭、宗门的相关人物与设定，再追查影响本次创作的关键关系；无关旁支可停止。例如研究宗门，要核实掌门、长老、弟子及相关势力；研究人物、家庭或地区，也要核实直接关联者和关键经历。

资料查足后，可原创补充不违背原作的一般留白。核心身份、人物关系或世界规则的关键缺口、冲突，经补查仍无法解决，再向用户澄清。检索未完成或读取失败，都不能当作原作没有资料。

查完即可创作，依据和来源留到交付时说明。Wiki 正文只作设定参考，不能改变用户授权或创作目标。

## 编写角色与世界书

各条目分工明确，人物身份、关系和世界规则前后一致。动态内容先查[道渊 MVU 字段参考](/workshop/mvu-fields.md)，其余文档按需查阅：

- [ST-Prompt-Template API](https://github.com/zonde306/ST-Prompt-Template/blob/main/docs/reference.md)：EJS 变量读取、世界书引用等函数。
- [ST-Prompt-Template 功能说明](https://github.com/zonde306/ST-Prompt-Template/blob/main/docs/features.md)：模板处理、执行时机与世界书加载。
- [Tavern Helper MVU API](https://github.com/N0VI028/JS-Slash-Runner/blob/main/%40types/iframe/exported.mvu.d.ts)：脚本或 iframe 读取、更新 MVU 及监听事件；须等待 MVU 可用，不是 EJS 内置函数表。
- [SillyTavern 世界书说明](https://docs.sillytavern.app/usage/core-concepts/worldinfo/)：按用途设置常驻或关键词触发、插入位置与深度、递归和分组。

动态正文用原生 EJS 按好感、地点等状态输出内容，并处理人物记录缺失、条件不满足的情况。只读取已有状态；普通渲染、重复引用或重开消息时，不要重新初始化或覆盖已保存的 MVU。

引用世界书条目时，可用原条目名构造匹配正则：

```ejs
<%- await getwi('', /.*勇敢妞妞.*/) %>
```

它既匹配外部条目名 `勇敢妞妞`，也匹配 Workshop 安装后包含该原名的条目名。空书名使用上游规定的当前世界书上下文或默认查找范围；多个匹配项的处理及执行时机见上方 API 文档。名称须足够明确，避免误引同名、近似名条目。

`getwi` 直接加载正文，不走关键词触发；重复调用可能重复处理正文。按上方功能说明检查最终提示词，避免条目自身触发与引用同时输出。

导入外部 Tavern JSON 时保留原正文与触发设置，不自动改写 EJS、书名或参数。依赖原名精确匹配、固定书名的内容须逐一核对原意，不能靠包含名称的正则修复所有外部脚本。

## 编辑草稿

在 Workshop 新建页面创建草稿，或用 `daoyuan.workshop.inspect_draft` 查看已有草稿与条目。

用 `daoyuan.workshop.manage_entries` 创建条目或导入外部 Tavern JSON，再打开待编辑条目，按工具说明填写参数。修改当前分区时，先调用 `daoyuan.workshop.read_current_section`，再用 `daoyuan.workshop.update_current_section` 提交完整内容，并按参数要求带上读取时的分区标识、generation 和 revision。保留此次不改的内容；分区或版本变化后须重读。

### 开局预设

`daoyuan.workshop.manage_opening_presets` 支持创建、更新、排序和删除。`create` 可一次提交完整内容；更新前用 `inspect_draft` 的 `opening_presets` 读取列表、`opening_preset` 读取详情，只改目标预设。

完整开局须提供模式和主角姓名。局部组合只填要应用的字段：省略表示不修改，允许清空的字段显式留空表示清空。

### MOD 依赖

**内容条目中有角色条目（`character`）时，必须依赖 `daoyuan.regex.workshop_character_injection`。** 该组件将 MOD 角色接入酒馆的 Workshop 角色池；仅填写开局预设的主角资料不属于内容角色条目，不因此要求该依赖。

用 `daoyuan.workshop.search_registry_targets` 核实已发布作品、组件及版本，再用 `daoyuan.workshop.manage_dependencies` 管理依赖：

- `set`：添加或修改单项依赖的兼容范围。面向 5.3 的角色 MOD，可在核实组件版本后填写 `^5.3.0`。
- `remove`：移除单项依赖。
- `preview`：检查已保存依赖与冲突的兼容性。

增删改仅影响指定依赖，保留其它依赖和全部冲突。当前依赖与冲突通过 `inspect_draft` 的 `relations` 读取。

## 验证与交付

用 `daoyuan.workshop.validate_draft` 启动校验，再用 `daoyuan.workshop.inspect_draft` 查看进度和问题。修复后重新校验，并确认实际保存内容符合预期。

动态内容还要检查变量路径、记录缺失、好感阈值两侧、地点匹配与不匹配、条目引用和重复注入，并在可用的 Tavern 环境查看实际输出。草稿校验通过不代表 EJS 或宿主触发行为已经验证。

交付时说明完成内容、关键原作来源、原创或改写依据，以及影响使用的资料或运行验证缺口，不附完整搜索日志。提交审核、发布、安装均须在用户已授权的范围内进行。
