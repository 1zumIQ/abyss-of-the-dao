# 开局创建器构建与发布

更新：2026-09-15。

- **宿主依赖**：创建器不再内置 zod，与 Vue runtime 一样由酒馆助手在消息 iframe 中提供（内置第三方库的 `z` 全局，需 v4；启动时会检查并给出提示）。发布前确认目标酒馆助手版本已内置 zod 与 Vue 3.5+。

- **访问地址**：生产用 `https://daoyuan.mayuworld.com`，预览用 `https://preview.daoyuan.mayuworld.com`。不要使用历史 Workshop 子域名；当前配置见 [路由与域名](../architecture/project-structure.md#5-zone-路由与域名)。
- **版本支持**：以 [版本注册](../../packages/catalog/src/versioning/definitions.ts) 的 `opening` 标记为准；修改后运行 `pnpm generate:versions`，再构建。当前支持 5.2.0、5.3.0、5.4.0、5.4.2，仍仅提供玄天界开局。放宽依赖范围不会自动支持新卡版本。
- **角色卡识别**：使用与 CardManifest 共用的版本登记中的正式名称／别名映射 coreVersion，并检查 `[重塑仙缘]` 备用开局标记。opening 卡身份生成物不包含 manifest hash，也不执行组件分类构建；调整组件分类、成员和 hash 不会使 opening 身份投影过期。改正式名称／别名或新增支持版本仍须重新生成、构建创建器。线上旧 Regex 是否仍绑定 hash 取决于其发布版本，仓库更新不会自动替换已安装脚本。
- **导入与发布**：导入完整 Regex JSON，避免向大文本编辑器直接粘贴替换代码。保存后及发布后，应分别读回条目和实际 `.dymod` 包，确认 `replaceString` 与本地文件一致、没有重复 HTML。构建不会自动发布。
- **预设为空**：目录接口返回 200 且 `presets: []` 时，应显示“还没有已发布的预设”。页面连接失败、登录失败或握手超时是另一类问题，不能归因于没有预设。
- **手机登录**：访问验证使用剩余页面高度，登录表单采用可滚动的页面布局；保留同一个 iframe 和预设搜索状态。此布局同时涉及创建器产物与 Workshop 页面，两侧更新后才完整生效。
- **扩展 MVU 兼容**：新开局保留当前 `stat_data`，仅向原版同路径写入实际填写的姓名、性别、容貌、境界、灵根及功法／气运／道侣设定。不推断扩展路径，不重建原版变量模板。缺失字段、类型不匹配或未被当前 Zod 接受的值跳过；成功保存后通过酒馆常驻提示列出跳过项，完整人物设定仍保存在开局说明书。新增命名条目仅使用当前 Schema 提供的默认结构；不能由空对象初始化的记录不支持自动新增。已有集合条目和未编辑的生命、亲密等数据保留。
- **实际 Schema 校验**：复用原卡 `registerMvuSchema` 的 `mag_command_parsed_for_zod` 阶段，在变量副本上验证；不访问酒馆助手私有 store、不拦截 Schema 注册、不复制扩展 Schema。没有监听器接受的写入会跳过；Zod catch／coercion 改写的输入值不会冒充用户设定写入。新开局仍限制首楼、当前 swipe 标记、完成凭据和前后聊天基线；不再以整个 MVU 是否等于原版默认模板判断资格，MVU 未初始化单独报错。
- **增量写入恢复**：草稿 writer 升级 v3，reader 保留 v1/v2/v3。新 pending 冻结已验证的 `mvu.statData` 和 `mvu.skipped`，重试不重新计算变量；v1/v2 pending 归一化为 `mvu: null`，继续使用原版历史初始化与资格检查，避免改变已开始提交的消息内容。旧版本不能读 v3，需更新创建器，不清空聊天或草稿。仅更新仓库不会替换用户已安装的 Regex／MOD，构建后仍须按既有流程发布。
- **可编辑开局设定升级**：主角、每门功法、每个气运、每位道侣分别生成中文世界书条目，首轮注入复用这些正文。草稿 v3 同键读 v1/v2/v3，旧 pending 保留历史 reader，写书时转换为分条中文说明；已有旧 JSON 条目按下述规则迁移。用户编辑、删除或停用条目不触发全文/hash校验；已完成开局改书、删书、换绑定也可正常清理 pending，不重置 MVU。新书根保存独立轻量写入凭据以区分空书创建中断，旧条目 ownership 保留 reader。旧创建器遇到 v3 草稿需更新并保留原文，不能靠清空草稿或回滚恢复。Workshop 目录、共享预设文件和完成标记版本不变。
- **开局说明书**：沿原版仅保存说明的用途，新书不自动绑定聊天／角色或全局启用，不复制原聊天世界书；保留现有唯一书名、写入读回和重试。首轮与 MVU 初始化保持原流程。新创建器运行或恢复当前开局时，仅按当前首楼完成标记／pending 的确切书名解除该书的聊天、当前角色与全局启用；不枚举或读取其它世界书正文。带历史归属凭据的旧 JSON 条目转换为中文分条说明，保留其它内容和条目设置。缺失、损坏、不支持或转换失败不阻断开局／恢复；持久草稿、凭据和完成标记格式不变。
- **生成首轮**：沿用当前酒馆预设和世界书规则，保留生成的 HTML、变量块及代码围栏。允许宿主在生成期间更新世界书计时等聊天元数据；只填名字可以生成开局。
- **草稿升级**：当前开发版本只写 v3、读取线上 v1/v2 和当前 v3，沿用原 localStorage key。组件分类哈希不再参与聊天身份；线上 v1 pending 保留原 JSON 正文以继续旧尝试。旧创建器不能读新 v3，会保留原文并提示更新；正式发布后回滚须保留对应 reader，不要求清空线上草稿或重新生成首轮。完成恢复可以在聊天已有后续消息时清理 pending；未完成初始化仍检查首楼与消息数量，防止覆盖已推进的聊天。
- **局域网 HTTP**：创建器 UUID 使用现有 `uuid`，缺少 SubtleCrypto 时的 SHA-256 使用共享摘要入口的实现，支持本机草稿、固定／生成开局及待提交恢复。此兼容不改变 Workshop 的 Ed25519 验签或 DPoP 登录能力要求。独立回归命令为 `pnpm --filter @daoyuan/scripts exec playwright test -c e2e/character-creator/http-crypto.config.ts`；该浏览器用例覆盖真实编译产物的挂载和草稿恢复，开局持久化由宿主边界测试覆盖。

从仓库根目录构建生产文件；使用绝对输出路径，避免 pnpm filter 将相对路径解析到 `apps/scripts`：

```sh
pnpm build:character-creator \
  --workshop-origin https://daoyuan.mayuworld.com \
  --out-dir "$PWD/artifacts/character-creator/prod" \
  --skip-debug
```

导入文件：`artifacts/character-creator/prod/character-creator.regex.json`。依赖及冲突参考同目录 `authoring-notes.md`。

预设通信页为 `/workshop/embed/opening-presets`，目录接口为 `/workshop/api/registry/opening-directory`。
通信页单独打开没有列表 UI；应在创建器内检查，或在已登录上下文读取目录接口。

本次踩坑：错误子域名导致预设加载超时；编辑器残留重复 HTML 导致 `Unexpected token '<'`。
发布成功或保存返回 200，都不能替代最终安装包内容检查。
