---
feature: workshop-management-mobile-nav
status: in-progress
updated: 2026-08-12
branch: compose/workshop-management-mobile-nav
commits: <base-sha>..<head-sha> # filled at delivery
---

# Workshop 管理导航移动化与创作入口合并

## Report

## [S1] Problem

Workshop 管理区(内容管理 / 发布者管理 / 卡片清单)与审核工作台在移动端没有真正的入口整合:

- 管理页在页内渲染 `c-admin-tabs` 分段控件与「审核工作台 / 创作中心」两个按钮,与移动端顶栏菜单重复,信息密度高且占用纵向空间。
- 审核工作台页头的「创作中心」按钮与桌面导航栏的「创作中心」重复,管理页 actions 行同样重复该入口。
- 创作中心页头用「创建 MOD + 创建官方 DLC」两个按钮,移动端顶栏没有创建入口,桌面端两个按钮占位过多。

## [S2] Design

### 统一的管理区导航契约

新增 `apps/workshop/src/modules/administration/ui/administration-navigation.tsx`(client),作为管理区与审核工作台共享的导航单一事实来源:

- `AdministrationSection = 'card-manifests' | 'packages' | 'publishers'`(自 `admin-page.tsx` 迁入)。
- `ManagementNavigationSection = 'review' | AdministrationSection`。
- `MANAGEMENT_NAVIGATION_DESTINATIONS`:四条目的地的只读描述(review → `/workshop/review`、packages/publishers/card-manifests → 对应 administration routes),标签与顺序为:审核工作台、内容管理、发布者管理、卡片清单。
- `useManagementNavigationMenu(section)`:返回 `MobileShellMenuRegistration`。条目为 `kind: 'action'`,选中后用 `router.push` 导航;当前区块带 `Check` 尾标;嵌入模式(embed)下 `/workshop/admin/*` 目的地经 `window.open` 新窗口打开(与 WorkshopHeader 的既有规则一致)。
- `AdministrationTabs({ section })`:桌面端 `c-admin-tabs` 分段控件,由同一份目的地描述渲染(过滤 review),`aria-current="page"` 标记当前区块;embed 模式下 admin 链接新窗口打开并带 sr-only 提示。

管理页与审核工作台页的移动端菜单内容完全一致(统一 4 项),创作中心不进入管理区导航。

### 管理页(AdministrationPage)

- `admin-page.tsx` 增加 `'use client'`;根容器加 `c-admin-page` 类。
- 页头 actions 行只保留「审核工作台」按钮 + `AdministrationTabs`,删除「创作中心」按钮。
- 通过 `WorkshopLandingPageIntro` 的 `mobileMenu` 新 prop 注册移动端菜单(标题注册保持原样,单一 `MobileShellChrome` 不被覆盖)。
- 移动端(≤40rem)整个 `c-page-head` 隐藏:标题已在顶栏、链接已在顶栏菜单,页内不再重复。`c-admin-tabs` 移除 sticky 定位(现在始终位于页头 actions 行内);删除 40rem 断点下已失效的 `.c-admin-tabs` 移动端规则。

### 审核工作台(ReviewPage)

- `review-page.tsx` 增加 `'use client'`,注册 `MobileShellChrome`(title + `useManagementNavigationMenu('review')`)。
- 页头导航 `c-review-context-nav` 变为:[审核队列] + `AdministrationTabs`(内容管理 / 发布者管理 / 卡片清单),删除「创作中心」与单独的「内容管理」链接。
- 移动端隐藏 `c-review-context-nav`(链接已在顶栏菜单)。

### 创作入口合并(AuthoringDashboard)

新增 `apps/workshop/src/modules/authoring/ui/dashboard/DashboardCreateAction.tsx`(client),共享 `createOptions(canCreateMod, canCreateDlc)` 选项过滤与单一目的地解析:

- `DashboardCreateAction`(桌面):两种权限都可用时渲染「新建作品」主按钮 + Radix DropdownMenu(创建 MOD / 创建官方 DLC);仅一种权限时直接渲染指向该创建页的主按钮;无权限时不渲染。
- `DashboardCreateTopbarAction`(移动顶栏):通过 `MobileShellChrome leadingActions` 注册为独立 `c-mobile-topbar__action`(Plus 图标,aria-label「新建作品」),两种权限时展开同款下拉菜单,单权限时直接链接,无权限时不渲染。
- `AuthoringDashboard` 将 `MobileShellChrome` 提升到组件根部,title 与 leadingActions 恒注册,search/menu 仅在作品列表非空时注册;页头两个创建按钮替换为单个 `DashboardCreateAction`。
- 删除 dashboard.css 中仅服务于双按钮布局的 `:has(> :nth-child(2))` 规则。

### 数据与错误行为

- 菜单与分段控件均为纯导航,无数据面变更;失败恢复(如 403 的「返回创作中心」)保持原样。
- 路由、权限、嵌入模式判断全部沿用现有契约;无新增外部依赖(桌面下拉直接使用 `@radix-ui/react-dropdown-menu`,workshop 已依赖)。

## [S3] Out of Scope

- 不改变移动端底部标签栏(目录/设置/创作/管理/WIKI)与桌面导航栏结构。
- 不引入创建枢纽页(`/workshop/create` 仍是 MOD 创建表单)。
- 不调整审核页失败态与移动端非 landing 页头(标题/描述仍页内展示)。
- 不迁移 wiki 侧任何导航。

## Tasks

- [ ] T1: 新增 `administration-navigation.tsx`(目的地描述、`useManagementNavigationMenu`、`AdministrationTabs`) — acceptance: 四条目的地单一定义,管理页与审核页复用;当前区块带选中标记;embed 模式 admin 目的地新窗口打开 (covers: S2 统一导航契约)
- [ ] T2: 管理页接入:actions 行 = 审核工作台 + `AdministrationTabs`,删除创作中心;`WorkshopLandingPageIntro` 支持 `mobileMenu`;`c-admin-page` 移动端隐藏页头 — acceptance: 管理页桌面 actions 行含分段控件且无创作中心;移动端顶栏菜单含统一 4 项且当前区块带标记;移动端页内不再渲染分段控件与页头 (covers: S2 管理页)
- [ ] T3: 审核页接入:删除创作中心与单独内容管理链接,导航 = 审核队列 + `AdministrationTabs`,注册移动菜单;移动端隐藏 context nav — acceptance: 审核页桌面导航含 4 项来源一致;顶栏菜单与审核队列一致;创作中心不再出现在审核页 (covers: S2 审核工作台)
- [ ] T4: 新建 `DashboardCreateAction.tsx`,合并创作按钮并注册移动顶栏 action — acceptance: 双权限时一个「新建作品」下拉按钮(移动端为独立 Plus action),单权限时直链,无权限隐藏;菜单仅列出有权限的创建项 (covers: S2 创作入口合并)
- [ ] T5: 更新受影响测试(admin-page / review-page / AuthoringDashboard)+ 新增双权限下拉与移动 action 测试;清理失效 CSS — acceptance: 相关测试全绿,断言覆盖菜单内容、选中标记、创作中心移除、合并按钮各分支 (covers: S2; depends: T2, T3, T4)
