# 开局创建器构建与发布

更新：2026-09-13。

- **访问地址**：生产用 `https://daoyuan.mayuworld.com`，预览用 `https://preview.daoyuan.mayuworld.com`。不要使用历史 Workshop 子域名；当前配置见 [路由与域名](../architecture/project-structure.md#5-zone-路由与域名)。
- **版本支持**：以 [版本注册](../../packages/catalog/src/versioning/definitions.ts) 的 `opening` 标记为准；修改后运行 `pnpm generate:versions`，再构建。当前支持 5.2.0、5.3.0、5.4.0、5.4.2，仍仅提供玄天界开局。放宽依赖范围不会自动支持新卡版本。
- **导入与发布**：导入完整 Regex JSON，避免向大文本编辑器直接粘贴替换代码。保存后及发布后，应分别读回条目和实际 `.dymod` 包，确认 `replaceString` 与本地文件一致、没有重复 HTML。构建不会自动发布。
- **预设为空**：目录接口返回 200 且 `presets: []` 时，应显示“还没有已发布的预设”。页面连接失败、登录失败或握手超时是另一类问题，不能归因于没有预设。
- **手机登录**：访问验证使用剩余页面高度，登录表单采用可滚动的页面布局；保留同一个 iframe 和预设搜索状态。此布局同时涉及创建器产物与 Workshop 页面，两侧更新后才完整生效。
- **可编辑开局设定升级**：主角、每门功法、每个气运、每位道侣分别生成中文世界书条目，首轮注入复用这些正文。草稿 v3 同键读 v1/v2/v3，旧 pending 保留单条 JSON 内容以继续旧尝试；已有书不强制拆分或改写。用户编辑、删除或停用条目不触发全文/hash校验；已完成开局改书、删书、换绑定也可正常清理 pending，不重置 MVU。新书根保存独立轻量写入凭据以区分空书创建中断，旧条目 ownership 保留 reader。旧创建器遇到 v3 草稿需更新并保留原文，不能靠清空草稿或回滚恢复。Workshop 目录、共享预设文件和完成标记版本不变。
- **生成首轮**：沿用当前酒馆预设和世界书规则，保留生成的 HTML、变量块及代码围栏。不能把模型输出格式错误当作姓名填写错误；只填名字可以生成开局。
- **草稿升级**：当前只写 v3、读取 v1/v2/v3，沿用原 localStorage key。移除卡组件分类哈希对聊天身份的影响，同时保留 dev-cf 的可编辑条目恢复。两条分支的 v2 形状都可读取；v1/main-cf v2 恢复旧单条 JSON，dev-cf v2 保留冻结 settingEntries。旧创建器不能读 v3，会保留原文并提示更新；回滚须保留 v3 reader，不要求清空草稿或重新生成首轮。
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
