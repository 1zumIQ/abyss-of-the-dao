# Codex Cloud 与 Dot 远程开发

本项目的远程源码环境使用 GitHub 仓库 `1zumIQ/abyss-of-the-dao` 与长期开发分支
`dev-cf`。新任务的改动分支使用 `codex/` 前缀；推送仍须经过完整 Husky 门禁。
Cloudflare Preview 的 Git trigger 监听 `dev-cf`，所以推送会触发现有 Preview 构建。
部署拓扑以 [Workers Builds 规范](../architecture/cloudflare-workers-builds-runtime.md) 为准。

## 配置可复用云环境

按 [Codex Cloud 官方环境文档](https://learn.chatgpt.com/docs/environments/cloud-environments)
打开 Settings → Codex Cloud → Environments，优先编辑已有的本项目环境。
首次创建时选择该 GitHub 仓库，将环境保持为个人使用，并在 setup conversation 中要求：

> 准备 daoyuan 的 dev-cf 源码开发环境。读取仓库 AGENTS.md、README.md、
> .node-version、package.json、pnpm-lock.yaml 与
> apps/workshop/solver/rust-toolchain.toml。使用仓库声明的工具版本，安装依赖与
> Chromium/WebKit，验证 pnpm check 和 pnpm verify:local。把实际通过的安装步骤
> 保存为 Install script，把启动命令与服务就绪检查保存为 Start skill。

当前必须准备的工具：

| 工具 | 版本事实源 | 用途 |
| --- | --- | --- |
| Node.js | 根 `.node-version`，当前 `24.15.0` | pnpm、构建与测试 |
| pnpm | 根 `package.json` 的 `packageManager`，当前 `11.6.0` | 单 lockfile workspace 安装 |
| Rust | `apps/workshop/solver/rust-toolchain.toml`，当前 `1.92.0` | Resolver 源码与 WASM 验证 |
| Rust target | 同文件的 `wasm32-unknown-unknown` | 重建已提交的 Resolver artifact |
| Playwright | 根 pnpm catalog 与 lockfile | Chromium 和 WebKit 浏览器门禁 |

Resolver bindings 由 `workshop-resolver-bindgen` workspace crate 生成，版本来自
`apps/workshop/solver/Cargo.lock`；无需单独安装 `wasm-bindgen-cli`。

工具准备完成后，在仓库根运行这些现有命令：

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium webkit
pnpm check
pnpm verify:local
```

`verify:local` 包含数据库结构/lineage 本地验证、Resolver 重建、两种平台构建、
HTTP 语义和浏览器验收。它自身不执行业务数据库 migration、部署或 CDN release。
检查报告通过后保存并 Publish 环境；在新任务中再验证版本、安装和检查结果，
因为已有任务的文件与安装状态独立于可复用环境。

网络先使用环境的 Package managers preset，并按安装日志补充 Node 与 Playwright
实际需要的下载主机。需要访问 Preview 服务时，再添加对应服务的精确域名。

## 启动应用与配置 Preview

源码检查与本地夹具使用仓库提供的隔离测试配置。真正的 Workshop Cloudflare
开发运行时还需要 owning app 的 Preview 配置；配置入口与变量名见
[Workshop 维护说明](../../apps/workshop/README.md)、
`apps/workshop/.env.cloudflare.example` 和
`apps/workshop/.env.cloudflare.development.example`。
Wiki 的变量按 `apps/wiki/.env.example` 与 `apps/wiki/.env.cloudflare.example`
管理；Scripts 的变量按 `apps/scripts/.env.example` 管理。

通过云环境的 Environment variables 或 Personal vault 配置开发所需值；HTTP
凭据可按官方 Network secrets 的适用范围配置精确目的域名。生产密钥、数据库
与本机忽略文件不属于源码环境初始化输入。新增访问权限或凭据时，先确认具体
环境、变量及接收方。

使用这些根命令启动对应区域：

```sh
pnpm dev                         # Cloudflare 全部区域，端口 3000–3003
pnpm dev:wiki                    # Wiki，3000
pnpm dev:workshop:cloudflare      # Workshop，3001
pnpm dev:scripts                 # Scripts，3002
pnpm dev:check-ip                # Check IP，3003
```

启动前按 `X-Daoyuan-Zone` 识别并复用已有 listener。浏览器访问使用同一 Wiki
入口，Workshop/Scripts 保持现有 enable flag、origin 与同源认证约束；远程端口
转发的公开地址须按 owning runtime 的 origin 校验配置，不改写正式 canonical。

## 与 Dot 配合

用户在 Dot 的聊天中确认本项目远程环境配置及与本地聊天交换结果的权限后，让
Dot 选择已发布的本项目环境。向它说明目标分支、工作范围和验证要求。让 Dot
报告实际 checkout SHA、工具版本、检查退出状态和缺失的 Preview 配置名称，
以这些证据确认接入完成。

完整门禁仍由 `pnpm verify:local` 与 `pre-push` 拥有。环境准备或跨聊天消息不
自动授权额外推送、Production 发布、远端业务写入或权限扩大。

本手册的命令来自仓库现有配置；2026-10-04 的本地修复验证在 macOS 上执行。
云端 Linux 环境的发布与新任务验收须在对应环境中完成后单独记录。
