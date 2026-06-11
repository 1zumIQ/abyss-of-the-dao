# 《道渊》多版本人物数据设计

## 背景

当前人物小全已经从单一源数据生成 `public/data.json`，前端、分享 API 和 OG 图片渲染都读取这份数据。页面上的“版本”选择器历史上用于切换图片版本，内部值为 `v49`、`v50`、`v51`，分享 KV 中也保存同名 `version` 字段。

现在项目新增了 `data/《道渊》4.9版本.json`，并且已有 `data/《道渊》5.0版本.json`、`data/《道渊》5.1版本.json`。用户希望选择版本时同步切换人物设定文本和图片，也希望旧分享链接可以根据 KV 里的 `version` 字段继续命中当时的人物数据和 `fragment`。

## 目标

1. `pnpm build:data` 生成多份独立人物数据文件：
   - `public/data/v49.json`
   - `public/data/v50.json`
   - `public/data/v51.json`
   - `public/data.json`
2. 页面只保留一个“版本”选择器。选择 `latest`、`4.9`、`5.0`、`5.1` 时强绑定对应人设和图片。
3. 继续直接使用旧分享字段 `version: "v49" | "v50" | "v51" | "latest"`，不新增 `contentVersion` 或 `imageVersion` 字段。
4. 分享 API、分享落地页和 OG 渲染都按 `version` 选择对应数据集，不跨版本查找人物。
5. `character-overrides.json` 支持跨版本修正和版本专属修正，并兼容当前按人物名直接索引的旧结构。
6. 增加 `shared/version.ts` 作为前端、API、OG、构建脚本共享的版本解析入口。
7. 保留 `public/data.json` 作为 `latest` 对应的数据文件；当前 `latest` 解析到 `v51`，未来只需要调整共享版本配置。

## 非目标

- 不支持 `5.1 人设 + 4.9 图片` 这类交叉组合。
- 不迁移或清理已有 KV 数据；已有 `version: "v49"` 等字段应直接继续可用。
- 不扩大展示范围，仍只生成人物/角色条目。
- 不把原始 JSON 或 4.9 HTML 变成运行时依赖；它们只在构建期读取。

## 版本模型

系统内所有版本字符串都从 `shared/version.ts` 导出，不再让 `src`、`api`、`scripts` 分别维护版本数组、默认值或解析函数。

```ts
export type ConcreteVersionKey = 'v49' | 'v50' | 'v51';
export type VersionKey = ConcreteVersionKey | 'latest';

export const CONCRETE_VERSION_KEYS = ['v49', 'v50', 'v51'] as const;
export const VERSION_KEYS = ['v49', 'v50', 'v51', 'latest'] as const;
export const LATEST_VERSION_KEY = 'latest' as const;
export const LATEST_CONCRETE_VERSION: ConcreteVersionKey = 'v51';
export const DEFAULT_VERSION_KEY: VersionKey = LATEST_VERSION_KEY;
export const LEGACY_SHARE_VERSION_KEY: ConcreteVersionKey = 'v51';
```

显示文案为：

```ts
{
  v49: '4.9',
  v50: '5.0',
  v51: '5.1',
  latest: '最新'
}
```

`shared/version.ts` 至少提供这些通用函数：

```ts
export function normalizeVersionKey(value: unknown): VersionKey | undefined;
export function versionKeyOrDefault(value: unknown, fallback?: VersionKey): VersionKey;
export function resolveConcreteVersionKey(version: VersionKey): ConcreteVersionKey;
export function dataPathForVersion(version: VersionKey): 'data.json' | `data/${ConcreteVersionKey}.json`;
export function isConcreteVersionKey(value: VersionKey): value is ConcreteVersionKey;
```

解析规则：

- `normalizeVersionKey` 接受大小写和首尾空白不同的字符串，例如 `" V50 "` 解析为 `v50`。
- `latest` 是运行时版本键，不是新的源 JSON 版本；`resolveConcreteVersionKey('latest')` 当前返回 `v51`。
- `dataPathForVersion('latest')` 返回 `data.json`；`dataPathForVersion('v51')` 返回 `data/v51.json`。
- 默认版本为 `latest`。如果入口缺少 `version`，按 `latest` 处理。
- 历史 KV payload 缺少 `version` 时使用 `LEGACY_SHARE_VERSION_KEY`，当前为 `v51`，避免以后 latest 前进时改变旧短链语义。

`CharacterData.sourceVersion` 改为 `VersionKey`，和文件名、URL 参数、KV `version` 字段保持一致。`public/data/v49.json`、`public/data/v50.json`、`public/data/v51.json` 使用具体版本键；`public/data.json` 使用 `latest`，人物数组和统计内容来自当前 `LATEST_CONCRETE_VERSION`。

现有 `ImageVersion` 类型名应改为 `VersionKey`、`DataVersion` 或 `CharacterVersion`，避免继续暗示该字段只控制图片。`shared/character.ts` 中的 `IMAGE_VERSIONS`、`DEFAULT_IMAGE_VERSION`、`normalizeImageVersion` 应迁移或收敛到 `shared/version.ts`，`characterImageFor` 只接收共享的 `VersionKey` 并在内部先解析为具体版本。

## 构建流程

`scripts/build-data.ts` 从单版本脚本改为版本矩阵生成器。

版本输入映射：

| 版本键 | 源 JSON | 输出文件 |
| :--- | :--- | :--- |
| `v49` | `data/《道渊》4.9版本.json` | `public/data/v49.json` |
| `v50` | `data/《道渊》5.0版本.json` | `public/data/v50.json` |
| `v51` | `data/《道渊》5.1版本.json` | `public/data/v51.json` |
| `latest` | 当前 `LATEST_CONCRETE_VERSION` 对应源 JSON | `public/data.json` |

`latest` 不对应新的原始 JSON 文件，也不要求生成 `public/data/latest.json`。它只是共享版本模型中的别名，当前指向 `v51`。如果以后新增 `v52`，优先修改 `shared/version.ts` 中的 `CONCRETE_VERSION_KEYS`、`LATEST_CONCRETE_VERSION` 和源文件映射，再由构建脚本自然刷新 `public/data.json`。

共享输入：

- `html/道渊4.9人物小全.html`：继续作为参考 overlay 来源，并作为 4.9 历史图片兜底。
- `data/character-overrides.json`：人工修正入口。

构建步骤：

1. 读取三个版本 JSON，分别提取 `data.character_book.entries`。
2. 从每个版本 JSON 的 `MVU状态栏.replaceString` 中提取 `charPortraits`。
3. 从 4.9 HTML 中提取参考 overlay 和历史 `characters` 图片映射。
4. 对每个版本独立调用人物清洗逻辑。
5. 构建某个版本时应用 overlay 优先级：
   - 4.9 HTML 参考 overlay
   - `$all` 跨版本 override
   - 当前版本专属 override
6. 写入 `public/data/<version>.json`。
7. 通过 `dataPathForVersion('latest')` 写入 `public/data.json`，人物数组和统计内容等同当前最新具体版本，`sourceVersion` 为 `latest`。

构建日志按版本输出摘要：

- 源条目数
- 入选人物数
- 排除条目数
- 图片数
- overlay 数
- 缺性别、缺境界、缺图片的人物列表
- 写入路径

## 图片规则

页面版本和图片版本强绑定。

- `latest` 数据默认显示当前最新具体版本图片，当前等同 `v51`。
- `v49` 数据默认显示 4.9 图片。
- `v50` 数据默认显示 5.0 图片。
- `v51` 数据默认显示 5.1 图片。

为了降低第一版实现的 schema 改动，可以继续保留当前 `images` 对象结构，但每份数据只保证当前版本键可用：

```json
{
  "images": {
    "v49": "https://...",
    "v50": "",
    "v51": ""
  }
}
```

`v49` 图片优先使用 4.9 JSON 的 `charPortraits`，缺图时使用 4.9 HTML 的 `characters` 兜底。`v50` 和 `v51` 使用各自 JSON 的 `charPortraits`。运行时不再跨版本图片回退；当前版本缺图时显示占位头像。

如果实现时发现去掉跨版本回退比保留 `images` 对象更简单，可以把运行时读取封装为 `characterImageFor(character, version)`，内部先通过 `resolveConcreteVersionKey(version)` 把 `latest` 解析为当前具体版本，再只读取当前版本键，不改变组件调用面。

## character-overrides

`data/character-overrides.json` 支持新结构：

```json
{
  "$all": {
    "苏媚": {
      "affiliations": ["合欢宗", "南梁古国"]
    }
  },
  "v49": {
    "某角色": {
      "realm": "..."
    }
  },
  "v50": {},
  "v51": {}
}
```

含义：

- `$all`：跨版本共同修正，适合姓名、别名、性别、世界、势力等稳定字段。
- `v49`、`v50`、`v51`：版本专属修正，适合某个版本文本缺字段、境界不同、图片不同、别名不同的情况。
- `latest` 不作为 override 分桶。需要修正最新具体版本时写入当前 `LATEST_CONCRETE_VERSION` 对应分桶，例如当前写入 `v51`；需要跨版本修正时写入 `$all`。
- 当前版本专属修正优先级最高。

兼容策略：

- 如果 `character-overrides.json` 顶层不包含 `$all`、`v49`、`v50`、`v51` 这些保留键，则把整个文件按旧结构视为 `$all`。
- 如果新结构和旧结构混用，保留键按新结构解析，其他顶层人物名合并进 `$all`，避免一次性迁移成本。
- 如果顶层出现 `latest`，构建失败并提示改用当前最新具体版本分桶或 `$all`。
- 构建时校验保留键下的值必须是人物 overlay map；非法字段应让构建失败，而不是静默忽略。

## 前端加载

前端启动时确定目标版本：

1. 分享落地参数或 KV 返回值中的 `version`。
2. localStorage 中保存的版本。
3. 默认 `latest`。

然后请求：

```ts
new URL(dataPathForVersion(version), document.baseURI)
```

也就是说：

- `latest` 请求 `data.json`。
- `v49`、`v50`、`v51` 请求 `data/v49.json`、`data/v50.json`、`data/v51.json`。

用户切换版本时：

- 写入 localStorage。
- 加载对应版本数据。
- 清空当前打开的人物弹窗和分享落地状态，避免旧版本人物对象残留。
- 保留搜索词、筛选项和收藏列表。

收藏仍按人物名保存，不按版本拆分。同名角色跨版本保持收藏状态。

如果指定版本数据加载失败，显示错误状态和重试入口。分享指定版本加载失败时不自动降级到最新版本，因为降级会破坏旧链接按旧人设匹配的承诺。

## 分享 API

`POST /api/share`：

- 接收 `version: "v49" | "v50" | "v51" | "latest"`。
- 默认缺失版本为 `latest`。
- 通过 `dataPathForVersion` 按版本加载对应数据集。
- 只在该版本中查找人物名或别名。
- 为了让短链在未来新增版本后仍命中创建时的人物数据，保存前把 `latest` 解析为当时的具体版本，例如当前保存为 `v51`。
- 保存规范化后的角色名、持久化版本键、`rev`、`message`、`fragment` 和 `createdAt`。

`GET /api/share?id=<id>&format=json`：

- 从 KV 读取 payload。
- 返回 `name`、`version`、`rev`、`message`、`fragment`。新写入的短链通常返回具体版本键；如果历史 payload 中已经存在 `latest`，读取时按 `latest` 解析；如果历史 payload 缺少 `version`，按 `LEGACY_SHARE_VERSION_KEY` 补齐后返回。
- 前端按返回的 `version` 加载对应数据，再打开人物。

`/share/:id`：

- 从 KV 读取 payload。
- 用 payload 中的 `version` 选择数据集生成 OG 跳转页；缺失版本时使用 `LEGACY_SHARE_VERSION_KEY`。
- 跳转仍使用 `/?share=<id>`，不把 `fragment` 暴露到 URL。

直接长链接：

- `/share?name=...&version=v49&fragment=...` 按 `v49` 数据查找人物。
- `/share?name=...&version=latest&fragment=...` 按当前 `latest` 数据查找人物，并保留 live latest 语义。
- OG 和跳转参数继续保留原始合法版本参数，例如 `version=v49` 或 `version=latest`。

如果版本合法但该版本中找不到人物，维持现有错误或重定向行为，不跨版本搜索。

## OG 渲染

`/api/og?share=<id>`：

- 从 KV 读取 payload。
- 使用 payload 中的 `version` 加载对应数据；缺失版本时使用 `LEGACY_SHARE_VERSION_KEY`。
- 用同版本人物数据和图片渲染 OG。

`/api/og?name=...&version=v49`：

- 直接用 `v49` 数据查人物和图片。

`/api/og?name=...&version=latest`：

- 直接用 `data.json` 对应的 latest 数据查人物和图片。

缺失 `version` 时默认 `latest`。版本非法时按无效请求处理，不尝试猜测，也不静默降级到 `latest`。

## 兼容与迁移

- 已有 KV 的 `version: "v49"`、`"v50"`、`"v51"` 直接变成数据版本键。
- 新入口可以使用 `version: "latest"`，但新建 KV 短链默认持久化解析后的具体版本，以保留短链稳定性。
- 已有长链接里的 `version=v49` 直接有效。
- 缺少 `version` 的普通入口按 `latest` 处理；缺少 `version` 的历史 KV payload 按 `LEGACY_SHARE_VERSION_KEY` 处理，当前为 `v51`。
- `public/data.json` 保持存在，作为 `latest` 数据文件；当前人物内容等同 `v51`。
- 现有分享 schemaVersion 可以保持为 `1`，因为字段名和存储形状未变；语义变化由代码统一解释为页面数据版本。

## 错误处理

构建期：

- 任一具体版本 JSON 缺失或解析失败时构建失败。
- 任一具体版本缺失 `MVU状态栏` 或 `charPortraits` 时构建失败。
- `character-overrides.json` 格式非法时构建失败。
- `character-overrides.json` 顶层出现 `latest` 分桶时构建失败。
- 单个人物字段解析不完整时不失败，保留 `rawText` 并计入摘要。

运行时：

- 数据文件请求失败时显示错误状态和重试入口。
- 分享版本对应数据加载失败时不降级。
- 分享人物在指定版本中不存在时不跨版本查找。
- 当前版本人物缺图片时显示占位头像。

## 测试计划

数据构建测试：

- `build:data` 会生成 `public/data/v49.json`、`public/data/v50.json`、`public/data/v51.json` 和兼容 `public/data.json`。
- 每份数据的 `sourceVersion` 等于文件版本键。
- `public/data.json` 的 `sourceVersion` 等于 `latest`，人物数组和统计内容来自 `LATEST_CONCRETE_VERSION`。
- 每份数据只包含人物/角色条目，不包含地点、势力、物品、灵宠、秘境等条目。
- `v49`、`v50`、`v51` 分别使用对应源 JSON 的人物文本。
- `v49` 图片可从 4.9 JSON 抽取，并在缺图时使用 4.9 HTML 兜底。
- `$all` override 和版本专属 override 按优先级合并。
- 旧结构 `character-overrides.json` 被当作 `$all` 读取。
- `latest` override 分桶会让构建失败。

共享版本测试：

- `normalizeVersionKey` 支持 `v49`、`v50`、`v51`、`latest`，并处理大小写和首尾空白。
- `versionKeyOrDefault(undefined)` 返回 `latest`。
- `resolveConcreteVersionKey('latest')` 返回 `LATEST_CONCRETE_VERSION`。
- `dataPathForVersion('latest')` 返回 `data.json`。
- `dataPathForVersion('v49')` 返回 `data/v49.json`。
- 前端、API、OG 和构建脚本不再引用独立的 `normalizeImageVersion` 或本地版本数组。

前端测试：

- 默认加载 `data.json`。
- localStorage 中的 `v49` 会让页面加载 `data/v49.json`。
- localStorage 中的 `latest` 会让页面加载 `data.json`。
- URL 或分享 payload 中的 `version=v49` 优先于 localStorage。
- URL 或分享 payload 中的 `version=latest` 优先于 localStorage，并加载 `data.json`。
- 切换版本会请求对应数据文件，并更新人物列表、详情图片和分享使用的版本。
- 版本切换会关闭当前弹窗，避免旧人物对象残留。

分享/API 测试：

- `POST /api/share` 按请求 `version` 查对应版本人物，并仍通过 `version` 字段保存持久化版本键。
- `POST /api/share` 接收 `version=latest` 时用 `data.json` 查找人物，并把 KV 中的版本保存为当前具体版本。
- `GET /api/share?id=...&format=json` 返回 KV 中的 `version`。
- 历史 KV payload 缺少 `version` 时返回 `LEGACY_SHARE_VERSION_KEY`。
- `/share/:id` 和 `/api/og?share=...` 都按 KV `version` 读取对应数据。
- 直接长链接 `/share?name=...&version=v49` 保留版本参数并按 `v49` 数据渲染。
- 直接长链接 `/share?name=...&version=latest` 保留版本参数并按 `data.json` 渲染。
- 普通入口缺失 `version` 默认 `latest`；历史 KV payload 缺失 `version` 默认 `LEGACY_SHARE_VERSION_KEY`。

验证命令：

```sh
pnpm build:data
pnpm test
pnpm build
```
