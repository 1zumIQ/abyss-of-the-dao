# 道渊工坊第三方 API

本文面向在 SillyTavern 中运行的第三方脚本与插件开发者。道渊工坊加载完成后，会提供
`window.DaoyuanWorkshopAPI`（在浏览器中也可以通过 `globalThis.DaoyuanWorkshopAPI` 访问），用于：

- 打开道渊工坊；
- 读取当前角色可用的 Workshop 图片索引。

公开 API 只有 `open()` 和 `getImages()`。第三方只能把本文明确记录的入口和行为视为兼容性承诺。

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

错误对象只有 `code` 是稳定的公开字段。不要依赖 `message`、`stack`、具体构造函数、`cause` 或其他未记录
字段；也不要把某个错误码当作固定时间后必然成功的重试提示。

`getImages()` 不设置通用超时。如果插件必须在限定时间内结束等待，应在调用外层实现自己的超时策略。

## 返回数据

返回值遵循 Daoyuan ImageIndex v2：

- [JSON Schema](https://github.com/YttriumCarbide/Daoyuan/blob/main/images.schema.json)
- [数据示例](https://github.com/YttriumCarbide/Daoyuan/blob/main/images.json)
- [daoyuan-images SDK 文档](https://github.com/YttriumCarbide/Daoyuan/blob/main/docs/sdk.md)

实体名、图片主题和标签都是开放数据，不应在第三方代码中维护一份封闭枚举。返回对象应按只读数据处理，
不要直接修改。API 返回的是索引信息和图片 URL；只有在页面实际使用 URL 时，浏览器才会加载图片内容。
`getImages()` 成功不代表每个 URL 的网络请求一定成功，展示图片的代码仍应处理常规加载失败。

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

### `getImages(): Promise<ImageIndexV2>`

返回调用完成时当前角色可用的图片索引。

- 成功：resolve 一个只读的 ImageIndex v2；
- 无法返回索引：reject，`code` 为本文列出的四个错误码之一；
- 每次调用表示一次当前数据读取，不提供持续订阅。

## TypeScript

使用 `daoyuan-images` 类型入口时，可以声明：

```typescript
import type { ImageIndex } from 'daoyuan-images/types';

type DaoyuanWorkshopApiErrorCode =
  | 'WORKSHOP_IMAGES_EMPTY'
  | 'WORKSHOP_IMAGES_INVALID'
  | 'WORKSHOP_IMAGES_READ_FAILED'
  | 'WORKSHOP_API_STALE';

interface DaoyuanWorkshopApiError {
  readonly code: DaoyuanWorkshopApiErrorCode;
}

interface DaoyuanWorkshopAPI {
  readonly open: () => void;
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
- `open()` 和 `getImages()` 的签名与本文描述的行为；
- ImageIndex v2 数据格式；
- `WORKSHOP_IMAGES_EMPTY`、`WORKSHOP_IMAGES_INVALID`、`WORKSHOP_IMAGES_READ_FAILED` 和
  `WORKSHOP_API_STALE` 错误码，以及错误对象的 `code` 字段。

本文未列出的内容都不是公开接口，可能随版本变化。如果需要其他能力，请向道渊工坊提出公开 API 需求，
不要依赖偶然可访问的实现细节。

每次第三方脚本初始化时，都应重新执行标准的全局发现流程。
