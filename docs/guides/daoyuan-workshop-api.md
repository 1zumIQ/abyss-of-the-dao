# 道渊工坊第三方 API

本文面向在 SillyTavern 中运行的第三方脚本与插件开发者。道渊工坊加载完成后，会提供冻结的
`window.DaoyuanWorkshopAPI`（在浏览器中也可以通过 `globalThis.DaoyuanWorkshopAPI` 访问），用于：

- 打开道渊工坊；
- 批量读取当前角色已安装且启用的 Workshop Character / Worldbook entry；
- 读取这些受控内容提供的 Workshop 图片索引。

公开 facade 只有 `open()`、`getEntry()` 和 `getImages()` 三个自有方法。第三方只能把本文明确记录的
入口和行为视为兼容性承诺；没有旧两方法 facade、别名、同步 Getter 或第二个 public global。

## 接入前提

- 用户已安装并启用道渊工坊；
- 脚本运行环境提供 JS-Slash-Runner 的 `waitGlobalInitialized()`；
- 如果道渊工坊没有成功加载，公开 API 不会出现。不能无限等待的调用方应自行设置加载超时。

## 快速上手

先等待 API 出现，再从当前脚本环境读取它：

```javascript
await waitGlobalInitialized('DaoyuanWorkshopAPI');

const workshop = window.DaoyuanWorkshopAPI;
if (!workshop) {
  throw new Error('DaoyuanWorkshopAPI is unavailable');
}
```

`waitGlobalInitialized()` 用于等待全局名称可用，不返回 API 对象。因此应始终在等待完成后读取
`window.DaoyuanWorkshopAPI`，不要使用固定延时或轮询代替。

### 打开道渊工坊

```javascript
workshop.open();
```

`open()` 同步返回 `void`。它只负责请求打开工坊界面，不等待界面加载完成。

### 读取当前 Workshop entries

需求指定的方法名是单数 `getEntry()`，但它是批量快照接口，不接收单条 identity：

```javascript
try {
  const index = await workshop.getEntry();

  for (const entry of index.data.entries) {
    console.log(entry.displayName, entry.embedHref);
  }
} catch (error) {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? error.code
    : undefined;

  switch (code) {
    case 'WORKSHOP_ENTRIES_INVALID':
      // 当前受控安装状态无法安全校验；回退到插件自己的内容。
      break;
    case 'WORKSHOP_ENTRIES_READ_FAILED':
      // 本次宿主读取失败；回退，并只在页面或角色状态变化后重试。
      break;
    case 'WORKSHOP_API_STALE':
      // 旧 API 已失效；重新执行全局发现流程后再读取当前 API。
      break;
    default:
      throw error;
  }
}
```

成功返回一个只读的 current-only v1 Envelope：

```typescript
interface WorkshopEntryIndexEnvelopeV1 {
  readonly schemaVersion: 1;
  readonly data: {
    readonly revision: number;
    readonly workshopOrigin: string;
    readonly entries: readonly {
      readonly packageId: string;
      readonly version: string;
      readonly entryId: string;
      readonly kind: 'character' | 'worldbook';
      readonly displayName: string;
      readonly href: string;
      readonly embedHref: string;
    }[];
  };
}
```

字段语义：

- `workshopOrigin` 是规范的 HTTP(S) origin；每个 `href` 与 `embedHref` 都必须使用该 origin；
- `href` 指向该 package 的 exact release 页面；
- `embedHref` 指向
  `/workshop/embed/packages/:packageId/releases/:version/entries/:entryId`，适合接入既有 iframe modal；
- `revision` 只在同一个 API identity 内用于判断 entry metadata 是否相同。它是不透明的正整数，不是
  时间戳，不应跨页面、跨重装持久化，也不应通过大小比较推断新旧；
- `entries` 最多 4096 项，使用稳定 identity 顺序且不会出现重复的
  `packageId + version + entryId`；Envelope、entry 与嵌套数组均被冻结，应按只读数据使用。

合法但没有可公开 entry 的当前角色会成功返回 `entries: []`，没有 `WORKSHOP_ENTRIES_EMPTY`。只有以下
内容可以进入结果：当前角色关联、Binding、安装 Ledger、marker 与完整物理 inventory 全部校验通过，且
物理状态为 `enabled === true` 的受控 Character / Worldbook。Regex、控制词条、普通 Tavern Worldbook、
disabled entry、未受管理内容和缺失可信静态元数据的 entry 都不会被公开。

该索引只公开拼装 exact release / embed link 所需的 identity、kind 与 `displayName`。它不公开 Worldbook
keys、Regex rules、本地正文、图片字节、ReleaseDocument、Registry locator、安装控制、session 或
mutation 信息。`embedHref` 对应页面会重新从固定且已验签的 Registry snapshot 验证 ReleaseDocument；
API 返回某个 origin 也不应自动扩大调用方自己的 iframe trust allowlist。

无法返回 entry index 时，Promise 会以以下错误码之一拒绝：

| 错误码 | 含义 | 建议处理 |
| --- | --- | --- |
| `WORKSHOP_ENTRIES_INVALID` | ownership / Ledger / inventory 或 entry index 无法安全校验 | 回退到自己的内容，并提示用户打开工坊检查或重新应用当前角色的内容 |
| `WORKSHOP_ENTRIES_READ_FAILED` | 本次宿主读取无法完成 | 回退，并提示用户刷新页面；只在页面或角色状态变化后重试 |
| `WORKSHOP_API_STALE` | 这份 API 引用已经失效 | 重新调用 `waitGlobalInitialized()`，再从当前脚本环境读取新的 `DaoyuanWorkshopAPI` |

### 读取图片

```javascript
try {
  const index = await workshop.getImages();
  const entity = index.data.entities['林雪'];
  const image = entity?.images.find(item => item.theme === 'default')
    ?? entity?.images[0];

  console.log(image?.url);
} catch (error) {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? error.code
    : undefined;

  switch (code) {
    case 'WORKSHOP_IMAGES_EMPTY':
      // 当前角色没有 Workshop 图片，使用插件自己的备用内容。
      break;
    case 'WORKSHOP_IMAGES_INVALID':
      // 提示用户打开工坊，检查或重新应用当前角色的内容。
      break;
    case 'WORKSHOP_IMAGES_READ_FAILED':
      // 本次读取失败；使用备用内容，并提示用户刷新页面后重试。
      break;
    case 'WORKSHOP_API_STALE':
      // 旧 API 已失效；重新执行全局发现流程后再读取当前 API。
      break;
    default:
      throw error;
  }
}
```

`getImages()` 会等待当前角色的图片数据可用，然后返回一个只读的 ImageIndex v2。如果等待期间用户切换了
角色，调用会继续等待新角色的数据，不会返回切换前的结果。

无法返回图片索引时，Promise 会以以下错误码之一拒绝：

| 错误码 | 含义 | 建议处理 |
| --- | --- | --- |
| `WORKSHOP_IMAGES_EMPTY` | 当前角色没有可用的 Workshop 图片 | 使用插件自己的备用内容；当前状态不变时无需反复重试 |
| `WORKSHOP_IMAGES_INVALID` | 当前角色的 Workshop 图片配置无法通过校验 | 使用备用内容，并提示用户打开工坊检查或重新应用当前角色的内容 |
| `WORKSHOP_IMAGES_READ_FAILED` | 本次无法读取图片数据 | 使用备用内容，并提示用户刷新页面；只在页面或角色状态变化后重试 |
| `WORKSHOP_API_STALE` | 这份 API 引用已经失效 | 重新调用 `waitGlobalInitialized()`，再从当前脚本环境读取新的 `DaoyuanWorkshopAPI` |

一个 enabled entry 即使没有图片，仍可以出现在 `getEntry()` 中，而 `getImages()` 会按图片自己的结果
返回索引或拒绝 `WORKSHOP_IMAGES_EMPTY`。图片 display-name 的跨 kind 冲突也只会使图片投影无效，不会
抹掉已经通过 entry 契约校验的 exact identity。

## 快照、刷新与性能

Host 对当前角色只执行一次权威 entity scan，并在同一次 materialization 中生成 entry index、随机角色
候选和图片结果。`getEntry()` 与 `getImages()` 等待同一个当前 attempt，之后直接返回其内存中的冻结
快照；公共调用本身不会再次扫描 Ledger / Worldbook / Registry，不会发起网络请求，也不会 clone、
freeze 或重建 index。同一代的并发调用共享同一个 scan；完整输入未变化时复用已有 content snapshot，
只有图片变化时也会复用未变化的 entry index 与 `revision`。

Workshop 自带的 term-widget 不要求固定加载顺序：它先监听内部的无数据 invalidation，再读取公共 API；
Bootstrap 只在 `DaoyuanWorkshopAPI` 首次成功发布后发出一次同类 invalidation，从而补上“source 已安装、
API 尚未出现”的窗口。重复发布或失败发布不发出该通知。这个信号是 Scripts 内部生命周期细节，不是
第三方订阅接口；第三方仍只使用 `waitGlobalInitialized()` 与两个 snapshot 方法。

角色切换会 supersede 旧 attempt；已经等待的调用透明跟随最新 attempt，不返回前一角色的数据。真正进入
Workshop mutation 后，写入前的快照立即失效；无论 apply 成功还是进入 mutation 后失败，Host 都会重新
扫描实际状态，因此 partial apply 不会继续公开写入前的数据。未进入 mutation 的 preflight 失败不制造
额外 refresh。mutation 期间的 chat change 只设置一个合并标记：terminal 前的变化由必需的 terminal
scan 覆盖；terminal scan 已在途后出现的变化会 supersede 该 scan；最终 terminal ACK 或 deferred bridge
接管只再执行一次最新状态 scan，不按事件数量重复扫描。

这两个读取方法都不设置通用超时，也不提供持续订阅。如果插件必须在限定时间内结束等待，应在调用外层
实现自己的超时策略。不要轮询；在调用方自己拥有的角色或页面生命周期事件发生时重新读取即可。

错误对象只有 `code` 是稳定的公开字段。不要依赖 `message`、`stack`、具体构造函数、`cause` 或其他未记录
字段，也不要把某个错误码当作固定时间后必然成功的重试提示。

## 图片返回数据

`getImages()` 的返回值遵循 Daoyuan ImageIndex v2：

- [JSON Schema](https://github.com/YttriumCarbide/Daoyuan/blob/main/images.schema.json)
- [数据示例](https://github.com/YttriumCarbide/Daoyuan/blob/main/images.json)
- [daoyuan-images SDK 文档](https://github.com/YttriumCarbide/Daoyuan/blob/main/docs/sdk.md)

实体名、图片主题和标签都是开放数据，不应在第三方代码中维护一份封闭枚举。API 返回的是索引信息和图片
URL；只有在页面实际使用 URL 时，浏览器才会加载图片内容。`getImages()` 成功不代表每个 URL 的网络请求
一定成功，展示图片的代码仍应处理常规加载失败。

如果项目已经安装 `daoyuan-images`，可以直接使用它的查询层：

```javascript
import { query } from 'daoyuan-images/query';

const index = await workshop.getImages();
const image = query(index)
  .entity('林雪')
  .theme('default')
  .first();
```

## API 参考

### `open(): void`

请求打开道渊工坊并立即返回，不等待工坊界面加载完成。

### `getEntry(): Promise<WorkshopEntryIndexEnvelopeV1>`

返回调用完成时当前角色可公开的完整 Workshop entry index。

- 成功：resolve 一个只读的 current-only v1 Envelope；没有可用 entry 时 `entries` 为空；
- 无法安全返回 index：reject，`code` 为 `WORKSHOP_ENTRIES_INVALID`、
  `WORKSHOP_ENTRIES_READ_FAILED` 或 `WORKSHOP_API_STALE`；
- 每次调用表示一次当前快照读取，不接收单条 identity，不提供持续订阅。

### `getImages(): Promise<ImageIndexV2>`

返回调用完成时当前角色可用的图片索引。

- 成功：resolve 一个只读的 ImageIndex v2；
- 无法返回索引：reject，`code` 为本文列出的四个图片错误码之一；
- 每次调用表示一次当前快照读取，不提供持续订阅。

## TypeScript

使用 `daoyuan-images` 类型入口时，可以声明：

```typescript
import type { ImageIndex } from 'daoyuan-images/types';

type DaoyuanWorkshopApiErrorCode =
  | 'WORKSHOP_ENTRIES_INVALID'
  | 'WORKSHOP_ENTRIES_READ_FAILED'
  | 'WORKSHOP_IMAGES_EMPTY'
  | 'WORKSHOP_IMAGES_INVALID'
  | 'WORKSHOP_IMAGES_READ_FAILED'
  | 'WORKSHOP_API_STALE';

interface DaoyuanWorkshopApiError {
  readonly code: DaoyuanWorkshopApiErrorCode;
}

interface DaoyuanWorkshopAPI {
  readonly open: () => void;
  readonly getEntry: () => Promise<WorkshopEntryIndexEnvelopeV1>;
  readonly getImages: () => Promise<ImageIndex>;
}

declare global {
  interface Window {
    readonly DaoyuanWorkshopAPI?: DaoyuanWorkshopAPI;
  }
}
```

全局属性在工坊加载前可能不存在，所以类型应保留 `undefined`，并继续通过
`waitGlobalInitialized('DaoyuanWorkshopAPI')` 发现它。捕获异常时应从 `unknown` 检查 `code`，不要用
`instanceof` 判断错误；上面的 `DaoyuanWorkshopApiError` 只描述受支持的公开字段。

## 支持范围

第三方可以依赖：

- 全局名称 `DaoyuanWorkshopAPI`；
- frozen `open()`、`getEntry()` 和 `getImages()` facade 的签名与本文描述的行为；
- current-only Workshop entry index v1 与 ImageIndex v2 数据格式；
- 本文列出的六个错误码，以及错误对象的 `code` 字段。

本文未列出的内容都不是公开接口，可能随版本变化。如果需要其他能力，请向道渊工坊提出公开 API 需求，
不要依赖偶然可访问的实现细节。每次第三方脚本初始化时，都应重新执行标准的全局发现流程。
