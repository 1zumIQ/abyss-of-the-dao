# ADR：Gallery 排名继续由 Applause store 拥有

> 状态：Accepted（保持现状）
>
> 日期：2026-07-24
>
> 相关决策：[`2026-07-24-workshop-client-data-plane-swr.md`](./2026-07-24-workshop-client-data-plane-swr.md)

## Context

Gallery 的 `ranked` 排序与人物热度来自公开的 Applause weekly/full ranking
endpoint。它们表面上是只读 JSON，似乎适合直接改用 SWR；但当前客户端 store
拥有的不只是通用请求缓存：

- weekly ranking 在 Gallery shell 首次消费时加载，并对并发请求去重；
- full ranking 只在统计 Popover 打开时按需加载，保持打开时不轮询；
- 同一周的 weekly snapshot 不按年龄自动刷新，只在显式切换 ranked、权威周
  边界或其它既有入口刷新；
- 响应的 `asOf`、HTTP `Date`、CDN `Age` 与 origin age 共同参与 15 秒全链路
  权威窗口校验；该窗口不是客户端 cache TTL；
- 成功的 applause POST 会在服务端权威响应到达后，以单调合并规则同时更新
  character、weekly 和已加载的 full ranking snapshot；
- 周期变化、历史 Top N 降级、quota、授权切换、请求 generation、cooldown 与
  页面生命周期共享同一套协调语义；
- Gallery 在 route modal 打开期间冻结已提交的 weekly snapshot，避免背景
  排序变化破坏人物序列和返回位置。

服务端已经通过 Runtime Cache 与 CDN `s-maxage` 合并公开 ranking 读取，浏览器
响应则要求重新验证。客户端 store 也已经覆盖共享 snapshot、请求去重、按需
加载和精确写后同步。当前 `@daoyuan/wiki` 未依赖 SWR。

## Decision

本轮不把 Gallery ranking/heat 迁移到 SWR，也不为 Gallery 安装 SWR。Workshop
与 Gallery 是独立 delivery unit；Workshop 引入 SWR 的收益和约束不自动扩散到
Wiki。

保留以下所有权：

```text
Gallery ordering / modal snapshot freeze
  → ApplauseProvider hooks
    → ApplauseStore
      → weekly/full ranking endpoints
        → Runtime Cache / CDN / Redis snapshot
```

特别地：

1. 不在 SWR 与 `ApplauseStore` 之间镜像 ranking snapshot；
2. 不让 SWR `mutate` 与 store 的权威 POST merge 同时写同一份排名；
3. 不用 SWR 默认 focus/reconnect revalidation 改变当前“无后台轮询、同周可复用”
   的网络契约；
4. 不为了统一技术栈拆分 quota、长按批处理、cooldown、ranking 与 auth binding；
5. Gallery 的 modal freeze 继续位于 ordering hook，不下沉到数据请求库；
6. Workshop 的 app-local SWR Provider、`DataScopeBridge` 与私有 cache scope
   不进入 Wiki。

只有出现可测量的新问题时才重新评估，例如：

- 新增多个不依赖 applause mutation 的公开 ranking 消费面，现有 store 造成
  明显重复请求或 bundle/维护成本；
- ranking 被拆成独立、只读、无本地 merge 的资源；
- 产品明确要求新的 freshness 契约，并愿意修改现有无后台流量行为；
- 实测表明当前客户端 store，而不是 Redis、Runtime Cache、CDN 或排序计算，
  是性能瓶颈。

届时应先把 ranking authority 和 applause mutation 的一致性契约拆成可测试
边界，再评估用 SWR 替换该边界；不得直接在现有 store 外再包一层 SWR。

## Consequences

### Positive

- 不建立两个客户端排名事实源；
- 保留当前经过测试的权威时间、周边界、单调写后合并与 modal freeze 语义；
- 不为 Gallery 增加 focus/reconnect 或 interval 后台流量；
- Workshop 可以独立获得 SWR 的精确失效收益，不把迁移范围扩大到 Wiki；
- 不增加无收益的依赖和适配层。

### Costs

- Workshop 与 Gallery 继续使用不同的客户端读取机制；
- Applause store 仍是复杂但内聚的专用状态机；
- 如果未来出现多个独立 ranking 消费面，需要重新评估并可能先拆分 store。

## Decision log

| ID | 问题 | 状态 | 结果/当前推荐 |
| --- | --- | --- | --- |
| G-001 | Gallery ranking/heat 是否随 Workshop 一起迁移到 SWR | Accepted | 不迁移；保留现有 Applause store，等待独立性能证据 |
