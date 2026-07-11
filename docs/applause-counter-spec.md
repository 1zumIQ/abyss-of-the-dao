# 人物点赞与热度统计 V1 规格

状态：当前实现与验收的规范来源。
更新时间：2026-07-11
作用范围：`codex/like-counter` worktree。

## 1. 目标

为人物提供无需登录、允许同一访客重复点击的点赞式累计计数，并在 Vercel 与应用层实施分层限流，控制 Function、CDN 与 Upstash 流量成本。

第一版必须同时满足：

- 客户端点击后立即显示增加，不等待网络。
- 客户端合批发送，服务端合批写入 Upstash。
- GET 使用短暂共享缓存。
- Upstash 凭据和所有 Upstash 操作仅存在于服务端。
- 不登录、不校验 Cookie/账号身份、不验证 API Key，不承诺防止分布式刷高计数。
- POST 写入使用 Origin 白名单与 `Sec-Fetch-Site` 同源软校验，抬高无头脚本与跨站浏览器滥用门槛；这不是密码学鉴权。
- API 具备明确的版本、输入上限、错误结构和缓存契约，但不提供第三方接入扩展。

## 2. 统计对象与语义

### 2.1 统计对象

- V1 只支持人物。
- 设定词条、目录、分类、版本首页、分享记录不单独计数。
- 同一人物跨版本共享统计。
- Redis 使用稳定人物数字 ID 作为身份，不使用版本号或名称作为存储身份。
- 现有本地收藏星标继续作为私人收藏；公共点赞是独立功能。

### 2.2 点赞语义

- 每次离散点击、触摸或键盘激活永久增加 `1`。
- 没有取消、减一或“已点赞”状态。
- 同一访客可以重复点赞很多次，但仍受流量与增量限流约束。

### 2.3 五项统计

每个人物维护以下五项统计：

- `day`：北京时间当前自然日，00:00 开始。
- `week`：北京时间当前自然周，周一 00:00 开始。
- `month`：北京时间当前自然月，1 日 00:00 开始。
- `year`：北京时间当前自然年，1 月 1 日 00:00 开始。
- `total`：全部时间总计。

服务端在一次 POST 开始时只读取一次当前时间，整批增量必须进入相同的日、周、月、年桶。所有历史周期桶和总计永久保存，不设置 TTL。

V1 只查询当前日、周、月、年与总计，不开放任意历史周期或范围查询。历史桶保留用于未来能力和人工排查。

### 2.4 热度榜排名与徽标

- 排名母集固定为永久登记表中当前全部活跃人物，跨版本统一；当前版本、搜索、筛选、Gallery 响应式列数和可见卡片都不能改变人物徽标。
- 每个维度分别基于同一份完整全员快照计算竞争排名：`rank = 1 + 严格高于该人物计数的人数`。相同计数共享名次，后续名次按实际占位跳号；人物名称和 ID 只用于稳定传输顺序，不用于打破并列。
- 计数为 `0` 时不参与排名并使用“未上榜”中性徽标，不能因为周期初大量零值而产生并列第一。未知、加载与读取失败也不能伪装成未上榜。
- 徽标素材固定使用 `public/rank-logos/runtime/` 下的 `64 × 64` 透明 PNG：第 `1..7` 名分别使用 `rank-1.png` 至 `rank-7.png`，第 `8..10` 名共用 `rank-10.png`，第 `11..100` 名共用 `rank-100.png`，第 `101` 名及以后共用 `rank-100-plus.png`。
- `今日 / 本周 / 本月 / 今年` 只显示档位徽标与点赞数，不额外显示精确名次；`总计` 在档位徽标旁额外显示紧凑的 `#N`。第 `1..7` 名素材本身包含对应数字，不再重复文字。
- 排名和徽标的权威母集必须始终是一份完整全员计数图（来自通过校验的榜单 GET，或在该基线上经 POST 单调 patch 后的本地图）。乐观点击与 pending/in-flight **不得**写入排名或升降徽标。
- POST exact `200` 且本地已有同 period 的 `ready` 完整快照时，客户端可用 `applied[].counts` 对快照中对应人物做逐维 **单调 max**，再调用共享领域函数整图重算 rank/badge，并 publish 为权威本地排名状态（驱动周榜徽标与 Gallery 排序）。无完整基线、period 不匹配或人物不在现有 counts 中时不得用残缺子集 invent 榜单。
- 该本地 patch 是**文档内局部单调真相**：其他人计数仍停在上次 GET；不是全站实时广播。`authorityAtMs` 取 `max(原快照, appliedAt)`；`freshDeadlineMono` / 周期边界仍沿用原 GET 元数据，不伪造新的 Redis 新鲜期。
- 排名与档位属于客户端派生状态：服务端只返回稳定 `characterId`、周期和权威计数；客户端在完整快照通过校验或 POST 单调 patch 后调用一个共享纯领域函数一次性计算竞争排名与徽标档位，按钮、Popover、Gallery 排序都复用该结果，不能在组件内各自排序。

### 2.5 数据稳定性

人物 ID 与规范名称必须满足跨版本稳定不变量：

- 同一人物跨版本保持同一 ID 与规范名称。
- 同一 ID 不得被不同人物复用。
- 同一规范名称不得换成另一个 ID。
- 若未来数据违反任一规则，构建或测试必须失败，要求先设计显式迁移，不能静默合并或拆分已有计数。

上述不变量不能只比较一次构建中的当前版本快照。仓库必须新增版本控制、不可由 `build:data` 自动重写或收缩的 `data/applause-character-registry.json`，作为跨发布的永久人物身份基线：

- 初始登记当前全部受支持版本的人物并集；V1 初始基线为当前无冲突的 `166` 个 `人物 ID -> 规范名称` 映射。
- 新人物必须通过显式修改登记表追加；数据构建不得看到新人物后自动把它写入登记表。
- 已登记 ID、规范名称及二者映射默认永久保留，不得因人物从后续数据集中消失而自动删除，也不得复用。
- 从全部受支持版本中消失的人物必须通过显式登记表变更标记为退役 tombstone，既有 Redis 字段与历史周期计数继续保留；构建不得自动推断并写入退役状态。
- 构建和测试必须把每个受支持版本与永久登记表双向核对；发现未登记人物、映射漂移、删除或复用时失败。
- 规范名称必须是 NFC、非空且可由 `encodeURIComponent` 唯一映射为一个稳定 URL path segment；禁止 `/`、`\\`、`?`、`#`、`%`、控制字符、`.`、`..`，并保留不区分 ASCII 大小写的 `applause`，防止与榜单和写入资源的 URL 解析规则冲突。现有与新登记项都必须在构建时验证。
- 任何改名、换 ID、合并、拆分或有意删除都必须先制定显式数据迁移，再同时修改登记表、实现、测试与本规格。

退役人物暂停公开读取和写入：两个榜单 GET 都不返回，POST 中出现退役 ID 与未知 ID 一样以 `400` 拒绝整批。若以后使用同一 ID 与规范名称重新启用，原有总计和历史计数继续沿用。

## 3. 用户界面

### 3.1 覆盖表面

点赞入口覆盖：

- 人物列表卡片。
- 独立人物详情页。
- 站内人物弹窗。
- 复用人物弹窗的嵌入页面。

“人物弹窗”只指已经解析到真实人物记录的 `kind: found` 详情壳。人物仅存在于其他受支持版本、当前版本显示“暂无人物设定”的 `MissingCharacterModalShell` 不显示点赞或热度统计，也不触发 applause GET；用户切换到实际包含该人物的版本后再进入正常详情能力。

同一浏览器文档内的卡片、详情和弹窗共享本地计数状态。V1 不使用 WebSocket、轮询或 `BroadcastChannel`；其他标签页和其他访客在下一次 GET 或刷新后看到短缓存允许范围内的真实计数。

初始取数按数据层级决定：

- 任何实际人物卡片、独立详情、嵌入人物页或人物弹窗 consumer 挂载时，都只确保一份轻量周榜 `GET /api/v1/characters/applause/rankings/weekly`；卡片、按钮、周榜徽标以及从列表打开的弹窗共享这份本周基准。
- consumer 每次挂载时检查周榜快照：从未成功读取或全链路 fresh deadline 已过时发起一次新请求，仍新鲜时直接复用。筛选、排序、搜索、虚拟卡片挂载/卸载和滚动不得触发新请求。
- 多个 consumer 同时挂载或路由快速往返时共享同一个周榜在途 Promise；页面持续停留时不轮询。北京时间自然周边界是唯一例外：仍有 consumer 时旧周基准立即失效，并只发起一次新周请求。
- 完整五维榜单 `GET /api/v1/characters/applause/rankings` 不在首屏、hover、focus、触摸意图或 Provider 挂载时预取；只有用户实际打开任一热度统计 Popover 且完整快照缺失、过期或跨界时才按需请求。
- 同一文档内两个榜单各自全局去重并各自共享一个在途 Promise；完整榜单成功后由所有人物 Popover 复用，不能按人物重复扫描全榜。
- Applause 状态 Provider 自身挂载时不得自动请求；由真实 consumer 安装完整 Store 并触发上述矩阵，避免设定页等无关表面产生流量。
- 全局状态必须使用稳定外部 store，并分离逐人物确认计数、轻量周榜快照和完整五维快照。按钮按人物 ID 订阅；Gallery 只订阅周榜投影；单人物点击只通知该人物。POST 成功若单调 patch 了周榜/完整榜快照，则通过周榜或完整榜订阅通知徽标与 Gallery，不得因此让每个虚拟卡片各自重算排名。

### 3.2 人物列表发现与综合排序

本节是人物列表排序的产品事实源；当前模块分层、渲染阶段、虚拟行几何和维护入口见 [`docs/gallery-ordering-architecture.md`](./gallery-ordering-architecture.md)。两份文档共享的边界发生变化时必须同步更新，不能让架构文档覆盖本节的产品规则。

- filter 顶部快捷操作区提供一个紧凑的纯图标排序 switch，快捷按钮顺序固定为 `返回顶部 → 立绘偏好 → 综合排序 → 仅看收藏`。控件保留 `Flame` 图标和既有按钮尺寸，不在移动筛选 Sheet 内重复入口。桌面 ranked-only 状态通过再次点击 switch 关闭；搜索或筛选激活时 reset 位于搜索框尾部，移动 Sheet footer 的“重置条件”同时清除筛选与排序。
- 控件使用原生 `button` 承载 `role="switch"`、`aria-checked` 和“按相关性、本周热度、境界和中文名排序”的稳定可访问名称；加载时使用 `aria-busy`，失败时使用明确 title/状态样式表达“本周热度暂不可用”。加载或失败不能使控件无法关闭；没有读取冷却时显式重新开启可以请求，`429 / 403 / 503` 冷却期间不得绕过 cooldown。
- 内部只存在 `discovery | ranked` 两种模式。URL 缺省 `sort` 表示 `discovery`，只有显式 `sort=ranked` 表示 `ranked`；其他 `sort` 值均无效并回退 `discovery`，不提供兼容别名。排序状态不写入 `localStorage`，切换版本继续沿用当前既有版本导航语义。
- `sort=ranked` 必须进入隐藏的 gallery modal RSC href/background search，与搜索和筛选条件一起决定人物前后序列；可见 canonical 人物/设定 display path 不携带 Gallery 隐藏状态。从 Gallery 打开 modal 再关闭或后退会恢复排序；刷新或复制 Gallery URL 会保留排序，但直接刷新或复制 canonical 详情 URL 不承诺重建先前 Gallery 上下文。
- 排序不计入“`N 项筛选`”，因为它不改变候选数量；任何实际 reset 操作必须同时清除全部筛选与排序状态。内部必须分离“活跃筛选数量”“是否允许首行热榜”和“当前排序模式”。
- 人物选择管线必须拆成可复用的候选裁剪、搜索相关性、周榜快照、稳定随机、排序策略和响应式分行阶段，不得把规则堆回单一 `.filter(...).sort(...)` 链。搜索只按现有优先级生成相关性；性别、世界、境界、势力和收藏只裁剪候选集，不参与相关性计分。
- 每个浏览器 document 创建一次随机 seed，并以非枚举 document 属性而不是模块变量、组件状态或 Web Storage 保存；完整刷新或新开标签页生成新 seed。同一 document 内的搜索、筛选、排序切换、窗口尺寸变化、打开或关闭 modal 及返回 gallery 都复用该 seed，候选人物的随机相对顺序不得反复变化。
- “存在搜索或筛选”统一定义为：`normalizeSearchQuery(query)` 非空，或人物性别、世界、境界、势力任一不是默认值，或“仅看收藏”开启；纯空白查询不算搜索。切换数据版本、切换立绘偏好、打开或关闭 modal 不属于该条件。搜索或筛选与首行热榜及其视觉框选严格互斥。
- 无搜索和筛选时，`discovery` 的完整响应式首行按 `本周点赞数降序 → 境界从低到高 → 中文名 zh-CN 升序 → characterId 升序` 选择；未知境界排在已知境界之后，本周零赞人物作为合法并列项继续补满一行。第二行起使用当前 document seed 的稳定随机顺序。
- 首行人物数不是固定 Top N，而是当前 gallery 网格实际一行的列数。响应式列数、首行骨架数量、热榜抽取和虚拟行分组必须复用同一网格模型；窗口尺寸改变只允许按新列数重组首行，不能重新生成随机 seed。SSR/未测量阶段必须输出一条 CSS 响应式骨架而不是一张全宽巨型卡片；测量后才收敛为精确列数。
- 存在搜索或筛选时，`discovery` 对裁剪后的全部候选使用稳定随机顺序，不展示首行热榜、热榜标签或首行骨架。
- `ranked` 对全部候选固定使用 `搜索相关性 → 本周点赞数降序 → 境界从低到高 → 中文名 zh-CN 升序 → characterId 升序`。无搜索词时所有人物相关性相同；筛选条件仍只裁剪候选，不增加排序权重。
- 无搜索和筛选的 `ranked` 首行与 `discovery` 使用同一组真实周榜人物并保留热榜框选，第二行起继续执行完整排序；存在搜索或筛选时即使处于 `ranked`，也不展示首行热榜或框选。
- 热榜首行不是独立推荐区、sticky 区或永久保留区。它只是最终 gallery 顺序中的第 0 个普通虚拟行，与其余行共同滚动、挂载、卸载，并进入同一 modal 前后人物序列。
- 周榜就绪后，首行使用一个连续的克制细框包住整行，而不是逐卡加框。上边框嵌入小尺寸 `Flame + 本周热榜` 标签；使用低饱和暖金、轻微内描边和既有墨黑偏绿背景，不使用渐变、动画、明显发光或额外占行标题。ready 行只暴露一个名称为“本周热榜，共 N 位人物”的 group；可见标签对读屏隐藏，避免重复播报。
- 无可用周榜快照且当前视图允许首行热榜时，首行显示整行 skeleton，不显示热榜框、标签或热榜语义。SSR 尚无 document seed 时只输出该响应式骨架；hydration 取得 seed 后，第二行起才可立即展示稳定随机候选区。未测量时骨架保持单一视觉行，测量后使用精确列数。存在搜索或筛选时不显示该 skeleton；loading 行对读屏隐藏，列表使用 `aria-busy`。
- 周榜仍在加载时启用 `ranked`，必须保留当前 skeleton 与稳定随机候选顺序，不得先应用缺少周赞的半套排序。完整快照只触发一次原子切换。
- 周榜只接受一次完整批量响应生成的不可变 `characterId → weekCount` 快照。响应未完整验证前不得部分应用，也不得把 unknown 当作 `0`；验证完成后才一次性从随机候选区抽出实际首行 Top N，随机尾部不重复这些人物且保持剩余人物原相对顺序。`ranked` 同样只能基于这份完整快照一次性生成最终顺序。
- 周榜读取失败、超时或响应不完整时，立即移除首行 skeleton，按当前 document seed 展示全部候选的稳定随机顺序，并移除热榜框与标签。若用户请求了 `ranked`，URL 与 switch 仍保持请求状态并标记“本周热度暂不可用”，但不得伪装成已经完成排序；同一 document 不由计时器自动重试。malformed/incomplete `200`、网络错误或超时可由之后显式重新开启或 consumer 重新挂载触发请求；`429 / 403 / 503` 必须先服从读取或服务 cooldown，排序按钮和 consumer 都不能绕过它。
- 乐观点击只更新按钮反馈中的本周数字，不得修改周榜快照、徽标、首行或 gallery 顺序。POST 成功在已有同周 `ready` 完整周榜基线上可单调 patch 该人物 week 并整图重算 rank，从而更新徽标与 Gallery；无基线时仍只改按钮数字，直到下一次成功的 `/rankings/weekly` 或含完整周维度的 `/rankings`。
- 切换模式、快照到达、读取失败和响应式首行重组都不得自动改变窗口滚动位置；用户需要查看榜首时使用已有“返回顶部”按钮。ready 首行增加的视觉 chrome 必须计入第 0 个虚拟行 estimate，在 chrome 加入/移除和 frozen modal background 重挂载时保持同一几何来源，不得与下一行重叠或持续抖动。
- 周榜响应必须携带与 `asOf` 一致的北京时间 `weekId`。到达该周结束边界时立即废弃旧周按钮基准和周榜快照；若任一 applause consumer 仍挂载则只读取一次新周快照，并严格复用上述 skeleton、稳定随机、失败降级与原子切换契约。这是周期校准，不是轮询。

### 3.3 人物卡片

- “人物列表卡片”专指主人物列表中的 `CharacterCard`。更新日志中的新增/更新展示卡片不增加缩略图点赞入口；它们打开的 `kind: found` 人物弹窗仍正常显示点赞与统计。
- 在缩略图右下角显示可点击的金色 `HeartPlus` 圆形纯图标按钮，不在按钮内直接显示本周数值。
- 点击只增加点赞并阻止卡片导航；点击卡片其他区域仍正常打开人物。
- 点赞按钮必须是现有卡片 Link 的 sibling 覆盖层，禁止把 button 嵌入链接形成嵌套交互元素；其点击、键盘激活和指针事件都不能冒泡触发卡片导航。
- 按钮 tooltip 与无障碍名称固定为“为 {人物名} 点赞”，不能因数字变化反复改写可访问名称。
- 当前周点赞数只在点击后出现的点赞反馈 Popover 中展示；本周为零时显示 `0`，所有表面都使用 `zh-CN` 完整十进制格式，不使用“万/亿”或截断省略。
- 本次不在人物卡片上展示热度榜徽标；轻量周榜快照、共享排名函数和徽标组件必须保持可复用，使未来增加 Gallery 徽标时不需要改变首屏数据契约。

### 3.4 详情与弹窗

- 点赞按钮始终直接可见，显示金色 `HeartPlus` 圆形纯图标，不在按钮内显示本周数值；尺寸与同一操作组内的热度榜徽标、分享、收藏入口匹配。
- 移动端人物弹窗不得把点赞按钮或热度榜徽标放入现有“更多操作”抽屉。沿用 `CharacterDetailContent` 顶部的单一移动控制行，不新增标题下方或 InfoGrid 上方的独立动作行。普通 modal 的 DOM、视觉与 Tab 顺序固定为 `点赞图标按钮 → 周榜徽标按钮 → Action Drawer 触发按钮`。
- embed modal 的 DOM、视觉与 Tab 顺序固定为 `点赞图标按钮 → 周榜徽标按钮 → Wiki 跳转按钮 → Action Drawer 触发按钮`；四个入口同一行，Drawer 始终位于 inline-end，点赞、徽标与 Wiki 都不进入 Drawer。
- 移动控制行保持 sticky 和 `nowrap`，不得裁切或产生横向滚动。按钮均使用固定动作尺寸，标题预留不依赖数字或徽标档位；任何 Popover 都不得参与动作带宽度或挤压标题、性别、版本选择、Wiki 与 Drawer。
- 极窄宽度无法同时容纳动作带与标题最小元数据时，只允许整个标题 header 下移到动作带下方；动作带自身仍保持上述一行，不能把点赞单独移入内容区。fallback 改变 summary 高度时必须同步刷新移动弹窗折叠/滚动锚点，避免可见跳变。
- 桌面弹窗把点赞按钮与周榜徽标放入现有操作区，并保持二者相邻。
- 独立人物详情页 hero 操作组在所有屏幕尺寸保持 `点赞图标按钮 → 周榜徽标按钮 → 分享图标按钮`。移动端操作组必须 `nowrap` 并与标题保持同行水平对齐，三个按钮都不显示可见文字；不为独立页新增 Action Drawer，也不得用硬编码 px 控制宽度。
- 点赞按钮每次点击提供轻微按压与短暂淡红反馈，随后回到金色默认态；没有持久激活态，并遵守 `prefers-reduced-motion`。

### 3.5 点赞反馈 Popover

- 每次有效点击同时增加 `1` 并打开锚定当前按钮的 compact 点赞反馈 Popover；Popover 已打开时继续点击只累计并更新数字，不切换为关闭。
- Popover 仅使用一行显示“红色实心 `Heart` 图标 + 完整本周点赞数”，不显示“当前赞数”“热度”等可见文字。未知状态继续使用 `… / +N / —`；当前周基准未知时的 `+N` 表示本页尚未确认的乐观增量。
- 首次点击必须捕获点击前显示值作为动画起点，再滚动到本次乐观增加后的值；不能因 Popover 与状态更新在同一事件中发生而跳过第一次增长动画。
- 完整数值使用 `Intl.NumberFormat('zh-CN')` 和 tabular numerals。数字跨位或增加分组符时保持单行，容器宽度约 `160ms` 平滑调整，锚点不能横跳或溢出视口；任何合法安全整数都不能紧凑化或截断。
- 数字采用逐位里程表动画：增长向上滚动，失败回滚向下滚动，未改变的数字与既有分组符保持静止；单次约 `200ms`。连续快速点击直接追赶最新值，不排队播放旧动画。
- 每次数值增长时红心做一次轻微放大回弹并短暂增强红色光晕；失败回滚不播放成功回弹。Popover 打开时约 `140ms` 轻微上浮、淡入并由 `0.96` 缩放至 `1`，关闭时约 `100ms` 淡出。
- `prefers-reduced-motion: reduce` 下禁用数字滚动、红心回弹、宽度补间与 Popover 进出动效，直接切换最终内容。
- 默认定位在按钮正上方并显示小指向角；上方空间不足时翻到下方，横向位置必须约束在视口或当前 `l-modal-wrapper` 边界内。modal 中的 portal 归属当前 wrapper，不能被 modal 裁切或遗留到其他人物。
- Popover 是无交互短暂反馈，不获得焦点、不含按钮或链接并使用 `pointer-events: none`。点击页面其他位置会关闭它，但不能取消、阻止或延迟原目标动作；`Escape` 只关闭提示并消费该次 Escape，焦点始终留在原点赞按钮。
- 最后一次有效点击后约 `1.5s` 自动关闭；连续点击重置计时。Popover 仍打开时发生实际服务端校准或失败回滚，重新获得约 `1.5s` 展示时间；已经关闭时异步响应不能重新弹出。
- 同一浏览器文档只允许一个点赞反馈 Popover；同一人物在卡片与弹窗中共享计数状态，但只有实际点击的按钮显示反馈，背景实例不得同时弹出。
- 与五项热度统计 Popover 互斥：点击点赞按钮时，同一次点击关闭统计、完成点赞并打开反馈；点击统计按钮时立即关闭点赞反馈。反馈本身不算交互型子浮层，但不能与统计 Popover 同时可见。
- 写入冷却或服务冷却期间保持原生禁用语义：按钮不响应、不创建批次且不打开新反馈。若失败发生时反馈已打开，先显示回滚动画，再按正常计时关闭。
- 点赞按钮可访问名称固定为“为 {人物名} 点赞”。视觉数字不逐次触发 live announcement；停止连续点击后防抖合并播报一次“本周共 N 次点赞”。未知基准使用语义等价的状态播报，不能把 `+N` 伪装成权威本周值。
- 视觉使用既有墨黑偏绿背景、细金色描边、暖白数字与克制阴影，红色实心 Heart 是唯一新增高饱和强调色；不得加入渐变或明显毛玻璃。

### 3.6 热度统计查询

- 现有“热度统计”柱状图图标按钮替换为周榜徽标按钮。按钮本体由该人物最近一次完整权威周榜快照评估；视觉只显示徽标，不复用点赞按钮。
- 有排名时直接使用第 2.4 节对应 PNG 作为可见按钮本体；本周为零时显示同尺寸的中性空徽标和克制横线；首次加载显示匹配最终轮廓的低对比骨架并设置 `aria-busy`；读取失败或冷却显示中性徽标与 `?`。未知不能伪装成零赞未上榜。
- 可见 PNG 外不再套旧圆形图标按钮的边框与黑色背景。透明原生 `button` 只提供稳定动作尺寸、命中区域、tooltip、focus ring、hover 轻微提亮和 active 轻微缩放；不使用持续呼吸、闪光、旋转、强光晕或渐变，并完整遵守 `prefers-reduced-motion`。
- 徽标图像对辅助技术隐藏；按钮无障碍名称与 tooltip 同时说明“查看 {人物名} 的热度统计”和当前可见档位语义。第 `1..7` 名读作对应名次，`8..10` 读作前十，`11..100` 读作前百，`101+` 读作百名以后；加载、未上榜和暂不可用也必须有等价文本，但不得泄露产品明确不显示的精确名次。
- 桌面弹窗与独立详情页在原统计入口位置直接展示徽标；移动人物弹窗将徽标从 Action Drawer 抽出，位置与顺序遵守第 3.4 节。本次不在人物卡片新增统计入口。
- 点击徽标按钮打开标题仍为“热度统计”的 Popover，展示 `今日 / 本周 / 本月 / 今年 / 总计` 五个标签、各自档位徽标与完整点赞数。
- Popover 保持紧凑三段信息结构：左侧周期标签，中间徽标区，右侧使用 `Intl.NumberFormat('zh-CN')` 和 tabular numerals 的完整计数。`今日 / 本周 / 本月 / 今年` 不渲染额外精确名次；`总计` 在徽标旁额外显示 `#N`，并通过既有分隔线形成次级层级。
- `本周` 行始终使用固定的低饱和细框与轻微底色，作为触发徽标对应的主维度；它不是可交互选项，不增加 hover、选中语义或额外图标。
- Popover 不展示日期范围、时区说明或历史数据。
- 周榜按钮只依赖首屏轻量 `/rankings/weekly`。完整五维 `/rankings` 只能在用户实际点击打开 Popover 后按需发起；hover、focus、触摸意图与组件挂载不得预取。首开时本周行可立即复用周榜，其余尚未知行使用与最终布局同形的骨架。
- 客户端 `60s` 不是从收包时重新计时，而是与 Runtime Cache、CDN 共享同一条全链路新鲜度预算。使用响应 `asOf`、`X-Applause-Origin-Age` 与 HTTP `Age` 计算剩余本地新鲜时间；两层共享缓存已经消耗的时间必须扣除。
- 完整快照在同一周期内超过全链路新鲜截止时间后，只有再次打开才后台刷新；刷新时保留旧徽标与数字并显示轻量“更新中”。失败保留仍有效旧数据，不自动重试。
- POST 成功响应会更新完整统计，并以 `appliedAt` 为基准获得最多 `60s` 本地新鲜期。
- 统计 Popover 的五项数字只显示最近一次完整榜单 GET 或 POST 成功确认的服务端值，不叠加 pending 或 in-flight 乐观增量。点赞反馈 Popover 的乐观本周值可以在发送期间暂时高于统计 Popover 的本周值；POST 成功后五项数字一起更新。若完整榜 `ready` 且 period 匹配，同一响应还单调 patch 完整榜 counts 并重算五维徽标与 total `#N`；否则徽标/`#N` 仍保持上一份完整榜结果直到下次成功 GET。累计 `total` 不作为点赞按钮或 gallery 排序数据源。
- 四个周期字段的可展示期限还必须分别 clamp 到其 `periods` 对应周期的北京时间结束边界；总计不受周期边界影响。页面跨日/周/月/年后，已经结束周期的数字立即停止作为“今日/本周/本月/今年”展示，不能沿用旧值或伪装成 `0`；尚未跨界的较长周期和 total 继续有效。
- 打开 Popover 时，只要任一需要展示的周期字段已经跨界，即使原全链路 `60s` 新鲜期尚未结束，也发起一次正常完整榜单 GET。若 CDN 仍返回 period ID 已结束的旧快照，只合并仍有效的更长周期与 total，已跨期字段显示“暂时无法读取热度统计”；不得 cache-bust、自动重试或补发第二次请求。
- Popover 已经打开时跨越周期边界，只通过一次本地边界计时使对应旧字段失效，不自动发网络请求；用户关闭后再次打开才按上一条触发读取。
- `/rankings/weekly` 与 `/rankings` 都可提供完整周维度权威。客户端比较 `asOf`，只允许较新的完整响应合入共享周榜；同 `weekId` 时与本地 counts 逐人 max 后再重算 rank，较旧响应不能回退按钮、徽标、Gallery 或周榜行。完整榜单读取失败时，已经成功的轻量周榜仍可单独展示本周行，其余无旧数据的维度显示不可用。
- 从 Gallery 打开人物 modal 后，Store 与徽标可立即接受更新的周榜快照，但当前背景 Gallery 顺序及 modal 前后人物序列必须冻结；关闭 modal 后才原子应用最新排序，不得在查看人物期间改变导航对象或自动改写滚动位置。
- 人物 modal 有自定义焦点圈定和 backdrop 关闭逻辑，统计 Popover 的 portal 必须挂在当前 `l-modal-wrapper`/focus scope 内，不能默认挂到 `document.body`。点击 Popover 内容不能触发 backdrop 关闭人物 modal。
- Escape 与普通空白/backdrop 外部点击必须先关闭统计 Popover并阻止同一事件继续关闭人物 modal；关闭后焦点返回对应徽标按钮。同一动作带中的点赞、Wiki、Drawer、分享等真实入口属于显式 overlay 交接：关闭统计但不能吞掉本次目标动作，也不能把焦点抢回徽标。
- 移动端外置徽标 Popover 与 Action Drawer 互斥：点击徽标时先关闭 Drawer 再打开 Popover，打开 Drawer 时先关闭 Popover；二者不再同时展开，也不再需要 Drawer-owner portal 特例。
- 人物 modal 在前后切换时可能复用壳而不完整卸载；切换 stable character ID 时必须关闭旧 Popover、清理其请求展示状态并重新绑定，禁止短暂显示上一人物统计。
- 人物 modal 必须由统一 overlay 仲裁层登记 Drawer、统计 Popover 和其他交互型子浮层；Escape/outside/trigger handoff 必须在仲裁层消费后再决定是否传给人物 modal，不能依赖各组件互不知情的 document 监听器。
- 同一人物 modal 任意时刻只允许一个交互型子浮层。打开统计 Popover 必须先关闭 Drawer、术语 Popover 与分享评论 Popover；打开 Drawer、分享 Dialog 或图片预览必须先关闭统计 Popover以及其他不兼容子浮层。
- 子浮层仲裁必须统一控制 DOM 状态、焦点恢复目标和 Escape/outside 优先级；切换浮层时不得让旧浮层的关闭回调把焦点抢回已失效的触发器，也不得由同一个 Escape 或指针事件连续关闭新浮层、Drawer 或人物 modal。
- Popover 持续打开或页面始终没有触发新的 GET 时不自动刷新，数据可以继续变旧；V1 不轮询。“约 `60s`”只约束一次 GET 完成时及其本地复用窗口，不承诺长驻页面持续实时。

### 3.7 加载与失败

- 未知计数不能伪装成 `0`。
- 初始读取中，点击后在反馈 Popover 显示 `…`；图标按钮本身仍可点击且不显示占位文案。
- 当前周基准未知时，点击后在反馈 Popover 暂时显示 `+N`；成功 POST 后替换为权威本周数。
- GET 失败且没有成功 POST 时，反馈 Popover 显示 `—`。
- 写入失败时撤回该批乐观增量，并直接丢弃，不自动重试，也不承诺成功。
- `429` 显示“点赞太快了，请稍后再试”。
- `503`、网络错误或其他通用写入失败统一显示“点赞失败”。
- 相同全局提示在 `10s` 内去重，不提供重试按钮。
- 统计 GET 失败只在 Popover 内显示“暂时无法读取热度统计”；用户可关闭后重新打开查询。
- 写入收到 `429` 后，按 `Retry-After` 临时禁用当前文档内所有点赞按钮；没有有效时间时默认禁用 `10s`。
- 客户端解析 `Retry-After` 时同时接受非负 delta-seconds 与合法 HTTP-date，以当前时间换算后向上取整到整秒；GET 读取冷却最多 clamp 到 `86,400s`，POST 写入冷却最多 clamp 到 `172,800s`，以覆盖 `24h` 滑动窗口跨两个桶的最坏解禁时间。非法、为零、已过期或无法解析的值使用对应默认冷却时间。
- `429` 冷却期间不增加乐观数字、不创建待发送批次；热度统计查询仍可使用。
- 写入收到 `429` 时，撤回并丢弃失败的在途批次以及响应到达时所有尚未发送的乐观增量，清空发送计时器后进入冷却；冷却结束不会自动恢复或发送这些增量。
- 应用层 `503` 的 `Retry-After` 分两类：配置缺失、存储/脚本失败、畸形返回等使用固定 `60`；全站熔断（global fuse）使用 `min(60, ceil(retryAfterMs / 1000))` 以反映分钟桶剩余时间。客户端解析后以该秒数建立全文档服务冷却（上限仍为 `60s`）；缺少或无效头时回退 `60s`。
- 客户端收到 `503` 后与 `429` 一样撤回并清空乐观 pending/inFlight 及尚未发送的全部增量，并按上述 `Retry-After` 暂停当前文档；网络 single-flight 占用仍保持到该 POST fetch 结束，冷却结束后的新批次不得与之并发。已发送且最终返回 exact `200` 的 POST 体仍应合并服务端权威计数（不因 generation 抬高丢弃已落库确认），且仅当该批次仍持有当前 generation 时才释放 inFlight；非成功写路径与畸形 `200` 仍受 generation 门禁。
- 官方 applause GET/POST 被已启用的 WAF 紧急停用规则以平台 `403` 拒绝时，客户端按服务不可用处理：不要求 JSON 或 `Retry-After`，撤回并清空全部现有增量、使旧非成功响应失效并进入全文档 `60s` 冷却；提示与 `503` 相同。普通页面与其他 API 的 `403` 不属于本状态机。
- 网络错误或浏览器超时只撤回并丢弃实际失败的在途批次；请求在途期间产生、尚未发送的新批次可以继续作为自己的第一次请求，不能包含或重放失败批次的 delta。
- GET 网络错误或 GET `429` 不禁用点赞 POST。GET `429` 为整个浏览器文档建立一个由轻量周榜与完整榜单共享的读取冷却；缺少或带无效 `Retry-After` 时默认 `10s`，合法值使用同一 `86,400s` 上限。冷却内任何 applause GET 都不得发送，统计按钮可以打开并展示已有周榜或旧数据，没有权威值的行显示读取失败。
- 官方客户端理论上不应收到的写入 `400 / 405 / 413 / 415` 仍按不可恢复整批失败处理：撤回并丢弃失败在途批次及当时所有 pending、清空调度器、显示通用“点赞失败”，不自动重试；它们不建立定时冷却，后续新的用户点击可创建新批次。
- 任何其他 applause `5xx` 按 `503` 的服务冷却处理；任何其他写入 `4xx`（除已有专门语义的 `403 / 429`）按上述不可恢复客户端契约失败处理。其他 GET 非成功状态只作为读取失败并保留已有权威值。不得因为错误体不是 JSON 而抛出未处理异常。
- 任意 applause GET 收到 `503` 时进入全文档服务冷却（`Retry-After` 有效则用其秒数，否则 `60s`），与写入 `503` 一样清空所有 pending 并撤回当前乐观增量；非成功的在途写入/读取响应失效，但迟到的 exact `200` POST 仍合并权威计数且不得释放更新批次的 inFlight 所有权。冷却期间统计按钮可打开但不发请求。
- 同一 document 的 GET 服务冷却结束后不由计时器自动重试、刷新或轮询；下一次需要 applause 数据的显式用户操作（点赞、打开统计或重新开启综合排序）或 applause consumer 重新挂载才可触发新请求。完整页面加载会创建新 document，并按 consumer 首次挂载规则重新判断读取。任何 GET 失败都不清除既有权威数字。

## 4. 公共 API

API 前缀固定为 `/api/v1`。浏览器调用保持同源，不设置 CORS 允许头；服务端不校验 Cookie、登录身份或 API Key。`POST /api/v1/characters/applause` 在解析请求体之前先做轻量浏览器来源校验（见第 4.0 节），再只接受 JSON，并严格执行格式、大小与人物存在性校验；该路径不再提供 GET/HEAD。两个榜单读取资源同时支持标准 `HEAD`，与对应 GET 共用校验、缓存和限流语义但不返回响应体。

应用层必须显式处理 Next.js 支持的非契约方法：写入资源只允许 `POST`，两个榜单资源只允许 `GET / HEAD`；其他方法在没有 WAF 的环境返回统一 `405 no-store` 和精确 `Allow`。旧 `GET/HEAD /api/v1/characters/applause` 不提供别名或重定向；旧单人物 `/api/v1/characters/{规范名称}/applause` 路由整体删除。Preview 与 Production 中，专用 WAF 非法方法规则可以先返回非 JSON `403`，客户端不能假定所有平台拦截响应都采用应用错误结构。

### 4.0 POST 浏览器来源校验（软证明）

仅写入资源 `POST /api/v1/characters/applause` 在读取 body 与访问 Redis 之前执行。目标是抬高无头脚本与跨站页面滥用的门槛，**不是**密码学鉴权，也不能替代第 8 节限流。

规则：

- 必须提供合法 `Origin` 请求头：值为浏览器发送的裸 origin（`scheme://host[:port]`），拒绝缺失、空串、opaque 字符串 `null`、带 path/query/hash 或无法解析的值。
- `Origin` 必须落在允许集合中。集合始终包含**本次请求自身部署 origin**（与 `getRequestOrigin` 一致），并并入：
  - `NEXT_PUBLIC_SITE_URL` / `NEXT_PUBLIC_CANONICAL_ORIGIN` 的 origin（若配置）
  - `NEXT_PUBLIC_LEGACY_ORIGINS` 逗号列表（若配置；与域名迁移白名单共用）
  - `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_BRANCH_URL` / `VERCEL_URL` 规范化后的 `https://…` origin（若配置）
  - 可选环境变量 `APPLAUSE_ALLOWED_ORIGINS`（逗号分隔 origin 列表，供额外双域名运维场景）
- 若存在 `Sec-Fetch-Site`，其值必须恰好为 `same-origin`；拒绝 `cross-site` / `same-site` / `none` 及其他值。
- **缺 `Sec-Fetch-Site` 时**：在 `Origin` 已通过的前提下允许（兼容部分运维 `curl` 与旧环境；真正浏览器跨站请求会由浏览器写入非 `same-origin` 的 `Sec-Fetch-Site`）。
- **不校验 `Referer`**：官方 embed iframe 使用 `referrerpolicy="no-referrer"`，且 sandbox 含 `allow-same-origin`；点赞仍由 iframe 内 daoyuan 文档发起同源 POST，`Origin` 为自有站且 `Sec-Fetch-Site` 为 `same-origin`。
- 校验失败返回应用层 `403 FORBIDDEN` + `no-store`，不读 body、不初始化 applause Redis 服务、不写入限流键。
- 非浏览器客户端仍可伪造这些头；本校验只降低低成本脚本与浏览器跨站写的成功率，分布式刷票仍受第 8 节约束且 V1 不承诺杜绝。

官方客户端无需改动：同源 `fetch` 会自动附带正确的 `Origin` 与 `Sec-Fetch-Site: same-origin`（含 `/embed` iframe 内点赞）。

### 4.1 轻量周榜

`GET /api/v1/characters/applause/rankings/weekly`

- `HEAD /api/v1/characters/applause/rankings/weekly` 使用相同状态与响应头，但没有响应体。
- 不接受任何查询参数。
- 返回当前至少存在于一个受支持版本中的全部活跃人物，包含本周为零的人物；不返回退役人物。
- 只返回首屏按钮、Gallery 排序与未来 Gallery 徽标所需的 `week`，不返回 `day / month / year / total`。
- 顶层固定返回 `timezone: "Asia/Shanghai"` 与只包含 `week` 的 `periods`；`periods.week` 必须与 `asOf` 在该时区推导出的 ISO 周一致。
- 每项只包含永久 `characterId` 与 `week`，不重复返回规范名称。`characters` 固定按数值 `characterId` 升序，避免目录输入顺序或 Redis 返回顺序改变公共响应。
- `asOf` 是服务端在构造 Redis 读取之前取得的单一 UTC ISO 8601 逻辑快照时间；读取随后以这个时间作为响应新鲜度起点。它不能使用客户端时间、收包时间或读取完成后的新时间替换，因此 Redis 等待时间会被保守计入数据年龄。

```json
{
  "schemaVersion": 1,
  "asOf": "2026-07-10T12:00:00.000Z",
  "timezone": "Asia/Shanghai",
  "periods": {
    "week": "2026-W28"
  },
  "characters": [
    {
      "characterId": 62,
      "week": 80
    }
  ]
}
```

### 4.2 完整五维榜单

`GET /api/v1/characters/applause/rankings`

- `HEAD /api/v1/characters/applause/rankings` 使用相同状态与响应头，但没有响应体。
- 不接受任何查询参数。
- 返回全部活跃人物的 `day / week / month / year / total`，包含五项全为零的人物并排除退役人物。每项只包含永久 `characterId` 与嵌套 `counts`，不返回规范名称、名次、徽标档位或其他派生字段。
- `characters` 固定按数值 `characterId` 升序。服务端在一次单条 `HMGET` 中读取 `5 × activeCount` 个字段；所有计数与 `periods` 属于同一个逻辑快照，不得按人物循环读取或拼接不同权威时刻。
- `asOf` 与轻量周榜使用相同定义，并同时用于在 `Asia/Shanghai` 计算四个 period ID 与全部字段。读取跨越自然周期边界时仍明确表示边界前 `asOf` 时刻的数据，Redis 等待时间由客户端新鲜度预算扣除。

```json
{
  "schemaVersion": 1,
  "asOf": "2026-07-10T12:00:00.000Z",
  "timezone": "Asia/Shanghai",
  "periods": {
    "day": "2026-07-10",
    "week": "2026-W28",
    "month": "2026-07",
    "year": "2026"
  },
  "characters": [
    {
      "characterId": 62,
      "counts": {
        "day": 12,
        "week": 80,
        "month": 320,
        "year": 2400,
        "total": 5600
      }
    }
  ]
}
```

### 4.3 批量累计

`POST /api/v1/characters/applause`

```json
{
  "schemaVersion": 1,
  "increments": [
    {
      "characterId": 62,
      "delta": 7
    }
  ]
}
```

请求约束：

- `Content-Type` 媒体类型必须为不区分大小写的 `application/json`，允许可选参数；若提供 `charset`，只能为 UTF-8。不接受 `application/*+json`。
- `Content-Encoding` 只允许缺失或 `identity`，不在 Function 内解压请求体。
- 请求体最多 `4 KiB = 4,096` 个原始传输字节，而不是解析后的字符数或对象大小。`Content-Length > 4096` 时读取前返回 `413`；缺失、较小或不可信时仍必须有界读取流，读到第 `4,097` 字节立即取消并返回 `413`，禁止先调用 `request.json()` 或完整 `request.text()`。
- 原始字节必须是合法 UTF-8，且 JSON 顶层必须是普通对象；空请求体、数组、标量或无效 UTF-8/JSON 返回 `400`。
- 顶层只允许且必须包含 `schemaVersion` 与 `increments`；`schemaVersion` 必须是数值整数 `1`，未知或缺失字段返回 `400`。
- `increments` 必须是非空数组，每批最多 `50` 个人物；每项必须是普通对象且只含 `characterId` 与 `delta`。
- 同一批内人物 ID 必须唯一。
- `characterId` 必须是 JavaScript 安全整数并对应当前活跃人物；每个 `delta` 必须为安全整数 `1–100`。
- 整批 `delta` 总和最多 `200`。
- 人物 ID 必须存在于永久身份登记表中，并且当前至少存在于一个受支持版本；未知或退役 ID 使整批返回 `400`，不写入任何人物。
- 超过单批上限时，官方客户端必须拆批；这不禁止后续继续点赞。

成功响应使用 `200`，表示 Upstash 原子写脚本已经完成：

服务端在请求开始时读取一次 UTC 时间；该同一个时间同时作为 `appliedAt`，并在 `Asia/Shanghai` 决定整批四个统计 period ID。`appliedAt` 是本次增量的统计归属时间，不是脚本完成时间；`200` 本身才表示原子 Lua 已完成并返回全部结果。来源与全站限流窗口不使用该应用墙钟，而由 Lua 在 Redis 真正开始执行时读取 Redis `TIME`，避免多区域请求乱序或实例时钟偏差把较晚到达的脚本误判成“时间倒退”。`applied` 必须保持请求 `increments` 的顺序，不能按 Redis 命令结果或人物 ID 重新排序。

```json
{
  "schemaVersion": 1,
  "appliedAt": "2026-07-10T12:00:00.000Z",
  "timezone": "Asia/Shanghai",
  "periods": {
    "day": "2026-07-10",
    "week": "2026-W28",
    "month": "2026-07",
    "year": "2026"
  },
  "applied": [
    {
      "characterId": 62,
      "delta": 7,
      "counts": {
        "day": 19,
        "week": 87,
        "month": 327,
        "year": 2407,
        "total": 5607
      }
    }
  ]
}
```

### 4.4 错误响应

应用返回的错误使用统一结构：

```json
{
  "schemaVersion": 1,
  "error": {
    "code": "RATE_LIMITED",
    "message": "请求过于频繁",
    "retryAfterSeconds": 10
  }
}
```

状态码：

- `400 INVALID_REQUEST`：无效 UTF-8/JSON、非法顶层或字段、无效 schema、空 increments、未知或退役人物 ID、重复 ID、非法 delta 或 GET/HEAD 带查询参数。
- `403 FORBIDDEN`：POST 未通过第 4.0 节浏览器来源校验（缺失/非法/非白名单 Origin，或 `Sec-Fetch-Site` 不是 `same-origin`）。应用 JSON 结构；不设置 `Retry-After`。官方客户端按第 3.7 节对 `403` 的服务冷却语义处理。
- `405 METHOD_NOT_ALLOWED`：没有 WAF 时调用资源未允许的方法；使用统一应用错误结构并设置 `no-store`。写入资源返回 `Allow: POST`，两个榜单资源返回 `Allow: GET, HEAD`；WAF 提前返回的 `403` 不承诺 `Allow`。
- `413 PAYLOAD_TOO_LARGE`：原始请求体、批次数或整批增量超过硬上限。
- `415 UNSUPPORTED_MEDIA_TYPE`：POST 不是受支持的 UTF-8 `application/json` 或使用了非 identity Content-Encoding。
- `429 RATE_LIMITED`：来源级限流。
- `503 SERVICE_UNAVAILABLE`：全站熔断、配置缺失、限流检查失败或 Upstash 不可用。配置/存储类 `503` 固定 `Retry-After: 60`；全站熔断 `503` 使用 `Retry-After: min(60, ceil(retryAfterMs / 1000))`，并与响应体 `retryAfterSeconds` 一致。

公开应用错误只使用以上七个 code。已删除的单人物路由与其他不存在路径使用框架普通 `404`，不再保留 applause 专用 `NOT_FOUND` code。`message` 使用稳定但非机器契约的简短中文文案；客户端不得解析文案。`retryAfterSeconds` 只允许出现在 `RATE_LIMITED` 与 `SERVICE_UNAVAILABLE`，并与 `Retry-After` 头表达同一等待秒数。错误体不得包含字段级详情、人物 ID、请求片段、原始异常、Upstash 响应或内部失败阶段。

WAF 返回的 `429`、非法方法 `403` 或紧急停用 `403` 不保证使用上述 JSON 结构；客户端必须仅根据 HTTP 状态安全处理非 JSON 平台响应。官方 applause 客户端正常方法收到任意 `403`（含应用 `FORBIDDEN` 与平台紧急停用）时按第 3.7 节的紧急停用语义处理。

## 5. 缓存契约

两个 GET 使用 `Vercel CDN → Vercel Runtime Cache → Redis` 的分层共享快照缓存：

- 成功响应明确设置 `Cache-Control: public, max-age=0, must-revalidate`。浏览器可以保存响应，但不能把它作为 fresh 响应直接复用，每次 HTTP 复用前都必须重新验证；本地 `60s` 内的应用状态复用不等于浏览器 HTTP cache 的 fresh 复用。
- Runtime Cache 缓存完整、可直接返回的公共响应 DTO，而不是 `Map` 或未带时间的计数中间值。缓存命中必须保留首次 Redis 快照的原始 `asOf`，不能在命中时盖成当前时间。
- weekly 与 full 使用独立的版本化缓存键；键包含部署环境、公共 schema 版本、活跃人物登记表指纹以及对应 period ID。Runtime Cache 跨部署保留，因此 registry/schema 变化必须自然切换到新键，不能依赖旧部署的 TTL 或 tag 自动协调。
- 周榜依次查 weekly entry、同周期 full entry 的周维度投影，最后才执行轻量周榜 Redis 读取；完整榜单不能由周榜反向合成。完整榜单 Redis miss 后同时写入 full entry 与保持完全相同 `asOf` 的 weekly 投影。同一实例、同一响应形态和 period cache key 的并发 miss 只允许一个在途读取；weekly 在真正发出轻量 HMGET 前必须再次探测并复用已可见的同周期 full flight，使同一轮同时发起的 weekly/full 只执行 full HMGET。若 weekly HMGET 已经发出，后来才到达的 full 请求不得取消或重放该读取。
- 每个 entry 的 `freshUntil` 固定为 `min(asOf + 60s, 相关自然周期的最早结束边界)`；weekly 只取周边界，full 取日、周、月、年的最早边界。写入 Runtime Cache 的 TTL 是从写入时刻到 `freshUntil` 的剩余秒数，读取命中后仍必须重新验证原始 `asOf`、period、registry 与 `freshUntil`，不得因缓存 TTL 的取整重新获得新鲜期。
- 返回 Function 时按 `freshUntil - responseNow` 向下取整动态设置 `Vercel-CDN-Cache-Control: public, s-maxage=N`，`N` 最大为 `60`；剩余不足 `1s` 时 CDN 指令改为 `no-store`。不使用 `stale-while-revalidate`，因此 Runtime 与 CDN 两层不会串联成约 `120s` 的新鲜期。
- 成功响应额外设置整数秒 `X-Applause-Origin-Age`，表示在 Function/Runtime Cache 层已经消耗的快照年龄；CDN 缓存该响应时保留该值，浏览器再与 CDN `Age` 相加。HEAD 与 GET 使用同一快照、年龄和动态 TTL，只省略响应体。
- Runtime Cache 是降本层而不是可用性依赖：初始化、读取或解析失败都退化为原有 Redis 读取；Redis 成功后通过 Next.js `after()` 在响应完成后回填，调度或写入失败不能增加响应延迟或把成功改成失败。Runtime Cache entry 与两个榜单 CDN 响应使用同一个环境级公共 tag，供人工修正、迁移和紧急纠错时统一失效。常规 invalidate 是 stale-while-revalidate 语义，不能承诺立即撤回旧值；必须立即不可见的纠错使用运维手册规定的 foreground delete，并承担受控 cache stampede 风险。
- 客户端不得为正常 GET 添加 cachebuster、`cache: 'no-store'`、`Pragma: no-cache` 或其他绕过/强制同步重验证共享 CDN 的选项；使用浏览器默认请求缓存行为。
- 普通 POST 成功后不逐次清除 Runtime Cache 或 CDN：高频失效会持续打冷缓存，而且只清 Runtime Cache 不能撤回已经位于 CDN 的合法旧响应。当前文档仍使用 POST 响应中的权威数字校准；人工数据修正或迁移后必须按运维流程失效公共 tag。
- POST 与所有应用错误响应使用 `no-store`。

客户端本地新鲜度计算遵循：

- 以响应体 `asOf` 表示的服务端快照时间为基准，把合法 `X-Applause-Origin-Age + Age` 作为两层共享缓存已消耗时间的下限；两个头都只接受规范非负整数秒，任一无效值按 `0` 处理并对有效部分做安全饱和相加。
- `remainingFreshMs = clamp(0, 60000, 60000 - observedAgeMs)`；本地截止时间以收包时的单调时钟加该剩余值保存，不能直接保存客户端墙钟绝对时间。
- `observedAgeMs` 至少包含合法的两层缓存年龄之和，并在客户端墙钟可合理比较时取 `now - asOf` 与该和的较大值。无效时间戳不得重新获得完整本地新鲜期。
- POST 不经过 CDN，以 `appliedAt` 同样计算最多 `60s`；客户端时钟异常时最多只允许收包后 `60s`，不能延长。
- total 使用上述全链路截止；day/week/month/year 各自再计算 `periodRemainingMs`，其展示截止为 `min(totalFreshDeadline, 对应北京时间周期结束边界)`。轻量周榜只计算 week 截止；完整榜单同时保存全链路截止和四个周期边界。边界判断以响应 `asOf/appliedAt + observedAgeMs` 建立服务器时间锚点，并用收包后的单调时钟推进；不能仅依赖可能错误的客户端墙钟，也不能让两层共享缓存年龄已经跨过的周期重新变新鲜。

禁止所有 GET 查询参数，避免正常客户端产生任意缓存组合。当前 Vercel WAF 的 Query 条件必须预先指定参数名，不能可靠表达“任意查询参数存在”，因此：

- WAF 的 GET 请求限流覆盖包括随机查询字符串在内的所有 URL 变体。
- Route Handler 负责对任意查询参数返回 `400`。
- WAF 清单不声明无法完整匹配的“任意 Query”拒绝规则。

## 6. Upstash 数据模型

### 6.1 环境隔离

当前 Vercel 项目在 Production、Preview 与 Development 中注入同一 Upstash 资源。所有 applause 与限流键必须包含环境命名空间：

- `production`
- `preview`
- `development`

Preview 部署共享 Preview 测试计数，但不会污染 Production。

运行时命名空间只接受精确的 `VERCEL_ENV=production | preview | development`。缺失、空值或其他值时 applause API fail closed 为 `503 no-store + Retry-After: 60`，不能静默回退到 Development，也不能从 `NODE_ENV` 推断；尤其 `next start` 的 production mode 不等于 Production 数据命名空间。

本地 production build 必须可以通过 `next start` 完整测试：在本地未跟踪环境文件或启动进程中显式设置 `VERCEL_ENV=development`，并提供 Development 的 Upstash 凭据和 `APPLAUSE_IP_HMAC_SECRET`。这样本地 `next start` 只读写 Development 命名空间；未显式选择时仅 applause API 不可用，网站其他功能仍可启动。

Production V1 不执行任何计数 seed 或跨环境导入，所有活跃人物在对应 Redis 字段不存在时逻辑值为 `0`。GET 按活跃登记表在响应中补零但不预写空字段；只有第一次成功 POST 才创建该人物的总计和当期字段。Development、Preview 与本地产生的测试计数永久留在各自命名空间，不复制到 Production。

Redis REST 连接只读取 Vercel KV 注入的 `KV_REST_API_URL` 与 `KV_REST_API_TOKEN`；不得读取 SDK 兼容别名 `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`，避免同一仓库存在两套含义相同但可能漂移的配置来源。Share 与 applause 服务共同遵守这一连接配置契约，但各自保持独立客户端与重试策略。

来源 HMAC 密钥使用固定环境变量名 `APPLAUSE_IP_HMAC_SECRET`，其值为标准 Base64 编码的随机字节。Production、Preview 与 Development 必须分别配置不同的至少 `32` 个随机字节，不得跨环境复用；密钥只允许存在于 Vercel Secret 环境变量和本地未跟踪环境文件中。

### 6.1.1 配置缺失

- Redis 客户端必须懒初始化，`next build` 不得因为缺少运行时环境变量失败。
- Production、Preview 与 Development 在缺少 `KV_REST_API_URL`、`KV_REST_API_TOKEN` 或 HMAC 密钥时都 fail closed，API 返回 `503 no-store`。
- `VERCEL_ENV` 缺失或不是三个允许值时采用同一 fail-closed 语义；测试必须显式注入环境，禁止任何生产模式自动回退。
- `APPLAUSE_IP_HMAC_SECRET` 必须在运行时解码并验证至少 `32` 字节；空值、格式错误或长度不足与缺失配置相同，返回 `503 + Retry-After: 60`，不能退回普通哈希、明文 IP 或硬编码默认值。
- 不自动使用内存计数器，不把配置错误或服务不可用伪装成零。
- 页面其他静态功能继续可用，点赞区域进入不可用状态。
- 默认单元测试通过显式注入假存储运行；另有显式 opt-in 的 provider contract 测试使用唯一临时命名空间连接真实 KV，执行完整 Lua，并在结束时精确删除测试键。
- GET 计数读取与 POST 原子写入的单次截止时间均为 `2s`。使用单一、服务端懒初始化且零重试的 Redis 客户端，并通过每次请求新建的 `AbortSignal` 真正取消超时网络操作。

### 6.2 计数键

V1 使用数据布局版本 `v2`。所有永久计数只占用一个环境级 Redis Hash：

```text
applause:v2:{environment}:counts
```

人物字段把统计维度、周期和十进制人物 ID 编码在同一命名空间，值是规范的非负十进制整数：

```text
t:{characterId}
d:{YYYY-MM-DD}:{characterId}
w:{ISO_WEEK_YEAR}-W{ISO_WEEK}:{characterId}
m:{YYYY-MM}:{characterId}
y:{YYYY}:{characterId}
```

同一个 Hash 还保留三个不会与人物字段碰撞的全站一分钟 limiter 元数据字段，值同样是规范非负十进制整数：

```text
_:rl:global:v1:bucket
_:rl:global:v1:writes
_:rl:global:v1:deltas
```

人物周期字段永久保留，因此仍能保留每个历史日、周、月、年的聚合结果。全站 limiter 字段不保存历史，每分钟覆盖；为减少成功写入的 Redis 调用数，它们不设置单独 TTL，并随 counts Hash 持久存在。普通读取只显式请求 `d:/w:/m:/y:/t:` 人物字段，绝不返回或解析 `_:rl:` 保留字段。数据布局继续使用 `v2`，既有人物计数无需迁移；旧独立 `applause:v2:{environment}:rl:global` String 不再参与新实现的读取或写入，但首次发布必须通过仓库的受控 migration CLI 把它持久化为 canonical 非 JSON retirement sentinel，并严格验证 exact value 与 `PTTL = -1`，使仍可访问的旧三键部署在解码阶段 fail closed。只要旧部署仍有 Redis 写权限就不得删除该 sentinel。

### 6.3 读写方式

- Redis 客户端必须仅在服务端懒初始化，避免 `next build` 静态评估时要求运行时环境变量。
- 轻量周榜先按第 5 节读取共享 Runtime Cache；只有 miss 才由 `asOf` 推导唯一的 `weekId`，再对全部活跃人物的 `w:{weekId}:{characterId}` 字段执行一次 `HMGET`，并以当前活跃人物目录补齐零值；Redis 中退役人物字段保留但不返回。不得为周榜 cold miss 执行逐人物读取、读取累计字段或强制读取完整五维。
- Redis 字段不存在是合法零值；读取层只对“字段不存在”补 `0`，不能把类型错误、非整数、负数或不安全整数当作零。补零不写回 Redis。
- 完整榜单先按第 5 节读取共享 Runtime Cache；只有 miss 才按 `characterId` 升序展平全部活跃人物当前日、周、月、年与总计的 `5 × activeCount` 个字段，并只执行一次 `HMGET`。单条 Redis 命令天然来自同一执行时点，不再需要 `MULTI`、Pipeline、逐人物命令或额外排名结构。
- POST 只执行一次逻辑原子脚本操作。同一脚本先读取一次 Redis `TIME`，再依次完成来源请求窗口、全站请求熔断、来源三个增量窗口、全站增量熔断、最多 `50 × 5 = 250` 个计数字段预检和整批累计；应用层不得在限流与计数之间插入其他 Redis 操作。
- 脚本固定使用两个环境隔离的 `KEYS`：永久 counts Hash 与当前 HMAC 来源的临时限流 String。来源四个滑动窗口继续以版本化紧凑 JSON 数组保存并使用 `48h + 1s` TTL；全站请求/增量固定窗口使用 counts Hash 中的三个数值保留字段，不保存来源、人物 ID 或 delta，也不设置额外 Redis key/TTL。
- 全站字段全部缺失时初始化当前分钟零值；bucket 已落后当前 Redis 分钟时直接重建当前分钟零值，即使旧 writes/deltas 已损坏也不会让无效历史状态永久锁死服务。当前分钟字段部分缺失、非规范整数、越界，或 bucket 位于未来时必须 fail closed；人工修复只允许按运维流程精确删除这三个字段，使下一次脚本安全重建。
- Lua 脚本必须在任何计数写入前完成请求参数、限流状态和全部计数字段验证：缺失计数字段视为 `0`；既有值必须是规范的非负十进制整数且不超过 `Number.MAX_SAFE_INTEGER`；每个 `old + delta` 也必须不超过该上限。任一计数类型错误、格式错误、负数、不安全或加法越界时，脚本返回稳定内部失败标记且整批计数零写入，API 映射为 `503 no-store + Retry-After: 60`。
- 脚本在 source 请求窗允许后，用一次 `HMGET` 同时读取三个全站保留字段与全部 `5 × N` 计数字段。只有全部 admission 和计数预检通过后，最终一次 `HSET field value ...` 才同时写入全站保留字段与所有人物新值，并按请求人物顺序返回五项新值。source 的 `SET ... PX` 必须位于最终 `HSET` 之前，且 `HSET` 必须是脚本最后一条可能写入 Redis 的命令；这样任何后续失败都不会出现“计数已增加但限流状态未持久化”。继续禁止逐字段 `HINCRBY`。
- Lua 声明 `#!lua flags=allow-key-locking`，并把脚本访问的两个键全部列入 `KEYS`；同一键空间内的限流判定、预检与累计之间没有 TOCTOU，同时不以全局锁阻塞共享 KV 中与 applause 无关的键。成功单人物或多人物脚本内部稳定执行 `TIME + GET source + HMGET global-and-counts + SET source + HSET global-and-counts = 5` 个调用；连同外层 warm `EVALSHA` 按 Upstash command-cost 口径为 `6`，比旧布局的 `8` 减少 `25%`。它仍然只有一个外部 REST request，且批次人物数不会线性增加调用数。
- 运行时只创建并复用一个 `Redis.createScript(APPLAUSE_WRITE_SCRIPT)` 对象。热路径发一个外部 `EVALSHA`；只有错误属于 `UpstashError` 且错误文本以明确的 `NOSCRIPT` token 开头时，才证明该次 `EVALSHA` 未执行写入并允许恰好一次 `EVAL` fallback。不能直接使用 SDK 按任意 `noscript` 子串判断的宽松 `exec()`；timeout、abort、网络错误、其他 Redis operational error、畸形结果和 fallback 自身失败都不得触发第二次写入或第三次请求。
- 热路径每批 POST 对应一个外部 Redis command/request；若服务端脚本缓存缺失，冷路径临时对应 `EVALSHA miss + EVAL` 两个 command/request。脚本缓存位于 Upstash 服务端，Vercel Function 冷启动本身不等于 `NOSCRIPT`。同一冷路径的两个底层命令必须共享一个总计 `2s` 的 operation deadline 和同一个 AbortSignal，而不是各自重新获得 `2s`。
- Applause 计数键只能由本服务及经过显式设计的数据迁移写入，禁止把人工随意修改 Redis 当作受支持操作。读取到负数、非整数、超出 JavaScript 安全整数范围或其他不变量破坏时必须返回 `503`，不能夹成零或部分成功。
- 脚本预检失败不自动重试、补偿或改写；应用只记录不含人物、delta、现值、请求体或原始上游错误的稳定失败分类，后续修复必须经过人工检查和显式迁移。
- Applause 必须使用自己的服务端懒初始化 Redis 客户端，并明确配置 `retry: { retries: 0 }`、`enableAutoPipelining: false` 与逻辑操作总计 `2s` 截止。不得复用或改变现有 Share 存储客户端的重试语义，也不得使用仍可能执行一次重试的模糊布尔配置。
- 即使 Upstash 已完整执行 `EVALSHA` 或 fallback `EVAL`，响应在网络中丢失时 API 仍可能返回 `503`、客户端仍会撤回乐观值；服务端不得重放该请求。这属于“不保证成功”的既定边界。
- 不保存单次点赞事件、原始 IP、浏览器指纹或可重放请求日志。
- API 不提供减一、重置、迁移或管理写入口。

## 7. 客户端合批与一致性

### 7.1 本地状态

每个人物至少区分：

- 最近确认的服务端本周基准，以及该基准所属的 `weekId`、权威时间和周结束边界。
- 尚未发送的乐观增量。
- 当前在途批次中的增量。

点赞反馈显示值为已确认本周基准加未确认增量。收到 POST 成功响应后，以返回的 `periods.week` 与 `counts.week` 校准按钮基准，同时保留响应等待期间产生的新点击；返回的其他四项只更新热度统计数字。

周榜排名状态必须与逐人物按钮状态分离：它保存 `weekId + characterId → weekCount` 完整图及 `idle / loading / ready / failed` 状态，基线来自最近一次 `/rankings/weekly` 或较新 `/rankings` 投影，并可在同 `weekId` 下被 POST `applied.counts.week` 单调 max patch 后整图重算 rank。完整榜单状态另存 `periods + characterId → 五项 counts` 与五维派生排名；同样仅在 period 全匹配的 `ready` 基线上允许 POST 五项单调 patch。乐观增量不得写入任何排名快照；无 `ready` 完整基线时 POST 只更新按钮/统计 counts，不创建残缺排名。

全局客户端状态容器挂在根布局并同时包住普通页面与站内 modal slot，使列表、独立详情和拦截式弹窗在同一文档内共享；embed iframe 是独立浏览器文档，只在其自身文档内共享。根 Provider 初始只安装无网络、无 registry 依赖的稳定 inert store；gallery、独立人物页与人物 modal 这些真实消费边界在 layout effect 中至多一次安装完整 Store，安装后直到文档销毁都不卸载。无消费者路由的初始客户端 chunk 不得包含完整状态机或人物 registry，Provider 挂载和全局 notice 订阅本身也不得触发数据请求或核心加载。

GET、POST 与本地点击可能并发，必须按以下规则合并：

- 每个人物维护单调递增的本地写入 revision；GET 发起时记录 revision。若响应期间出现 pending 或 in-flight 增量，响应不能立刻成为显示基准，以免把可能已经包含写入的 GET 再与同一 delta 相加。
- 榜单 GET 中该人物的 week 结果至多保留为点赞反馈 week authority 的最新候选。待没有未确认增量后再处理：POST 成功时丢弃 `asOf <= appliedAt` 的旧候选；POST 失败并完成回滚后，可按下面的 period/time 规则应用候选。完整榜单的五项服务端计数可以立即按 period/time 单调规则更新 confirmed-only 统计 Popover，不进入乐观反馈基准，也不叠加 pending/in-flight；之后由更新的 POST 权威响应覆盖。
- 按钮本周基准必须按 `weekId` 合并：相同 `weekId` 只接受不减值；`weekId` 改变时，仅当响应权威时间较新才允许用新周的较小值替换旧周值。`total` 仍在热度统计状态中永远单调不减，但轻量周榜、按钮显示与 gallery 排序都不读取它。
- 五项统计记录各自的 period ID 与最近权威时间。相同 period ID 只接受不减值；period ID 改变时，仅当响应 `asOf/appliedAt` 晚于当前权威时间才替换对应周期值。POST 权威响应优先于更旧 GET。
- 合并与展示分离：GET/POST 中的 total 始终按 total 单调规则处理；某周期响应的 period ID 若在服务器时间锚点上已经结束，只能作为历史快照丢弃，不能替换当前标签。仍有效的 week/month/year 可逐项合并，不因 day 已跨界而整包丢弃；已有更新的当前周期值继续保留。
- 两个榜单 GET 即使乱序到达也按上述规则合并按钮基准；不得因为请求完成顺序直接覆盖状态。周榜仅当 `asOf` 严格新于本地 `authorityAtMs` 时合入：若 `weekId` 相同且本地已有 counts，则对每个 `characterId` 取 `max(incoming, local)` 后再整图重算 rank（保护 POST patch 抬高的计数，并保留本地多出的未知竞争者 ID）；`weekId` 不同则整包替换为 incoming。完整五维排名同理：仅更权威时间可合入；四维 period ID 均相同时逐人逐维 max 后重算，任一 period 切换则整包替换。不得用两个残缺响应拼接出全员榜。
- GET 失败不能清除同一当前周已有成功 GET 或 POST 的按钮数字；反馈中的 `—` 只用于当前周从未获得任何服务端权威值的情况。周榜 GET 失败必须把无旧快照的周榜状态设为 failed，使 gallery 移除首行 skeleton、热榜框与标签并回退当前 document seed 的全量稳定随机顺序，但不删除仍有效按钮数字；请求中的 `ranked` 状态继续保留并显示不可用。完整榜单 GET 失败不得破坏已有周榜或仍有效旧完整数据。
- 到达已确认 `weekId` 的北京时间结束边界时，旧周按钮基准和共享周榜快照立即失效，即使 nominal `60s` 尚未结束；旧周数字不能作为新周的 `0`。任一 applause consumer 仍挂载时共享一次轻量周榜 GET；没有 consumer 时不发请求。完整榜单中 day/week/month/year 到达各自边界时只使对应维度失效，Popover 保持打开时不自动请求。
- Popover 五项不读取 pending/in-flight；其权威合并与按钮乐观本周值分离。
- 官方客户端只把 exact `200` 视为成功，并在应用 JSON 前验证资源自己的 `schemaVersion`、时间、timezone、period ID、按数值升序且唯一的正安全整数 `characterId`、非负安全整数 counts，以及数组完整性。榜单必须包含旧客户端已知的每个 active ID；来自更新部署的未知 ID 不能被忽略，必须保留为排名竞争者并参与共享领域函数计算。缺少任一已知 active ID、period 与 `asOf` 不匹配或任一条目非法时，按钮与排名都不得部分应用。POST `applied` 必须与本次请求的 ID、delta 和顺序一一对应。其他 `2xx`、未知 schema、非 JSON、缺字段、不安全数字或错误 POST 映射都不得部分应用。

### 7.2 调度

- 点击后立即乐观增加。
- 最后一次点击后 `1s` 发送。
- 连续点击时最长每 `3s` 强制发送一次。
- 达到单批上限时立即拆批。
- 全局 pending 使用按数值人物 ID 排序的环形 round-robin drain，并保存跨批次游标。首批从最小 pending ID 开始；每批从游标处遍历当前 pending ID 一轮，每个人物本批最多取 `100`，整批最多 `200` 且最多 `50` 个人物，命中任一上限即封包。下批游标从本批最后访问人物的后一个 pending ID 开始；新人物按 ID 插入环中。持续点击同一人物时拆成多个最多 `100` 的批次，持续低 ID 流量也不能饿死已经等待的其他人物。
- 任意时刻最多一个 POST 在途（网络 single-flight）；发送期间的新点击进入下一批 pending。服务冷却或乐观清空只撤回 entry 级 pending/inFlight 与 generation，**不得**释放仍在 flight 的网络 single-flight 占用；该 fetch 结束后才允许 drain/keepalive 发出下一个 POST。
- 页面进入后台或离开时，只有当前没有 POST 网络在途才使用 `fetch(..., { keepalive: true })` 尽力发送一个合法批次；不得为卸载创建第二个并发请求。
- 已有 POST 网络在途而页面只是进入后台时，后续批次保留在内存中；在途请求完成时若文档已经 visible 可恢复正常调度，仍为 hidden 则必须继续暂停到 visible/pageshow。
- 一次 `visibilitychange → hidden` 或 `pagehide` 最多触发上述一个 keepalive 批次；文档保持 hidden 时暂停普通 `1s / 3s` drain，不能在首个 keepalive 完成后继续发送余量。重新 visible 或 BFCache `pageshow` 后才恢复正常调度。
- 调度器必须维护 `hiddenEpochFlushed` latch：第一次进入 hidden 时置位，同一 hidden epoch 随后发生的 `pagehide`、重复 hidden 事件或 keepalive 完成回调都不能再次 flush；只有真正回到 visible 或 BFCache `pageshow` 才重置。hidden 中任何完成回调都不得恢复普通 drain。
- `pagehide.persisted === true` 表示进入 BFCache，不视为真正卸载；保留内存状态，并在 `pageshow` 后恢复计时与调度。
- 页面真正卸载时，已有 POST 继续由浏览器尽力处理；所有尚未发送的批次直接遗失。不得使用 `sendBeacon`、localStorage 或其他旁路发送/重放。
- 一次隐藏或离开最多尽力发送一个批次；超过单批上限而尚未发送的其余增量允许遗失。

### 7.3 失败

- 失败批次直接丢弃并撤回，不自动重试。
- 不引入幂等键、离线队列或 localStorage 重放。
- 不为页面卸载放宽单在途约束，不使用 `sendBeacon`；真正卸载时未发送增量按既定不保证成功语义丢弃。
- `429` 后撤回失败在途批次和全部尚未发送增量，清空调度器，再按 `Retry-After` 暂停创建新的网络批次并禁用点赞入口；没有有效时间时使用 `10s`。
- `503` 后同样撤回并清空所有现有增量，按响应 `Retry-After`（缺省/无效时 `60s`，且不超过 `60s`）暂停全文档。迟到的 exact `200` POST 仍合并权威计数；仅当该批次仍持有当前 network generation 时才释放其 inFlight，避免偷减后续批次的乐观占用。
- 网络错误或浏览器超时只丢弃失败的在途批次；在途期间形成的后续批次不包含失败 delta，可以继续首次发送。
- GET 网络错误不建立写入冷却；GET `429` 只暂停读取，GET `503` 则建立全文档服务冷却（有效 `Retry-After` 或默认 `60s`），非成功迟到响应失效，但 exact `200` POST 确认仍可应用。
- 官方 applause GET/POST 收到 WAF `403` 时与应用 `503` 使用相同的全文档服务冷却、清空与迟到非成功响应失效规则；平台响应缺少 `Retry-After` 时直接使用 `60s`。
- 冷却期间的新点击不计入乐观状态，也不排队；冷却结束后恢复正常交互。
- 浏览器端 applause GET 与普通 POST 在文档执行上下文保持活跃时截止时间为 `10s`，使用 `AbortController` 主动取消。GET 超时按对应读取失败处理；POST 超时按网络写失败处理，撤回并丢弃该批，不查询、重试或补偿。
- 真正卸载时发出的 keepalive 可能在页面 JS 上下文销毁后继续，由于计时器可能暂停或消失，客户端不保证还能在 `10s` 主动取消或观察结果；它只受浏览器 best-effort 行为以及服务端统一 Redis `2s` 截止保护，仍不得用第二请求、Beacon 或持久队列补偿。
- POST 在浏览器超时后仍可能已由服务端完成；客户端继续遵守“不保证成功”，不能因这种不确定性延长等待或重放请求。
- GET 的畸形或不一致 `2xx` 按读取失败处理并保留已有权威值；POST 的畸形或不一致 `2xx` 按结果不确定的网络写失败处理，只撤回并丢弃该在途批次，不能重放，响应等待期间形成的新 pending 仍可首次发送。

## 8. 分层限流

限流目标是保护流量、可用性与成本，不保证在允许重复点赞且没有身份的前提下防止分布式刷高数字。

### 8.1 Vercel 平台层

Vercel 自动 DDoS 缓解保持启用。三项 API 的目标配置由两个 WAF Rate Limit 规则和一个非法方法 Deny 规则保护；另外预置 Preview 与 Production 各一条默认 inactive 的紧急停用 Deny 规则。五条规则都只匹配 applause API：

- GET 与 HEAD 共用：同一 `IP + JA4` 每 `10s` 最多 `60` 次。
- POST：同一 `IP + JA4` 每 `10s` 最多 `30` 次。
- 算法：固定窗口。
- 超限动作：`429`，不使用 Challenge。
- 不使用可能扩散到其他路径的持久封禁。
- 读取规则同时覆盖 `/rankings` 与 `/rankings/weekly` 的 GET/HEAD；POST 规则只覆盖 `/api/v1/characters/applause`；第三条规则在边缘拒绝三个 applause 资源的其他方法，并允许写入资源的 POST 与两个榜单资源的 GET/HEAD。
- 两条紧急规则可以按环境独立启用；启用后拒绝该环境 applause 路径的所有方法并阻止请求进入 Function，不影响另一环境、其他 `/api` 或页面。V1 不再增加应用环境开关或管理 API。
- WAF 固定窗口按 Vercel 边缘区域计数，不是跨区域全局总额；共享 Upstash 的应用层来源与全站限制继续承担跨区域保护。规格中的 `60/10s` 与 `30/10s` 不得被描述成全球单一计数器。

本地实现与只读 dry-run 不构成 WAF 发布授权。只有用户另行明确授权后才可执行 `--apply`；变更必须只针对本功能三项 API，不能影响其他 `/api`、页面路由或非 applause Firewall 配置。

#### 8.1.1 当前规则兼容性

2026-07-10 应用并回读的旧路径规则仍是当前远端状态；本次路由重构后的兼容性状态：

- Firewall 已启用。
- 原有 `Block mainland China traffic` 规则仍为第一优先级，配置与 `deny` 动作未变化。
- 旧五条 applause 规则已发布；三条保护规则 active，两条紧急停用规则 inactive，但其路径仍覆盖旧集合 GET 与旧单人物 GET，不能保护新的 `/rankings` 资源。
- Bot Protection 与部分 CRS 规则处于 `log`。
- applause 规则排在现有地区拒绝规则之后；现有地区拒绝仍优先执行。
- 新路由发布前必须先让仓库清单与下节目标配置一致，完成只读 dry-run，再在明确授权下原子替换五条由本功能管理的规则并回读。同步不得修改、重排或覆盖原有地区规则、Bot Protection、CRS 或 IP 配置。

#### 8.1.2 WAF 配置清单

规则一：`Applause API unsupported method deny`

- Active：是。
- 两个 Condition Group 使用 OR；每组内部条件使用 AND。
- Group A：Environment 为 Preview 或 Production；Request Path 匹配 `^/api/v1/characters/applause/?$`；Method 不在 `POST`。
- Group B：Environment 为 Preview 或 Production；Request Path 匹配 `^/api/v1/characters/applause/rankings(?:/weekly)?/?$`；Method 不在 `GET / HEAD`。
- Action：`deny`，预期平台响应 `403`。
- Persistent action：关闭。

规则二：`Applause API GET HEAD rate limit`

- Active：是。
- 条件：Environment 为 Preview 或 Production。
- 条件：Method 在 `GET / HEAD`。
- 条件：Request Path 匹配 `^/api/v1/characters/applause/rankings(?:/weekly)?/?$`。
- Counting keys：`IP + JA4 Digest`。
- Algorithm：Fixed Window。
- Window：`10s`。
- Limit：`60`。
- Exceeded action：默认 `429`。
- Persistent action：关闭。

规则三：`Applause API POST rate limit`

- Active：是。
- 条件：Environment 为 Preview 或 Production。
- 条件：Method 为 `POST`。
- 条件：Request Path 匹配 `^/api/v1/characters/applause/?$`。
- Counting keys：`IP + JA4 Digest`。
- Algorithm：Fixed Window。
- Window：`10s`。
- Limit：`30`。
- Exceeded action：默认 `429`。
- Persistent action：关闭。

规则四：`Applause API Preview emergency stop`

- Active：否，默认关闭。
- 条件：Environment 为 Preview。
- 条件：Request Path 匹配 `^/api/v1/characters/applause(?:/rankings(?:/weekly)?)?/?$`。
- 不限制 Method；启用时拒绝匹配路径的所有方法。
- Action：`deny`，预期平台响应 `403`。
- Persistent action：关闭。

规则五：`Applause API Production emergency stop`

- Active：否，默认关闭。
- 条件：Environment 为 Production。
- 条件：Request Path 匹配 `^/api/v1/characters/applause(?:/rankings(?:/weekly)?)?/?$`。
- 不限制 Method；启用时拒绝匹配路径的所有方法。
- Action：`deny`，预期平台响应 `403`。
- Persistent action：关闭。

紧急启停只允许按上述固定规则 ID 对 `active` 做增量 PATCH。启用或恢复后必须立即回读，确认目标环境状态正确、另一环境规则未变化，并从平台响应与无 Function 调用共同验证；不得临时扩大路径、修改既有地区规则或把规则改成 Persistent action。Production 只有在真实事故或用户明确授权时才可启用，常规验收不得启用。

应用规则必须使用仓库的 `pnpm sync:applause:waf`：

1. 默认只读 dry-run；先读取 active config，确认没有其他未发布草稿，再按规则名和完整规范化配置比较本清单，并明确列出 reusable、待原位更新和待新增三类结果。
2. 完全一致时复用现有 rule ID；唯一同名但配置不同的托管规则必须使用原 ID 原位更新，缺失规则才允许新增。托管规则重名、待更新规则缺少 ID 或身份不唯一时必须停止并人工核对。
3. 只有显式 `pnpm sync:applause:waf --apply` 才逐条暂存原位更新与新增。暂存期间 active config 不变化，不删除旧规则，不使用 PUT 覆盖整份配置。
4. 发布前必须回读完整草稿，确认五条规则均精确匹配、两条紧急规则 inactive、所有非 applause 顶层配置、规则字段及优先级未变。任一步失败都停止发布；只有能证明草稿除本次托管规则原位更新/新增外没有任何变化时才可自动丢弃，否则保留草稿供人工核对，禁止误删并发变更。
5. 校验通过后用一次 `firewall publish` 原子发布，并最终回读 active config；确认原有地区规则、Bot Protection、CRS、IP 配置和优先级未变化，且再次 dry-run 结果为 `5 reusable, 0 to update, 0 to add`。
6. 验证五个托管规则只匹配写入资源的合法 POST、两个榜单资源的合法 GET/HEAD、三项资源的非法方法或对应环境紧急停用范围，且旧单人物路径、其他 `/api` 与页面请求都不匹配。
7. 保存应用前后的无敏感信息规则摘要；出现异常时结合 Firewall Audit Log 核对和回滚。

### 8.2 来源标识

- WAF 使用 Vercel 的 IP 与 JA4。
- 应用层只读取 Vercel 提供的可信 `x-vercel-forwarded-for`。
- Vercel 文档定义该头为单一公网客户端 IP。实现只接受 trim 后恰好一个合法 IPv4 或 IPv6 字面量；包含逗号链、端口、IPv6 zone ID、控制字符、空白内嵌内容或其他非 IP 格式时一律视为缺失。
- IPv4 与 IPv6 必须先转换为稳定规范文本再做 HMAC，避免同一地址的等价写法获得多个限流身份。
- 不回退读取 `x-forwarded-for`、`x-real-ip`、Cookie、User-Agent 或客户端自报字段。Preview 与 Production 只信任 Vercel 注入的专用头；Development 缺少该头时同样进入 `unknown`，测试通过显式注入覆盖。
- 原始 IP 在服务端通过秘密盐做 HMAC 后才作为 Upstash 限流标识。
- HMAC 固定使用 `HMAC-SHA-256(APPLAUSE_IP_HMAC_SECRET, normalizedIp)`；输出只作为当前环境的限流 identifier，不写入响应、日志或永久计数键。
- 不保存原始 IP，不设置访客 Cookie，不采集额外浏览器指纹。
- 任一环境的请求若缺少合法可信 IP，进入单一共享的严格 `unknown` 桶，不能绕过限流；不同缺失值或非法字符串不能派生不同 identifier。
- 三个环境使用独立密钥，避免同一 IP 的 HMAC 标识可跨环境关联。轮换密钥会重置该环境的来源限流身份但不影响人物计数；V1 不保留旧密钥或做双密钥兼容。

### 8.3 应用层阈值

按 HMAC IP：

- POST 请求：`24 请求/10 秒`。
- 点赞增量：`300/10 秒`、`3,000/10 分钟`、`20,000/天`；任一窗口超限即拒绝整批。

共享 `unknown` 来源：

- POST 请求：`12 请求/10 秒`。
- 点赞增量：`200/10 秒`、`1,000/10 分钟`、`5,000/天`；任一窗口超限即拒绝整批。
- 所有缺失或非法可信 IP 的请求共同消耗这一个身份的额度，并继续叠加全站熔断；超限返回来源级 `429 + Retry-After`。

全站熔断：

- POST：`2,000 请求/分钟`。
- 全站点赞增量：`100,000/分钟`。

来源超限返回 `429 + Retry-After`；全站熔断返回 `503 + Retry-After: min(60, ceil(retryAfterMs / 1000))`；配置缺失、存储失败等其他应用层服务不可用返回 `503 + Retry-After: 60`。

GET 不再使用 Upstash 应用层限流：两个固定榜单资源先拒绝任意查询参数，再由 Vercel WAF 的 `IP + JA4 / 10s` 固定窗口、自动 DDoS 缓解、动态剩余 TTL 的 CDN 与区域共享 Runtime Cache 共同保护。合法 Runtime Cache hit 不访问 Redis；weekly/full 双重 miss 各仍最多执行原有一条 `HMGET`。恶意无效 GET 不创建缓存或 Redis 请求。

阈值必须为正常官方客户端流量保留明确冗余：

- 在未触发批次硬上限的持续点击中，客户端最长每 `3s` 一次 POST，按滑动窗口边界保守估算不超过约 `4 请求/10s`；应用来源上限 `24/10s` 与 WAF 上限 `30/10s` 分别保留约 `6×` 与 `7.5×` 请求冗余。
- 单批总增量最多 `200`，来源短窗最多 `300/10s`，为一次满批之后保留 `50%` 增量冗余。
- 批次达到硬上限而触发的高频拆批、自动化点击或持续满额请求不属于必须无损通过的正常交互，允许按既定 `429` 语义拒绝。
- 保守扣减不会退款，因此容量验收必须验证正常点击、一次失败后继续正常使用以及短暂并发读取不会意外触发限流；阈值调整必须显式修改本规格，不能在实现中暗改。

### 8.4 应用层实现约束

- 不使用 `@upstash/ratelimit`：它会让每个逻辑窗口分别执行 EVAL/GET/INCR/PEXPIRE，造成与窗口数线性相关的命令放大。写入限流与计数统一由第 6.3 节的单次自有 Lua 脚本实现。
- HMAC IP 的 POST 请求与三个增量限制使用滑动窗口；四个窗口打包在一个来源状态值中，但仍分别维护当前桶和前一桶，不把多个阈值降格成同一个计数器。
- 对规范化后的当前桶值 `C`、上一桶值 `P`、窗口 `W`、当前桶内偏移 `x`、待消费增量 `I` 和上限 `L`，admission 固定为 `C + P × (1 - x/W) + I <= L`。被拒绝时，若 `C + I <= L`，最早候选偏移为 `ceil(W × (C + P + I - L) / P)`；否则必须跨桶，候选为下一桶起点加 `ceil(W × (C + I - L) / C)`。等式时已经允许；Lua 必须用同一 admission predicate 校验候选毫秒及其前一毫秒，修正浮点边界，而不能直接返回下一桶边界。
- 来源增量的“天”窗口明确为滚动 `24h`，不是北京时间自然日；`20,000/天` 与 `5,000/天` 仅是展示写法。
- 全站 POST 请求与全站点赞增量熔断使用同一个一分钟固定桶，并打包在 counts Hash 的三个数值保留字段中。
- 使用函数实例内的有界来源拒绝缓存，已收到 Redis 来源级拒绝的 HMAC identifier 在剩余等待时间内直接返回同一 `429`，不再访问 Redis。缓存最多 `2,048` 项；写入时清理过期项，仍满时淘汰最早项。缓存淘汰只能导致下一次重新由 Redis 判定，不能放行已命中的缓存项。全站固定窗口熔断后也按脚本返回的剩余时间在当前实例缓存，期间直接返回 `503`，避免熔断流量继续消耗 Redis。所有本地到期判断使用单调时钟。
- Redis 操作共享实例级故障熔断：滚动窗口内累计 `N` 次 operational failure（默认 `3/10s`）后打开 `30s`，期间读写快速失败而不继续放大 KV 请求；到期只允许一个 half-open 探针，成功后关闭，失败则重新打开。确定性脚本拒绝（如损坏计数字段）不打开熔断。熔断只改变失败成本，不把失败伪装成成功或零值。
- 不启用 Upstash Analytics、Telemetry、动态阈值或保护扩展，避免任何与核心判定无关的命令和数据副本。
- POST 固定执行顺序为：在内存中完成 `4KiB` 有界请求体读取与严格校验 → 检查实例内来源拒绝缓存 → 单次原子 Lua 内按“来源请求 → HMGET 全站与计数字段 → 计数字段预检 → 全站请求 → 来源三个增量窗口（同级 peer 先检查后统一提交） → 全站增量 → 持久化限流状态 → 最终 HSET 计数”执行。无效请求体和未知人物不得访问 Upstash。
- Lua 内采用分阶段保守扣减：来源请求已通过后若全站请求拒绝，仍保存来源请求消耗；全站请求已通过后若来源增量阶段拒绝，保存来源请求与全站请求消耗，但同一阶段的三个来源增量窗口先非变检查、拒绝时互不扣减 peer 额度，全部允许后才统一提交；后续全站增量拒绝时不返还已提交的前置阶段额度。计数字段预检失败不持久化任何限流消耗。
- GET 固定执行顺序为：校验查询参数 → 校验并懒初始化环境服务 → 读取对应 Runtime Cache DTO → weekly miss 再读取同周期 full DTO → 最终 miss 才执行周榜单次 `HMGET N` 字段或完整榜单单次 `HMGET 5N` 字段 → best-effort 回填缓存。无效 GET 不创建 Runtime/Redis 操作，不读取计数，也没有应用层 Redis limiter。
- 任何脚本执行超时、网络异常、畸形返回、限流状态损坏或计数字段损坏均 fail closed 为 `503 + Retry-After: 60`，POST 不重试、不补偿。来源明确超限才返回 `429`；全站明确超限仍映射为 `503`，但 `Retry-After` 取 `min(60, ceil(retryAfterMs / 1000))` 以反映分钟桶剩余时间。
- 临时限流键按环境隔离并只保留 `applause:v2:{environment}:rl:source:{HMAC-or-unknown}`；来源状态只保存计数桶，不保存人物、delta、请求体或原始 IP。全站状态位于 `counts` 的 `_:rl:global:v1:*` 数值字段，不含来源信息。
- 任一来源增量窗口拒绝后，Lua 必须基于“已扣减的前置阶段 + 未扣减的 peer 增量窗”状态，为来源请求窗和三个来源增量窗计算“相同批次在静止来源状态下全部通过”的最早时间并取最大值。应用由 `ceil(retryAfterMs / 1000)` 计算来源 `Retry-After`，范围为 `1..172,800s`；全站固定窗口使用桶重置语义并映射为 `503 + Retry-After: min(60, ceil(retryAfterMs / 1000))`。

### 8.5 可观测性与隐私

- WAF 拦截通过 Vercel Firewall 面板观察。
- 应用层不记录成功 applause GET/POST，不记录人物、delta、原始 IP、HMAC 标识、请求体、完整 URL/query 或可跨请求关联的访客 ID。
- 应用层 `429` 固定随机采样 `1%` 的结构化日志，避免攻击流量放大日志成本；采样选择本身不能依据或输出来源标识。
- 应用层 `503` 只记录严格字段白名单：环境、路由、规范化方法（`GET / HEAD / POST / OTHER`）、失败阶段与错误代码。同一实例内相同分类在 `30s` 内去重，响应仍逐次 fail closed，避免持续故障把日志量和费用放大。
- 保持 Upstash Rate Limit Analytics 关闭。
- 容量观察使用 Vercel 已有请求数、HTTP 状态码与 Function 时长指标。
- “不保存原始 IP”限定为应用不复制或持久化。Vercel Firewall/平台仍会依照项目与服务商保留策略处理 IP、JA4、路径、状态和安全事件；本功能不新增 Log Drain 或二次副本。
- Upstash 限流算法会在对应窗口 TTL 内保存 HMAC 后的来源 identifier 和计数，这是临时伪名化限流状态而不是永久事件日志；到期后由 Redis 自动删除。人物聚合计数键不得包含来源 identifier。
- 结构化错误日志不得直接序列化原始 `Error`、请求对象、响应对象或 Upstash 返回值，避免意外带入敏感字段。

## 9. 明确不做

- 登录、账号、访客唯一身份或“一人一票”。
- API Key 验证与第三方 API 接入支持。
- 别名查询。
- 任意历史周期或范围查询。
- 独立排行榜页面或按热度筛选。
- WebSocket、服务端推送、轮询或跨标签页实时同步。
- 单次事件日志、行为审计或从事件重算聚合。
- 自动重试、幂等写入键、离线写队列。
- Upstash SDK 对 applause 读、限流和写请求的隐式网络重试。
- 公开或管理用的减一、重置、迁移端点。

## 10. 决策状态

当前无已知产品或架构未决项。若后续实现或验收发现会改变契约的新问题，必须重新访谈，不能自行假设。

## 10.1 发布顺序

1. 只在 `codex/like-counter` worktree 完成实现、自动化测试和本地浏览器验证。
2. 不自动合并或推送 `dev`、`main`。当前 Development、Preview 与 Production 已分别配置独立的 `APPLAUSE_IP_HMAC_SECRET`；任何轮换仍不得在命令输出、日志或文档中回显值。
3. 当前远端仍是旧路径规则；2026-07-11 只读 dry-run 为 `1 reusable, 4 to update, 0 to add`，本次没有执行 `--apply`。部署前必须再次只读核对，不能把 dry-run 当成发布。
4. 用户确认本地结果后，才合并并推送 `dev`，触发 Vercel Preview。
5. Preview 可访问后再次执行 WAF dry-run；只有获得明确授权才按第 8.1 节原位更新并原子发布五条托管规则，回读确认三条保护规则 active、两条紧急规则 inactive、其他配置和优先级不变。此时 Production 尚无新 applause 代码，不要求 Production API `200`。
6. Preview 阈值验证使用临时、受控且不落盘的 Deployment Protection bypass，并从非中国大陆出口执行；完成后立即撤销 bypass。无法满足任一条件时停止真实阈值验证，不能绕开既有地区拒绝规则。
7. Preview 验证通过且用户确认进入 Production 后发布 `main`；Production 已使用独立密钥，不得用 Preview 值覆盖。
8. `main` 部署完成后才执行 Production 正常 GET/HEAD `200` 冒烟；Production 不执行批量点赞或阈值压测。
9. Production 不运行 seed，也不复制 Development/Preview 计数；首次读取的缺失字段按零返回，首次成功点赞才创建字段。

## 11. 验收与验证

### 11.1 单元测试

- `Asia/Shanghai` 日、周、月、年边界，包括 ISO 周跨年。
- 环境命名空间只接受 `production / preview / development`；缺失或非法 `VERCEL_ENV` 返回 `503`，不能读取或写入任何环境，且不能由 `NODE_ENV` 推断。
- 人物 ID 与规范名称跨版本稳定不变量。
- 永久身份登记表只能显式追加或标记退役，不能由数据构建自动重写、删除或复用；退役后重新启用必须沿用原身份。
- 规范名称必须为 NFC、可安全映射为单一路径段且不命中 `applause / . / ..` 等保留名；非法分隔符、URL 语义字符和控制字符使构建失败。
- 请求体大小、批次数、唯一 ID、单项 delta、总 delta 与已知人物校验。
- `Content-Length` 早拒绝、无长度/伪造长度下的 `4,097` 字节流取消、非法 UTF-8、Content-Type 参数、非 identity 编码、空 increments 与未知字段校验。
- 统一错误状态与 `Retry-After` 映射。
- 七个公开错误 code 与状态映射固定；错误体不泄露字段详情、人物、请求片段、原始异常或上游响应。
- POST 在 body/Redis 之前拒绝缺失 Origin、非法 Origin、非白名单 Origin 与非 `same-origin` 的 `Sec-Fetch-Site`；`/embed` 同源 iframe（无 Referer）在合法 Origin 下仍可通过。
- 成功请求不产生日志，应用 `429` 固定 `1%` 无身份采样，`503` 使用严格字段白名单并按失败分类进行实例内 `30s` 去重；测试断言原始 IP、HMAC、人物、delta、URL/query、请求体与原始 Error 不会进入日志。
- Upstash 临时限流键包含 HMAC identifier 且有窗口 TTL，永久人物聚合键不包含任何来源信息；Analytics 保持关闭。
- 单次逻辑原子脚本操作总计 `2s` 与浏览器 `10s` 截止时间；冷 miss 的 `EVALSHA + EVAL` 共享同一个服务端 AbortSignal，任何超时或畸形脚本结果必须映射为 `503` 而不是成功。
- 单脚本内多窗口保守扣减、固定检查顺序、最长来源 `Retry-After` 选择，以及后置失败不返还前置额度。
- counts Hash 与来源限流 String 两个键按环境与用途隔离；来源键只包含 HMAC 或 `unknown`，counts Hash 的人物字段和全站保留字段都不含来源信息。
- HMAC 使用 SHA-256、密钥至少 `32` 字节且三环境不同；缺失、过短或非法密钥 fail closed，轮换只重置来源限流而不影响人物计数。
- 只接受规范化的单一 `x-vercel-forwarded-for` IP；等价 IPv6 写法得到同一 HMAC，逗号链、端口、伪造回退头与非法值均进入共享 `unknown`。
- `unknown` 使用 `12 POST/10s` 与 `200/10s、1,000/10min、5,000/day` 增量窗口；所有非法头值共享同一额度。
- 来源临时拒绝缓存过期清理并限制为 `2,048` 项；轮换 identifier 不能让函数实例内 Map 无界增长。来源与全站拒绝缓存必须按脚本返回的剩余时间自动失效；所有实例缓存使用单调时钟。
- 存储故障熔断在 `30s` 内快速失败，到期只放行一个 half-open 探针；成功恢复、失败重开及并发探针抑制都必须确定性测试。

### 11.2 存储与 API

- 单 Hash 字段计算、Lua `KEYS/ARGV` 编码与请求顺序返回值映射。
- 轻量周榜与完整五维榜单在 Runtime Cache miss 后都只使用单条 `HMGET`；完整榜单一次读取 `5 × activeCount` 字段，并发 POST 之间不能产生五项混合快照。普通读取不得把三个全站 limiter 保留字段混入公共 DTO。
- 并发 Lua 执行对相同人物的“HMGET 预检 + 最终 HSET”不丢失累加；限流判定、预检与写入之间不能穿插其他命令。
- Opt-in provider contract 测试必须在真实 KV 的随机临时命名空间执行完整 Lua，至少验证并发累加、Redis 执行时钟限流、精确 two-bucket retry、唯一 SHA 的 `NOSCRIPT → EVAL` cache-miss 路径、全站请求/增量拒绝、保留字段当前桶损坏 fail closed、旧桶自愈、新两键脚本忽略 standalone global retirement sentinel、冻结的旧 v2 三键脚本在同一 sentinel 下 fail closed 且零人物写入，以及预检失败零部分人物写入；结束后只清理本次测试精确数据键，不能执行全局 `SCRIPT FLUSH`。
- 对缺失字段、规范边界值、`Number.MAX_SAFE_INTEGER - delta`、任一项越界、负数、非整数、错误 Hash 类型和不安全旧值逐项测试；任何预检失败都必须整批零写入，不能留下部分字段。
- Applause Redis 客户端明确为零重试且不改变 Share 存储客户端；模拟 EVALSHA/EVAL 已执行但响应丢失时不得重放。只有明确 `UpstashError + leading NOSCRIPT` 可以从未执行的 EVALSHA 安全降级一次；普通 Error 即使消息包含 `noscript` 也不得 fallback。
- 底层逻辑脚本操作在总计 `2s` 主动取消，超时路径为 `503 no-store`；冷 miss 两条命令使用同一 AbortSignal，不得各自重置截止时间，其已发送脚本的最终结果允许不确定。
- 模拟 Lua 预检内部失败标记、畸形返回、abort、timeout、网络失败、WRONGTYPE 和其他 Upstash operational error 时返回 `503` 且不 fallback；fallback EVAL 失败时不得产生第三个请求。非法或不安全存储值不得作为零返回。
- 轻量周榜为所有 active 人物补齐当前周零值，并返回与 `asOf` 一致的 `timezone / periods.week`；不读取或返回其他维度。完整榜单为所有 active 人物补齐五项零值，并返回同一 `asOf` 下的四个 period ID 与五项 counts。
- 空 Production/Preview/Development 命名空间中，缺失人物字段按活跃目录返回零且 Redis 保持无预写；第一次成功 POST 创建涉及人物的当前五项字段以及三个全站 limiter 保留字段。
- 任一环境的计数不会被 seed 或复制到另一环境。
- 两个榜单 GET 都排除退役人物，POST 中出现未知或退役 ID 时拒绝整批且不写入。
- 旧集合 GET/HEAD 返回 `405 + Allow: POST` 且无别名/重定向；旧单人物 route 文件删除并使用普通 `404`。
- GET 查询参数、POST 非 JSON 与所有硬上限按契约拒绝。
- 两个 HEAD 与对应 GET 共用校验与缓存但无响应体；OPTIONS、PUT、PATCH、DELETE 及错误资源/方法组合在应用层返回 `405 no-store`，写入资源精确 `Allow: POST`，榜单资源精确 `Allow: GET, HEAD`。
- GET `asOf` 在派生周期与 Redis 读取前捕获；POST 的 `appliedAt` 与四个统计 period ID 使用请求开始时同一个逻辑时间，跨日/周/月/年边界不会混用两个时点；限流桶则只使用 Redis Lua 执行时钟。
- Runtime Cache 键包含版本、环境、schema、registry 指纹和 period，缓存值严格验证；weekly/full hit 时 Redis 零调用，full miss 回填同 `asOf` 的 weekly 投影，相同周期并发 miss 只读一次，缓存故障无损退化为 Redis。
- GET 浏览器缓存头固定为必须重验证，CDN `s-maxage` 按 `freshUntil` 动态缩短且不足一秒为 `no-store`；POST 和错误为 `no-store`。
- 客户端从 `asOf`、`X-Applause-Origin-Age + Age` 扣除 Runtime/CDN 已消耗时间，全链路本地复用不超过约 `60s`；未来、无效时间戳不能获得新的完整新鲜期。
- day/week/month/year 的本地展示截止分别不晚于对应北京时间周期边界；跨界响应只保留仍有效周期与 total，不能把昨日/上周/上月/去年数字显示为当前。
- 不返回 CORS 允许头。
- 假存储、脚本限流结果与缺失配置路径均可确定性测试。
- 正常官方客户端定时发送与一次失败后的后续正常交互不得因保守扣减误触来源限制；满批高频拆分则必须按硬上限确定性拒绝。

### 11.3 客户端与组件

- `1s` 空闲刷新、`3s` 最长刷新、达到上限拆批。
- 环形 round-robin drain 在单人物超过 `100`、总和超过 `200`、超过 `50` 人物及低 ID 持续新增时仍按上限拆批，且任何已等待人物不会饿死。
- 全局最多一个在途 POST，响应不会乱序覆盖。
- 无在途请求时隐藏/离开只发送一个 `keepalive` 批次；已有在途时不并发发送，真正卸载丢弃余量，BFCache 恢复后继续调度。
- 未知基准下的 `+N`、成功权威校准、失败回滚。
- 旧 CDN GET 不回退 POST 后同一 `weekId` 的按钮基准，GET 与写入并发时不重复叠加同一 delta；新 `weekId` 可以用较小本周值替换旧周值，weekly/full GET 乱序只接受较新完整周维度。
- GET 失败保留任何既有权威数字；只有从未成功读取或写入确认的字段显示 `—`。
- GET `429` 只阻止 Retry-After 内的再次读取而不禁用 POST；GET `503` 禁用全文档点赞（有效 `Retry-After` 或默认 `60s`），统计可打开但不发请求，结束后只由新用户操作重试。
- GET `503` 与并发 POST 时清空 pending/乐观状态；非成功迟到响应忽略，但 exact `200` POST 仍合并权威计数且不得释放后续批次的 inFlight。
- `429` 冷却期间按钮禁用且不排队。
- `429` 与 `503` 响应会撤回并清空在途和所有 pending；分别按有效 `Retry-After` 或 `10s / 60s` 回退值冷却，结束后不得自动补发旧增量。
- GET `429` 与写入 `429` 的无效/缺失 `Retry-After` 都回退 `10s`；合法 delta-seconds/HTTP-date 分别最多 clamp 到读取 `86,400s`、写入 `172,800s`。
- 官方 applause 请求收到 WAF 紧急停用 `403` 时按 `503` 等价语义清空、失效旧响应并冷却 `60s`；平台非 JSON 响应和缺少 `Retry-After` 不得导致解析错误或绕过冷却。
- 网络错误和浏览器超时只撤回在途批次，保留响应等待期间形成且尚未尝试发送的新批次。
- 文档执行上下文活跃时 applause GET/POST 在 `10s` 主动取消；真正 unload 的 keepalive 不承诺客户端 Abort 或可观察结果，只由浏览器 best-effort 与服务端截止兜底。
- 同一 hidden epoch 的 `visibilitychange/pagehide` 只允许一次 keepalive flush；完成回调在 hidden 中不 drain，只有 visible/pageshow 重置 latch 并恢复。
- 客户端只接受 exact `200` 与合法 schema；畸形 GET 保留仍有效的按钮权威值但使本次排名快照失败，畸形 POST 按结果不确定只丢在途批次且不重放。未知新增人物不会使旧客户端失败，但旧客户端已知的全部 active 人物必须完整存在后才能原子应用批量快照。
- 卡片点赞阻止导航，卡片其他区域仍导航。
- 卡片、独立详情与 modal 的点赞按钮都只显示圆形 `HeartPlus` 图标；按钮可访问名称固定且不含数字。点击后的反馈 Popover 对本周 `0 / 9 / 10 / 99 / 100 / 999 / 1,000 / 最大安全整数` 使用完整 `zh-CN` 数字，不使用紧凑格式，并播报“本周共 N 次点赞”。
- 独立详情、站内弹窗、嵌入弹窗与人物卡片都显示正确入口。
- `MissingCharacterModalShell` 不显示入口且不发 applause GET；切换到存在人物记录的版本后才显示。更新日志卡片本身不显示入口，但其真实人物弹窗显示。
- 任一实际 applause consumer 首次挂载或周榜过期后只请求一次 `/rankings/weekly`；路由返回会按 fresh deadline 决定是否再请求，筛选、排序与虚拟滚动不触发，自然周边界只校准一次。独立页、embed 与直开弹窗同样复用全局轻量周榜，不请求单人物资源。
- `/rankings` 只在实际打开 Popover 后请求；hover/focus/touch intent 不预取。同一文档分别去重 weekly 与 full，在新鲜期内切换人物 Popover 不重复请求；无 applause consumer 的页面不会因根 Provider 存在而发请求。
- URL 只接受缺省 `sort` 的 `discovery` 与显式 `sort=ranked`；其他值回退 `discovery` 且不作为别名。`sort=ranked` 可在 Gallery URL 刷新、复制并进入隐藏 modal href/background search；canonical detail display path 不携带该隐藏状态，直接刷新详情不重建 Gallery 排序。排序不计入活跃筛选数，实际 reset 会清除排序。
- 选择管线分别验证候选裁剪、搜索相关性、周榜快照、稳定随机、排序策略和响应式分行；搜索沿用现有相关性，性别、世界、境界、势力和收藏只裁剪候选，筛选结果、可见卡片和 modal 前后序列使用同一最终数组。
- 每次完整刷新或新开标签页生成一个新随机 seed；同一 document 内切换搜索、筛选、`discovery / ranked`、窗口宽度、modal 开关及返回 gallery 时随机相对顺序保持稳定，不出现交互触发的重复洗牌。
- 无搜索和筛选的 `discovery` 首行按 `本周降序 → 境界低到高且未知最后 → 中文名 zh-CN 升序 → characterId`，零赞补满当前实际一行，第二行起稳定随机；normalized query 以及任一非默认人物性别、世界、境界、势力或收藏条件都使全部候选稳定随机且不渲染热榜首行、框、标签或骨架。
- `ranked` 验证 `搜索相关性 → 本周降序 → 境界低到高且未知最后 → 中文名 zh-CN 升序 → characterId`；筛选只裁剪候选。无搜索和筛选时首行继续框选同一组周榜人物，存在搜索或筛选时取消框选。
- 在支持的响应式宽度验证首行人数等于实际网格列数，列数、骨架、热榜抽取和虚拟行分组来自同一模型。SSR/未测量状态保持一条响应式骨架且无 hydration mismatch，不能退化为全宽单卡或多行骨架；测量后收敛为精确列数。首行使用单个连续细框与嵌入上边框的 `Flame + 本周热榜` 小标签，不逐卡加框、不 sticky、不独立滚动，并与其余普通虚拟行共同进入 modal 序列。
- 周榜加载时，允许首行热榜的视图显示一整行 skeleton、隐藏框与标签；SSR seed pending 阶段不承诺随机尾部，hydration 取得 seed 后第二行起立即显示稳定随机候选。搜索或筛选视图不显示首行 skeleton。加载中启用 `ranked` 保持当前呈现，不先应用半套排序。
- 完整周榜快照验证后只触发一次原子应用；`discovery` 从随机候选中抽出实际 Top N 且尾部去重、剩余随机相对顺序不变，`ranked` 一次性生成完整排序。unknown 不得当作 `0`。乐观点击只更新按钮反馈数字；POST 成功可在同周 `ready` 基线上单调 patch 周榜并重算徽标/排序，无基线时不修改排名快照。
- 周榜失败、超时或响应不完整时移除 skeleton、框与标签并展示全量稳定随机；`ranked` URL 与 switch 保持请求状态、显示不可用且不伪装成排序完成，同一 document 不自动重试。验证 malformed `200` 的显式重新开启、在途 Promise 去重、`429 / 403 / 503` cooldown 不可被 switch 击穿，以及 cooldown 到期后的新显式操作。自然周边界复用同一 loading、失败降级和原子应用验收。
- 排序 switch 位于 `返回顶部 → 立绘偏好 → 综合排序 → 仅看收藏`，保留 `Flame`，桌面与移动顶部共用同一 `role="switch"` 控件；验证稳定可访问名称、`aria-checked / aria-busy`、失败 title、窄屏不溢出以及任何模式切换或快照状态变化都不自动滚动。搜索框条件 reset 与移动 Sheet“重置条件”清除排序；desktop ranked-only 通过 switch 关闭。
- ready 首行使用一个名为“本周热榜，共 N 位人物”的 group，可见标签对读屏隐藏；loading 行对读屏隐藏且列表 `aria-busy`。验证 featured chrome 加入/移除时第 0 行重新测量、frozen modal background 恢复 chrome-aware estimate、下一行不重叠且 `scrollY` 不被代码改写。
- 可复用排名领域函数覆盖零值排除、竞争排名并列跳号、第 `1..7` 独立徽标、`8..10 / 11..100 / 101+` 档位和 total `#N`；未知新 ID 保留为竞争者，不因客户端没有人物详情而忽略。
- 可复用徽标组件覆盖 runtime PNG、中性未上榜、同形 loading 骨架、失败 `?`、稳定命中区、tooltip/无障碍文本、focus/hover/active 和 reduced-motion；人物卡片本次不渲染徽标。
- Popover 五项只显示服务端确认值，不显示乐观增量；POST 成功后统一更新数字，并在完整榜 `ready` 且 period 匹配时同步 patch 徽标与 total `#N`；失败时无需回滚 Popover。
- Popover 保持打开时不轮询；关闭后重开只在全链路新鲜期已过时后台刷新并保留旧值。
- 在日/周/月/年边界前后验证每项独立失效：已打开 Popover 到点隐藏旧字段但不请求，边界后首次打开即使 nominal `60s` 仍未结束也请求一次；CDN 再返回旧 period 时不绕缓存、不重试、不显示旧值，仍有效的更长周期和 total 保留。
- 独立详情 hero 操作组在桌面与移动端均保持 `点赞 → 周榜徽标 → 分享`，移动端 `nowrap` 且不挤压标题；不新增独立页 Drawer。
- 普通移动 modal 的动作带保持 `点赞 → 周榜徽标 → Drawer`，embed 保持 `点赞 → 周榜徽标 → Wiki → Drawer`，DOM、视觉和 Tab 顺序一致；固定动作尺寸在长人物名、性别/版本控件下不得覆盖、裁切、换行动作带或产生横向滚动。
- 在 `20rem / 23.4375rem / 26.875rem / 45rem` 视口覆盖 `… / — / +N / 0 / 9→10 / 99→100 / 999→1,000 / 最大安全本周值`；验证反馈 Popover 翻转、横向避让、指向角、平滑宽度变化以及 modal portal 归属，按钮和动作带本身不得因数字变化产生布局跳动。
- 验证首次点击从旧值向上滚动、快速连点追赶最新值、失败回滚向下滚动、红心回弹、`1.5s` 重置与自动关闭、关闭后异步响应不重开，以及 reduced-motion 下所有动效直接切换。
- 验证同一人物多个实例只在实际点击处显示反馈；统计与反馈互斥，点击点赞按钮可在同一次事件中关闭统计并成功点赞，点击统计按钮会关闭反馈。
- 验证反馈不获焦、不吞掉外部链接或按钮动作，Escape 只关闭反馈且焦点留在点赞按钮；无障碍名称保持稳定，连续点击只合并播报一次最终状态。
- modal 统计 Popover 保持在焦点圈定内；内容点击不关人物 modal，Escape/外部点击只先关 Popover并正确恢复焦点，人物切换不残留上一人物数据。
- 移动端外置徽标与 Drawer 互斥；点击徽标关闭 Drawer 后同次打开 Popover，打开 Drawer 同次关闭 Popover。人物切换或 modal 关闭会清理两层子状态。
- 统计、Drawer、术语、评论、分享 Dialog 与图片预览遵守单一交互型子浮层互斥；点赞、Wiki、Drawer、分享等操作带入口可在同一次点击中接管，旧焦点恢复不抢目标焦点，单次 Escape/outside 事件只关闭当前最高层。
- Gallery modal 打开期间接受新周榜后，徽标可更新但背景排序与 modal 前后序列保持冻结；关闭 modal 后再应用最新顺序，期间不得自动改变 scrollY。
- 加载、零值、读失败、写失败、重复错误提示去重与 reduced-motion。

### 11.4 浏览器与仓库

- 按 AGENTS.md 优先复用端口 `3000` 上已有项目；否则使用 `vercel dev`。
- 另以 production build + `next start` 验证一次；本地显式 `VERCEL_ENV=development` 时 applause 完整可用且只访问 Development 命名空间，删除该显式值后 applause API fail closed、其他页面仍可加载。
- 在桌面与移动端验证人物列表、独立页、站内弹窗和嵌入页。
- 观察 Network，证明点击即时显示、请求按约定合批且 Upstash 不从客户端调用。
- 在 Preview 验证 applause GET 的 `MISS / HIT / STALE` 或等价 Vercel 缓存状态及实际响应头；本地与单元测试只证明应用生成了正确头，不能替代 CDN 验证。
- 依次运行相关 Jest、完整测试、TypeScript、lint 与 build。

### 11.5 WAF

- 只在 Preview 环境、同一非中国大陆测试源和同一边缘区域的固定窗口内执行达到阈值的真实压测。
- Preview 当前 Deployment Protection 必须使用临时受控 bypass；bypass 值不得进入仓库、日志或测试产物，验证后立即撤销。
- 路径迁移后的 WAF 原子发布同时覆盖 Preview 与 Production；三条保护规则 active，两条紧急停用规则 inactive。`main` 部署前 Production 只回读配置和路径保护，允许 API 仍为 `404`。Production 正常 GET/HEAD `200` 冒烟只在 `main` 部署后执行。
- 压测使用不会通过应用校验的 POST 负载，避免为人物写入测试计数。
- 应用 POST 请求限制 `24/10s` 早于 WAF `30/10s` 返回 JSON `429`；WAF 阈值必须通过第 `31` 次附近的 Firewall rule 命中、平台响应特征以及未产生对应 Function 调用/应用日志共同证明，不能只断言状态码。
- 验证 GET 与 HEAD 共用读取计数器、POST 使用独立更严格计数器，非法方法在边缘命中专用 deny。
- 验证根写入、完整榜单、周榜三个固定路径的可选尾斜杠与随机查询字符串仍命中预期规则；旧 Unicode 单人物路径必须不匹配。
- 在 Preview 受控验收中按固定 rule ID 临时启用 Preview 紧急规则，验证 applause 为边缘 `403` 且无 Function 调用、其他 API/页面与 Production 规则不变，随后立即关闭并回读恢复；常规验收禁止启用 Production 紧急规则。
- 验证其他 `/api` 与页面请求不受五条 applause 规则影响。
- 重复执行 WAF 应用流程不会产生重复规则；模拟原位更新或新增中途失败时，只有可证明完全属于本次操作的草稿才自动丢弃，含并发或未知变更的草稿必须保留并停止。既有地区、Bot Protection、CRS、IP、非 applause 规则全部字段与优先级保持不变。
