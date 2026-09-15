# 交接：共享 Entry Modal 布局（Workshop embed + Wiki lore）

> 会话交接文档，写于审查后修复中段。Spec 正文在 `docs/compose/spec/shared-entry-modal-layout.md`
> （status 仍为 in-progress，Final 时补齐 Report/commits）。工作树未提交，base = HEAD
> `3fadf56e163de558108b893356341c071126cdcb`（branch `dev-cf`），diff = 工作区 vs HEAD +
> 未跟踪新文件 `packages/catalog/src/modal/entry/`（3 个文件）与该 spec。

## 需求（用户两轮输入合并）

- 为 workshop package 的**所有具图 entry**（character 与 worldbook 同形）设计 embed modal 页面本身，
  不设计入口。桌面端左图（含切换）右 Markdown；移动端封面优先，上滑收缩封面展开正文；workshop
  无 Wiki meta，剔除 info-grid。
- 同步把 wiki 的 **lore modal** 迁到同一共享布局：有图显示图、有 info 显示 info-grid、都没有回退
  单列，减少分叉。wiki character modal 不迁移。
- 约束：不过度设计；组件化复用；全局最优而非最小修补；独立审查须额外审查复杂度。

## 已完成并验证

- T1/T3：ModalAsset v4 workshop branch 图片可选成对宽高 codec
  （`packages/catalog/src/modal/asset/index.ts:53-74`，`.int().positive().max(4096)` + pair
  superRefine）；projector 精确匹配回填（`apps/workshop/src/modules/registry/server/modal-entry.ts:73-94`，
  用 `${descriptor.contentBaseUrl}${asset.pathname}` 做 Map key，外部 URL 缺省无宽高）。
- T2：共享 `@daoyuan/catalog/modal/entry`（`ModalEntryLayout` + 非导出 hook
  `useModalEntryCollapse` + styles.css 追加 ~190 行 `c-modal-entry*`）；package.json export、
  `tooling/verification/module-boundaries` 的 package-entries 与 5 条边均已登记。
- T4：`WorkshopModalContent` 重写到共享壳（无图回退单列有测试）；`workshop-modal.css` 收敛为皮肤。
- T5：`LoreModalShell` 重写到共享壳（单列、不传 media）；lore 皮肤 CSS 已适配（但见缺陷 C1–C3）。
- T6：`docs/architecture/project-structure.md` 入口表 + `docs/architecture/schema-evolution.md`
  ModalAsset v4 行已更新。
- 验证（均为最终工作树上的新证据）：`pnpm check` 50/50 PASS（exit 0）；`pnpm build:cloudflare`
  5/5 PASS；`pnpm build:vercel` 5/5 PASS（重跑 exit 0，更早一次 wiki 失败是瞬时不复现）；
  `pnpm validate:module-boundaries` 3494 sources PASS；lore embed 桌面/移动 Playwright 截图目检
  PASS（`/tmp/lore-desktop-embed.png`、`/tmp/lore-mobile-embed.png`）。
- 独立审查（fresh subagent）已完成，结论：结构合理、比被替代的两套布局更简洁，但 **不可交付**，
  有 4 个 critical（下述 C1–C4）。审查时抽跑 focused 测试全过（catalog entry 4/4、lore 6/6、
  workshop 7/7）。

## 缺陷清单（审查发现，全部未修）

### Critical

- **C1 lore 分隔线全表面不可见**：`.c-lore-modal__separator`（modal.css:122-126）的
  `border-top` 引用 `var(--character-modal-line-soft)` 无回退；该变量只定义在 `.c-character-modal`
  （modal.css:46），而 lore dialog 已不再携带该类（`LoreModalShell.tsx:114` 只传
  `dialogClassName="c-lore-modal"`）。变量未解析 → border-top-style 计算为 none。
  修复方向：在 `.c-lore-modal` 皮肤上重定义该变量（值同上），或换用有效 token。
- **C2 lore 移动端 sticky header 背景失效**：responsive.css:66-80 的
  `background: linear-gradient(180deg, var(--modal-canvas) ...)` 中 `--modal-canvas` 同样只定义在
  `.c-character-modal`（modal.css:47）→ 透明背景，滚动时正文透到标题行后面。仅滚动时可见，
  静态截图抓不到。修复方向同 C1（两个变量可一起在 `.c-lore-modal` 定义）。
  注意：modal.css:169 的 `border-right` 用同一变量但属于 `.c-character-modal__media`，lore 不受影响。
- **C3 lore loading 骨架移动端回归**：骨架组件在
  `apps/wiki/src/modules/catalog/modal/loading/ModalLoadingStates.tsx`（**尚未细读**），仍保留旧
  `c-character-modal … c-lore-modal` 类栈；而 responsive.css 里保护它的两组中和规则被我当作死规则
  删掉了（见 git diff：`.c-lore-modal … .c-character-modal__summary{min-height:0}` 和
  `… .c-character-modal__markdown-section{opacity:1;pointer-events:auto}`）。现在骨架在移动端
  吃到 responsive.css:311-313 的 `min-height:11.25rem` 和 :326-330 的 `opacity:0;pointer-events:none`
  → 标题/信息骨架后一大段空白且无 markdown 骨架线。T5 验收「skeleton 不变」被违反。
  修复方向：两组中和规则按加载态作用域加回（如 `.c-lore-modal--loading`），或把骨架迁到
  `c-modal-entry` 类。**先读骨架实际类栈再选**。
- **C4 collapse 锚点 overshoot（workshop 移动端实机缺陷）**：
  `use-modal-entry-collapse.ts:44-48,61-74` 在**展开态**量
  `anchor = summary.offsetTop + summary.offsetHeight`，展开态 summary 被强制
  `min-block-size: 9.25rem`（styles.css:471-473）；collapse 后 summary 缩约 6rem，但 scrollTop
  停在旧锚点 → 无 scroll anchoring 的引擎（Safari）落点偏进 markdown 约 6rem。角色壳有两个
  保护措施而本 hook 都缺：`overflow-anchor: none`（wiki modal.css:543）和过渡后重新测量
  re-snap（`CharacterModalShell.tsx:643-647`，另有 ResizeObserver 重钉 551-557）。
  修复方向：`.c-modal-entry__content` 加 `overflow-anchor: none`；collapse 后在过渡结束
  （700ms 定时器或 transitionend）重新测量并重钉 scrollTop。jsdom offsetHeight=0，测试需用
  `Object.defineProperty` 打桩 summary 的 offsetTop/offsetHeight 才能断言。

### 非关键（建议一并处理）

- **N1** lore summary gap 视觉漂移：桌面 1rem→0.5rem、移动 0.6875rem→0.5rem。旧代码
  `.c-character-modal__summary{gap:1rem}`（modal.css:735，后定义）覆盖
  `.c-lore-modal__summary{gap:0.5rem}`（modal.css:95）；现在 0.5rem 规则赢了共享
  `.c-modal-entry__summary{gap:1rem}`。T5「视觉不变」严格说被违反 → 把 modal.css:95 的 gap
  改成 1rem 即可复原。
- **N2** lore dialog chrome 漂移：box-shadow 由 `var(--shadow)` 变成 frame 回退
  `0 1rem 2.5rem rgb(0 0 0 / 34%)`（wiki 不定义 `--shadow-lg`）；border-radius 0.375rem →
  `var(--radius)`（浅色主题 0.5rem）。修复：`.c-lore-modal` 皮肤补
  `box-shadow: var(--shadow); border-radius: 0.375rem;`。
- **N3** `.c-lore-modal__content h2`（modal.css:91-93）与
  `.c-character-modal__title-row h2`（modal.css:586-595，同特异性后定义赢）值相同 → 我加的
  规则是死的，删掉。
- **N6** wheel 收缩对任何 `deltaY>0` 触发（use-modal-entry-collapse.ts:90-94），含 1px 触控板
  抖动；角色壳是先渐进滚动到锚点再 collapse（CharacterModalShell.tsx:689-696）。spec S2.2 的
  「内容滚动越过 summary 阈值 → collapse」更贴近角色壳做法。需决策：保持现状（spec 字面也
  允许）还是对齐角色壳渐进式。**未读角色壳实现细节，先读再定**。
- **N7** 初始 aspect 由 ModalMedia 的 useEffect 传递（modal/media/index.tsx:218-220）→ 首帧用
  默认 1.333 再动画到真实比例，部分抵消服务端宽高的防跳动目标。修复方向（不改共享
  ModalMedia）：entry 壳内用首图已知宽高种子化初始 aspect state。
- **复杂度警告**：`bodyClassName` prop（entry/index.tsx:48）无消费者且不在 spec 清单 → 删；
  `MODAL_ENTRY_MOBILE_QUERY` 从内部 hook 文件导出但无外部引用 → 取消导出；
  `dialogClassName="c-workshop-modal"`（WorkshopModalContent.tsx:85）现在零 CSS 规则匹配 →
  先 grep 测试/e2e 是否用作选择器，无则删该传参（prop 本身 lore 在用，保留）；
  spec S2.1 提到 `is-expanding` 状态但实现只有 `is-collapsed` → Finalize 时改 spec 对齐实现。
- **T2 测试缺口**：touch 让行路径（`isModalMediaTouchGestureClaimed`，
  use-modal-entry-collapse.ts:115-119）与 touch collapse/expand 无 focused 测试，而 T2 验收
  点名要「media 手势让行通过 focused 测试」。补法：dispatch touchstart/move，用 media 的 claim
  工具标记 native event，断言已认领时不 collapse、未认领的垂直滑动 collapse。
- **T1 残留**：entry/index.test.tsx:143-146 断言了 CSS 变量精确值（`--modal-entry-image-aspect`
  = '0.5'/'2'）——审查认为是 jsdom 下唯一可观察面，borderline，可留可改。

## 已取证事实（避免重查）

- wiki CSS 级联依赖 globals.css 导入顺序：shared styles.css(9) < modal.css(31) < responsive.css(42)，
  同特异性后者赢。
- modal.css `.c-character-modal` 根块（~:38-60）定义 `--character-modal-line-soft`、
  `--modal-canvas: var(--panel-strong)`、`border-radius:0.375rem`、`box-shadow:var(--shadow)`。
- responsive.css 我删掉的规则原文可用 `git diff -- apps/wiki/src/modules/catalog/modal/ui/responsive.css`
  看（两组中和规则 + 两个 compound 选择器）。
- 角色壳参考点：`apps/wiki/src/modules/catalog/modal/character/CharacterModalShell.tsx:540-560`
  （ResizeObserver 重钉）、`:640-700`（re-snap 与 wheel 渐进）；`overflow-anchor:none` 在
  wiki modal.css:543 附近。
- `/modal/[version]/...` 直连在该 dev server 404 是 **PRE-EXISTING 环境问题**（未改动的角色
  modal 同样 404；embed 与普通页面 200），route-modal 面由单测覆盖。dev server pid 47037 监听
  :3000，cwd = 本工作树 apps/wiki，HMR 生效。**不要动这个进程**。
- worktree 里 `packages/catalog-data/generated/**` 有 38 个文件的 generatedAt/sha256 时间戳
  churn（2026-08-25 再生成），与本特性无关——**不要 stage、不要 revert**（可能是别的工作流产物）。
- workshop embed 无真实 Registry fixture，浏览器验证不做（前一支 spec 同样记录未执行）。
- hook 关键常量：COLLAPSE_TRANSITION_MS=700、TOUCH_DIRECTION_THRESHOLD=10、
  EXPAND_TOUCH_PULL_DISTANCE=15；移动端断点 40rem。
- 测试基建：jsdom 需 stub matchMedia（`setMobileViewport`），collapse 测试全程 fake timers。

## 剩余步骤（按序）

1. 修 C1–C4（C1/C2 一起：`.c-lore-modal` 皮肤补两个变量；C3 先读骨架类栈再定方案；
   C4 加 overflow-anchor + re-snap，并尽量补打桩几何的测试）。
2. 处理非关键项 N1/N2/N3 + 复杂度清理（bodyClassName/导出/零匹配 class）+ 补 touch 让行测试；
   N6/N7 读完代码后决策，若改则同步更新 spec S2.2 措辞。
3. 重验：focused 测试 + `pnpm check` + `validate:module-boundaries`；视觉项（C1/C2/C3/N1/N2）
   用 dev server + Playwright 复截 lore embed 桌面/移动 + 骨架态对比。
4. 复审受影响范围（可 resume 审查 agent-4，只审修复 diff）。
5. Finalize：spec 勾选 tasks、status delivered、写 Report（What/Verification/Journey ≤5）、填
   commits 范围；commit（实现 + spec 一起，message 风格参考 git log，如
   `feat(catalog): ...`）。compose-next skill 的 Finalize 要求提交，视为本次授权；只 stage
   特性文件，排除 generated churn。
6. Finish：不自动收尾，报告 branch/SHA/worktree/spec 路径并建议关闭动作。
